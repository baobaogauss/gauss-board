import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { execSync } from 'node:child_process';

// =============================================================================
// Gauss Board Pro — Offline Ed25519 Hardware-Locked License Verification
// Public key ONLY (read-only verification). Private key NEVER enters this repo.
// =============================================================================

const ED25519_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAXNHDYNFOCSL4M7w7IeJvch05hLaH8j7n4la2ycqYEpQ=
-----END PUBLIC KEY-----`;

export interface LicenseStatusInfo {
  isPro: boolean;
  tier: 'free' | 'pro';
  machineId: string;
  customerName: string | null;
  expiresAt: number | null; // epoch ms, null = lifetime
  daysLeft: number | null;
  error?: string;
}

interface LicensePayload {
  v: number;
  mid: string;
  tier: 'pro';
  cust?: string;
  iat: number;
  exp: number | null; // epoch seconds, null = lifetime
}

let cachedMachineId: string | null = null;

function readWindowsMachineGuid(): string {
  if (process.platform !== 'win32') return '';
  try {
    const out = execSync(
      'reg query "HKLM\\SOFTWARE\\Microsoft\\Cryptography" /v MachineGuid',
      { encoding: 'utf8', windowsHide: true, timeout: 2500 },
    );
    const match = /MachineGuid\s+REG_SZ\s+([A-Za-z0-9-]+)/i.exec(out);
    if (match?.[1]) return match[1].trim().toLowerCase();
  } catch {
    // fallback below
  }
  return '';
}

function readMacHardwareUuid(): string {
  if (process.platform !== 'darwin') return '';
  try {
    const out = execSync('ioreg -rd1 -c IOPlatformExpertDevice', {
      encoding: 'utf8',
      timeout: 2500,
    });
    const match = /"IOPlatformUUID"\s*=\s*"([A-Za-z0-9-]+)"/i.exec(out);
    if (match?.[1]) return match[1].trim().toLowerCase();
  } catch {
    // fallback below
  }
  return '';
}

function readLinuxMachineIdDerived(): string {
  if (process.platform !== 'linux') return '';
  for (const p of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
    try {
      if (fs.existsSync(p)) {
        const raw = fs.readFileSync(p, 'utf8').trim();
        if (raw) {
          // Derive app-specific HMAC so raw /etc/machine-id is never exposed directly
          return crypto
            .createHmac('sha256', 'GaussBoard::LinuxAppId::v1')
            .update(raw)
            .digest('hex');
        }
      }
    } catch {
      // try next path
    }
  }
  return '';
}

export function getMachineId(): string {
  if (cachedMachineId) return cachedMachineId;
  // IMPORTANT: Windows v1 fingerprint formula is FROZEN verbatim so existing Lifetime Pro keys remain 100% valid!
  const guid =
    process.platform === 'win32'
      ? readWindowsMachineGuid()
      : process.platform === 'darwin'
        ? readMacHardwareUuid()
        : readLinuxMachineIdDerived();
  const cpus = os.cpus();
  const cpuModel = cpus[0]?.model?.trim() || 'cpu';
  const cpuCount = cpus.length || 1;
  const arch = os.arch();
  const platform = os.platform();
  const fallbackHost = guid ? '' : os.hostname();

  const rawFingerprint = `GaussBoard::MID::v1|${platform}|${arch}|${guid}|${cpuModel}|${cpuCount}|${fallbackHost}`;
  const hash = crypto
    .createHash('sha256')
    .update(rawFingerprint)
    .digest('hex')
    .toUpperCase();

  // Format as clean human-friendly GB-XXXX-XXXX-XXXX (12 hex chars = 48 bits of entropy)
  cachedMachineId = `GB-${hash.slice(0, 4)}-${hash.slice(4, 8)}-${hash.slice(8, 12)}`;
  return cachedMachineId;
}

export function verifyLicenseKey(
  rawKey: string | null | undefined,
  locale: 'vi' | 'en' = 'vi',
): LicenseStatusInfo {
  const machineId = getMachineId();
  const baseFree: LicenseStatusInfo = {
    isPro: false,
    tier: 'free',
    machineId,
    customerName: null,
    expiresAt: null,
    daysLeft: null,
  };

  const trimmed = String(rawKey ?? '').trim();
  if (!trimmed) {
    return baseFree;
  }

  const prefix = 'GAUSS-PRO-';
  if (!trimmed.startsWith(prefix)) {
    return {
      ...baseFree,
      error:
        locale === 'en'
          ? 'Invalid license key format (must start with GAUSS-PRO-).'
          : 'Định dạng mã kích hoạt không hợp lệ (phải bắt đầu bằng GAUSS-PRO-).',
    };
  }

  const body = trimmed.slice(prefix.length);
  const dotIdx = body.indexOf('.');
  if (dotIdx <= 0 || dotIdx === body.length - 1) {
    return {
      ...baseFree,
      error:
        locale === 'en'
          ? 'Malformed license key.'
          : 'Mã kích hoạt bị thiếu dữ liệu hoặc sai định dạng.',
    };
  }

  const payloadB64 = body.slice(0, dotIdx);
  const sigB64 = body.slice(dotIdx + 1);

  try {
    const sigBuf = Buffer.from(sigB64, 'base64url');
    const valid = crypto.verify(
      null,
      Buffer.from(payloadB64, 'utf8'),
      ED25519_PUBLIC_KEY_PEM,
      sigBuf,
    );
    if (!valid) {
      return {
        ...baseFree,
        error:
          locale === 'en'
            ? 'Invalid cryptographic signature — license key is not authentic.'
            : 'Chữ ký mật mã không hợp lệ — mã kích hoạt không đúng.',
      };
    }

    const payload = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8'),
    ) as LicensePayload;

    if (payload.v !== 1 || payload.tier !== 'pro') {
      return {
        ...baseFree,
        error:
          locale === 'en'
            ? 'Unsupported license key version.'
            : 'Phiên bản mã kích hoạt không được hỗ trợ.',
      };
    }

    if (String(payload.mid || '').toUpperCase() !== machineId) {
      return {
        ...baseFree,
        error:
          locale === 'en'
            ? `This key is locked to another PC (${payload.mid}). Your Machine ID is ${machineId}.`
            : `Mã kích hoạt này thuộc máy tính khác (${payload.mid}). Mã máy của bạn là ${machineId}.`,
      };
    }

    if (payload.exp !== null && typeof payload.exp === 'number') {
      const expiresAtMs = payload.exp * 1000;
      const remainingMs = expiresAtMs - Date.now();
      if (remainingMs <= 0) {
        return {
          ...baseFree,
          expiresAt: expiresAtMs,
          daysLeft: 0,
          error:
            locale === 'en'
              ? 'License key has expired. Please renew to continue using Pro features.'
              : 'Mã kích hoạt đã hết hạn. Vui lòng gia hạn để tiếp tục dùng tính năng Pro.',
        };
      }
      return {
        isPro: true,
        tier: 'pro',
        machineId,
        customerName: payload.cust?.trim() || null,
        expiresAt: expiresAtMs,
        daysLeft: Math.max(1, Math.ceil(remainingMs / 86400000)),
      };
    }

    return {
      isPro: true,
      tier: 'pro',
      machineId,
      customerName: payload.cust?.trim() || null,
      expiresAt: null,
      daysLeft: null,
    };
  } catch {
    return {
      ...baseFree,
      error:
        locale === 'en'
          ? 'Could not decode license key.'
          : 'Không thể giải mã mã kích hoạt.',
    };
  }
}
