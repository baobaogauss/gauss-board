import { useSyncExternalStore } from 'react';
import type { LicenseStatusInfo } from './types';

// =============================================================================
// Gauss Board License Store (Renderer reactive mirror of Electron Main)
// =============================================================================

let snapshot: LicenseStatusInfo = {
  // In pure browser dev without Electron preload, default to Pro so web preview works smoothly;
  // in Electron desktop, hydrated immediately from authoritative Main Ed25519 verification.
  isPro: typeof window !== 'undefined' && !window.gaussBoard,
  tier: typeof window !== 'undefined' && !window.gaussBoard ? 'pro' : 'free',
  machineId: 'GB-0000-0000-0000',
  customerName: null,
  expiresAt: null,
  daysLeft: null,
};

const listeners = new Set<() => void>();

function emit(next: LicenseStatusInfo): void {
  snapshot = next;
  for (const fn of listeners) fn();
}

export function subscribeLicense(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getLicenseSnapshot(): LicenseStatusInfo {
  return snapshot;
}

export function useLicense(): LicenseStatusInfo {
  return useSyncExternalStore(
    subscribeLicense,
    getLicenseSnapshot,
    getLicenseSnapshot,
  );
}

export async function initLicenseStore(): Promise<() => void> {
  const api = typeof window !== 'undefined' ? window.gaussBoard : undefined;
  if (!api?.licenseGetStatus) return () => {};
  const unsub = api.onLicenseChange ? api.onLicenseChange((s) => emit(s)) : () => {};
  try {
    const status = await api.licenseGetStatus();
    if (status) emit(status);
  } catch {
    // keep default free state
  }
  return unsub;
}

export async function activateLicenseKey(key: string): Promise<LicenseStatusInfo> {
  const api = typeof window !== 'undefined' ? window.gaussBoard : undefined;
  if (!api?.licenseActivate) {
    return snapshot;
  }
  const res = await api.licenseActivate(key);
  if (res.isPro) emit(res);
  return res;
}

export async function deactivateLicenseKey(): Promise<LicenseStatusInfo> {
  const api = typeof window !== 'undefined' ? window.gaussBoard : undefined;
  if (!api?.licenseDeactivate) {
    return snapshot;
  }
  const res = await api.licenseDeactivate();
  emit(res);
  return res;
}
