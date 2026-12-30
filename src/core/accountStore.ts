import { useSyncExternalStore } from 'react';
import type {
  GaussAccountSessionInfo,
  GaussAccountSnapshot,
  GaussAccountUser,
  GaussAuthActionResult,
} from './types';

// =============================================================================
// Gauss Board Unified Account Store (Shared across Landing /, Web /app & Desktop)
// - Web: In-memory 15m JWT + HttpOnly Secure SameSite=Strict __Host- cookie on
//   https://gaussboard-api.baobaoedu.com (ZERO tokens in localStorage!)
// - Desktop Electron: Delegates 100% to Main Process IPC (safeStorage keychain)
// =============================================================================

export const GAUSS_API_BASE = 'https://gaussboard-api.baobaoedu.com';

let snapshot: GaussAccountSnapshot = {
  initialized: false,
  loading: false,
  user: null,
  sessions: [],
  offline: false,
  secureStorageAvailable: true,
};

let webAccessToken: string | null = null;
let webAccessExpiresAt = 0;
let webRefreshPromise: Promise<GaussAuthActionResult> | null = null;
let initializedOnce = false;

const listeners = new Set<() => void>();
const authChannel =
  typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel('gauss-board-auth-events')
    : null;

function isElectronAuthAvailable(): boolean {
  return Boolean(
    typeof window !== 'undefined' &&
      window.gaussBoard?.authLogin &&
      !(window as unknown as { __gaussBoardWebBridge?: boolean }).__gaussBoardWebBridge,
  );
}

function emit(patch: Partial<GaussAccountSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  for (const fn of listeners) fn();
}

export function subscribeAccount(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getAccountSnapshot(): GaussAccountSnapshot {
  return snapshot;
}

export function useAccount(): GaussAccountSnapshot {
  return useSyncExternalStore(
    subscribeAccount,
    getAccountSnapshot,
    getAccountSnapshot,
  );
}

function detectWebDeviceMeta(): { deviceName: string; platform: string } {
  if (typeof navigator === 'undefined') {
    return { deviceName: 'Web Browser', platform: 'web' };
  }
  const ua = navigator.userAgent;
  const isMobile = /Android|iPhone|iPad|iPod/i.test(ua);
  const os = /iPhone|iPad|iPod/i.test(ua)
    ? 'iOS / iPadOS'
    : /Android/i.test(ua)
      ? 'Android'
      : /Mac OS X/i.test(ua)
        ? 'macOS'
        : /Windows/i.test(ua)
          ? 'Windows'
          : 'Linux';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua)
      ? 'Chrome'
      : /Safari\//i.test(ua)
        ? 'Safari'
        : /Firefox\//i.test(ua)
          ? 'Firefox'
          : 'Browser';
  return {
    deviceName: `${browser} on ${os}`,
    platform: isMobile ? 'mobile' : 'web',
  };
}

async function webApiFetch<T = Record<string, unknown>>(
  endpoint: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH';
    body?: Record<string, unknown>;
    bearer?: string | null;
    csrf?: boolean;
  } = {},
): Promise<{ status: number; data: T | null }> {
  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (options.csrf) {
      headers['X-Gauss-CSRF'] = '1';
    }
    if (options.body) {
      headers['Content-Type'] = 'application/json';
    }
    if (options.bearer) {
      headers.Authorization = `Bearer ${options.bearer}`;
    }
    const res = await fetch(`${GAUSS_API_BASE}${endpoint}`, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const text = await res.text();
    let data: T | null = null;
    try {
      data = text ? (JSON.parse(text) as T) : null;
    } catch {
      data = null;
    }
    return { status: res.status, data };
  } catch {
    return { status: 0, data: null };
  }
}

async function webFetchSessions(): Promise<void> {
  if (!webAccessToken) return;
  const res = await webApiFetch<{
    ok?: boolean;
    user?: GaussAccountUser;
    sessions?: GaussAccountSessionInfo[];
  }>('/api/auth/me', {
    method: 'GET',
    bearer: webAccessToken,
  });
  if (res.status === 200 && res.data?.ok) {
    emit({
      user: res.data.user ?? snapshot.user,
      sessions: Array.isArray(res.data.sessions) ? res.data.sessions : snapshot.sessions,
      offline: false,
    });
  }
}

async function webEnsureAccessToken(): Promise<string | null> {
  if (webAccessToken && Date.now() < webAccessExpiresAt - 30_000) {
    return webAccessToken;
  }
  const r = await refreshAccount();
  return r.ok ? webAccessToken : null;
}

if (authChannel) {
  authChannel.onmessage = (ev: MessageEvent) => {
    const kind = ev.data?.kind;
    if (kind === 'logout') {
      webAccessToken = null;
      webAccessExpiresAt = 0;
      emit({ user: null, sessions: [], loading: false });
    } else if (kind === 'login' || kind === 'profile') {
      void refreshAccount();
    }
  };
}

export async function initAccountStore(): Promise<() => void> {
  if (isElectronAuthAvailable()) {
    const api = window.gaussBoard!;
    const unsub = api.onAuthChange ? api.onAuthChange((s) => emit(s)) : () => {};
    try {
      const s = await api.authGetState!();
      if (s) emit(s);
    } catch {
      emit({ initialized: true });
    }
    return unsub;
  }

  if (!initializedOnce) {
    initializedOnce = true;
    // Only attempt silent cookie refresh on HTTPS production origin (or localhost dev)
    if (
      typeof window !== 'undefined' &&
      (window.location.origin === 'https://gaussboard.baobaoedu.com' ||
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1')
    ) {
      await refreshAccount(true);
    } else {
      emit({ initialized: true });
    }
  }
  return () => {};
}

export async function refreshAccount(silent = false): Promise<GaussAuthActionResult> {
  if (isElectronAuthAvailable()) {
    return window.gaussBoard!.authRefresh!();
  }
  if (webRefreshPromise) return webRefreshPromise;

  webRefreshPromise = (async () => {
    if (!silent) emit({ loading: true });
    try {
      const res = await webApiFetch<{
        ok?: boolean;
        accessToken?: string;
        expiresIn?: number;
        user?: GaussAccountUser;
        error?: string;
        code?: string;
      }>('/api/auth/refresh', {
        method: 'POST',
        csrf: true,
      });

      if (res.status === 0) {
        emit({ initialized: true, loading: false, offline: true });
        return { ok: false, error: 'Không thể kết nối máy chủ.' };
      }

      if (res.status === 200 && res.data?.ok && res.data.accessToken && res.data.user) {
        webAccessToken = res.data.accessToken;
        webAccessExpiresAt = Date.now() + (res.data.expiresIn ?? 900) * 1000;
        emit({
          initialized: true,
          loading: false,
          user: res.data.user,
          offline: false,
        });
        void webFetchSessions();
        return { ok: true, user: res.data.user };
      }

      webAccessToken = null;
      webAccessExpiresAt = 0;
      emit({ initialized: true, loading: false, user: null, sessions: [], offline: false });
      return {
        ok: false,
        error: res.data?.error,
        code: res.data?.code,
      };
    } finally {
      webRefreshPromise = null;
    }
  })();

  return webRefreshPromise;
}

export async function registerAccount(payload: {
  email: string;
  password: string;
  fullName: string;
  role: 'teacher' | 'student';
  school?: string;
  locale?: 'vi' | 'en';
  uiTheme?: 'classic' | 'atelier' | 'swiss' | 'obsidian';
}): Promise<GaussAuthActionResult> {
  if (isElectronAuthAvailable()) {
    return window.gaussBoard!.authRegister!(payload);
  }
  emit({ loading: true });
  try {
    const meta = detectWebDeviceMeta();
    const res = await webApiFetch<{
      ok?: boolean;
      accessToken?: string;
      expiresIn?: number;
      user?: GaussAccountUser;
      error?: string;
      code?: string;
    }>('/api/auth/register', {
      method: 'POST',
      csrf: true,
      body: { ...payload, ...meta },
    });

    if (res.status === 0) {
      return { ok: false, error: 'Không thể kết nối máy chủ. Kiểm tra kết nối mạng.' };
    }
    if (res.data?.ok && res.data.accessToken && res.data.user) {
      webAccessToken = res.data.accessToken;
      webAccessExpiresAt = Date.now() + (res.data.expiresIn ?? 900) * 1000;
      emit({ initialized: true, user: res.data.user, offline: false });
      authChannel?.postMessage({ kind: 'login' });
      void webFetchSessions();
      return { ok: true, user: res.data.user };
    }
    return {
      ok: false,
      error: res.data?.error || 'Đăng ký thất bại.',
      code: res.data?.code,
    };
  } finally {
    emit({ loading: false });
  }
}

export async function loginAccount(payload: {
  email: string;
  password: string;
}): Promise<GaussAuthActionResult> {
  if (isElectronAuthAvailable()) {
    return window.gaussBoard!.authLogin!(payload);
  }
  emit({ loading: true });
  try {
    const meta = detectWebDeviceMeta();
    const res = await webApiFetch<{
      ok?: boolean;
      accessToken?: string;
      expiresIn?: number;
      user?: GaussAccountUser;
      error?: string;
      code?: string;
    }>('/api/auth/login', {
      method: 'POST',
      csrf: true,
      body: { ...payload, ...meta },
    });

    if (res.status === 0) {
      return { ok: false, error: 'Không thể kết nối máy chủ. Kiểm tra kết nối mạng.' };
    }
    if (res.data?.ok && res.data.accessToken && res.data.user) {
      webAccessToken = res.data.accessToken;
      webAccessExpiresAt = Date.now() + (res.data.expiresIn ?? 900) * 1000;
      emit({ initialized: true, user: res.data.user, offline: false });
      authChannel?.postMessage({ kind: 'login' });
      void webFetchSessions();
      return { ok: true, user: res.data.user };
    }
    return {
      ok: false,
      error: res.data?.error || 'Email hoặc mật khẩu không chính xác.',
      code: res.data?.code,
    };
  } finally {
    emit({ loading: false });
  }
}

export async function logoutAccount(): Promise<{ ok: boolean }> {
  if (isElectronAuthAvailable()) {
    return window.gaussBoard!.authLogout!();
  }
  webAccessToken = null;
  webAccessExpiresAt = 0;
  emit({ user: null, sessions: [], loading: false });
  authChannel?.postMessage({ kind: 'logout' });
  await webApiFetch('/api/auth/logout', { method: 'POST', csrf: true });
  return { ok: true };
}

export async function logoutAllDevices(): Promise<{ ok: boolean }> {
  if (isElectronAuthAvailable()) {
    return window.gaussBoard!.authLogoutAll!();
  }
  const bearer = await webEnsureAccessToken();
  if (bearer) {
    await webApiFetch('/api/auth/logout-all', {
      method: 'POST',
      csrf: true,
      bearer,
    });
  }
  webAccessToken = null;
  webAccessExpiresAt = 0;
  emit({ user: null, sessions: [], loading: false });
  authChannel?.postMessage({ kind: 'logout' });
  return { ok: true };
}

export async function updateAccountProfile(patch: {
  fullName?: string;
  school?: string;
  role?: 'teacher' | 'student';
  locale?: 'vi' | 'en';
  uiTheme?: 'classic' | 'atelier' | 'swiss' | 'obsidian';
}): Promise<GaussAuthActionResult> {
  if (isElectronAuthAvailable()) {
    return window.gaussBoard!.authUpdateProfile!(patch);
  }
  const bearer = await webEnsureAccessToken();
  if (!bearer) {
    return { ok: false, error: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' };
  }
  const res = await webApiFetch<{
    ok?: boolean;
    user?: GaussAccountUser;
    error?: string;
  }>('/api/auth/me', {
    method: 'PATCH',
    csrf: true,
    bearer,
    body: patch,
  });
  if (res.status === 200 && res.data?.ok && res.data.user) {
    emit({ user: res.data.user });
    authChannel?.postMessage({ kind: 'profile' });
    return { ok: true, user: res.data.user };
  }
  return { ok: false, error: res.data?.error || 'Không thể cập nhật hồ sơ.' };
}

export async function changeAccountPassword(payload: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (isElectronAuthAvailable()) {
    return window.gaussBoard!.authChangePassword!(payload);
  }
  const bearer = await webEnsureAccessToken();
  if (!bearer) {
    return { ok: false, error: 'Phiên đăng nhập đã hết hạn.' };
  }
  const res = await webApiFetch<{
    ok?: boolean;
    accessToken?: string;
    error?: string;
  }>('/api/auth/change-password', {
    method: 'POST',
    csrf: true,
    bearer,
    body: payload,
  });
  if (res.status === 200 && res.data?.ok) {
    if (res.data.accessToken) {
      webAccessToken = res.data.accessToken;
      webAccessExpiresAt = Date.now() + 900 * 1000;
    }
    void webFetchSessions();
    return { ok: true };
  }
  return { ok: false, error: res.data?.error || 'Không thể đổi mật khẩu.' };
}
