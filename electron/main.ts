import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  screen,
  type Display,
  type IpcMainInvokeEvent,
  type MenuItemConstructorOptions,
  type Rectangle,
} from 'electron';

import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { promisify } from 'node:util';
import * as zlib from 'node:zlib';
import * as QRCode from 'qrcode';
import { LocalLiveClassroomServer, type LocalLiveStartOptions } from './liveLocalServer';
import { VieNeuTtsService } from './ttsService';
import { getCodexStatus, runCodexPrompt } from './codexBridge';
import {
  getPortableConfigPath,
  loadPortableSettings,
  savePortableSettings,
  type PortableAppSettings,
} from './portableConfig';
import {
  verifyLicenseKey,
  type LicenseStatusInfo,
} from './licenseService';
import { DesktopAccountService } from './accountService';

import type {
  FileSaveResult,
  GboardOpenResult,
  PdfOpenResult,
  RecordingRecoveryItem,
  SyncMessage,
  TvDisplayState,
  TvMode,
  WindowRole,
} from '../src/core/types';

const gzipAsync = promisify(zlib.gzip);
const gunzipAsync = promisify(zlib.gunzip);

const DEV_URL = 'http://127.0.0.1:5173/';
const PREVIEW_WIDTH = 960;
const PREVIEW_HEIGHT = 540;

type DesktopLocale = 'vi' | 'en';
type DesktopUiTheme = 'classic' | 'atelier' | 'swiss' | 'obsidian';

let desktopLocale: DesktopLocale = 'vi';
let desktopLocaleRevision = 1;
let desktopTheme: DesktopUiTheme = 'classic';
let desktopThemeRevision = 1;

function trMain(vi: string, en: string): string {
  return desktopLocale === 'en' ? en : vi;
}

function getTvTitle(isPreview: boolean): string {
  return isPreview
    ? trMain('Gauss Board — Màn hình TV (Xem trước)', 'Gauss Board — Student TV (Preview)')
    : trMain('Gauss Board — Màn hình TV', 'Gauss Board — Student TV');
}

function broadcastDesktopLocale(): { locale: DesktopLocale; revision: number } {
  const snap = { locale: desktopLocale, revision: desktopLocaleRevision };
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('locale:changed', snap);
    }
  }
  if (isWindowOpen(tvWin)) {
    const target = getTvTarget();
    tvWin.setTitle(getTvTitle(target.isPreview));
  }
  return snap;
}

function broadcastDesktopTheme(): { theme: DesktopUiTheme; revision: number } {
  const snap = { theme: desktopTheme, revision: desktopThemeRevision };
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('theme:changed', snap);
    }
  }
  return snap;
}

const preloadPath = path.join(__dirname, 'preload.js');

let teacherWin: BrowserWindow | null = null;
let tvWin: BrowserWindow | null = null;
let accountService: DesktopAccountService | null = null;

let tvMode: TvMode = 'clean';
let frozen = false;
let studentMathEnabled = false;
let targetDisplayId: number | null = null;
let isQuitting = false;
const localLiveServer = new LocalLiveClassroomServer(
  path.resolve(__dirname, '..', '..', 'dist'),
);

interface TvTarget {
  display: Display;
  isPreview: boolean;
  monitorCount: number;
}

function isWindowOpen(
  win: BrowserWindow | null
): win is BrowserWindow {
  return win !== null && !win.isDestroyed();
}

function getTvTarget(): TvTarget {
  const displays = screen.getAllDisplays();
  const primaryDisplay = screen.getPrimaryDisplay();

  const secondaryDisplay = displays.find(
    (display) => display.id !== primaryDisplay.id
  );

  return {
    display: secondaryDisplay ?? primaryDisplay,
    isPreview: secondaryDisplay === undefined,
    monitorCount: displays.length,
  };
}

function getTvState(): TvDisplayState {
  const target = getTvTarget();

  const displayLabel =
    target.display.label ||
    (target.isPreview
      ? 'Primary display'
      : `Display ${target.display.id}`);

  return {
    isOpen: isWindowOpen(tvWin),
    mode: tvMode,
    frozen,
    studentMathEnabled,
    monitorCount: target.monitorCount,
    targetDisplayLabel: target.isPreview
      ? `${displayLabel} (Preview)`
      : displayLabel,
  };
}

function publishTvState(): TvDisplayState {
  const state = getTvState();

  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('tv:state-change', state);
    }
  }

  return state;
}

function getPreviewBounds(display: Display): Rectangle {
  const { workArea } = display;

  const scale = Math.min(
    1,
    workArea.width / PREVIEW_WIDTH,
    workArea.height / PREVIEW_HEIGHT
  );

  const width = Math.floor(PREVIEW_WIDTH * scale);
  const height = Math.floor(PREVIEW_HEIGHT * scale);

  return {
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: Math.round(workArea.y + (workArea.height - height) / 2),
    width,
    height,
  };
}

async function loadRenderer(
  win: BrowserWindow,
  role: WindowRole
): Promise<void> {
  if (!app.isPackaged && process.env.GAUSS_BOARD_DEV === '1') {
    const url = new URL(DEV_URL);
    url.searchParams.set('role', role);

    await win.loadURL(url.toString());
    return;
  }

  await win.loadFile(
    path.resolve(__dirname, '..', '..', 'dist', 'index.html'),
    {
      query: { role },
    }
  );
}

function startRenderer(
  win: BrowserWindow,
  role: WindowRole
): void {
  void loadRenderer(win, role).catch((error: unknown) => {
    console.error(`Failed to load ${role} renderer:`, error);

    if (isWindowOpen(win)) {
      win.close();
    }
  });
}

function setTvMode(mode: TvMode): TvDisplayState {
  tvMode = mode;
  // Always default Student Math Tools to OFF whenever entering or leaving interactive mode!
  studentMathEnabled = false;
  return publishTvState();
}

function toggleTvMode(): TvDisplayState {
  return setTvMode(
    tvMode === 'clean' ? 'interactive' : 'clean'
  );
}

function toggleTvFreeze(): TvDisplayState {
  frozen = !frozen;
  if (frozen) {
    studentMathEnabled = false;
  }
  return publishTvState();
}

function setTvStudentMath(enabled: boolean): TvDisplayState {
  studentMathEnabled = Boolean(enabled) && tvMode === 'interactive' && !frozen;
  return publishTvState();
}

function toggleTvStudentMath(): TvDisplayState {
  return setTvStudentMath(!studentMathEnabled);
}

const shortcutActions = {
  F9: toggleTvMode,
  F10: toggleTvFreeze,
};

const localShortcutFallbacks = new Set<string>();

function installAppShortcuts(win: BrowserWindow): void {
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat) {
      return;
    }

    const key = input.key.toUpperCase();

    if (!localShortcutFallbacks.has(key)) {
      return;
    }

    if (key === 'F9' || key === 'F10') {
      event.preventDefault();
      shortcutActions[key]();
    }
  });
}

function registerGlobalShortcuts(): void {
  for (const key of ['F9', 'F10'] as const) {
    const registered = globalShortcut.register(key, () => {
      shortcutActions[key]();
    });

    if (!registered) {
      localShortcutFallbacks.add(key);
    }
  }
}

function createTeacherWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 640,
    minHeight: 360,
    title: 'Gauss Board — Teacher',
    resizable: true,
    minimizable: true,
    maximizable: true,
    closable: true,
    frame: true,
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  teacherWin = win;

  installAppShortcuts(win);

  const emitFullscreen = (): void => {
    if (isWindowOpen(win)) {
      win.webContents.send('window:fullscreen-change', win.isFullScreen());
    }
  };

  win.on('enter-full-screen', emitFullscreen);
  win.on('leave-full-screen', emitFullscreen);

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && !input.isAutoRepeat && input.key === 'F11') {
      event.preventDefault();
      if (isWindowOpen(win)) {
        win.setFullScreen(!win.isFullScreen());
      }
    }
  });

  win.on('closed', () => {
    teacherWin = null;
    if (isWindowOpen(tvWin)) {
      tvWin.destroy();
      tvWin = null;
    }
    if (process.platform !== 'darwin') {
      isQuitting = true;
      app.quit();
    }
  });

  startRenderer(win, 'teacher');

  return win;
}

function applyTvFullscreenBounds(win: BrowserWindow, display: Display): void {
  if (!isWindowOpen(win)) {
    return;
  }

  // Keep resizable=true on Windows so mixed-DPI fullscreen transitions are never clamped to a corner.
  win.setResizable(true);
  win.setBounds(display.bounds);
  win.show();
  // Second setBounds after show ensures Windows applies exact dimensions in the secondary display's DPI context.
  win.setBounds(display.bounds);
  win.setFullScreen(true);

  setTimeout(() => {
    if (isWindowOpen(win) && tvWin === win) {
      if (!win.isFullScreen()) {
        win.setBounds(display.bounds);
        win.setFullScreen(true);
      }
    }
  }, 180);
}

function openTvWindow(): TvDisplayState {
  if (isWindowOpen(tvWin)) {
    const target = getTvTarget();
    if (!target.isPreview) {
      applyTvFullscreenBounds(tvWin, target.display);
    } else {
      tvWin.show();
    }
    return publishTvState();
  }

  const target = getTvTarget();

  const bounds = target.isPreview
    ? getPreviewBounds(target.display)
    : target.display.bounds;

  const win = new BrowserWindow({
    ...bounds,
    show: target.isPreview,
    title: getTvTitle(target.isPreview),
    fullscreen: false,
    frame: target.isPreview,
    resizable: true,
    autoHideMenuBar: true,
    backgroundColor: '#000000',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  tvWin = win;
  targetDisplayId = target.display.id;

  win.setMenuBarVisibility(false);

  if (!target.isPreview) {
    win.once('ready-to-show', () => {
      applyTvFullscreenBounds(win, target.display);
    });
  }

  win.on('page-title-updated', (event) => {
    event.preventDefault();
  });

  installAppShortcuts(win);

  win.on('closed', () => {
    tvWin = null;
    targetDisplayId = null;
    frozen = false;

    if (!isQuitting) {
      publishTvState();
    }
  });

  startRenderer(win, 'student');

  return publishTvState();
}

function closeTvWindow(): TvDisplayState {
  if (isWindowOpen(tvWin)) {
    tvWin.close();
  } else {
    frozen = false;
  }

  return publishTvState();
}

function handleDisplayChange(): void {
  const target = getTvTarget();

  if (isWindowOpen(tvWin)) {
    const win = tvWin;

    const targetChanged =
      targetDisplayId !== target.display.id ||
      win.isFullScreen() === target.isPreview;

    if (targetChanged) {
      const reposition = (): void => {
        if (!isWindowOpen(win) || tvWin !== win) {
          return;
        }

        const currentTarget = getTvTarget();

        win.setResizable(true);
        win.setTitle(getTvTitle(currentTarget.isPreview));

        if (currentTarget.isPreview) {
          win.setFullScreen(false);
          win.setBounds(getPreviewBounds(currentTarget.display));
        } else {
          applyTvFullscreenBounds(win, currentTarget.display);
        }

        targetDisplayId = currentTarget.display.id;

        publishTvState();
      };

      if (win.isFullScreen()) {
        win.once('leave-full-screen', reposition);
        win.setFullScreen(false);
      } else {
        reposition();
      }
    }
  }

  publishTvState();
}

let ttsService: VieNeuTtsService | null = null;

function getTtsService(): VieNeuTtsService {
  if (!ttsService) {
    const packagedScript = path.join(process.resourcesPath, 'tts', 'vieneu_server.py');
    const devScript = path.join(__dirname, '..', '..', 'tts', 'vieneu_server.py');
    const scriptPath = fsSync.existsSync(packagedScript) ? packagedScript : devScript;
    const savedSettings = loadPortableSettings(app.getPath('userData'));
    ttsService = new VieNeuTtsService(
      path.join(app.getPath('userData'), 'tts-cache'),
      scriptPath,
      savedSettings.ttsPythonPath ?? null,
    );
  }
  return ttsService;
}

function assertKnownSender(event: IpcMainInvokeEvent): void {
  const fromTeacher =
    isWindowOpen(teacherWin) &&
    event.sender === teacherWin.webContents;

  const fromStudent =
    isWindowOpen(tvWin) &&
    event.sender === tvWin.webContents;

  if (!fromTeacher && !fromStudent) {
    throw new Error('Unrecognized Gauss Board IPC sender');
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('tv:get-state', (event) => {
    assertKnownSender(event);
    return getTvState();
  });

  ipcMain.handle('tv:open', (event) => {
    assertKnownSender(event);
    return openTvWindow();
  });

  ipcMain.handle('tv:close', (event) => {
    assertKnownSender(event);
    return closeTvWindow();
  });

  ipcMain.handle('tv:set-mode', (event, mode: TvMode) => {
    assertKnownSender(event);

    if (mode !== 'clean' && mode !== 'interactive') {
      throw new Error('Invalid TV mode');
    }

    return setTvMode(mode);
  });

  ipcMain.handle('tv:toggle-mode', (event) => {
    assertKnownSender(event);
    return toggleTvMode();
  });

  ipcMain.handle('tv:toggle-freeze', (event) => {
    assertKnownSender(event);
    return toggleTvFreeze();
  });

  ipcMain.handle('tv:set-student-math', (event, enabled: boolean) => {
    assertKnownSender(event);
    return setTvStudentMath(Boolean(enabled));
  });

  ipcMain.handle('tv:toggle-student-math', (event) => {
    assertKnownSender(event);
    return toggleTvStudentMath();
  });

  ipcMain.handle(
    'recording:save',
    async (
      event,
      payload: {
        data: Uint8Array;
        extension: 'mp4' | 'webm';
        silentPath?: string;
      }
    ): Promise<{ saved: boolean; filePath: string | null }> => {
      assertKnownSender(event);
      const ext = payload.extension === 'mp4' ? 'mp4' : 'webm';
      const bytes = Buffer.from(payload.data);

      if (payload.silentPath) {
        await fs.mkdir(path.dirname(payload.silentPath), { recursive: true });
        await fs.writeFile(payload.silentPath, bytes);
        return { saved: true, filePath: payload.silentPath };
      }

      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const defaultPath = path.join(
        app.getPath('videos'),
        `GaussBoard_${stamp}.${ext}`
      );

      const ownerWin = isWindowOpen(teacherWin) ? teacherWin : undefined;
      const result = ownerWin
        ? await dialog.showSaveDialog(ownerWin, {
            title: trMain('Lưu video bài giảng Gauss Board', 'Save Gauss Board Lesson Video'),
            defaultPath,
            filters: [
              ext === 'mp4'
                ? { name: 'Video MP4', extensions: ['mp4'] }
                : { name: 'Video WebM', extensions: ['webm'] },
              { name: trMain('Tất cả tệp', 'All Files'), extensions: ['*'] },
            ],
          })
        : await dialog.showSaveDialog({
            title: trMain('Lưu video bài giảng Gauss Board', 'Save Gauss Board Lesson Video'),
            defaultPath,
          });

      if (result.canceled || !result.filePath) {
        return { saved: false, filePath: null };
      }

      await fs.writeFile(result.filePath, bytes);
      return { saved: true, filePath: result.filePath };
    }
  );

  // Pro Recorder: Real-time Disk Streaming & Crash Recovery
  const getRecoveryDir = (): string =>
    path.join(app.getPath('userData'), 'recordings_temp');

  const activeStreams = new Map<
    string,
    { stream: fsSync.WriteStream; tempPath: string; bytesWritten: number }
  >();

  const makeDefaultVideoPath = (ext: 'mp4' | 'webm'): string => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    return path.join(app.getPath('videos'), `GaussBoard_${stamp}.${ext}`);
  };

  const promptAndMoveTempVideo = async (
    tempPath: string,
    ext: 'mp4' | 'webm',
    silentPath?: string
  ): Promise<{ saved: boolean; canceled: boolean; filePath: string | null }> => {
    if (silentPath) {
      await fs.mkdir(path.dirname(silentPath), { recursive: true });
      await fs.copyFile(tempPath, silentPath);
      await fs.unlink(tempPath).catch(() => {});
      return { saved: true, canceled: false, filePath: silentPath };
    }

    const defaultPath = makeDefaultVideoPath(ext);
    const ownerWin = isWindowOpen(teacherWin) ? teacherWin : undefined;
    const dialogOpts = {
      title: trMain('Lưu video bài giảng Gauss Board Pro', 'Save Gauss Board Pro Recording'),
      defaultPath,
      filters: [
        ext === 'mp4'
          ? { name: 'Video MP4', extensions: ['mp4'] }
          : { name: 'Video WebM', extensions: ['webm'] },
        { name: trMain('Tất cả tệp', 'All Files'), extensions: ['*'] },
      ],
    };

    const result = ownerWin
      ? await dialog.showSaveDialog(ownerWin, dialogOpts)
      : await dialog.showSaveDialog(dialogOpts);

    if (result.canceled || !result.filePath) {
      // Keep tempPath intact on cancel so teacher never loses a recording!
      return { saved: false, canceled: true, filePath: null };
    }

    await fs.copyFile(tempPath, result.filePath);
    await fs.unlink(tempPath).catch(() => {});
    return { saved: true, canceled: false, filePath: result.filePath };
  };

  ipcMain.handle(
    'recording:stream-start',
    async (
      event,
      payload: { extension: 'mp4' | 'webm' }
    ): Promise<{ sessionId: string; tempPath: string }> => {
      assertKnownSender(event);
      const ext = payload.extension === 'mp4' ? 'mp4' : 'webm';
      const dir = getRecoveryDir();
      await fs.mkdir(dir, { recursive: true });
      const sessionId = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const tempPath = path.join(dir, `${sessionId}.${ext}`);
      const stream = fsSync.createWriteStream(tempPath);
      activeStreams.set(sessionId, { stream, tempPath, bytesWritten: 0 });
      return { sessionId, tempPath };
    }
  );

  ipcMain.handle(
    'recording:stream-chunk',
    async (
      event,
      payload: { sessionId: string; chunk: Uint8Array }
    ): Promise<{ bytesWritten: number }> => {
      assertKnownSender(event);
      const entry = activeStreams.get(payload.sessionId);
      if (!entry) {
        return { bytesWritten: 0 };
      }
      const buf = Buffer.from(payload.chunk);
      await new Promise<void>((resolve, reject) => {
        if (!entry.stream.write(buf)) {
          entry.stream.once('drain', () => resolve());
        } else {
          resolve();
        }
        entry.stream.once('error', reject);
      });
      entry.bytesWritten += buf.length;
      return { bytesWritten: entry.bytesWritten };
    }
  );

  ipcMain.handle(
    'recording:stream-finish',
    async (
      event,
      payload: {
        sessionId: string;
        extension: 'mp4' | 'webm';
        silentPath?: string;
      }
    ): Promise<{
      saved: boolean;
      canceled: boolean;
      filePath: string | null;
      tempPath: string;
    }> => {
      assertKnownSender(event);
      const entry = activeStreams.get(payload.sessionId);
      if (!entry) {
        return { saved: false, canceled: false, filePath: null, tempPath: '' };
      }
      activeStreams.delete(payload.sessionId);

      await new Promise<void>((resolve) => {
        entry.stream.end(() => resolve());
      });

      const ext = payload.extension === 'mp4' ? 'mp4' : 'webm';
      const res = await promptAndMoveTempVideo(
        entry.tempPath,
        ext,
        payload.silentPath
      );
      return { ...res, tempPath: entry.tempPath };
    }
  );

  ipcMain.handle(
    'recording:list-recoverable',
    async (event): Promise<RecordingRecoveryItem[]> => {
      assertKnownSender(event);
      const dir = getRecoveryDir();
      const activePaths = new Set(
        Array.from(activeStreams.values()).map((s) => path.resolve(s.tempPath))
      );
      try {
        const names = await fs.readdir(dir);
        const items: RecordingRecoveryItem[] = [];
        for (const name of names) {
          if (!name.endsWith('.mp4') && !name.endsWith('.webm')) {
            continue;
          }
          const full = path.join(dir, name);
          if (activePaths.has(path.resolve(full))) {
            continue;
          }
          const stat = await fs.stat(full).catch(() => null);
          if (!stat || !stat.isFile() || stat.size < 1024) {
            continue;
          }
          items.push({
            filePath: full,
            fileName: name,
            sizeBytes: stat.size,
            modifiedAt: stat.mtimeMs,
            extension: name.endsWith('.mp4') ? 'mp4' : 'webm',
          });
        }
        items.sort((a, b) => b.modifiedAt - a.modifiedAt);
        return items;
      } catch {
        return [];
      }
    }
  );

  ipcMain.handle(
    'recording:save-recovered',
    async (
      event,
      payload: {
        tempPath: string;
        extension: 'mp4' | 'webm';
        silentPath?: string;
      }
    ): Promise<{ saved: boolean; filePath: string | null }> => {
      assertKnownSender(event);
      const dir = path.resolve(getRecoveryDir());
      const resolved = path.resolve(payload.tempPath);
      if (!resolved.startsWith(dir + path.sep)) {
        throw new Error('Invalid recovery file path');
      }
      const ext = payload.extension === 'mp4' ? 'mp4' : 'webm';
      const res = await promptAndMoveTempVideo(
        resolved,
        ext,
        payload.silentPath
      );
      return { saved: res.saved, filePath: res.filePath };
    }
  );

  ipcMain.handle(
    'recording:discard-recovered',
    async (event, payload: { tempPath: string }): Promise<boolean> => {
      assertKnownSender(event);
      const dir = path.resolve(getRecoveryDir());
      const resolved = path.resolve(payload.tempPath);
      if (!resolved.startsWith(dir + path.sep)) {
        return false;
      }
      await fs.unlink(resolved).catch(() => {});
      return true;
    }
  );

  // Phase 3: .gboard Lesson Files & PDF Open/Save IPC
  const makeTimestampStamp = (): string => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  };

  ipcMain.handle(
    'file:save-gboard',
    async (
      event,
      payload: {
        json: string;
        filePath?: string | null;
        saveAs?: boolean;
        silentPath?: string;
      }
    ): Promise<FileSaveResult> => {
      assertKnownSender(event);

      let targetPath: string | null = null;
      if (payload.silentPath) {
        targetPath = payload.silentPath;
      } else if (payload.filePath && !payload.saveAs) {
        targetPath = payload.filePath;
      } else {
        const defaultPath =
          payload.filePath ||
          path.join(
            app.getPath('documents'),
            `GaussBoard_${makeTimestampStamp()}.gboard`
          );
        const ownerWin = isWindowOpen(teacherWin) ? teacherWin : undefined;
        const dialogOpts = {
          title: trMain('Lưu bài giảng Gauss Board (.gboard)', 'Save Gauss Board Lesson (.gboard)'),
          defaultPath,
          filters: [
            { name: trMain('Bài giảng Gauss Board (*.gboard)', 'Gauss Board Lesson (*.gboard)'), extensions: ['gboard'] },
            { name: trMain('Tất cả tệp', 'All Files'), extensions: ['*'] },
          ],
        };
        const result = ownerWin
          ? await dialog.showSaveDialog(ownerWin, dialogOpts)
          : await dialog.showSaveDialog(dialogOpts);

        if (result.canceled || !result.filePath) {
          return { saved: false, canceled: true, filePath: null };
        }
        targetPath = result.filePath.toLowerCase().endsWith('.gboard')
          ? result.filePath
          : `${result.filePath}.gboard`;
      }

      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      const compressed = await gzipAsync(Buffer.from(payload.json, 'utf8'));
      const tempPath = `${targetPath}.tmp_${Date.now()}`;
      await fs.writeFile(tempPath, compressed);
      await fs.rename(tempPath, targetPath);

      return { saved: true, canceled: false, filePath: targetPath };
    }
  );

  ipcMain.handle(
    'file:open-gboard',
    async (
      event,
      payload?: { silentPath?: string }
    ): Promise<GboardOpenResult> => {
      assertKnownSender(event);

      let targetPath: string | null = null;
      if (payload?.silentPath) {
        targetPath = payload.silentPath;
      } else {
        const ownerWin = isWindowOpen(teacherWin) ? teacherWin : undefined;
        const dialogOpts = {
          title: trMain('Mở bài giảng Gauss Board (.gboard)', 'Open Gauss Board Lesson (.gboard)'),
          properties: ['openFile' as const],
          filters: [
            { name: trMain('Bài giảng Gauss Board (*.gboard)', 'Gauss Board Lesson (*.gboard)'), extensions: ['gboard', 'json'] },
            { name: trMain('Tất cả tệp', 'All Files'), extensions: ['*'] },
          ],
        };
        const result = ownerWin
          ? await dialog.showOpenDialog(ownerWin, dialogOpts)
          : await dialog.showOpenDialog(dialogOpts);

        if (result.canceled || result.filePaths.length === 0) {
          return { opened: false, canceled: true, filePath: null, json: null };
        }
        targetPath = result.filePaths[0];
      }

      const rawBuf = await fs.readFile(targetPath);
      const isGzip =
        rawBuf.length >= 2 && rawBuf[0] === 0x1f && rawBuf[1] === 0x8b;
      const json = isGzip
        ? (await gunzipAsync(rawBuf)).toString('utf8')
        : rawBuf.toString('utf8');

      return { opened: true, canceled: false, filePath: targetPath, json };
    }
  );

  ipcMain.handle(
    'file:open-pdf',
    async (
      event,
      payload?: { silentPath?: string }
    ): Promise<PdfOpenResult> => {
      assertKnownSender(event);

      let targetPath: string | null = null;
      if (payload?.silentPath) {
        targetPath = payload.silentPath;
      } else {
        const ownerWin = isWindowOpen(teacherWin) ? teacherWin : undefined;
        const dialogOpts = {
          title: trMain('Nhập đề bài PDF vào Gauss Board', 'Import PDF Problem into Gauss Board'),
          properties: ['openFile' as const],
          filters: [
            { name: trMain('Tài liệu PDF (*.pdf)', 'PDF Document (*.pdf)'), extensions: ['pdf'] },
            { name: trMain('Tất cả tệp', 'All Files'), extensions: ['*'] },
          ],
        };
        const result = ownerWin
          ? await dialog.showOpenDialog(ownerWin, dialogOpts)
          : await dialog.showOpenDialog(dialogOpts);

        if (result.canceled || result.filePaths.length === 0) {
          return {
            opened: false,
            canceled: true,
            fileName: null,
            filePath: null,
            data: null,
          };
        }
        targetPath = result.filePaths[0];
      }

      const buf = await fs.readFile(targetPath);
      const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      return {
        opened: true,
        canceled: false,
        fileName: path.basename(targetPath),
        filePath: targetPath,
        data: bytes,
      };
    }
  );

  ipcMain.handle(
    'file:save-pdf',
    async (
      event,
      payload: {
        data: Uint8Array;
        defaultName?: string;
        silentPath?: string;
      }
    ): Promise<FileSaveResult> => {
      assertKnownSender(event);
      const bytes = Buffer.from(payload.data);

      let targetPath: string | null = null;
      if (payload.silentPath) {
        targetPath = payload.silentPath;
      } else {
        const baseName =
          payload.defaultName && payload.defaultName.trim().length > 0
            ? payload.defaultName.replace(/\.pdf$/i, '') + '.pdf'
            : `GaussBoard_${makeTimestampStamp()}.pdf`;
        const defaultPath = path.join(app.getPath('documents'), baseName);
        const ownerWin = isWindowOpen(teacherWin) ? teacherWin : undefined;
        const dialogOpts = {
          title: trMain('Xuất bài giảng Gauss Board ra PDF', 'Export Gauss Board Lesson to PDF'),
          defaultPath,
          filters: [
            { name: trMain('Tài liệu PDF (*.pdf)', 'PDF Document (*.pdf)'), extensions: ['pdf'] },
            { name: trMain('Tất cả tệp', 'All Files'), extensions: ['*'] },
          ],
        };
        const result = ownerWin
          ? await dialog.showSaveDialog(ownerWin, dialogOpts)
          : await dialog.showSaveDialog(dialogOpts);

        if (result.canceled || !result.filePath) {
          return { saved: false, canceled: true, filePath: null };
        }
        targetPath = result.filePath.toLowerCase().endsWith('.pdf')
          ? result.filePath
          : `${result.filePath}.pdf`;
      }

      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, bytes);
      return { saved: true, canceled: false, filePath: targetPath };
    }
  );

  ipcMain.on('window:set-title', (event, title: string) => {
    if (
      isWindowOpen(teacherWin) &&
      event.sender === teacherWin.webContents &&
      typeof title === 'string' &&
      title.trim().length > 0
    ) {
      teacherWin.setTitle(title);
    }
  });

  ipcMain.handle('window:get-fullscreen', (event): boolean => {
    assertKnownSender(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    return isWindowOpen(win) ? win.isFullScreen() : false;
  });

  ipcMain.handle('window:toggle-fullscreen', (event): boolean => {
    assertKnownSender(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!isWindowOpen(win)) return false;
    const next = !win.isFullScreen();
    win.setFullScreen(next);
    return win.isFullScreen();
  });

  ipcMain.handle(
    'window:set-fullscreen',
    (event, fullscreen: boolean): boolean => {
      assertKnownSender(event);
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!isWindowOpen(win)) return false;
      win.setFullScreen(Boolean(fullscreen));
      return win.isFullScreen();
    }
  );

  ipcMain.on('window:minimize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (isWindowOpen(win)) {
      win.minimize();
    }
  });

  ipcMain.on('window:close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (isWindowOpen(win)) {
      win.close();
    }
  });

  ipcMain.handle(
    'live:start-local',
    async (event, options: LocalLiveStartOptions) => {
      assertKnownSender(event);
      const started = await localLiveServer.start(options);
      const qrDataUrl = await QRCode.toDataURL(started.joinUrl, {
        width: 240,
        margin: 1,
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      return { ...started, qrDataUrl };
    },
  );

  ipcMain.handle('live:stop-local', async (event): Promise<boolean> => {
    assertKnownSender(event);
    await localLiveServer.stop();
    return true;
  });

  ipcMain.handle('live:generate-qr', async (event, text: string): Promise<string> => {
    assertKnownSender(event);
    return QRCode.toDataURL(String(text || ''), {
      width: 240,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    });
  });

  // ---------------------------------------------------------------------------
  // VieNeu TTS (Hải Đăng) — offline Vietnamese narration for the Lesson Tutor
  // ---------------------------------------------------------------------------
  ipcMain.handle('tts:status', async (event) => {
    assertKnownSender(event);
    return getTtsService().getStatus();
  });

  ipcMain.handle('tts:warmup', async (event) => {
    assertKnownSender(event);
    return getTtsService().warmUp();
  });

  ipcMain.handle(
    'tts:synthesize',
    async (event, payload: { text: string; voice?: string; lang?: 'vi' | 'en' }) => {
      assertKnownSender(event);
      return getTtsService().synthesize(
        String(payload?.text ?? ''),
        String(payload?.voice || 'Hải Đăng'),
        payload?.lang === 'en' ? 'en' : 'vi',
      );
    },
  );

  ipcMain.handle('tts:pick-python', async (event) => {
    assertKnownSender(event);
    const parentWin = BrowserWindow.fromWebContents(event.sender) ?? teacherWin ?? undefined;
    const res = await dialog.showOpenDialog(parentWin as BrowserWindow, {
      title: trMain(
        'Chọn file python.exe trong thư mục voice_env (VieNeu TTS)',
        'Select python.exe inside voice_env (VieNeu TTS)',
      ),
      properties: ['openFile'],
      filters:
        process.platform === 'win32'
          ? [
              { name: 'Python Executable', extensions: ['exe'] },
              { name: trMain('Tất cả tệp', 'All Files'), extensions: ['*'] },
            ]
          : [{ name: trMain('Tất cả tệp', 'All Files'), extensions: ['*'] }],
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true, status: getTtsService().getStatus() };
    }
    const chosen = res.filePaths[0]!;
    getTtsService().setCustomPythonPath(chosen);
    savePortableSettings(app.getPath('userData'), { ttsPythonPath: chosen });
    return { canceled: false, python: chosen, status: getTtsService().getStatus() };
  });

  ipcMain.handle('tts:set-python', async (event, pythonPath: string | null) => {
    assertKnownSender(event);
    getTtsService().setCustomPythonPath(pythonPath);
    savePortableSettings(app.getPath('userData'), { ttsPythonPath: pythonPath });
    return getTtsService().getStatus();
  });

  // ---------------------------------------------------------------------------
  // Portable Encrypted Settings (travels right next to GaussBoard-Portable.exe!)
  // ---------------------------------------------------------------------------
  ipcMain.handle('config:load-portable', async (event) => {
    assertKnownSender(event);
    const userData = app.getPath('userData');
    return {
      settings: loadPortableSettings(userData),
      filePath: getPortableConfigPath(userData),
    };
  });

  ipcMain.handle(
    'config:save-portable',
    async (event, patch: Partial<PortableAppSettings>) => {
      assertKnownSender(event);
      return savePortableSettings(app.getPath('userData'), patch ?? {});
    },
  );

  // ---------------------------------------------------------------------------
  // Local OpenAI Codex CLI Bridge (uses teacher's ChatGPT Plus — 0 VND API!)
  // ---------------------------------------------------------------------------
  ipcMain.handle('tutor:codex-status', async (event) => {
    assertKnownSender(event);
    return getCodexStatus();
  });

  ipcMain.handle(
    'tutor:codex-run',
    async (
      event,
      payload: {
        prompt: string;
        imageDataUrl?: string | null;
        reasoningEffort?: 'low' | 'medium' | 'high';
      },
    ) => {
      assertKnownSender(event);
      return runCodexPrompt({
        prompt: String(payload?.prompt ?? ''),
        imageDataUrl: payload?.imageDataUrl ?? null,
        reasoningEffort: payload?.reasoningEffort ?? 'medium',
      });
    },
  );

  ipcMain.handle(
    'live:save-attendance-csv',
    async (
      event,
      payload: { csvText: string; defaultName?: string; silentPath?: string },
    ): Promise<FileSaveResult> => {
      assertKnownSender(event);
      let targetPath: string | null = null;
      if (payload.silentPath) {
        targetPath = payload.silentPath;
      } else {
        const baseName =
          payload.defaultName && payload.defaultName.trim().length > 0
            ? payload.defaultName
            : `DiemDanh_GaussLive_${makeTimestampStamp()}.csv`;
        const defaultPath = path.join(app.getPath('documents'), baseName);
        const ownerWin = isWindowOpen(teacherWin) ? teacherWin : undefined;
        const result = ownerWin
          ? await dialog.showSaveDialog(ownerWin, {
              title: trMain('Xuất danh sách Điểm danh (CSV Excel)', 'Export Attendance List (CSV)'),
              defaultPath,
              filters: [{ name: trMain('Bảng tính CSV (*.csv)', 'CSV Spreadsheet (*.csv)'), extensions: ['csv'] }],
            })
          : await dialog.showSaveDialog({
              title: trMain('Xuất danh sách Điểm danh (CSV Excel)', 'Export Attendance List (CSV)'),
              defaultPath,
              filters: [{ name: trMain('Bảng tính CSV (*.csv)', 'CSV Spreadsheet (*.csv)'), extensions: ['csv'] }],
            });
        if (result.canceled || !result.filePath) {
          return { saved: false, canceled: true, filePath: null };
        }
        targetPath = result.filePath.toLowerCase().endsWith('.csv')
          ? result.filePath
          : `${result.filePath}.csv`;
      }
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, payload.csvText, 'utf8');
      return { saved: true, canceled: false, filePath: targetPath };
    },
  );

  // ---------------------------------------------------------------------------
  // Authoritative Desktop Locale & 1-Click UI Theme Sync (Teacher -> All Windows)
  // ---------------------------------------------------------------------------
  ipcMain.handle('locale:get', (event) => {
    assertKnownSender(event);
    return { locale: desktopLocale, revision: desktopLocaleRevision };
  });

  ipcMain.handle('locale:set', (event, nextLocale: unknown) => {
    assertKnownSender(event);
    if (!isWindowOpen(teacherWin) || event.sender !== teacherWin.webContents) {
      throw new Error('Only the Teacher window may change desktop locale');
    }
    if (nextLocale !== 'vi' && nextLocale !== 'en') {
      throw new Error('Invalid locale');
    }
    desktopLocale = nextLocale;
    desktopLocaleRevision += 1;
    savePortableSettings(app.getPath('userData'), { locale: desktopLocale });
    return broadcastDesktopLocale();
  });

  ipcMain.handle('theme:get', (event) => {
    assertKnownSender(event);
    return { theme: desktopTheme, revision: desktopThemeRevision };
  });

  ipcMain.handle('theme:set', (event, nextTheme: unknown) => {
    assertKnownSender(event);
    if (!isWindowOpen(teacherWin) || event.sender !== teacherWin.webContents) {
      throw new Error('Only the Teacher window may change desktop UI theme');
    }
    if (
      nextTheme !== 'classic' &&
      nextTheme !== 'atelier' &&
      nextTheme !== 'swiss' &&
      nextTheme !== 'obsidian'
    ) {
      throw new Error('Invalid UI theme');
    }
    desktopTheme = nextTheme;
    desktopThemeRevision += 1;
    savePortableSettings(app.getPath('userData'), { uiTheme: desktopTheme });
    return broadcastDesktopTheme();
  });

  // ---------------------------------------------------------------------------
  // Offline Ed25519 Hardware-Locked License Activation (Free / Pro)
  // ---------------------------------------------------------------------------
  const getCurrentLicenseStatus = (): LicenseStatusInfo => {
    const saved = loadPortableSettings(app.getPath('userData'));
    const status = verifyLicenseKey(saved.licenseKey ?? null, desktopLocale);
    // Do not surface stale error when no key is stored
    if (!saved.licenseKey) delete status.error;
    return status;
  };

  const broadcastLicenseStatus = (status: LicenseStatusInfo): void => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('license:changed', status);
      }
    }
  };

  ipcMain.handle('license:get-status', (event) => {
    assertKnownSender(event);
    return getCurrentLicenseStatus();
  });

  ipcMain.handle('license:activate', (event, rawKey: unknown) => {
    assertKnownSender(event);
    if (!isWindowOpen(teacherWin) || event.sender !== teacherWin.webContents) {
      throw new Error('Only the Teacher window may activate a license');
    }
    const keyStr = String(rawKey ?? '').trim();
    const status = verifyLicenseKey(keyStr, desktopLocale);
    if (status.isPro) {
      savePortableSettings(app.getPath('userData'), { licenseKey: keyStr });
      broadcastLicenseStatus(status);
    }
    return status;
  });

  ipcMain.handle('license:deactivate', (event) => {
    assertKnownSender(event);
    if (!isWindowOpen(teacherWin) || event.sender !== teacherWin.webContents) {
      throw new Error('Only the Teacher window may deactivate a license');
    }
    savePortableSettings(app.getPath('userData'), { licenseKey: null });
    const status = getCurrentLicenseStatus();
    broadcastLicenseStatus(status);
    return status;
  });

  // ---------------------------------------------------------------------------
  // Unified Cloud Account Portal (Main Process ONLY — Teacher window restricted)
  // Refresh tokens stored exclusively in OS Keychain / DPAPI (electron.safeStorage)
  // Completely decoupled from offline Ed25519 Lifetime Pro licensing.
  // ---------------------------------------------------------------------------
  const assertTeacherOnly = (event: IpcMainInvokeEvent): void => {
    assertKnownSender(event);
    if (!isWindowOpen(teacherWin) || event.sender !== teacherWin.webContents) {
      throw new Error('Only the Teacher window may access account endpoints');
    }
  };

  ipcMain.handle('auth:get-state', async (event) => {
    assertTeacherOnly(event);
    return accountService ? accountService.getSnapshot() : {
      initialized: true,
      loading: false,
      user: null,
      sessions: [],
      offline: false,
      secureStorageAvailable: false,
    };
  });

  ipcMain.handle('auth:register', async (event, payload) => {
    assertTeacherOnly(event);
    if (!accountService) return { ok: false, error: 'Account service unavailable' };
    return accountService.register(payload);
  });

  ipcMain.handle('auth:login', async (event, payload) => {
    assertTeacherOnly(event);
    if (!accountService) return { ok: false, error: 'Account service unavailable' };
    return accountService.login(payload);
  });

  ipcMain.handle('auth:refresh', async (event) => {
    assertTeacherOnly(event);
    if (!accountService) return { ok: false, error: 'Account service unavailable' };
    return accountService.refresh();
  });

  ipcMain.handle('auth:logout', async (event) => {
    assertTeacherOnly(event);
    if (!accountService) return { ok: true };
    return accountService.logout();
  });

  ipcMain.handle('auth:logout-all', async (event) => {
    assertTeacherOnly(event);
    if (!accountService) return { ok: true };
    return accountService.logoutAll();
  });

  ipcMain.handle('auth:update-profile', async (event, patch) => {
    assertTeacherOnly(event);
    if (!accountService) return { ok: false, error: 'Account service unavailable' };
    return accountService.updateProfile(patch);
  });

  ipcMain.handle('auth:change-password', async (event, payload) => {
    assertTeacherOnly(event);
    if (!accountService) return { ok: false, error: 'Account service unavailable' };
    return accountService.changePassword(payload);
  });

  ipcMain.on('board:sync', (event, message: SyncMessage) => {
    const fromTeacher =
      isWindowOpen(teacherWin) &&
      event.sender === teacherWin.webContents;

    const fromStudent =
      isWindowOpen(tvWin) &&
      event.sender === tvWin.webContents;

    if (fromTeacher && isWindowOpen(tvWin)) {
      const forwarded: SyncMessage =
        message.type === 'FULL_SYNC'
          ? {
              type: 'FULL_SYNC',
              payload: {
                ...message.payload,
                tvState: getTvState(),
              },
            }
          : message;

      tvWin.webContents.send('board:sync', forwarded);
      return;
    }

    if (fromStudent && isWindowOpen(teacherWin)) {
      teacherWin.webContents.send('board:sync', message);
    }
  });
}

function installNativePlatformMenu(): void {
  if (process.platform !== 'darwin') return;
  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  const initialSettings = loadPortableSettings(app.getPath('userData'));
  if (initialSettings.locale === 'vi' || initialSettings.locale === 'en') {
    desktopLocale = initialSettings.locale;
  }
  if (
    initialSettings.uiTheme === 'classic' ||
    initialSettings.uiTheme === 'atelier' ||
    initialSettings.uiTheme === 'swiss' ||
    initialSettings.uiTheme === 'obsidian'
  ) {
    desktopTheme = initialSettings.uiTheme;
  }

  installNativePlatformMenu();

  accountService = new DesktopAccountService(app.getPath('userData'), (snap) => {
    if (isWindowOpen(teacherWin)) {
      teacherWin.webContents.send('auth:changed', snap);
    }
  });
  void accountService.init();

  registerIpcHandlers();
  registerGlobalShortcuts();

  screen.on('display-added', handleDisplayChange);
  screen.on('display-removed', handleDisplayChange);

  createTeacherWindow();

  app.on('activate', () => {
    if (!isWindowOpen(teacherWin)) {
      createTeacherWindow();
    } else {
      teacherWin.show();
    }
  });
}).catch((error: unknown) => {
  console.error('Failed to initialize Gauss Board:', error);
  app.quit();
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => {
  ttsService?.stop();
  void localLiveServer.stop();
  globalShortcut.unregisterAll();
  localShortcutFallbacks.clear();
});