// =============================================================================
// Gauss Board — Bilingual i18n (VI / EN) & 1-Click UI Theme Engine
// Zero-dependency, compatible with both Vite Renderer and Electron Main.
// =============================================================================

import { useSyncExternalStore } from 'react';

export type Locale = 'vi' | 'en';
export type UiTheme = 'classic' | 'atelier' | 'swiss' | 'obsidian';

export interface LocaleSnapshot {
  readonly locale: Locale;
  readonly revision: number;
}

export interface UiThemeSnapshot {
  readonly theme: UiTheme;
  readonly revision: number;
}

export const VALID_LOCALES: readonly Locale[] = ['vi', 'en'] as const;
export const VALID_UI_THEMES: readonly UiTheme[] = [
  'classic',
  'atelier',
  'swiss',
  'obsidian',
] as const;

export function isLocale(v: unknown): v is Locale {
  return v === 'vi' || v === 'en';
}

export function isUiTheme(v: unknown): v is UiTheme {
  return v === 'classic' || v === 'atelier' || v === 'swiss' || v === 'obsidian';
}

const LOCALE_STORAGE_KEY = 'gauss-board-locale';
const THEME_STORAGE_KEY = 'gauss-board-ui-theme';

function readStoredLocale(): Locale {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      if (isLocale(raw)) return raw;
    }
  } catch {
    // ignore storage access issues
  }
  return 'vi';
}

function readStoredTheme(): UiTheme {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (isUiTheme(raw)) return raw;
    }
  } catch {
    // ignore storage access issues
  }
  return 'classic';
}

let localeSnapshot: LocaleSnapshot = {
  locale: readStoredLocale(),
  revision: 0,
};

let themeSnapshot: UiThemeSnapshot = {
  theme: readStoredTheme(),
  revision: 0,
};

const localeListeners = new Set<() => void>();
const themeListeners = new Set<() => void>();

function applyDomLocale(locale: Locale): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = locale;
  }
}

function applyDomTheme(theme: UiTheme): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.dataset.uiTheme = theme;
  }
}

// Apply initial DOM attributes immediately on module load
applyDomLocale(localeSnapshot.locale);
applyDomTheme(themeSnapshot.theme);

export function getLocale(): Locale {
  return localeSnapshot.locale;
}

export function getLocaleSnapshot(): LocaleSnapshot {
  return localeSnapshot;
}

export function getUiTheme(): UiTheme {
  return themeSnapshot.theme;
}

export function getUiThemeSnapshot(): UiThemeSnapshot {
  return themeSnapshot;
}

export function commitLocaleSnapshot(next: LocaleSnapshot): void {
  if (!isLocale(next.locale)) return;
  if (next.revision < localeSnapshot.revision) return;
  if (
    next.locale === localeSnapshot.locale &&
    next.revision === localeSnapshot.revision
  ) {
    return;
  }
  localeSnapshot = Object.freeze({
    locale: next.locale,
    revision: next.revision,
  });
  applyDomLocale(next.locale);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next.locale);
    }
  } catch {
    // ignore
  }
  for (const listener of localeListeners) {
    listener();
  }
}

export function commitThemeSnapshot(next: UiThemeSnapshot): void {
  if (!isUiTheme(next.theme)) return;
  if (next.revision < themeSnapshot.revision) return;
  if (
    next.theme === themeSnapshot.theme &&
    next.revision === themeSnapshot.revision
  ) {
    return;
  }
  themeSnapshot = Object.freeze({
    theme: next.theme,
    revision: next.revision,
  });
  applyDomTheme(next.theme);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(THEME_STORAGE_KEY, next.theme);
    }
  } catch {
    // ignore
  }
  for (const listener of themeListeners) {
    listener();
  }
}

export function setLocale(locale: Locale): void {
  if (!isLocale(locale)) return;
  const api = typeof window !== 'undefined' ? window.gaussBoard : undefined;
  if (api?.setLocale && api.getRole() === 'teacher') {
    // Optimistically apply locally while Main commits & broadcasts authoritative revision
    commitLocaleSnapshot({
      locale,
      revision: localeSnapshot.revision,
    });
    void api
      .setLocale(locale)
      .then((snap) => {
        if (snap) commitLocaleSnapshot(snap);
      })
      .catch(() => {
        // retain session choice
      });
    return;
  }
  commitLocaleSnapshot({
    locale,
    revision: localeSnapshot.revision + 1,
  });
}

export function setUiTheme(theme: UiTheme): void {
  if (!isUiTheme(theme)) return;
  const api = typeof window !== 'undefined' ? window.gaussBoard : undefined;
  if (api?.setUiTheme && api.getRole() === 'teacher') {
    commitThemeSnapshot({
      theme,
      revision: themeSnapshot.revision,
    });
    void api
      .setUiTheme(theme)
      .then((snap) => {
        if (snap) commitThemeSnapshot(snap);
      })
      .catch(() => {
        // retain session choice
      });
    return;
  }
  commitThemeSnapshot({
    theme,
    revision: themeSnapshot.revision + 1,
  });
}

export function subscribeLocale(listener: () => void): () => void {
  localeListeners.add(listener);
  return () => {
    localeListeners.delete(listener);
  };
}

export function subscribeUiTheme(listener: () => void): () => void {
  themeListeners.add(listener);
  return () => {
    themeListeners.delete(listener);
  };
}

export function useLocale(): Locale {
  return useSyncExternalStore(
    subscribeLocale,
    () => localeSnapshot.locale,
    () => localeSnapshot.locale,
  );
}

export function useUiTheme(): UiTheme {
  return useSyncExternalStore(
    subscribeUiTheme,
    () => themeSnapshot.theme,
    () => themeSnapshot.theme,
  );
}

/**
 * Bilingual helper. Call inside a component that calls `useLocale()`,
 * or pass `locale` explicitly in non-React / imperative renderers.
 */
export function tr(vi: string, en: string, locale: Locale = localeSnapshot.locale): string {
  return locale === 'en' ? en : vi;
}

/**
 * Tool display name resolved dynamically by plugin ID so module-scope
 * plugin registrations stay stable while labels switch instantly.
 */
export function getToolDisplayName(
  toolId: string,
  fallback?: string,
  locale: Locale = localeSnapshot.locale,
): string {
  const map: Record<string, [string, string]> = {
    select: ['Chọn & sửa', 'Select'],
    hand: ['Di chuyển bảng', 'Hand / Pan'],
    ink: ['Bút viết', 'Pen'],
    highlighter: ['Bút nhớ', 'Highlighter'],
    eraser: ['Tẩy', 'Eraser'],
    geometry: ['Hình học 2D', '2D Geometry'],
    solid3d: ['Hình học 3D', '3D Solid'],
  };
  const pair = map[toolId];
  if (pair) return locale === 'en' ? pair[1] : pair[0];
  return fallback ?? toolId;
}

export interface UiThemeMeta {
  id: UiTheme;
  nameVi: string;
  nameEn: string;
  descVi: string;
  descEn: string;
  swatches: [string, string, string];
}

export const UI_THEME_LIST: readonly UiThemeMeta[] = [
  {
    id: 'classic',
    nameVi: 'Mặc định (Classic)',
    nameEn: 'Classic Slate',
    descVi: 'Thanh công cụ trên cùng, kính tối xanh dương',
    descEn: 'Top floating bar, dark slate glass',
    swatches: ['#0f172a', '#1e293b', '#60a5fa'],
  },
  {
    id: 'atelier',
    nameVi: '01 · Xưởng Phấn (Atelier)',
    nameEn: '01 · Chalk & Slate Atelier',
    descVi: 'Thanh công cụ cạnh trái, giấy kem ấm & đất nung',
    descEn: 'Left studio rail, warm parchment & terracotta',
    swatches: ['#f5f1e8', '#153629', '#c25128'],
  },
  {
    id: 'swiss',
    nameVi: '02 · Kỹ Thuật (Swiss)',
    nameEn: '02 · Swiss Drafting',
    descVi: 'Thanh CAD đáy màn hình, viền sắc & xanh Cobalt',
    descEn: 'Bottom CAD console, crisp lines & cobalt',
    swatches: ['#ffffff', '#111418', '#0052ff'],
  },
  {
    id: 'obsidian',
    nameVi: '03 · Phòng Thu (Obsidian)',
    nameEn: '03 · Obsidian Optics',
    descVi: '3 đảo nổi trên cùng, đen OLED & ngọc lục bảo',
    descEn: '3 floating islands, OLED black & emerald',
    swatches: ['#0b0e14', '#10b981', '#38bdf8'],
  },
] as const;

/**
 * Race-free desktop bootstrap: subscribe to Main broadcasts FIRST,
 * then fetch authoritative snapshots so no toggle is ever lost.
 */
export async function initDesktopPreferences(): Promise<() => void> {
  const api = typeof window !== 'undefined' ? window.gaussBoard : undefined;
  if (!api) {
    applyDomLocale(localeSnapshot.locale);
    applyDomTheme(themeSnapshot.theme);
    return () => {};
  }

  const unsubs: Array<() => void> = [];
  if (api.onLocaleChange) {
    unsubs.push(api.onLocaleChange((snap) => commitLocaleSnapshot(snap)));
  }
  if (api.onUiThemeChange) {
    unsubs.push(api.onUiThemeChange((snap) => commitThemeSnapshot(snap)));
  }

  const tasks: Promise<unknown>[] = [];
  if (api.getLocale) {
    tasks.push(
      api.getLocale().then((snap) => {
        if (snap) commitLocaleSnapshot(snap);
      }).catch(() => {}),
    );
  }
  if (api.getUiTheme) {
    tasks.push(
      api.getUiTheme().then((snap) => {
        if (snap) commitThemeSnapshot(snap);
      }).catch(() => {}),
    );
  }
  await Promise.all(tasks);

  return () => {
    for (const u of unsubs) u();
  };
}
