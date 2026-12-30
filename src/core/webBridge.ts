/**
 * Gauss Board — Native Browser Bridge (Web App Mode)
 * Automatically installs `window.gaussBoard` ONLY when running in a standard web browser
 * (never overrides Electron preload). Powers PDF import/export, .gboard Gzip save/load,
 * session-scoped BroadcastChannel dual-screen TV, MediaRecorder downloads, QR codes,
 * Fullscreen API, and localStorage locale/theme sync.
 */

import QRCode from 'qrcode';
import type {
  FileSaveResult,
  GaussBoardElectronAPI,
  GboardOpenResult,
  LicenseStatusInfo,
  PdfOpenResult,
  SyncMessage,
  TvDisplayState,
  TvMode,
  WindowRole,
} from './types';

const LS_LOCALE_KEY = 'gauss_board_web_locale';
const LS_THEME_KEY = 'gauss_board_web_ui_theme';
const LS_PORTABLE_SETTINGS_KEY = 'gauss_board_web_settings';

type WebLocale = 'vi' | 'en';
type WebUiTheme = 'classic' | 'atelier' | 'swiss' | 'obsidian';

function triggerBrowserDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 1500);
}

function pickLocalFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.display = 'none';
    let settled = false;

    const finish = (file: File | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(file);
    };

    input.addEventListener('change', () => {
      finish(input.files?.[0] ?? null);
    });
    input.addEventListener('cancel', () => finish(null));

    document.body.appendChild(input);
    input.click();
  });
}

async function gzipString(text: string): Promise<Uint8Array> {
  const raw = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'undefined') {
    return raw;
  }
  const cs = new CompressionStream('gzip');
  const writer = cs.writable.getWriter();
  writer.write(raw);
  writer.close();
  const buf = await new Response(cs.readable).arrayBuffer();
  return new Uint8Array(buf);
}

async function gunzipToString(bytes: Uint8Array): Promise<string> {
  // Check gzip magic header 0x1f 0x8b
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (!isGzip || typeof DecompressionStream === 'undefined') {
    return new TextDecoder().decode(bytes);
  }
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  writer.write(new Uint8Array(bytes));
  writer.close();
  return await new Response(ds.readable).text();
}

export function isWebBrowserRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __gaussBoardWebBridge?: boolean }).__gaussBoardWebBridge)
  );
}

export function installWebBridgeIfNeeded(): void {
  if (typeof window === 'undefined' || window.gaussBoard) {
    return;
  }

  (window as unknown as { __gaussBoardWebBridge?: boolean }).__gaussBoardWebBridge = true;

  const params = new URLSearchParams(window.location.search);
  const role: WindowRole = params.get('role') === 'student' ? 'student' : 'teacher';
  const sessionId =
    params.get('session') ||
    (typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10));

  const channelName = `gauss-board-tv-${sessionId}`;
  const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(channelName) : null;

  let tvPopup: Window | null = null;
  let tvState: TvDisplayState = {
    isOpen: role === 'student',
    mode: 'clean',
    frozen: false,
    studentMathEnabled: false,
    monitorCount: 1,
    targetDisplayLabel: 'Browser Projector Tab',
  };

  const syncListeners = new Set<(message: SyncMessage) => void>();
  const tvListeners = new Set<(state: TvDisplayState) => void>();
  const fsListeners = new Set<(isFs: boolean) => void>();
  const localeListeners = new Set<(snap: { locale: WebLocale; revision: number }) => void>();
  const themeListeners = new Set<(snap: { theme: WebUiTheme; revision: number }) => void>();

  let localeRevision = 1;
  let themeRevision = 1;
  let currentLocale: WebLocale =
    (localStorage.getItem(LS_LOCALE_KEY) as WebLocale) === 'en' ? 'en' : 'vi';
  let currentTheme: WebUiTheme = (() => {
    const saved = localStorage.getItem(LS_THEME_KEY);
    if (saved === 'atelier' || saved === 'swiss' || saved === 'obsidian' || saved === 'classic') {
      return saved;
    }
    return 'classic';
  })();

  const notifyTvState = () => {
    const snap = { ...tvState };
    for (const fn of tvListeners) {
      try {
        fn(snap);
      } catch {
        // ignore listener errors
      }
    }
    bc?.postMessage({ __gbMeta: 'tv-state', state: snap });
  };

  if (bc) {
    bc.onmessage = (ev: MessageEvent) => {
      const data = ev.data;
      if (!data || typeof data !== 'object') return;
      if (data.__gbMeta === 'tv-state' && data.state) {
        tvState = { ...data.state };
        for (const fn of tvListeners) {
          try {
            fn({ ...tvState });
          } catch {
            // ignore
          }
        }
        return;
      }
      if (data.__gbMeta === 'locale' && (data.locale === 'vi' || data.locale === 'en')) {
        currentLocale = data.locale;
        localeRevision += 1;
        for (const fn of localeListeners) {
          fn({ locale: currentLocale, revision: localeRevision });
        }
        return;
      }
      if (data.__gbMeta === 'theme' && data.theme) {
        currentTheme = data.theme;
        themeRevision += 1;
        for (const fn of themeListeners) {
          fn({ theme: currentTheme, revision: themeRevision });
        }
        return;
      }
      if (data.__gbMeta === 'sync' && data.message) {
        for (const fn of syncListeners) {
          try {
            fn(data.message as SyncMessage);
          } catch {
            // ignore
          }
        }
      }
    };
  }

  document.addEventListener('fullscreenchange', () => {
    const isFs = Boolean(document.fullscreenElement);
    for (const fn of fsListeners) {
      try {
        fn(isFs);
      } catch {
        // ignore
      }
    }
  });

  // In-memory recording chunks for browser MediaRecorder streaming
  const webRecordingBuffers = new Map<string, Uint8Array[]>();

  const webLicense: LicenseStatusInfo = {
    isPro: true,
    tier: 'pro',
    machineId: 'WEB-EDITION',
    customerName: 'Gauss Board Web',
    expiresAt: null,
    daysLeft: null,
  };

  const api: GaussBoardElectronAPI = {
    getRole: () => role,
    getTvState: async () => ({ ...tvState }),
    openTvWindow: async () => {
      const url = new URL(window.location.href);
      url.searchParams.set('role', 'student');
      url.searchParams.set('session', sessionId);
      const popup = window.open(
        url.toString(),
        `gauss_board_tv_${sessionId}`,
        'width=1280,height=720,menubar=no,toolbar=no,location=no,status=no',
      );
      if (popup) {
        tvPopup = popup;
        tvState = { ...tvState, isOpen: true };
        notifyTvState();
        const pollClose = window.setInterval(() => {
          if (!tvPopup || tvPopup.closed) {
            window.clearInterval(pollClose);
            tvPopup = null;
            tvState = { ...tvState, isOpen: false };
            notifyTvState();
          }
        }, 1200);
      }
      return { ...tvState };
    },
    closeTvWindow: async () => {
      if (tvPopup && !tvPopup.closed) {
        tvPopup.close();
      }
      tvPopup = null;
      tvState = { ...tvState, isOpen: false };
      notifyTvState();
      return { ...tvState };
    },
    setTvMode: async (mode: TvMode) => {
      tvState = { ...tvState, mode };
      notifyTvState();
      return { ...tvState };
    },
    toggleTvMode: async () => {
      tvState = { ...tvState, mode: tvState.mode === 'clean' ? 'interactive' : 'clean' };
      notifyTvState();
      return { ...tvState };
    },
    toggleTvFreeze: async () => {
      tvState = { ...tvState, frozen: !tvState.frozen };
      notifyTvState();
      return { ...tvState };
    },
    setTvStudentMath: async (enabled: boolean) => {
      tvState = { ...tvState, studentMathEnabled: enabled };
      notifyTvState();
      return { ...tvState };
    },
    toggleTvStudentMath: async () => {
      tvState = { ...tvState, studentMathEnabled: !tvState.studentMathEnabled };
      notifyTvState();
      return { ...tvState };
    },
    sendSync: (message: SyncMessage) => {
      bc?.postMessage({ __gbMeta: 'sync', message });
    },
    onSync: (handler) => {
      syncListeners.add(handler);
      return () => syncListeners.delete(handler);
    },
    onTvStateChange: (handler) => {
      tvListeners.add(handler);
      return () => tvListeners.delete(handler);
    },

    // Video Recording (Browser Download)
    saveRecording: async (data, extension) => {
      const mime = extension === 'mp4' ? 'video/mp4' : 'video/webm';
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const fileName = `GaussBoard-${stamp}.${extension}`;
      triggerBrowserDownload(new Blob([new Uint8Array(data)], { type: mime }), fileName);
      return { saved: true, filePath: fileName };
    },
    recordingStreamStart: async (extension) => {
      const id = `web-rec-${Date.now()}`;
      webRecordingBuffers.set(id, []);
      return { sessionId: id, tempPath: `memory://${id}.${extension}` };
    },
    recordingStreamChunk: async (id, chunk) => {
      const arr = webRecordingBuffers.get(id);
      if (arr) arr.push(new Uint8Array(chunk));
      return { bytesWritten: chunk.byteLength };
    },
    recordingStreamFinish: async (id, extension) => {
      const chunks = webRecordingBuffers.get(id) ?? [];
      webRecordingBuffers.delete(id);
      const mime = extension === 'mp4' ? 'video/mp4' : 'video/webm';
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const fileName = `GaussBoard-${stamp}.${extension}`;
      const blobParts = chunks.map((c) => c.slice().buffer);
      triggerBrowserDownload(new Blob(blobParts, { type: mime }), fileName);
      return { saved: true, canceled: false, filePath: fileName, tempPath: '' };
    },
    recordingListRecoverable: async () => [],
    recordingSaveRecovered: async () => ({ saved: false, filePath: null }),
    recordingDiscardRecovered: async () => true,

    // .gboard Lesson Files (Gzip compatible with Desktop)
    saveGboardFile: async ({ json, filePath }): Promise<FileSaveResult> => {
      const gz = await gzipString(json);
      const name =
        filePath && filePath.endsWith('.gboard')
          ? filePath.split(/[/\\]/).pop() || 'lesson.gboard'
          : `GaussBoard-${new Date().toISOString().slice(0, 10)}.gboard`;
      triggerBrowserDownload(
        new Blob([new Uint8Array(gz)], { type: 'application/gzip' }),
        name,
      );
      return { saved: true, canceled: false, filePath: name };
    },
    openGboardFile: async (): Promise<GboardOpenResult> => {
      const file = await pickLocalFile('.gboard,application/gzip,application/json');
      if (!file) {
        return { opened: false, canceled: true, filePath: null, json: null };
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const json = await gunzipToString(bytes);
      return { opened: true, canceled: false, filePath: file.name, json };
    },

    // PDF Import & Export (100% client-side, never uploaded to any server)
    openPdfFile: async (): Promise<PdfOpenResult> => {
      const file = await pickLocalFile('.pdf,application/pdf');
      if (!file) {
        return { opened: false, canceled: true, fileName: null, filePath: null, data: null };
      }
      const data = new Uint8Array(await file.arrayBuffer());
      return {
        opened: true,
        canceled: false,
        fileName: file.name,
        filePath: file.name,
        data,
      };
    },
    savePdfFile: async ({ data, defaultName }): Promise<FileSaveResult> => {
      const name = defaultName?.endsWith('.pdf')
        ? defaultName
        : `${defaultName || 'GaussBoard-Lesson'}.pdf`;
      triggerBrowserDownload(
        new Blob([new Uint8Array(data)], { type: 'application/pdf' }),
        name,
      );
      return { saved: true, canceled: false, filePath: name };
    },

    // Window & Fullscreen
    setWindowTitle: (title) => {
      document.title = title;
    },
    getFullscreen: async () => Boolean(document.fullscreenElement),
    toggleFullscreen: async () => {
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
        return false;
      }
      await document.documentElement.requestFullscreen().catch(() => {});
      return Boolean(document.fullscreenElement);
    },
    setFullscreen: async (fs) => {
      if (fs && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen().catch(() => {});
      } else if (!fs && document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      }
      return Boolean(document.fullscreenElement);
    },
    onFullscreenChange: (handler) => {
      fsListeners.add(handler);
      return () => fsListeners.delete(handler);
    },
    minimizeWindow: () => {},
    closeWindow: () => {
      window.location.href = '/';
    },

    // Gauss Live Helpers
    liveGenerateQr: async (text: string) =>
      QRCode.toDataURL(text, { margin: 1, width: 220 }),
    liveSaveAttendanceCsv: async ({ csvText, defaultName }) => {
      const name = defaultName?.endsWith('.csv')
        ? defaultName
        : `${defaultName || 'attendance'}.csv`;
      triggerBrowserDownload(
        new Blob(['\uFEFF', csvText], { type: 'text/csv;charset=utf-8' }),
        name,
      );
      return { saved: true, canceled: false, filePath: name };
    },

    // Locale & Oil UI Theme (localStorage + BroadcastChannel)
    getLocale: async () => ({ locale: currentLocale, revision: localeRevision }),
    setLocale: async (loc) => {
      currentLocale = loc;
      localeRevision += 1;
      try {
        localStorage.setItem(LS_LOCALE_KEY, loc);
      } catch {
        // ignore quota errors
      }
      bc?.postMessage({ __gbMeta: 'locale', locale: loc });
      for (const fn of localeListeners) {
        fn({ locale: currentLocale, revision: localeRevision });
      }
      return { locale: currentLocale, revision: localeRevision };
    },
    onLocaleChange: (handler) => {
      localeListeners.add(handler);
      return () => localeListeners.delete(handler);
    },
    getUiTheme: async () => ({ theme: currentTheme, revision: themeRevision }),
    setUiTheme: async (theme) => {
      currentTheme = theme;
      themeRevision += 1;
      try {
        localStorage.setItem(LS_THEME_KEY, theme);
      } catch {
        // ignore
      }
      bc?.postMessage({ __gbMeta: 'theme', theme });
      for (const fn of themeListeners) {
        fn({ theme: currentTheme, revision: themeRevision });
      }
      return { theme: currentTheme, revision: themeRevision };
    },
    onUiThemeChange: (handler) => {
      themeListeners.add(handler);
      return () => themeListeners.delete(handler);
    },

    // Web Open Pro Access
    licenseGetStatus: async () => webLicense,
    licenseActivate: async () => webLicense,
    licenseDeactivate: async () => webLicense,
  };

  // Optional portable settings shim backed by localStorage
  (api as unknown as {
    loadPortableSettings?: () => Promise<Record<string, unknown>>;
    savePortableSettings?: (patch: Record<string, unknown>) => Promise<boolean>;
  }).loadPortableSettings = async () => {
    try {
      const raw = localStorage.getItem(LS_PORTABLE_SETTINGS_KEY);
      return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };
  (api as unknown as {
    savePortableSettings?: (patch: Record<string, unknown>) => Promise<boolean>;
  }).savePortableSettings = async (patch) => {
    try {
      const prevRaw = localStorage.getItem(LS_PORTABLE_SETTINGS_KEY);
      const prev = prevRaw ? (JSON.parse(prevRaw) as Record<string, unknown>) : {};
      localStorage.setItem(LS_PORTABLE_SETTINGS_KEY, JSON.stringify({ ...prev, ...patch }));
      return true;
    } catch {
      return false;
    }
  };

  window.gaussBoard = api;
}

// Install synchronously on module import before store/app initialization
installWebBridgeIfNeeded();
