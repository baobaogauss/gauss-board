import { Room, VideoPresets } from 'livekit-client';

import { tr } from '../i18n';
import { boardStore } from '../store';
import { calculatorStore } from '../casio/calculatorStore';
import {
  buildAttendanceCsv,
  type ClientToServerMessage,
  type LiveChatMessage,
  type LiveConnectionStatus,
  type LiveCountdownState,
  type LiveMode,
  type LiveParticipant,
  type LiveQuizQuestion,
  type LiveQuizSummary,
  type LiveRoomSettings,
  type LiveSessionConfig,
  type LiveWaitingParticipant,
  type ServerToClientMessage,
} from './protocol';

// =============================================================================
// Gauss Live — Teacher Authoritative Classroom Store & Media Bridge
// Supports BOTH Local LAN/Offline Mode AND Production VPS (50-200+ LiveKit SFU)
// =============================================================================

export interface LiveTeacherSnapshot {
  status: LiveConnectionStatus;
  mode: LiveMode;
  roomId: string | null;
  roomTitle: string;
  joinUrl: string | null;
  lanUrls: string[];
  qrDataUrl: string | null;
  error: string | null;
  settings: LiveRoomSettings;
  participants: LiveParticipant[];
  waiting: LiveWaitingParticipant[];
  chat: LiveChatMessage[];
  activeQuiz: LiveQuizQuestion | null;
  quizSummary: LiveQuizSummary | null;
  countdown: LiveCountdownState | null;
  lastPickedName: string | null;
  livekitConnected: boolean;
  micEnabled: boolean;
  camEnabled: boolean;
}

type Listener = () => void;

const DEFAULT_SETTINGS: LiveRoomSettings = {
  pin: '',
  waitingRoom: false,
  locked: false,
  chatEnabled: true,
  slowModeSec: 0,
  allowStudentZoom: true,
};

class LiveTeacherStore {
  private listeners = new Set<Listener>();
  private ws: WebSocket | null = null;
  private lkRoom: Room | null = null;
  private unsubBoard: (() => void) | null = null;
  private unsubLiveStrokes: (() => void) | null = null;
  private unsubCasio: (() => void) | null = null;
  private snapshotSyncTimer: number | null = null;
  private lastDocVersion = -1;
  private lastViewportKey = '';
  private lastInstKey = '';
  private lastLiveEmitAt = 0;

  private snapshot: LiveTeacherSnapshot = {
    status: 'idle',
    mode: 'local-lan',
    roomId: null,
    roomTitle: 'Lớp học Toán — Gauss Live',
    joinUrl: null,
    lanUrls: [],
    qrDataUrl: null,
    error: null,
    settings: { ...DEFAULT_SETTINGS },
    participants: [],
    waiting: [],
    chat: [],
    activeQuiz: null,
    quizSummary: null,
    countdown: null,
    lastPickedName: null,
    livekitConnected: false,
    micEnabled: false,
    camEnabled: false,
  };

  public subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getSnapshot = (): LiveTeacherSnapshot => this.snapshot;

  private publish(patch: Partial<LiveTeacherSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const l of this.listeners) l();
  }

  private send(msg: ClientToServerMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public startSession = async (config: LiveSessionConfig): Promise<boolean> => {
    if (this.snapshot.status === 'starting' || this.snapshot.status === 'live') {
      return true;
    }

    this.publish({
      status: 'starting',
      mode: config.mode,
      roomTitle: config.roomTitle.trim() || tr('Lớp học Toán — Gauss Live', 'Math Class — Gauss Live'),
      error: null,
    });

    try {
      const boardSnap = boardStore.getSnapshot();
      const casioMirror = calculatorStore.getMirror();

      let roomId = '';
      let teacherToken = '';
      let wsUrl = '';
      let joinUrl = '';
      let lanUrls: string[] = [];
      let qrDataUrl: string | null = null;
      let livekitUrl: string | null = null;
      let livekitToken: string | null = null;

      if (config.mode === 'local-lan') {
        const api = window.gaussBoard;
        if (!api?.liveStartLocalServer) {
          throw new Error(
            tr(
              'Chế độ mạng nội bộ chỉ hỗ trợ trên ứng dụng Electron.',
              'Local LAN mode is only supported in the Electron desktop app.',
            ),
          );
        }
        const started = await api.liveStartLocalServer({
          roomTitle: config.roomTitle,
          pin: config.pin,
          waitingRoom: config.waitingRoom,
          initialSnapshot: {
            document: boardSnap.document,
            viewport: boardSnap.viewport,
            instruments: boardSnap.instruments,
            casioMirror,
          },
        });
        roomId = started.roomId;
        teacherToken = started.teacherToken;
        wsUrl = started.wsUrl;
        joinUrl = started.joinUrl;
        lanUrls = started.lanUrls;
        qrDataUrl = started.qrDataUrl;
      } else {
        const base = config.serverUrl.trim().replace(/\/+$/, '');
        if (!/^https?:\/\//i.test(base)) {
          throw new Error(
            tr(
              'Nhập địa chỉ máy chủ Gauss Live hợp lệ (vd: https://live.tenmien.vn).',
              'Enter a valid Gauss Live server URL (e.g., https://live.yourdomain.com).',
            ),
          );
        }
        const res = await fetch(`${base}/api/rooms`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(config.teacherSecret.trim()
              ? { Authorization: `Bearer ${config.teacherSecret.trim()}` }
              : {}),
          },
          body: JSON.stringify({
            roomTitle: config.roomTitle,
            pin: config.pin,
            waitingRoom: config.waitingRoom,
            initialSnapshot: {
              document: boardSnap.document,
              viewport: boardSnap.viewport,
              instruments: boardSnap.instruments,
              casioMirror,
            },
          }),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(
            tr(
              `Máy chủ từ chối tạo phòng (${res.status}): ${text || res.statusText}`,
              `Server rejected room creation (${res.status}): ${text || res.statusText}`,
            ),
          );
        }
        const data = (await res.json()) as {
          roomId: string;
          teacherToken: string;
          wsUrl: string;
          joinUrl: string;
          livekitUrl?: string;
          livekitToken?: string;
        };
        roomId = data.roomId;
        teacherToken = data.teacherToken;
        wsUrl = data.wsUrl;
        joinUrl = data.joinUrl;
        lanUrls = [data.joinUrl];
        livekitUrl = data.livekitUrl ?? null;
        livekitToken = data.livekitToken ?? null;
        if (window.gaussBoard?.liveGenerateQr) {
          qrDataUrl = await window.gaussBoard.liveGenerateQr(joinUrl);
        }
      }

      await this.connectTeacherWebSocket(wsUrl, roomId, teacherToken);
      this.attachBoardMirrors();

      this.publish({
        status: 'live',
        roomId,
        joinUrl,
        lanUrls,
        qrDataUrl,
        error: null,
      });

      if (livekitUrl && livekitToken) {
        void this.connectLiveKitTeacher(livekitUrl, livekitToken);
      }

      return true;
    } catch (err) {
      this.publish({
        status: 'error',
        error:
          err instanceof Error
            ? err.message
            : tr('Không thể mở lớp học trực tuyến.', 'Could not start the live classroom.'),
      });
      return false;
    }
  };

  private connectTeacherWebSocket(
    wsUrl: string,
    roomId: string,
    teacherToken: string,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      let settled = false;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'TEACHER_AUTH', roomId, teacherToken }));
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          reject(
            new Error(
              tr(
                'Lỗi kết nối WebSocket tới máy chủ phòng học.',
                'WebSocket connection error to the classroom server.',
              ),
            ),
          );
        }
      };

      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
          if (this.snapshot.status === 'live') {
            this.publish({ status: 'idle', roomId: null, joinUrl: null });
          }
        }
      };

      ws.onmessage = (ev) => {
        let msg: ServerToClientMessage;
        try {
          msg = JSON.parse(String(ev.data)) as ServerToClientMessage;
        } catch {
          return;
        }

        if (msg.type === 'AUTH_OK') {
          if (!settled) {
            settled = true;
            resolve();
          }
          this.publish({
            settings: msg.snapshot.settings,
            participants: msg.snapshot.participants,
            waiting: msg.snapshot.waiting,
            chat: msg.snapshot.chat,
            activeQuiz: msg.snapshot.activeQuiz,
            quizSummary: msg.snapshot.quizSummary,
            countdown: msg.snapshot.countdown,
          });
          return;
        }

        if (msg.type === 'JOIN_REJECTED') {
          if (!settled) {
            settled = true;
            reject(new Error(msg.reason));
          }
          return;
        }

        this.handleServerEvent(msg);
      };
    });
  }

  private handleServerEvent(msg: ServerToClientMessage): void {
    switch (msg.type) {
      case 'EV_PARTICIPANTS':
        this.publish({ participants: msg.participants, waiting: msg.waiting });
        return;

      case 'EV_SETTINGS':
        this.publish({ settings: msg.settings });
        return;

      case 'EV_CHAT':
        this.publish({ chat: [...this.snapshot.chat.slice(-99), msg.message] });
        return;

      case 'EV_QUIZ':
        this.publish({ activeQuiz: msg.activeQuiz, quizSummary: msg.summary });
        return;

      case 'EV_COUNTDOWN':
        this.publish({ countdown: msg.countdown });
        return;

      case 'EV_PICKED_STUDENT':
        this.publish({ lastPickedName: msg.studentName });
        return;

      case 'EV_BOARD_ADD_STROKE':
        // Student authorized stroke committed -> integrate into Teacher canonical boardStore!
        if (msg.authorId !== 'teacher-host') {
          const curPage = boardStore.getPage();
          if (curPage.id === msg.pageId && !curPage.strokes.some((s) => s.id === msg.stroke.id)) {
            boardStore.addStroke(msg.stroke);
          }
        }
        return;
    }
  }

  private attachBoardMirrors(): void {
    this.detachBoardMirrors();
    const initial = boardStore.getSnapshot();
    this.lastDocVersion = initial.document.version;
    this.lastViewportKey = JSON.stringify(initial.viewport);
    this.lastInstKey = JSON.stringify(initial.instruments);

    this.unsubBoard = boardStore.subscribe(() => {
      const snap = boardStore.getSnapshot();
      const vpKey = JSON.stringify(snap.viewport);
      if (vpKey !== this.lastViewportKey) {
        this.lastViewportKey = vpKey;
        this.send({ type: 'BOARD_VIEWPORT', viewport: snap.viewport });
      }
      const instKey = JSON.stringify(snap.instruments);
      if (instKey !== this.lastInstKey) {
        this.lastInstKey = instKey;
        this.send({ type: 'BOARD_INSTRUMENTS', instruments: snap.instruments });
      }
      if (snap.document.version !== this.lastDocVersion) {
        this.lastDocVersion = snap.document.version;
        if (this.snapshotSyncTimer === null) {
          this.snapshotSyncTimer = window.setTimeout(() => {
            this.snapshotSyncTimer = null;
            const latest = boardStore.getSnapshot();
            this.send({
              type: 'BOARD_FULL_SNAPSHOT',
              document: latest.document,
              viewport: latest.viewport,
              instruments: latest.instruments,
              casioMirror: calculatorStore.getMirror(),
            });
          }, 40);
        }
      }
    });

    this.unsubLiveStrokes = boardStore.subscribeLiveStrokes(() => {
      const now = performance.now();
      const live = boardStore.getLiveStrokes().teacher;
      if (live === null) {
        this.send({ type: 'BOARD_LIVE_STROKE', pageId: boardStore.getPage().id, stroke: null });
        return;
      }
      if (now - this.lastLiveEmitAt >= 24) {
        this.lastLiveEmitAt = now;
        this.send({ type: 'BOARD_LIVE_STROKE', pageId: live.pageId, stroke: live.stroke });
      }
    });

    this.unsubCasio = calculatorStore.subscribeMirror((mirror) => {
      this.send({ type: 'BOARD_CASIO', mirror });
    });
  }

  private detachBoardMirrors(): void {
    this.unsubBoard?.();
    this.unsubBoard = null;
    this.unsubLiveStrokes?.();
    this.unsubLiveStrokes = null;
    this.unsubCasio?.();
    this.unsubCasio = null;
    if (this.snapshotSyncTimer !== null) {
      window.clearTimeout(this.snapshotSyncTimer);
      this.snapshotSyncTimer = null;
    }
  }

  private async connectLiveKitTeacher(url: string, token: string): Promise<void> {
    try {
      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
        publishDefaults: {
          dtx: true,
          videoSimulcastLayers: [VideoPresets.h360, VideoPresets.h540],
        },
      });
      this.lkRoom = room;
      await room.connect(url, token);
      this.publish({ livekitConnected: true });
    } catch {
      this.publish({ livekitConnected: false });
    }
  }

  public toggleTeacherMic = async (): Promise<void> => {
    if (!this.lkRoom) return;
    const next = !this.snapshot.micEnabled;
    await this.lkRoom.localParticipant.setMicrophoneEnabled(next);
    this.publish({ micEnabled: next });
  };

  public toggleTeacherCam = async (): Promise<void> => {
    if (!this.lkRoom) return;
    const next = !this.snapshot.camEnabled;
    await this.lkRoom.localParticipant.setCameraEnabled(next);
    this.publish({ camEnabled: next });
  };

  public stopSession = async (): Promise<void> => {
    this.detachBoardMirrors();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    if (this.lkRoom) {
      try {
        await this.lkRoom.disconnect();
      } catch {
        // ignore
      }
      this.lkRoom = null;
    }
    if (this.snapshot.mode === 'local-lan') {
      await window.gaussBoard?.liveStopLocalServer?.();
    }
    this.publish({
      status: 'idle',
      roomId: null,
      joinUrl: null,
      lanUrls: [],
      qrDataUrl: null,
      participants: [],
      waiting: [],
      chat: [],
      activeQuiz: null,
      quizSummary: null,
      countdown: null,
      lastPickedName: null,
      livekitConnected: false,
      micEnabled: false,
      camEnabled: false,
    });
  };

  // Classroom management commands
  public updateSettings = (patch: Partial<LiveRoomSettings>): void => {
    this.send({ type: 'ROOM_UPDATE_SETTINGS', patch });
  };

  public admitWaiting = (ticketId: string): void => {
    this.send({ type: 'ADMIT_WAITING', ticketId });
  };

  public admitAllWaiting = (): void => {
    this.send({ type: 'ADMIT_ALL_WAITING' });
  };

  public rejectWaiting = (ticketId: string): void => {
    this.send({ type: 'REJECT_WAITING', ticketId });
  };

  public grantPen = (studentId: string, enabled: boolean): void => {
    this.send({ type: 'GRANT_PEN', studentId, enabled });
  };

  public grantSpeak = (studentId: string, enabled: boolean): void => {
    this.send({ type: 'GRANT_SPEAK', studentId, enabled });
  };

  public muteChat = (studentId: string, muted: boolean): void => {
    this.send({ type: 'MUTE_CHAT', studentId, muted });
  };

  public lowerHand = (studentId: string): void => {
    this.send({ type: 'LOWER_HAND', studentId });
  };

  public kickStudent = (studentId: string, ban = false): void => {
    this.send({ type: 'KICK_STUDENT', studentId, ban });
  };

  public startQuiz = (
    quiz: Omit<LiveQuizQuestion, 'id' | 'startedAt' | 'closed' | 'revealed'>,
    durationSec?: number,
  ): void => {
    this.send({ type: 'QUIZ_START', quiz, durationSec });
  };

  public closeQuiz = (): void => {
    this.send({ type: 'QUIZ_CLOSE' });
  };

  public revealQuiz = (): void => {
    this.send({ type: 'QUIZ_REVEAL' });
  };

  public clearQuiz = (): void => {
    this.send({ type: 'QUIZ_CLEAR' });
  };

  public setCountdown = (durationSec: number, label?: string): void => {
    const endsAt = Date.now() + durationSec * 1000;
    this.send({
      type: 'COUNTDOWN_SET',
      countdown: { running: true, endsAt, durationSec, label },
    });
  };

  public stopCountdown = (): void => {
    this.send({ type: 'COUNTDOWN_SET', countdown: null });
  };

  public pickRandomStudent = (): LiveParticipant | null => {
    const onlineStudents = this.snapshot.participants.filter(
      (p) => p.role === 'student' && p.online,
    );
    if (onlineStudents.length === 0) return null;
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const chosen = onlineStudents[arr[0] % onlineStudents.length];
    this.send({ type: 'PICK_RANDOM_STUDENT', studentId: chosen.id });
    return chosen;
  };

  public sendChat = (text: string): void => {
    if (!text.trim()) return;
    this.send({ type: 'CHAT_SEND', text: text.trim() });
  };

  public exportAttendanceCsv = async (silentPath?: string) => {
    const csvText = buildAttendanceCsv(this.snapshot.participants);
    if (window.gaussBoard?.liveSaveAttendanceCsv) {
      return window.gaussBoard.liveSaveAttendanceCsv({ csvText, silentPath });
    }
    return { saved: false, canceled: false, filePath: null };
  };
}

export const liveTeacherStore = new LiveTeacherStore();
