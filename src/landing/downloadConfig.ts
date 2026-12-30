/**
 * Central Download, Multi-OS Detection & Live Release Manifest for Gauss Board
 * Fetches live URLs + SHA-256 checksums from https://gaussboard-api.baobaoedu.com/api/downloads/manifest
 * so new Windows (.exe), macOS (.dmg) or Linux (.AppImage) GitHub Releases go live instantly
 * without rebuilding the frontend.
 */

export type ClientPlatformId =
  | 'windows'
  | 'macos-arm64'
  | 'macos-x64'
  | 'linux'
  | 'ipad-ios'
  | 'android'
  | 'other';

export interface PlatformReleaseItem {
  platformKey: string;
  version: string;
  osFamily: string;
  arch: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  minOs: string;
  url: string;
  notesVi: string;
  notesEn: string;
  downloads?: number;
}

export interface DownloadsManifest {
  version: string;
  platforms: Record<string, PlatformReleaseItem>;
}

export const GAUSS_BOARD_DOWNLOADS = {
  version: '0.9.0',
  domain: 'https://gaussboard.baobaoedu.com',
  apiBase: 'https://gaussboard-api.baobaoedu.com',
  webAppUrl: '/app?start=1',
  windows: {
    platformKey: 'win-x64-portable',
    labelVi: 'Windows 10 / 11 (64-bit Portable)',
    labelEn: 'Windows 10 / 11 (64-bit Portable)',
    fileName: 'GaussBoard-Portable-v0.9.0.exe',
    sizeBytes: 109_173_217,
    sha256: '8c1cc35c2c5e4dfcaca7536ab79da3d3e15966319fc972b7560446c9af073e4d',
    sizeText: '~104 MB · Chạy ngay không cần cài đặt',
    sizeTextEn: '~104 MB · Portable, zero installation',
    url: '',
  },
  macAppleSilicon: {
    platformKey: 'mac-arm64-dmg',
    labelVi: 'macOS — Apple Silicon (M1 / M2 / M3 / M4)',
    labelEn: 'macOS — Apple Silicon (M1 / M2 / M3 / M4)',
    fileName: 'GaussBoard-v0.9.0-arm64.dmg',
    sizeBytes: 0,
    sha256: '',
    sizeText: 'macOS 12+ · Apple Silicon (.dmg)',
    sizeTextEn: 'macOS 12+ · Apple Silicon (.dmg)',
    url: '',
  },
  macIntel: {
    platformKey: 'mac-x64-dmg',
    labelVi: 'macOS — Intel (x64)',
    labelEn: 'macOS — Intel (x64)',
    fileName: 'GaussBoard-v0.9.0-x64.dmg',
    sizeBytes: 0,
    sha256: '',
    sizeText: 'macOS 12+ · Intel x64 (.dmg)',
    sizeTextEn: 'macOS 12+ · Intel x64 (.dmg)',
    url: '',
  },
  linux: {
    platformKey: 'linux-x64-appimage',
    labelVi: 'Linux — x86_64 AppImage',
    labelEn: 'Linux — x86_64 AppImage',
    fileName: 'GaussBoard-v0.9.0-x86_64.AppImage',
    sizeBytes: 0,
    sha256: '',
    sizeText: 'Ubuntu 20.04+ / Fedora / Debian',
    sizeTextEn: 'Ubuntu 20.04+ / Fedora / Debian',
    url: '',
  },
} as const;

export function detectClientPlatform(): ClientPlatformId {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent || '';
  const platform = (navigator.platform || '').toLowerCase();
  const maxTouch = typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;

  // Detect iPadOS desktop-mode Safari (reports MacIntel with multi-touch)
  if (/iPhone|iPad|iPod/i.test(ua) || (platform.includes('mac') && maxTouch > 1)) {
    return 'ipad-ios';
  }
  if (/Android/i.test(ua)) {
    return 'android';
  }
  if (/Win/i.test(platform) || /Windows/i.test(ua)) {
    return 'windows';
  }
  if (/Mac/i.test(platform) || /Macintosh|Mac OS X/i.test(ua)) {
    // Modern Macs since 2020 are predominantly Apple Silicon; Intel stays clearly visible right beside it
    return 'macos-arm64';
  }
  if (/Linux|X11/i.test(platform) || /Linux/i.test(ua)) {
    return 'linux';
  }
  return 'other';
}

export function formatBytesCompact(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return `~${mb.toFixed(1)} MB`;
}

export async function fetchLiveDownloadsManifest(): Promise<DownloadsManifest | null> {
  try {
    const res = await fetch(`${GAUSS_BOARD_DOWNLOADS.apiBase}/api/downloads/manifest`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      ok?: boolean;
      version?: string;
      platforms?: Record<string, PlatformReleaseItem>;
    };
    if (!json.ok || !json.platforms) return null;
    return {
      version: json.version || GAUSS_BOARD_DOWNLOADS.version,
      platforms: json.platforms,
    };
  } catch {
    return null;
  }
}

export function trackPlatformDownload(platformKey: string): void {
  try {
    void fetch(`${GAUSS_BOARD_DOWNLOADS.apiBase}/api/downloads/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platformKey }),
      keepalive: true,
    });
  } catch {
    // ignore analytics errors
  }
}
