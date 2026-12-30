import {
  contextBridge,
  ipcRenderer,
  type IpcRendererEvent,
} from 'electron';

import type {
  FileSaveResult,
  GaussBoardElectronAPI,
  GboardOpenResult,
  PdfOpenResult,
  RecordingRecoveryItem,
  SyncMessage,
  TvDisplayState,
  TvMode,
  WindowRole,
} from '../src/core/types';

const role: WindowRole =
  new URLSearchParams(window.location.search).get('role') === 'student'
    ? 'student'
    : 'teacher';

function subscribe<T>(
  channel: string,
  handler: (payload: T) => void
): () => void {
  const listener = (_event: IpcRendererEvent, payload: T): void => {
    handler(payload);
  };

  ipcRenderer.on(channel, listener);

  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: GaussBoardElectronAPI = {
  getRole: () => role,

  getTvState: (): Promise<TvDisplayState> =>
    ipcRenderer.invoke('tv:get-state'),

  openTvWindow: (): Promise<TvDisplayState> =>
    ipcRenderer.invoke('tv:open'),

  closeTvWindow: (): Promise<TvDisplayState> =>
    ipcRenderer.invoke('tv:close'),

  setTvMode: (mode: TvMode): Promise<TvDisplayState> =>
    ipcRenderer.invoke('tv:set-mode', mode),

  toggleTvMode: (): Promise<TvDisplayState> =>
    ipcRenderer.invoke('tv:toggle-mode'),

  toggleTvFreeze: (): Promise<TvDisplayState> =>
    ipcRenderer.invoke('tv:toggle-freeze'),

  setTvStudentMath: (enabled: boolean): Promise<TvDisplayState> =>
    ipcRenderer.invoke('tv:set-student-math', enabled),

  toggleTvStudentMath: (): Promise<TvDisplayState> =>
    ipcRenderer.invoke('tv:toggle-student-math'),

  sendSync: (message: SyncMessage): void => {
    ipcRenderer.send('board:sync', message);
  },

  onSync: (handler: (message: SyncMessage) => void) =>
    subscribe<SyncMessage>('board:sync', handler),

  onTvStateChange: (handler: (state: TvDisplayState) => void) =>
    subscribe<TvDisplayState>('tv:state-change', handler),

  saveRecording: (
    data: Uint8Array,
    extension: 'mp4' | 'webm',
    silentPath?: string
  ): Promise<{ saved: boolean; filePath: string | null }> =>
    ipcRenderer.invoke('recording:save', { data, extension, silentPath }),

  recordingStreamStart: (
    extension: 'mp4' | 'webm'
  ): Promise<{ sessionId: string; tempPath: string }> =>
    ipcRenderer.invoke('recording:stream-start', { extension }),

  recordingStreamChunk: (
    sessionId: string,
    chunk: Uint8Array
  ): Promise<{ bytesWritten: number }> =>
    ipcRenderer.invoke('recording:stream-chunk', { sessionId, chunk }),

  recordingStreamFinish: (
    sessionId: string,
    extension: 'mp4' | 'webm',
    silentPath?: string
  ): Promise<{ saved: boolean; canceled: boolean; filePath: string | null; tempPath: string }> =>
    ipcRenderer.invoke('recording:stream-finish', { sessionId, extension, silentPath }),

  recordingListRecoverable: (): Promise<RecordingRecoveryItem[]> =>
    ipcRenderer.invoke('recording:list-recoverable'),

  recordingSaveRecovered: (
    tempPath: string,
    extension: 'mp4' | 'webm',
    silentPath?: string
  ): Promise<{ saved: boolean; filePath: string | null }> =>
    ipcRenderer.invoke('recording:save-recovered', { tempPath, extension, silentPath }),

  recordingDiscardRecovered: (tempPath: string): Promise<boolean> =>
    ipcRenderer.invoke('recording:discard-recovered', { tempPath }),

  saveGboardFile: (options: {
    json: string;
    filePath?: string | null;
    saveAs?: boolean;
    silentPath?: string;
  }): Promise<FileSaveResult> =>
    ipcRenderer.invoke('file:save-gboard', options),

  openGboardFile: (options?: {
    silentPath?: string;
  }): Promise<GboardOpenResult> =>
    ipcRenderer.invoke('file:open-gboard', options),

  openPdfFile: (options?: {
    silentPath?: string;
  }): Promise<PdfOpenResult> =>
    ipcRenderer.invoke('file:open-pdf', options),

  savePdfFile: (options: {
    data: Uint8Array;
    defaultName?: string;
    silentPath?: string;
  }): Promise<FileSaveResult> =>
    ipcRenderer.invoke('file:save-pdf', options),

  setWindowTitle: (title: string): void => {
    ipcRenderer.send('window:set-title', title);
  },

  getFullscreen: (): Promise<boolean> =>
    ipcRenderer.invoke('window:get-fullscreen'),

  toggleFullscreen: (): Promise<boolean> =>
    ipcRenderer.invoke('window:toggle-fullscreen'),

  setFullscreen: (fullscreen: boolean): Promise<boolean> =>
    ipcRenderer.invoke('window:set-fullscreen', fullscreen),

  onFullscreenChange: (handler: (isFullscreen: boolean) => void) =>
    subscribe<boolean>('window:fullscreen-change', handler),

  minimizeWindow: (): void => {
    ipcRenderer.send('window:minimize');
  },

  closeWindow: (): void => {
    ipcRenderer.send('window:close');
  },

  liveStartLocalServer: (options) =>
    ipcRenderer.invoke('live:start-local', options),

  liveStopLocalServer: (): Promise<boolean> =>
    ipcRenderer.invoke('live:stop-local'),

  liveGenerateQr: (text: string): Promise<string> =>
    ipcRenderer.invoke('live:generate-qr', text),

  liveSaveAttendanceCsv: (options): Promise<FileSaveResult> =>
    ipcRenderer.invoke('live:save-attendance-csv', options),

  ttsStatus: () => ipcRenderer.invoke('tts:status'),

  ttsWarmUp: () => ipcRenderer.invoke('tts:warmup'),

  ttsSynthesize: (options) => ipcRenderer.invoke('tts:synthesize', options),

  ttsPickPython: () => ipcRenderer.invoke('tts:pick-python'),

  ttsSetPython: (pythonPath) => ipcRenderer.invoke('tts:set-python', pythonPath),

  loadPortableSettings: () => ipcRenderer.invoke('config:load-portable'),

  savePortableSettings: (patch) => ipcRenderer.invoke('config:save-portable', patch),

  codexStatus: () => ipcRenderer.invoke('tutor:codex-status'),

  codexRun: (options) => ipcRenderer.invoke('tutor:codex-run', options),

  getLocale: () => ipcRenderer.invoke('locale:get'),

  setLocale: (locale) => ipcRenderer.invoke('locale:set', locale),

  onLocaleChange: (handler) => subscribe('locale:changed', handler),

  getUiTheme: () => ipcRenderer.invoke('theme:get'),

  setUiTheme: (theme) => ipcRenderer.invoke('theme:set', theme),

  onUiThemeChange: (handler) => subscribe('theme:changed', handler),

  licenseGetStatus: () => ipcRenderer.invoke('license:get-status'),

  licenseActivate: (key) => ipcRenderer.invoke('license:activate', key),

  licenseDeactivate: () => ipcRenderer.invoke('license:deactivate'),

  onLicenseChange: (handler) => subscribe('license:changed', handler),

  authGetState: () => ipcRenderer.invoke('auth:get-state'),

  authRegister: (payload) => ipcRenderer.invoke('auth:register', payload),

  authLogin: (payload) => ipcRenderer.invoke('auth:login', payload),

  authRefresh: () => ipcRenderer.invoke('auth:refresh'),

  authLogout: () => ipcRenderer.invoke('auth:logout'),

  authLogoutAll: () => ipcRenderer.invoke('auth:logout-all'),

  authUpdateProfile: (patch) => ipcRenderer.invoke('auth:update-profile', patch),

  authChangePassword: (payload) => ipcRenderer.invoke('auth:change-password', payload),

  onAuthChange: (handler) => subscribe('auth:changed', handler),
};

contextBridge.exposeInMainWorld('gaussBoard', api);