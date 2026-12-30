import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

// =============================================================================
// Portable Encrypted Config Storage (travels with GaussBoard-Portable.exe!)
// Stores AI config & custom VieNeu TTS Python path in `gauss-board-config.enc`
// right next to the portable executable (via PORTABLE_EXECUTABLE_DIR), falling
// back cleanly to Electron userData when installed in a read-only folder.
// =============================================================================

export interface PortableAppSettings {
  aiConfig?: {
    provider: 'gemini' | 'openai' | 'codex-cli';
    apiKey: string;
    model: string;
    baseUrl?: string;
    reasoningMode?: 'fast' | 'deep';
  };
  liveConfig?: {
    serverUrl: string;
    teacherSecret: string;
  };
  ttsPythonPath?: string | null;
  locale?: 'vi' | 'en';
  uiTheme?: 'classic' | 'atelier' | 'swiss' | 'obsidian';
  licenseKey?: string | null;
}

const FILE_NAME = 'gauss-board-config.enc';
const KEY_MATERIAL = 'GaussBoard::PortableVault::v0.8::2026::VN';

function deriveKey(): Buffer {
  return crypto.createHash('sha256').update(KEY_MATERIAL).digest();
}

function encryptJson(obj: PortableAppSettings): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(), iv);
  const plain = Buffer.from(JSON.stringify(obj), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  });
}

function decryptJson(raw: string): PortableAppSettings | null {
  try {
    const parsed = JSON.parse(raw) as {
      v?: number;
      iv?: string;
      tag?: string;
      data?: string;
    };
    if (parsed.v !== 1 || !parsed.iv || !parsed.tag || !parsed.data) return null;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      deriveKey(),
      Buffer.from(parsed.iv, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(parsed.data, 'base64')),
      decipher.final(),
    ]);
    return JSON.parse(dec.toString('utf8')) as PortableAppSettings;
  } catch {
    return null;
  }
}

export function getPortableConfigDir(userDataDir: string): string {
  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR?.trim();
  if (portableDir && fs.existsSync(portableDir)) {
    return portableDir;
  }
  return userDataDir;
}

export function getPortableConfigPath(userDataDir: string): string {
  return path.join(getPortableConfigDir(userDataDir), FILE_NAME);
}

export function loadPortableSettings(userDataDir: string): PortableAppSettings {
  const candidates = Array.from(
    new Set([
      getPortableConfigPath(userDataDir),
      path.join(userDataDir, FILE_NAME),
    ]),
  );
  // Pick the newest readable config by mtime so a fallback userData save
  // is never shadowed by an older read-only portable file.
  let best: { settings: PortableAppSettings; mtimeMs: number } | null = null;
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const stat = fs.statSync(filePath);
        const raw = fs.readFileSync(filePath, 'utf8');
        const dec = decryptJson(raw);
        if (dec && (!best || stat.mtimeMs >= best.mtimeMs)) {
          best = { settings: dec, mtimeMs: stat.mtimeMs };
        }
      }
    } catch {
      // try next
    }
  }
  return best ? best.settings : {};
}

export function savePortableSettings(
  userDataDir: string,
  patch: Partial<PortableAppSettings>,
): { ok: boolean; filePath: string; error?: string } {
  const current = loadPortableSettings(userDataDir);
  const next: PortableAppSettings = { ...current, ...patch };
  const encrypted = encryptJson(next);

  const primaryPath = getPortableConfigPath(userDataDir);
  try {
    fs.mkdirSync(path.dirname(primaryPath), { recursive: true });
    fs.writeFileSync(primaryPath, encrypted, 'utf8');
    // Also mirror to userData if portable dir differs so both locations stay synced
    const fallbackPath = path.join(userDataDir, FILE_NAME);
    if (fallbackPath !== primaryPath) {
      try {
        fs.mkdirSync(userDataDir, { recursive: true });
        fs.writeFileSync(fallbackPath, encrypted, 'utf8');
      } catch {
        // ignore mirror failure
      }
    }
    return { ok: true, filePath: primaryPath };
  } catch (err) {
    // Fallback to userData when portable folder is read-only
    const fallbackPath = path.join(userDataDir, FILE_NAME);
    try {
      fs.mkdirSync(userDataDir, { recursive: true });
      fs.writeFileSync(fallbackPath, encrypted, 'utf8');
      return { ok: true, filePath: fallbackPath };
    } catch (err2) {
      return {
        ok: false,
        filePath: primaryPath,
        error: err2 instanceof Error ? err2.message : String(err),
      };
    }
  }
}
