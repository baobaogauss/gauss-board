import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';

import { tr } from '../src/core/i18n';
import type {
  BoardDocument,
  MathInstrumentsState,
  ViewportState,
} from '../src/core/types';
import type { CasioMirrorState } from '../src/core/casio/types';
import type {
  ClientToServerMessage,
  LiveChatMessage,
  LiveCountdownState,
  LiveParticipant,
  LiveQuizQuestion,
  LiveQuizSummary,
  LiveRoomSettings,
  LiveRoomSnapshot,
  LiveWaitingParticipant,
  QuizAnswerPayload,
  ServerToClientMessage,
} from '../src/core/live/protocol';

// =============================================================================
// Built-in Local LAN & QA Authoritative Classroom Relay Server (Electron Main)
// Serves dist/live-student.html + WebSocket /ws using the EXACT same protocol
// as the Production Docker VPS Relay (gauss-live-server/).
// =============================================================================

export interface LocalLiveStartOptions {
  roomTitle: string;
  pin: string;
  waitingRoom: boolean;
  port?: number;
  initialSnapshot: {
    document: BoardDocument;
    viewport: ViewportState;
    instruments: MathInstrumentsState;
    casioMirror: CasioMirrorState;
  };
}

export interface LocalLiveStartResult {
  roomId: string;
  teacherToken: string;
  wsUrl: string;
  joinUrl: string;
  lanUrls: string[];
  port: number;
}

interface ClientSession {
  ws: WebSocket;
  role: 'teacher' | 'student' | 'waiting';
  participantId: string;
  ticketId?: string;
  lastChatAt: number;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.json': 'application/json; charset=utf-8',
};

function getLanIPv4Addresses(): string[] {
  const nets = os.networkInterfaces();
  const out: string[] = [];
  for (const list of Object.values(nets)) {
    if (!list) continue;
    for (const iface of list) {
      if (iface.family === 'IPv4' && !iface.internal) {
        out.push(iface.address);
      }
    }
  }
  return out;
}

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}

function computeQuizSummary(
  quiz: LiveQuizQuestion,
  answers: Map<string, QuizAnswerPayload>,
): LiveQuizSummary {
  const choiceCounts: Record<'A' | 'B' | 'C' | 'D', number> = { A: 0, B: 0, C: 0, D: 0 };
  const tfTrueCounts: [number, number, number, number] = [0, 0, 0, 0];
  const tfFalseCounts: [number, number, number, number] = [0, 0, 0, 0];
  const shortMap = new Map<string, number>();

  for (const ans of answers.values()) {
    if (ans.kind === 'multiple-choice') {
      choiceCounts[ans.choice] = (choiceCounts[ans.choice] ?? 0) + 1;
    } else if (ans.kind === 'true-false-four') {
      for (let i = 0; i < 4; i += 1) {
        if (ans.values[i]) tfTrueCounts[i] += 1;
        else tfFalseCounts[i] += 1;
      }
    } else if (ans.kind === 'short-answer') {
      const normalized = ans.text.trim();
      if (normalized) {
        shortMap.set(normalized, (shortMap.get(normalized) ?? 0) + 1);
      }
    }
  }

  const shortAnswers = Array.from(shortMap.entries())
    .map(([text, count]) => ({ text, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);

  return {
    quizId: quiz.id,
    totalResponses: answers.size,
    choiceCounts,
    tfTrueCounts,
    tfFalseCounts,
    shortAnswers,
  };
}

function sanitizeQuizForStudent(quiz: LiveQuizQuestion | null): LiveQuizQuestion | null {
  if (!quiz) return null;
  if (quiz.revealed) return quiz;
  return {
    ...quiz,
    correctChoice: undefined,
    correctTF: undefined,
    correctShort: undefined,
  };
}

export class LocalLiveClassroomServer {
  private server: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private distDir: string;

  private roomId = '';
  private teacherToken = '';
  private roomTitle = 'Lớp học Toán — Gauss Live';
  private port = 0;
  private joinUrl = '';
  private lanUrls: string[] = [];

  private seq = 1;
  private pageEpoch = 1;
  private settings: LiveRoomSettings = {
    pin: '',
    waitingRoom: false,
    locked: false,
    chatEnabled: true,
    slowModeSec: 0,
    allowStudentZoom: true,
  };

  private document!: BoardDocument;
  private viewport!: ViewportState;
  private instruments!: MathInstrumentsState;
  private casioMirror!: CasioMirrorState;

  private participants = new Map<string, LiveParticipant>();
  private waitingMap = new Map<string, { info: LiveWaitingParticipant; ws: WebSocket }>();
  private bannedNames = new Set<string>();
  private clients = new Map<WebSocket, ClientSession>();
  private chat: LiveChatMessage[] = [];
  private activeQuiz: LiveQuizQuestion | null = null;
  private quizAnswers = new Map<string, QuizAnswerPayload>();
  private quizBroadcastTimer: NodeJS.Timeout | null = null;
  private countdown: LiveCountdownState | null = null;
  private lastPickedStudentId: string | null = null;

  constructor(distDir: string) {
    this.distDir = distDir;
  }

  public isRunning(): boolean {
    return this.server !== null;
  }

  public async start(options: LocalLiveStartOptions): Promise<LocalLiveStartResult> {
    if (this.server) {
      await this.stop();
    }

    this.roomId = generateRoomCode();
    this.teacherToken = crypto.randomBytes(24).toString('hex');
    this.roomTitle = options.roomTitle.trim() || tr('Lớp học Toán — Gauss Live', 'Math Class — Gauss Live');
    this.seq = 1;
    this.pageEpoch = 1;
    this.settings = {
      pin: options.pin.trim(),
      waitingRoom: Boolean(options.waitingRoom),
      locked: false,
      chatEnabled: true,
      slowModeSec: 0,
      allowStudentZoom: true,
    };
    this.document = structuredClone(options.initialSnapshot.document);
    this.viewport = { ...options.initialSnapshot.viewport };
    this.instruments = structuredClone(options.initialSnapshot.instruments);
    this.casioMirror = structuredClone(options.initialSnapshot.casioMirror);
    this.participants.clear();
    this.waitingMap.clear();
    this.bannedNames.clear();
    this.clients.clear();
    this.chat = [];
    this.activeQuiz = null;
    this.quizAnswers.clear();
    this.countdown = null;
    this.lastPickedStudentId = null;

    this.server = http.createServer((req, res) => this.handleHttp(req, res));
    this.wss = new WebSocketServer({ server: this.server, path: '/ws', maxPayload: 16 * 1024 * 1024 });
    this.wss.on('connection', (ws) => this.handleWsConnection(ws));

    const requestedPort = options.port ?? 0;
    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(requestedPort, '0.0.0.0', () => resolve());
    });

    const addr = this.server.address();
    this.port = typeof addr === 'object' && addr ? addr.port : 3880;
    const lanIps = getLanIPv4Addresses();
    this.lanUrls = lanIps.map((ip) => `http://${ip}:${this.port}/join/${this.roomId}`);
    this.joinUrl = this.lanUrls[0] ?? `http://127.0.0.1:${this.port}/join/${this.roomId}`;

    return {
      roomId: this.roomId,
      teacherToken: this.teacherToken,
      wsUrl: `ws://127.0.0.1:${this.port}/ws`,
      joinUrl: this.joinUrl,
      lanUrls: [
        ...this.lanUrls,
        `http://127.0.0.1:${this.port}/join/${this.roomId}`,
      ],
      port: this.port,
    };
  }

  public async stop(): Promise<void> {
    if (this.quizBroadcastTimer) {
      clearTimeout(this.quizBroadcastTimer);
      this.quizBroadcastTimer = null;
    }
    if (this.wss) {
      this.broadcastAll({ type: 'ROOM_ENDED' });
      for (const client of this.wss.clients) {
        try {
          client.close();
        } catch {
          // ignore
        }
      }
      await new Promise<void>((resolve) => this.wss!.close(() => resolve()));
      this.wss = null;
    }
    if (this.server) {
      await new Promise<void>((resolve) => this.server!.close(() => resolve()));
      this.server = null;
    }
    this.clients.clear();
    this.waitingMap.clear();
  }

  private handleHttp(req: http.IncomingMessage, res: http.ServerResponse): void {
    const urlPath = (req.url || '/').split('?')[0];

    if (urlPath === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, roomId: this.roomId, participants: this.participants.size }));
      return;
    }

    // Serve Student SPA for / or /join/:roomId (never intercept asset files!)
    if (urlPath === '/' || /^\/join\/[A-Za-z0-9_-]+\/?$/.test(urlPath)) {
      const htmlPath = path.join(this.distDir, 'live-student.html');
      if (fs.existsSync(htmlPath)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        fs.createReadStream(htmlPath).pipe(res);
      } else {
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Gauss Live Student bundle not built yet. Run npm run build.');
      }
      return;
    }

    // Serve static assets cleanly from dist/ (also normalize /join/assets/... -> /assets/...)
    const normalizedUrl = urlPath.replace(/^\/join\/assets\//, '/assets/');
    const safeRel = path.normalize(normalizedUrl).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
    const assetPath = path.join(this.distDir, safeRel);
    if (assetPath.startsWith(this.distDir) && fs.existsSync(assetPath) && fs.statSync(assetPath).isFile()) {
      const ext = path.extname(assetPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
      fs.createReadStream(assetPath).pipe(res);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
  }

  private send(ws: WebSocket, msg: ServerToClientMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private broadcastAll(msg: ServerToClientMessage, exclude?: WebSocket): void {
    const raw = JSON.stringify(msg);
    for (const [ws, session] of this.clients.entries()) {
      if (session.role === 'waiting' || ws === exclude) continue;
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(raw);
      }
    }
  }

  private broadcastParticipants(): void {
    const participants = Array.from(this.participants.values());
    const waiting = Array.from(this.waitingMap.values()).map((w) => w.info);
    this.broadcastAll({ type: 'EV_PARTICIPANTS', participants, waiting });
  }

  private broadcastQuiz(immediate = false): void {
    const flush = () => {
      this.quizBroadcastTimer = null;
      const summary = this.activeQuiz
        ? computeQuizSummary(this.activeQuiz, this.quizAnswers)
        : null;
      for (const [ws, session] of this.clients.entries()) {
        if (session.role === 'waiting' || ws.readyState !== WebSocket.OPEN) continue;
        const quizPayload =
          session.role === 'teacher'
            ? this.activeQuiz
            : sanitizeQuizForStudent(this.activeQuiz);
        this.send(ws, { type: 'EV_QUIZ', activeQuiz: quizPayload, summary });
      }
    };
    if (immediate) {
      if (this.quizBroadcastTimer) {
        clearTimeout(this.quizBroadcastTimer);
        this.quizBroadcastTimer = null;
      }
      flush();
      return;
    }
    if (!this.quizBroadcastTimer) {
      this.quizBroadcastTimer = setTimeout(flush, 120);
    }
  }

  private buildSnapshot(forRole: 'teacher' | 'student'): LiveRoomSnapshot {
    const quizSummary = this.activeQuiz
      ? computeQuizSummary(this.activeQuiz, this.quizAnswers)
      : null;
    return {
      roomId: this.roomId,
      roomTitle: this.roomTitle,
      joinUrl: this.joinUrl,
      lanUrls: this.lanUrls,
      mode: 'local-lan',
      seq: this.seq,
      pageEpoch: this.pageEpoch,
      settings: { ...this.settings },
      document: this.document,
      viewport: this.viewport,
      instruments: this.instruments,
      casioMirror: this.casioMirror,
      participants: Array.from(this.participants.values()),
      waiting: forRole === 'teacher' ? Array.from(this.waitingMap.values()).map((w) => w.info) : [],
      chat: this.chat.slice(-100),
      activeQuiz: forRole === 'teacher' ? this.activeQuiz : sanitizeQuizForStudent(this.activeQuiz),
      quizSummary,
      countdown: this.countdown,
      lastPickedStudentId: this.lastPickedStudentId,
      livekitUrl: null,
    };
  }

  private admitStudentSocket(
    ws: WebSocket,
    name: string,
    resumeId?: string,
  ): void {
    const now = Date.now();
    let participant = resumeId ? this.participants.get(resumeId) : undefined;
    if (participant) {
      participant.online = true;
      participant.lastSeenAt = now;
      participant.reconnectCount += 1;
    } else {
      const id = `stu-${crypto.randomUUID().slice(0, 8)}`;
      participant = {
        id,
        name,
        role: 'student',
        online: true,
        handRaised: false,
        canDraw: false,
        canSpeak: false,
        chatMuted: false,
        joinedAt: now,
        lastSeenAt: now,
        totalMinutes: 1,
        reconnectCount: 0,
        quizResponses: 0,
      };
      this.participants.set(id, participant);
    }

    this.clients.set(ws, {
      ws,
      role: 'student',
      participantId: participant.id,
      lastChatAt: 0,
    });

    this.send(ws, {
      type: 'AUTH_OK',
      participantId: participant.id,
      role: 'student',
      snapshot: this.buildSnapshot('student'),
    });
    this.broadcastParticipants();
  }

  private handleWsConnection(ws: WebSocket): void {
    ws.on('message', (raw) => {
      let msg: ClientToServerMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientToServerMessage;
      } catch {
        return;
      }
      this.handleMessage(ws, msg);
    });

    ws.on('close', () => {
      const session = this.clients.get(ws);
      if (!session) return;
      this.clients.delete(ws);
      if (session.role === 'waiting' && session.ticketId) {
        this.waitingMap.delete(session.ticketId);
        this.broadcastParticipants();
        return;
      }
      const p = this.participants.get(session.participantId);
      if (p) {
        p.online = false;
        p.lastSeenAt = Date.now();
        p.totalMinutes = Math.max(1, Math.round((p.lastSeenAt - p.joinedAt) / 60000));
        this.broadcastParticipants();
      }
    });
  }

  private handleMessage(ws: WebSocket, msg: ClientToServerMessage): void {
    if (msg.type === 'PING') {
      this.send(ws, { type: 'PONG', t: msg.t, serverNow: Date.now() });
      return;
    }

    // Teacher authentication
    if (msg.type === 'TEACHER_AUTH') {
      if (msg.roomId !== this.roomId || msg.teacherToken !== this.teacherToken) {
        this.send(ws, {
          type: 'JOIN_REJECTED',
          reason: tr('Mã xác thực giáo viên không hợp lệ.', 'Invalid teacher authentication token.'),
        });
        return;
      }
      const teacherId = 'teacher-host';
      const now = Date.now();
      this.participants.set(teacherId, {
        id: teacherId,
        name: tr('Giáo viên', 'Teacher'),
        role: 'teacher',
        online: true,
        handRaised: false,
        canDraw: true,
        canSpeak: true,
        chatMuted: false,
        joinedAt: now,
        lastSeenAt: now,
        totalMinutes: 1,
        reconnectCount: 0,
        quizResponses: 0,
      });
      this.clients.set(ws, { ws, role: 'teacher', participantId: teacherId, lastChatAt: 0 });
      this.send(ws, {
        type: 'AUTH_OK',
        participantId: teacherId,
        role: 'teacher',
        snapshot: this.buildSnapshot('teacher'),
      });
      this.broadcastParticipants();
      return;
    }

    // Student join
    if (msg.type === 'STUDENT_JOIN') {
      if (msg.roomId.toUpperCase() !== this.roomId.toUpperCase()) {
        this.send(ws, {
          type: 'JOIN_REJECTED',
          reason: tr('Mã phòng không tồn tại hoặc lớp đã kết thúc.', 'Room code not found or the class has ended.'),
        });
        return;
      }
      const cleanName = msg.name.trim().slice(0, 48);
      if (!cleanName) {
        this.send(ws, {
          type: 'JOIN_REJECTED',
          reason: tr('Vui lòng nhập họ tên để vào lớp.', 'Please enter your name to join the class.'),
        });
        return;
      }
      if (this.bannedNames.has(cleanName.toLowerCase())) {
        this.send(ws, {
          type: 'JOIN_REJECTED',
          reason: tr('Bạn đã bị mời khỏi phòng học này.', 'You have been removed from this classroom.'),
        });
        return;
      }
      if (this.settings.locked && !msg.resumeParticipantId) {
        this.send(ws, {
          type: 'JOIN_REJECTED',
          reason: tr('Phòng học hiện đang khóa.', 'This classroom is currently locked.'),
        });
        return;
      }
      if (this.settings.pin && (msg.pin ?? '').trim() !== this.settings.pin) {
        this.send(ws, {
          type: 'JOIN_REJECTED',
          reason: tr('Mã PIN phòng học chưa chính xác.', 'Incorrect classroom PIN.'),
        });
        return;
      }
      if (this.settings.waitingRoom && !msg.resumeParticipantId) {
        const ticketId = `wt-${crypto.randomUUID().slice(0, 8)}`;
        const info: LiveWaitingParticipant = {
          ticketId,
          name: cleanName,
          requestedAt: Date.now(),
        };
        this.waitingMap.set(ticketId, { info, ws });
        this.clients.set(ws, { ws, role: 'waiting', participantId: ticketId, ticketId, lastChatAt: 0 });
        this.send(ws, { type: 'WAITING_ROOM', ticketId, roomTitle: this.roomTitle });
        this.broadcastParticipants();
        return;
      }
      this.admitStudentSocket(ws, cleanName, msg.resumeParticipantId);
      return;
    }

    const session = this.clients.get(ws);
    if (!session || session.role === 'waiting') return;

    const participant = this.participants.get(session.participantId);
    if (participant) {
      participant.lastSeenAt = Date.now();
    }

    // Chat (both Teacher & Student)
    if (msg.type === 'CHAT_SEND') {
      const text = msg.text.trim().slice(0, 500);
      if (!text) return;
      if (session.role === 'student') {
        if (!this.settings.chatEnabled || participant?.chatMuted) return;
        const slowMs = this.settings.slowModeSec * 1000;
        if (slowMs > 0 && Date.now() - session.lastChatAt < slowMs) return;
      }
      session.lastChatAt = Date.now();
      const chatMsg: LiveChatMessage = {
        id: `cm-${crypto.randomUUID().slice(0, 8)}`,
        authorId: session.participantId,
        authorName: participant?.name ?? tr('Học sinh', 'Student'),
        authorRole: session.role,
        text,
        timestamp: Date.now(),
      };
      this.chat.push(chatMsg);
      if (this.chat.length > 200) this.chat.shift();
      this.broadcastAll({ type: 'EV_CHAT', message: chatMsg });
      return;
    }

    // Student-only actions
    if (session.role === 'student') {
      if (msg.type === 'STUDENT_HAND_RAISE' && participant) {
        participant.handRaised = Boolean(msg.raised);
        participant.handRaisedAt = msg.raised ? Date.now() : undefined;
        this.broadcastParticipants();
        return;
      }
      if (msg.type === 'STUDENT_QUIZ_SUBMIT' && this.activeQuiz && !this.activeQuiz.closed) {
        if (msg.quizId === this.activeQuiz.id) {
          const isFirst = !this.quizAnswers.has(session.participantId);
          this.quizAnswers.set(session.participantId, msg.answer);
          if (isFirst && participant) {
            participant.quizResponses += 1;
          }
          this.broadcastQuiz();
          if (isFirst) this.broadcastParticipants();
        }
        return;
      }
      if (msg.type === 'STUDENT_STROKE_LIVE' && participant?.canDraw) {
        this.broadcastAll(
          { type: 'EV_BOARD_LIVE_STROKE', pageId: msg.pageId, stroke: msg.stroke, authorId: session.participantId },
          ws,
        );
        return;
      }
      if (msg.type === 'STUDENT_STROKE_COMMIT' && participant?.canDraw) {
        const page = this.document.pages.find((p) => p.id === msg.pageId);
        if (page) {
          page.strokes.push(msg.stroke);
          this.seq += 1;
          this.broadcastAll({
            type: 'EV_BOARD_ADD_STROKE',
            seq: this.seq,
            pageId: msg.pageId,
            stroke: msg.stroke,
            authorId: session.participantId,
          });
        }
        return;
      }
      return;
    }

    // Teacher-only authoritative commands
    switch (msg.type) {
      case 'BOARD_FULL_SNAPSHOT': {
        this.seq += 1;
        this.document = structuredClone(msg.document);
        this.viewport = { ...msg.viewport };
        this.instruments = structuredClone(msg.instruments);
        this.casioMirror = structuredClone(msg.casioMirror);
        const studentSnap = this.buildSnapshot('student');
        this.broadcastAll({ type: 'SEQ_SNAPSHOT', snapshot: studentSnap }, ws);
        return;
      }
      case 'BOARD_ADD_STROKE': {
        const page = this.document.pages.find((p) => p.id === msg.pageId);
        if (page && !page.strokes.some((s) => s.id === msg.stroke.id)) {
          page.strokes.push(msg.stroke);
        }
        this.seq += 1;
        this.broadcastAll(
          { type: 'EV_BOARD_ADD_STROKE', seq: this.seq, pageId: msg.pageId, stroke: msg.stroke, authorId: session.participantId },
          ws,
        );
        return;
      }
      case 'BOARD_REMOVE_STROKES': {
        const ids = new Set(msg.strokeIds);
        const page = this.document.pages.find((p) => p.id === msg.pageId);
        if (page) {
          page.strokes = page.strokes.filter((s) => !ids.has(s.id));
        }
        this.seq += 1;
        this.broadcastAll(
          { type: 'EV_BOARD_REMOVE_STROKES', seq: this.seq, pageId: msg.pageId, strokeIds: msg.strokeIds },
          ws,
        );
        return;
      }
      case 'BOARD_LIVE_STROKE': {
        this.broadcastAll(
          { type: 'EV_BOARD_LIVE_STROKE', pageId: msg.pageId, stroke: msg.stroke, authorId: session.participantId },
          ws,
        );
        return;
      }
      case 'BOARD_VIEWPORT': {
        this.viewport = { ...msg.viewport };
        this.broadcastAll({ type: 'EV_BOARD_VIEWPORT', viewport: this.viewport }, ws);
        return;
      }
      case 'BOARD_INSTRUMENTS': {
        this.instruments = structuredClone(msg.instruments);
        this.broadcastAll({ type: 'EV_BOARD_INSTRUMENTS', instruments: this.instruments }, ws);
        return;
      }
      case 'BOARD_CASIO': {
        this.casioMirror = structuredClone(msg.mirror);
        this.broadcastAll({ type: 'EV_BOARD_CASIO', mirror: this.casioMirror }, ws);
        return;
      }
      case 'BOARD_CLEAR_PAGE': {
        const page = this.document.pages.find((p) => p.id === msg.pageId);
        if (page) {
          page.strokes = [];
          page.images = [];
          page.geometryObjects = [];
          page.latexNodes = [];
        }
        this.seq += 1;
        this.pageEpoch += 1;
        this.broadcastAll(
          { type: 'EV_BOARD_CLEAR_PAGE', seq: this.seq, pageId: msg.pageId, pageEpoch: this.pageEpoch },
          ws,
        );
        return;
      }
      case 'BOARD_LASER': {
        this.broadcastAll({ type: 'EV_BOARD_LASER', x: msg.x, y: msg.y, visible: msg.visible }, ws);
        return;
      }
      case 'ROOM_UPDATE_SETTINGS': {
        this.settings = { ...this.settings, ...msg.patch };
        this.broadcastAll({ type: 'EV_SETTINGS', settings: this.settings });
        return;
      }
      case 'ADMIT_WAITING': {
        const entry = this.waitingMap.get(msg.ticketId);
        if (entry) {
          this.waitingMap.delete(msg.ticketId);
          this.admitStudentSocket(entry.ws, entry.info.name);
        }
        return;
      }
      case 'ADMIT_ALL_WAITING': {
        const all = Array.from(this.waitingMap.entries());
        this.waitingMap.clear();
        for (const [, entry] of all) {
          this.admitStudentSocket(entry.ws, entry.info.name);
        }
        return;
      }
      case 'REJECT_WAITING': {
        const entry = this.waitingMap.get(msg.ticketId);
        if (entry) {
          this.waitingMap.delete(msg.ticketId);
          this.send(entry.ws, {
            type: 'JOIN_REJECTED',
            reason: tr('Giáo viên chưa duyệt vào lớp.', 'The teacher did not admit you to the class.'),
          });
          entry.ws.close();
          this.broadcastParticipants();
        }
        return;
      }
      case 'GRANT_PEN': {
        const target = this.participants.get(msg.studentId);
        if (target && target.role === 'student') {
          target.canDraw = Boolean(msg.enabled);
          this.notifyStudentPermissions(target);
          this.broadcastParticipants();
        }
        return;
      }
      case 'GRANT_SPEAK': {
        const target = this.participants.get(msg.studentId);
        if (target && target.role === 'student') {
          target.canSpeak = Boolean(msg.enabled);
          if (msg.enabled) target.handRaised = false;
          this.notifyStudentPermissions(target);
          this.broadcastParticipants();
        }
        return;
      }
      case 'MUTE_CHAT': {
        const target = this.participants.get(msg.studentId);
        if (target && target.role === 'student') {
          target.chatMuted = Boolean(msg.muted);
          this.notifyStudentPermissions(target);
          this.broadcastParticipants();
        }
        return;
      }
      case 'LOWER_HAND': {
        const target = this.participants.get(msg.studentId);
        if (target) {
          target.handRaised = false;
          this.broadcastParticipants();
        }
        return;
      }
      case 'KICK_STUDENT': {
        const target = this.participants.get(msg.studentId);
        if (target && target.role === 'student') {
          target.online = false;
          if (msg.ban) this.bannedNames.add(target.name.toLowerCase());
          for (const [cws, sess] of this.clients.entries()) {
            if (sess.participantId === msg.studentId) {
              this.send(cws, {
                type: 'KICKED',
                reason: tr('Giáo viên đã mời bạn ra khỏi lớp.', 'The teacher removed you from the class.'),
              });
              cws.close();
            }
          }
          this.broadcastParticipants();
        }
        return;
      }
      case 'QUIZ_START': {
        const now = Date.now();
        this.activeQuiz = {
          ...msg.quiz,
          id: `qz-${crypto.randomUUID().slice(0, 8)}`,
          startedAt: now,
          endsAt: msg.durationSec ? now + msg.durationSec * 1000 : undefined,
          closed: false,
          revealed: false,
        };
        this.quizAnswers.clear();
        this.broadcastQuiz(true);
        return;
      }
      case 'QUIZ_CLOSE': {
        if (this.activeQuiz) {
          this.activeQuiz = { ...this.activeQuiz, closed: true };
          this.broadcastQuiz(true);
        }
        return;
      }
      case 'QUIZ_REVEAL': {
        if (this.activeQuiz) {
          this.activeQuiz = { ...this.activeQuiz, closed: true, revealed: true };
          this.broadcastQuiz(true);
        }
        return;
      }
      case 'QUIZ_CLEAR': {
        this.activeQuiz = null;
        this.quizAnswers.clear();
        this.broadcastQuiz(true);
        return;
      }
      case 'COUNTDOWN_SET': {
        this.countdown = msg.countdown;
        this.broadcastAll({ type: 'EV_COUNTDOWN', countdown: this.countdown });
        return;
      }
      case 'PICK_RANDOM_STUDENT': {
        const target = this.participants.get(msg.studentId);
        if (target) {
          this.lastPickedStudentId = target.id;
          this.broadcastAll({
            type: 'EV_PICKED_STUDENT',
            studentId: target.id,
            studentName: target.name,
          });
        }
        return;
      }
    }
  }

  private notifyStudentPermissions(p: LiveParticipant): void {
    for (const [cws, sess] of this.clients.entries()) {
      if (sess.participantId === p.id) {
        this.send(cws, {
          type: 'EV_MY_PERMISSIONS',
          canDraw: p.canDraw,
          canSpeak: p.canSpeak,
          chatMuted: p.chatMuted,
        });
      }
    }
  }
}
