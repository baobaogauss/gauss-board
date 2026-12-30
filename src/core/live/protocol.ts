import { getLocale, type Locale } from '../i18n';
import type {
  BoardDocument,
  MathInstrumentsState,
  StrokeItem,
  ViewportState,
} from '../types';
import type { CasioMirrorState } from '../casio/types';

// =============================================================================
// Gauss Live — Shared Classroom & Vector Board Protocol (50–200+ Students)
// Shared by: Teacher Electron App, Student Browser App, Local LAN Relay & VPS Relay
// =============================================================================

export type LiveMode = 'local-lan' | 'cloud-vps';

export type LiveConnectionStatus = 'idle' | 'starting' | 'live' | 'reconnecting' | 'error';

export type QuizKind = 'multiple-choice' | 'true-false-four' | 'short-answer';

export interface LiveQuizQuestion {
  id: string;
  kind: QuizKind;
  prompt: string;
  /** For 'true-false-four': 4 statements a), b), c), d) */
  statements?: readonly [string, string, string, string];
  /** Optional correct answer revealed only after teacher ends/reveals quiz */
  correctChoice?: 'A' | 'B' | 'C' | 'D';
  correctTF?: readonly [boolean, boolean, boolean, boolean];
  correctShort?: string;
  startedAt: number;
  endsAt?: number;
  closed: boolean;
  revealed: boolean;
}

export type QuizAnswerPayload =
  | { kind: 'multiple-choice'; choice: 'A' | 'B' | 'C' | 'D' }
  | { kind: 'true-false-four'; values: readonly [boolean, boolean, boolean, boolean] }
  | { kind: 'short-answer'; text: string };

export interface LiveQuizSummary {
  quizId: string;
  totalResponses: number;
  choiceCounts: Record<'A' | 'B' | 'C' | 'D', number>;
  tfTrueCounts: [number, number, number, number];
  tfFalseCounts: [number, number, number, number];
  shortAnswers: Array<{ text: string; count: number }>;
}

export interface LiveParticipant {
  id: string;
  name: string;
  role: 'teacher' | 'student';
  online: boolean;
  handRaised: boolean;
  handRaisedAt?: number;
  canDraw: boolean;
  canSpeak: boolean;
  chatMuted: boolean;
  joinedAt: number;
  lastSeenAt: number;
  totalMinutes: number;
  reconnectCount: number;
  quizResponses: number;
}

export interface LiveWaitingParticipant {
  ticketId: string;
  name: string;
  requestedAt: number;
}

export interface LiveChatMessage {
  id: string;
  authorId: string;
  authorName: string;
  authorRole: 'teacher' | 'student';
  text: string;
  timestamp: number;
}

export interface LiveCountdownState {
  running: boolean;
  endsAt: number;
  durationSec: number;
  label?: string;
}

export interface LiveRoomSettings {
  pin: string;
  waitingRoom: boolean;
  locked: boolean;
  chatEnabled: boolean;
  slowModeSec: number;
  allowStudentZoom: boolean;
}

export interface LiveRoomSnapshot {
  roomId: string;
  roomTitle: string;
  joinUrl: string;
  lanUrls: string[];
  mode: LiveMode;
  seq: number;
  pageEpoch: number;
  settings: LiveRoomSettings;
  document: BoardDocument;
  viewport: ViewportState;
  instruments: MathInstrumentsState;
  casioMirror: CasioMirrorState;
  participants: LiveParticipant[];
  waiting: LiveWaitingParticipant[];
  chat: LiveChatMessage[];
  activeQuiz: LiveQuizQuestion | null;
  quizSummary: LiveQuizSummary | null;
  countdown: LiveCountdownState | null;
  lastPickedStudentId: string | null;
  livekitUrl: string | null;
}

export interface LiveSessionConfig {
  mode: LiveMode;
  roomTitle: string;
  pin: string;
  waitingRoom: boolean;
  /** For 'cloud-vps' mode: e.g. https://live.gaussboard.vn */
  serverUrl: string;
  /** Optional teacher auth token configured on the VPS relay */
  teacherSecret: string;
}

// -----------------------------------------------------------------------------
// WebSocket Wire Messages (Teacher <-> Relay <-> 200+ Student Browsers)
// -----------------------------------------------------------------------------

export type ClientToServerMessage =
  // Teacher handshake & authoritative board mutations
  | { type: 'TEACHER_AUTH'; roomId: string; teacherToken: string }
  | {
      type: 'BOARD_FULL_SNAPSHOT';
      document: BoardDocument;
      viewport: ViewportState;
      instruments: MathInstrumentsState;
      casioMirror: CasioMirrorState;
    }
  | { type: 'BOARD_ADD_STROKE'; pageId: string; stroke: StrokeItem }
  | { type: 'BOARD_REMOVE_STROKES'; pageId: string; strokeIds: string[] }
  | { type: 'BOARD_LIVE_STROKE'; pageId: string; stroke: StrokeItem | null }
  | { type: 'BOARD_VIEWPORT'; viewport: ViewportState }
  | { type: 'BOARD_INSTRUMENTS'; instruments: MathInstrumentsState }
  | { type: 'BOARD_CASIO'; mirror: CasioMirrorState }
  | { type: 'BOARD_CLEAR_PAGE'; pageId: string }
  | { type: 'BOARD_LASER'; x: number; y: number; visible: boolean }
  // Teacher classroom management commands
  | { type: 'ROOM_UPDATE_SETTINGS'; patch: Partial<LiveRoomSettings> }
  | { type: 'ADMIT_WAITING'; ticketId: string }
  | { type: 'REJECT_WAITING'; ticketId: string }
  | { type: 'ADMIT_ALL_WAITING' }
  | { type: 'GRANT_PEN'; studentId: string; enabled: boolean }
  | { type: 'GRANT_SPEAK'; studentId: string; enabled: boolean }
  | { type: 'MUTE_CHAT'; studentId: string; muted: boolean }
  | { type: 'KICK_STUDENT'; studentId: string; ban?: boolean }
  | { type: 'LOWER_HAND'; studentId: string }
  | { type: 'QUIZ_START'; quiz: Omit<LiveQuizQuestion, 'id' | 'startedAt' | 'closed' | 'revealed'>; durationSec?: number }
  | { type: 'QUIZ_CLOSE' }
  | { type: 'QUIZ_REVEAL' }
  | { type: 'QUIZ_CLEAR' }
  | { type: 'COUNTDOWN_SET'; countdown: LiveCountdownState | null }
  | { type: 'PICK_RANDOM_STUDENT'; studentId: string }
  | { type: 'CHAT_SEND'; text: string }
  // Student handshake & interactions
  | { type: 'STUDENT_JOIN'; roomId: string; name: string; pin?: string; resumeParticipantId?: string }
  | { type: 'STUDENT_HAND_RAISE'; raised: boolean }
  | { type: 'STUDENT_QUIZ_SUBMIT'; quizId: string; answer: QuizAnswerPayload }
  | { type: 'STUDENT_STROKE_LIVE'; pageId: string; stroke: StrokeItem | null }
  | { type: 'STUDENT_STROKE_COMMIT'; pageId: string; stroke: StrokeItem }
  | { type: 'PING'; t: number };

export type ServerToClientMessage =
  | { type: 'AUTH_OK'; participantId: string; role: 'teacher' | 'student'; livekitToken?: string; livekitUrl?: string; snapshot: LiveRoomSnapshot }
  | { type: 'WAITING_ROOM'; ticketId: string; roomTitle: string }
  | { type: 'JOIN_REJECTED'; reason: string }
  | { type: 'KICKED'; reason: string }
  | { type: 'ROOM_ENDED' }
  | { type: 'SEQ_SNAPSHOT'; snapshot: LiveRoomSnapshot }
  | { type: 'EV_BOARD_ADD_STROKE'; seq: number; pageId: string; stroke: StrokeItem; authorId: string }
  | { type: 'EV_BOARD_REMOVE_STROKES'; seq: number; pageId: string; strokeIds: string[] }
  | { type: 'EV_BOARD_LIVE_STROKE'; pageId: string; stroke: StrokeItem | null; authorId: string }
  | { type: 'EV_BOARD_VIEWPORT'; viewport: ViewportState }
  | { type: 'EV_BOARD_INSTRUMENTS'; instruments: MathInstrumentsState }
  | { type: 'EV_BOARD_CASIO'; mirror: CasioMirrorState }
  | { type: 'EV_BOARD_CLEAR_PAGE'; seq: number; pageId: string; pageEpoch: number }
  | { type: 'EV_BOARD_LASER'; x: number; y: number; visible: boolean }
  | { type: 'EV_PARTICIPANTS'; participants: LiveParticipant[]; waiting: LiveWaitingParticipant[] }
  | { type: 'EV_SETTINGS'; settings: LiveRoomSettings }
  | { type: 'EV_CHAT'; message: LiveChatMessage }
  | { type: 'EV_QUIZ'; activeQuiz: LiveQuizQuestion | null; summary: LiveQuizSummary | null }
  | { type: 'EV_COUNTDOWN'; countdown: LiveCountdownState | null }
  | { type: 'EV_PICKED_STUDENT'; studentId: string; studentName: string }
  | { type: 'EV_MY_PERMISSIONS'; canDraw: boolean; canSpeak: boolean; chatMuted: boolean; livekitToken?: string }
  | { type: 'PONG'; t: number; serverNow: number };

/** Format safe CSV with UTF-8 BOM for Excel compatibility (prevents formula injection). */
export function buildAttendanceCsv(
  participants: readonly LiveParticipant[],
  locale: Locale = getLocale(),
): string {
  const escape = (raw: string): string => {
    const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const fmtTime = (ms: number): string => {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  };
  const isEn = locale === 'en';
  const header = isEn
    ? 'No,FullName,Status,JoinedAt,LastSeen,TotalMinutes,ReconnectCount,QuizResponses'
    : 'STT,HoTen,TrangThai,VaoLop,LanCuoi,TongPhut,SoLanKetNoiLai,SoCauTraLoiQuiz';
  const students = participants.filter((p) => p.role === 'student');
  const rows = students.map((s, idx) =>
    [
      idx + 1,
      escape(s.name),
      escape(s.online ? (isEn ? 'Online' : 'Đang học') : (isEn ? 'Left' : 'Đã thoát')),
      escape(fmtTime(s.joinedAt)),
      escape(fmtTime(s.lastSeenAt)),
      Math.max(1, Math.round((s.lastSeenAt - s.joinedAt) / 60000)),
      s.reconnectCount,
      s.quizResponses,
    ].join(','),
  );
  return '\uFEFF' + [header, ...rows].join('\r\n');
}
