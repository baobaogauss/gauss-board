import { safeStorage } from 'electron';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type {
  GaussAccountSessionInfo,
  GaussAccountSnapshot,
  GaussAccountUser,
  GaussAuthActionResult,
} from '../src/core/types';

// =============================================================================
// Gauss Board Desktop Account Service (Main Process ONLY)
// - Tokens NEVER leave Main Process (renderer only receives sanitized profile)
// - Refresh token encrypted via OS Keychain / Windows DPAPI (electron.safeStorage)
//   into a dedicated userData/gauss-account-session.bin file, completely isolated
//   from gauss-board-config.enc (preserving offline Lifetime Pro invariants!)
// - Serialized refresh lock prevents race conditions on token rotation
// =============================================================================

const API_BASE =
  process.env.GAUSS_BOARD_API_URL?.trim() ||
  'https://gaussboard-api.baobaoedu.com';

const SESSION_FILE = 'gauss-account-session.bin';

interface StoredVault {
  v: 1;
  refreshToken: string;
  user: GaussAccountUser;
}

export class DesktopAccountService {
  private readonly userDataDir: string;
  private readonly onChange: (snap: GaussAccountSnapshot) => void;
  private accessToken: string | null = null;
  private accessExpiresAt = 0;
  private refreshToken: string | null = null;
  private user: GaussAccountUser | null = null;
  private sessions: GaussAccountSessionInfo[] = [];
  private initialized = false;
  private loading = false;
  private offline = false;
  private refreshInFlight: Promise<GaussAuthActionResult> | null = null;

  constructor(userDataDir: string, onChange: (snap: GaussAccountSnapshot) => void) {
    this.userDataDir = userDataDir;
    this.onChange = onChange;
  }

  private get sessionFilePath(): string {
    return path.join(this.userDataDir, SESSION_FILE);
  }

  private isSecureStorageUsable(): boolean {
    try {
      if (!safeStorage.isEncryptionAvailable()) return false;
      // On Linux without Secret Service/KWallet, Electron may fall back to 'basic_text'
      if (process.platform === 'linux' && typeof safeStorage.getSelectedStorageBackend === 'function') {
        const backend = safeStorage.getSelectedStorageBackend();
        if (backend === 'basic_text') return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  private getDeviceMeta(): { deviceName: string; platform: string } {
    const plat =
      process.platform === 'darwin'
        ? 'macos'
        : process.platform === 'win32'
          ? 'windows'
          : 'linux';
    const host = os.hostname().slice(0, 48) || 'Desktop';
    return {
      deviceName: `${host} (${plat})`,
      platform: plat,
    };
  }

  public getSnapshot(): GaussAccountSnapshot {
    return {
      initialized: this.initialized,
      loading: this.loading,
      user: this.user ? { ...this.user } : null,
      sessions: [...this.sessions],
      offline: this.offline,
      secureStorageAvailable: this.isSecureStorageUsable(),
    };
  }

  private emit(): void {
    this.onChange(this.getSnapshot());
  }

  private persistSession(): void {
    if (!this.refreshToken || !this.user) {
      this.clearPersistedSession();
      return;
    }
    if (!this.isSecureStorageUsable()) {
      // Memory-only session when OS keychain/DPAPI is unavailable
      return;
    }
    try {
      const payload: StoredVault = {
        v: 1,
        refreshToken: this.refreshToken,
        user: this.user,
      };
      const encrypted = safeStorage.encryptString(JSON.stringify(payload));
      fs.mkdirSync(this.userDataDir, { recursive: true });
      const tmp = `${this.sessionFilePath}.tmp`;
      fs.writeFileSync(tmp, encrypted);
      fs.renameSync(tmp, this.sessionFilePath);
    } catch {
      // never crash app if disk write fails
    }
  }

  private clearPersistedSession(): void {
    try {
      if (fs.existsSync(this.sessionFilePath)) {
        fs.unlinkSync(this.sessionFilePath);
      }
    } catch {
      // ignore
    }
  }

  private loadPersistedSession(): StoredVault | null {
    if (!this.isSecureStorageUsable()) return null;
    try {
      if (!fs.existsSync(this.sessionFilePath)) return null;
      const raw = fs.readFileSync(this.sessionFilePath);
      const plain = safeStorage.decryptString(raw);
      const parsed = JSON.parse(plain) as StoredVault;
      if (parsed?.v === 1 && typeof parsed.refreshToken === 'string' && parsed.user?.id) {
        return parsed;
      }
    } catch {
      // corrupted or switched OS key -> clean up
      this.clearPersistedSession();
    }
    return null;
  }

  private async apiRequest<T = Record<string, unknown>>(
    endpoint: string,
    options: {
      method?: 'GET' | 'POST' | 'PATCH';
      body?: Record<string, unknown>;
      bearer?: string | null;
    } = {},
  ): Promise<{ status: number; data: T | null; networkError?: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const headers: Record<string, string> = {
        'X-Gauss-Client': 'desktop',
        Accept: 'application/json',
      };
      if (options.body) {
        headers['Content-Type'] = 'application/json';
      }
      if (options.bearer) {
        headers.Authorization = `Bearer ${options.bearer}`;
      }
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: options.method ?? 'GET',
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });
      const text = await res.text();
      let data: T | null = null;
      try {
        data = text ? (JSON.parse(text) as T) : null;
      } catch {
        data = null;
      }
      return { status: res.status, data };
    } catch (err) {
      return {
        status: 0,
        data: null,
        networkError: err instanceof Error ? err.message : String(err),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  public async init(): Promise<GaussAccountSnapshot> {
    if (this.initialized) return this.getSnapshot();
    const saved = this.loadPersistedSession();
    if (!saved) {
      this.initialized = true;
      this.emit();
      return this.getSnapshot();
    }
    this.refreshToken = saved.refreshToken;
    this.user = saved.user;
    this.initialized = true;
    this.emit();
    // Refresh in background without blocking offline startup
    void this.refresh();
    return this.getSnapshot();
  }

  private async ensureAccessToken(): Promise<string | null> {
    if (this.accessToken && Date.now() < this.accessExpiresAt - 30_000) {
      return this.accessToken;
    }
    const res = await this.refresh();
    return res.ok ? this.accessToken : null;
  }

  public async refresh(): Promise<GaussAuthActionResult> {
    if (!this.refreshToken) {
      return { ok: false, error: 'Chưa đăng nhập.' };
    }
    if (this.refreshInFlight) return this.refreshInFlight;

    this.refreshInFlight = (async () => {
      this.loading = true;
      this.emit();
      try {
        const res = await this.apiRequest<{
          ok?: boolean;
          accessToken?: string;
          refreshToken?: string;
          expiresIn?: number;
          user?: GaussAccountUser;
          error?: string;
          code?: string;
        }>('/api/auth/refresh', {
          method: 'POST',
          body: { refreshToken: this.refreshToken },
        });

        if (res.status === 0) {
          // Offline — keep cached user profile intact!
          this.offline = true;
          return { ok: false, error: 'Đang ngoại tuyến (Offline).' };
        }

        this.offline = false;
        if (res.status === 200 && res.data?.ok && res.data.accessToken && res.data.user) {
          this.accessToken = res.data.accessToken;
          this.accessExpiresAt = Date.now() + (res.data.expiresIn ?? 900) * 1000;
          if (res.data.refreshToken) {
            this.refreshToken = res.data.refreshToken;
          }
          this.user = res.data.user;
          this.persistSession();
          void this.fetchSessions();
          return { ok: true, user: this.user };
        }

        if (res.status === 401) {
          this.accessToken = null;
          this.accessExpiresAt = 0;
          this.refreshToken = null;
          this.user = null;
          this.sessions = [];
          this.clearPersistedSession();
        }
        return {
          ok: false,
          error: res.data?.error || 'Phiên đăng nhập đã hết hạn.',
          code: res.data?.code,
        };
      } finally {
        this.loading = false;
        this.refreshInFlight = null;
        this.emit();
      }
    })();

    return this.refreshInFlight;
  }

  private async fetchSessions(): Promise<void> {
    if (!this.accessToken) return;
    const res = await this.apiRequest<{
      ok?: boolean;
      user?: GaussAccountUser;
      sessions?: GaussAccountSessionInfo[];
    }>('/api/auth/me', {
      method: 'GET',
      bearer: this.accessToken,
    });
    if (res.status === 200 && res.data?.ok) {
      if (res.data.user) {
        this.user = res.data.user;
        this.persistSession();
      }
      if (Array.isArray(res.data.sessions)) {
        this.sessions = res.data.sessions;
      }
      this.emit();
    }
  }

  public async register(payload: {
    email: string;
    password: string;
    fullName: string;
    role: 'teacher' | 'student';
    school?: string;
    locale?: 'vi' | 'en';
    uiTheme?: 'classic' | 'atelier' | 'swiss' | 'obsidian';
  }): Promise<GaussAuthActionResult> {
    this.loading = true;
    this.emit();
    try {
      const meta = this.getDeviceMeta();
      const res = await this.apiRequest<{
        ok?: boolean;
        accessToken?: string;
        refreshToken?: string;
        expiresIn?: number;
        user?: GaussAccountUser;
        error?: string;
        code?: string;
      }>('/api/auth/register', {
        method: 'POST',
        body: { ...payload, ...meta },
      });

      if (res.status === 0) {
        this.offline = true;
        return { ok: false, error: 'Không thể kết nối máy chủ. Kiểm tra mạng Internet.' };
      }
      this.offline = false;
      if (res.data?.ok && res.data.accessToken && res.data.refreshToken && res.data.user) {
        this.accessToken = res.data.accessToken;
        this.accessExpiresAt = Date.now() + (res.data.expiresIn ?? 900) * 1000;
        this.refreshToken = res.data.refreshToken;
        this.user = res.data.user;
        this.persistSession();
        void this.fetchSessions();
        return { ok: true, user: this.user };
      }
      return {
        ok: false,
        error: res.data?.error || 'Đăng ký thất bại.',
        code: res.data?.code,
      };
    } finally {
      this.loading = false;
      this.emit();
    }
  }

  public async login(payload: {
    email: string;
    password: string;
  }): Promise<GaussAuthActionResult> {
    this.loading = true;
    this.emit();
    try {
      const meta = this.getDeviceMeta();
      const res = await this.apiRequest<{
        ok?: boolean;
        accessToken?: string;
        refreshToken?: string;
        expiresIn?: number;
        user?: GaussAccountUser;
        error?: string;
        code?: string;
      }>('/api/auth/login', {
        method: 'POST',
        body: { ...payload, ...meta },
      });

      if (res.status === 0) {
        this.offline = true;
        return { ok: false, error: 'Không thể kết nối máy chủ. Kiểm tra mạng Internet.' };
      }
      this.offline = false;
      if (res.data?.ok && res.data.accessToken && res.data.refreshToken && res.data.user) {
        this.accessToken = res.data.accessToken;
        this.accessExpiresAt = Date.now() + (res.data.expiresIn ?? 900) * 1000;
        this.refreshToken = res.data.refreshToken;
        this.user = res.data.user;
        this.persistSession();
        void this.fetchSessions();
        return { ok: true, user: this.user };
      }
      return {
        ok: false,
        error: res.data?.error || 'Email hoặc mật khẩu không chính xác.',
        code: res.data?.code,
      };
    } finally {
      this.loading = false;
      this.emit();
    }
  }

  public async logout(): Promise<{ ok: boolean }> {
    const token = this.refreshToken;
    this.accessToken = null;
    this.accessExpiresAt = 0;
    this.refreshToken = null;
    this.user = null;
    this.sessions = [];
    this.offline = false;
    this.clearPersistedSession();
    this.emit();

    if (token) {
      void this.apiRequest('/api/auth/logout', {
        method: 'POST',
        body: { refreshToken: token },
      });
    }
    return { ok: true };
  }

  public async logoutAll(): Promise<{ ok: boolean }> {
    const bearer = await this.ensureAccessToken();
    if (bearer) {
      await this.apiRequest('/api/auth/logout-all', {
        method: 'POST',
        bearer,
      });
    }
    this.accessToken = null;
    this.accessExpiresAt = 0;
    this.refreshToken = null;
    this.user = null;
    this.sessions = [];
    this.clearPersistedSession();
    this.emit();
    return { ok: true };
  }

  public async updateProfile(patch: {
    fullName?: string;
    school?: string;
    role?: 'teacher' | 'student';
    locale?: 'vi' | 'en';
    uiTheme?: 'classic' | 'atelier' | 'swiss' | 'obsidian';
  }): Promise<GaussAuthActionResult> {
    const bearer = await this.ensureAccessToken();
    if (!bearer) {
      return { ok: false, error: 'Phiên đăng nhập đã hết hạn hoặc đang ngoại tuyến.' };
    }
    const res = await this.apiRequest<{
      ok?: boolean;
      user?: GaussAccountUser;
      error?: string;
    }>('/api/auth/me', {
      method: 'PATCH',
      bearer,
      body: patch,
    });
    if (res.status === 200 && res.data?.ok && res.data.user) {
      this.user = res.data.user;
      this.persistSession();
      this.emit();
      return { ok: true, user: this.user };
    }
    return { ok: false, error: res.data?.error || 'Không thể cập nhật hồ sơ.' };
  }

  public async changePassword(payload: {
    currentPassword: string;
    newPassword: string;
  }): Promise<{ ok: boolean; error?: string }> {
    const bearer = await this.ensureAccessToken();
    if (!bearer) {
      return { ok: false, error: 'Phiên đăng nhập đã hết hạn hoặc đang ngoại tuyến.' };
    }
    const res = await this.apiRequest<{
      ok?: boolean;
      accessToken?: string;
      refreshToken?: string;
      error?: string;
    }>('/api/auth/change-password', {
      method: 'POST',
      bearer,
      body: payload,
    });
    if (res.status === 200 && res.data?.ok) {
      if (res.data.accessToken) {
        this.accessToken = res.data.accessToken;
        this.accessExpiresAt = Date.now() + 900 * 1000;
      }
      if (res.data.refreshToken) {
        this.refreshToken = res.data.refreshToken;
        this.persistSession();
      }
      void this.fetchSessions();
      return { ok: true };
    }
    return { ok: false, error: res.data?.error || 'Không thể đổi mật khẩu.' };
  }
}
