import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Hand,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  PenLine,
  Send,
  Timer,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  ZoomIn,
} from 'lucide-react';
import { Room, RoomEvent, Track, type RemoteTrack } from 'livekit-client';

import { getLocale, setLocale, tr, useLocale, type Locale } from '../../core/i18n';
import type {
  LiveChatMessage,
  LiveCountdownState,
  LiveParticipant,
  LiveQuizQuestion,
  LiveQuizSummary,
  LiveRoomSnapshot,
  QuizAnswerPayload,
  ServerToClientMessage,
} from '../../core/live/protocol';
import type { StrokeItem } from '../../core/types';
import { StudentBoardCanvas } from './StudentBoardCanvas';

function translateServerReason(reason: string, locale: Locale): string {
  if (locale !== 'en') return reason;
  const map: Array<[RegExp, string]> = [
    [/mã phòng không tồn tại|lớp đã kết thúc/i, 'Room code not found or the class has ended.'],
    [/vui lòng nhập họ tên/i, 'Please enter your full name to join the class.'],
    [/bị mời khỏi phòng|mời bạn ra khỏi lớp/i, 'You have been removed from this classroom by the teacher.'],
    [/phòng học hiện đang khóa/i, 'This classroom is currently locked.'],
    [/mã pin.*chưa chính xác|sai mã pin/i, 'Incorrect classroom PIN.'],
    [/giáo viên chưa duyệt/i, 'The teacher did not admit you to the class.'],
    [/mã xác thực giáo viên không hợp lệ/i, 'Invalid teacher authentication token.'],
    [/buổi học đã kết thúc/i, 'The class has ended. Thank you for joining!'],
  ];
  for (const [rx, en] of map) {
    if (rx.test(reason)) return en;
  }
  return reason;
}

function LocaleSwitchPill({ locale }: { locale: Locale }) {
  return (
    <div
      id="student-locale-toggle"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        borderRadius: 8,
        border: '1px solid rgba(148,163,184,0.32)',
        background: 'rgba(15,23,42,0.85)',
        overflow: 'hidden',
        flexShrink: 0,
      }}
    >
      {(['vi', 'en'] as const).map((loc) => (
        <button
          key={loc}
          type="button"
          onClick={() => setLocale(loc)}
          style={{
            padding: '3px 7px',
            border: 0,
            background: locale === loc ? '#2563eb' : 'transparent',
            color: locale === loc ? '#ffffff' : '#94a3b8',
            fontSize: 11,
            fontWeight: 700,
            cursor: 'pointer',
            lineHeight: 1.2,
          }}
        >
          {loc.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

function parseRoomIdFromUrl(): string {
  const m = window.location.pathname.match(/\/join\/([A-Za-z0-9_-]+)/i);
  if (m) return m[1].toUpperCase();
  const q = new URLSearchParams(window.location.search).get('room');
  return (q ?? '').toUpperCase();
}

function getWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function StudentApp() {
  const locale = useLocale();
  const [roomId, setRoomId] = useState(parseRoomIdFromUrl);
  const [name, setName] = useState(() => localStorage.getItem('gauss_live_name') ?? '');
  const [pin, setPin] = useState('');
  const [stage, setStage] = useState<'join' | 'waiting' | 'in-room' | 'ended'>('join');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [waitingRoomTitle, setWaitingRoomTitle] = useState('');

  const [participantId, setParticipantId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<LiveRoomSnapshot | null>(null);
  const [liveStrokes, setLiveStrokes] = useState<Map<string, { pageId: string; stroke: StrokeItem }>>(
    () => new Map(),
  );
  const [laser, setLaser] = useState({ x: 0, y: 0, visible: false });

  const [canDraw, setCanDraw] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);
  const [chatMuted, setChatMuted] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [followTeacher, setFollowTeacher] = useState(true);
  const [penColor, setPenColor] = useState('#ef4444');
  const [penSize, setPenSize] = useState(5);

  const [chatOpen, setChatOpen] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [pickedBanner, setPickedBanner] = useState<string | null>(null);
  const [countdownLeftSec, setCountdownLeftSec] = useState<number | null>(null);

  // Quiz state
  const [quizChoice, setQuizChoice] = useState<'A' | 'B' | 'C' | 'D' | null>(null);
  const [quizTF, setQuizTF] = useState<[boolean, boolean, boolean, boolean]>([true, true, true, true]);
  const [quizShort, setQuizShort] = useState('');
  const [quizSubmittedId, setQuizSubmittedId] = useState<string | null>(null);

  // LiveKit WebRTC media (for 50-200+ VPS SFU mode)
  const [audioMuted, setAudioMuted] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [teacherVideoAttached, setTeacherVideoAttached] = useState(false);
  const teacherVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioBoxRef = useRef<HTMLDivElement>(null);
  const lkRoomRef = useRef<Room | null>(null);

  const wsRef = useRef<WebSocket | null>(null);

  const sendMsg = (payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  // Countdown tick
  useEffect(() => {
    const cd: LiveCountdownState | null = snapshot?.countdown ?? null;
    if (!cd || !cd.running) {
      setCountdownLeftSec(null);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((cd.endsAt - Date.now()) / 1000));
      setCountdownLeftSec(left);
    };
    tick();
    const id = window.setInterval(tick, 300);
    return () => window.clearInterval(id);
  }, [snapshot?.countdown]);

  // Reset quiz local inputs when a new quiz starts
  useEffect(() => {
    setQuizChoice(null);
    setQuizTF([true, true, true, true]);
    setQuizShort('');
    setQuizSubmittedId(null);
  }, [snapshot?.activeQuiz?.id]);

  // Connect to LiveKit SFU when server sends livekitUrl + livekitToken (VPS mode)
  const connectLiveKit = async (url: string, token: string) => {
    try {
      if (lkRoomRef.current) {
        await lkRoomRef.current.disconnect();
      }
      const room = new Room({ adaptiveStream: true, dynacast: true });
      lkRoomRef.current = room;

      const attachTrack = (track: RemoteTrack) => {
        if (track.kind === Track.Kind.Video && teacherVideoRef.current) {
          track.attach(teacherVideoRef.current);
          setTeacherVideoAttached(true);
        } else if (track.kind === Track.Kind.Audio && remoteAudioBoxRef.current) {
          const el = track.attach();
          el.autoplay = true;
          remoteAudioBoxRef.current.appendChild(el);
        }
      };

      room.on(RoomEvent.TrackSubscribed, (track) => attachTrack(track));
      room.on(RoomEvent.TrackUnsubscribed, (track) => {
        track.detach();
        if (track.kind === Track.Kind.Video) setTeacherVideoAttached(false);
      });

      await room.connect(url, token);
    } catch {
      // Non-fatal: vector board & classroom tools continue seamlessly
    }
  };

  useEffect(() => {
    return () => {
      wsRef.current?.close();
      void lkRoomRef.current?.disconnect();
    };
  }, []);

  const handleJoin = (e?: React.FormEvent) => {
    e?.preventDefault();
    const curLocale = getLocale();
    const cleanName = name.trim();
    const cleanRoom = roomId.trim().toUpperCase();
    if (!cleanRoom) {
      setErrorMsg(tr('Vui lòng nhập mã phòng học.', 'Please enter the room code.', curLocale));
      return;
    }
    if (!cleanName) {
      setErrorMsg(tr('Vui lòng nhập họ và tên của bạn.', 'Please enter your full name.', curLocale));
      return;
    }
    localStorage.setItem('gauss_live_name', cleanName);
    setErrorMsg(null);

    const ws = new WebSocket(getWsUrl());
    wsRef.current = ws;

    ws.onopen = () => {
      sendMsg({
        type: 'STUDENT_JOIN',
        roomId: cleanRoom,
        name: cleanName,
        pin: pin.trim() || undefined,
      });
    };

    ws.onerror = () => {
      setErrorMsg(
        tr(
          'Không thể kết nối tới phòng học. Kiểm tra lại mạng hoặc đường link.',
          'Unable to connect to the classroom. Check your network or link.',
          getLocale(),
        ),
      );
    };

    ws.onmessage = (ev) => {
      let msg: ServerToClientMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerToClientMessage;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'WAITING_ROOM':
          setWaitingRoomTitle(msg.roomTitle);
          setStage('waiting');
          return;

        case 'JOIN_REJECTED':
          setErrorMsg(translateServerReason(msg.reason, getLocale()));
          setStage('join');
          ws.close();
          return;

        case 'KICKED':
          setErrorMsg(translateServerReason(msg.reason, getLocale()));
          setStage('ended');
          ws.close();
          return;

        case 'ROOM_ENDED':
          setErrorMsg(
            tr(
              'Buổi học đã kết thúc. Cảm ơn bạn đã tham gia!',
              'The class has ended. Thank you for joining!',
              getLocale(),
            ),
          );
          setStage('ended');
          ws.close();
          return;

        case 'AUTH_OK': {
          setParticipantId(msg.participantId);
          setSnapshot(msg.snapshot);
          const me = msg.snapshot.participants.find((p) => p.id === msg.participantId);
          setCanDraw(Boolean(me?.canDraw));
          setCanSpeak(Boolean(me?.canSpeak));
          setChatMuted(Boolean(me?.chatMuted));
          setStage('in-room');
          if (msg.livekitUrl && msg.livekitToken) {
            void connectLiveKit(msg.livekitUrl, msg.livekitToken);
          }
          return;
        }

        case 'SEQ_SNAPSHOT':
          setSnapshot(msg.snapshot);
          return;

        case 'EV_BOARD_ADD_STROKE':
          setSnapshot((prev) => {
            if (!prev) return prev;
            const pages = prev.document.pages.map((pg) =>
              pg.id === msg.pageId && !pg.strokes.some((s) => s.id === msg.stroke.id)
                ? { ...pg, strokes: [...pg.strokes, msg.stroke] }
                : pg,
            );
            return { ...prev, seq: msg.seq, document: { ...prev.document, pages } };
          });
          setLiveStrokes((prev) => {
            const next = new Map(prev);
            next.delete(msg.authorId);
            return next;
          });
          return;

        case 'EV_BOARD_REMOVE_STROKES': {
          const removeSet = new Set(msg.strokeIds);
          setSnapshot((prev) => {
            if (!prev) return prev;
            const pages = prev.document.pages.map((pg) =>
              pg.id === msg.pageId
                ? { ...pg, strokes: pg.strokes.filter((s) => !removeSet.has(s.id)) }
                : pg,
            );
            return { ...prev, seq: msg.seq, document: { ...prev.document, pages } };
          });
          return;
        }

        case 'EV_BOARD_LIVE_STROKE':
          setLiveStrokes((prev) => {
            const next = new Map(prev);
            if (msg.stroke) next.set(msg.authorId, { pageId: msg.pageId, stroke: msg.stroke });
            else next.delete(msg.authorId);
            return next;
          });
          return;

        case 'EV_BOARD_VIEWPORT':
          setSnapshot((prev) => (prev ? { ...prev, viewport: msg.viewport } : prev));
          return;

        case 'EV_BOARD_INSTRUMENTS':
          setSnapshot((prev) => (prev ? { ...prev, instruments: msg.instruments } : prev));
          return;

        case 'EV_BOARD_CASIO':
          setSnapshot((prev) => (prev ? { ...prev, casioMirror: msg.mirror } : prev));
          return;

        case 'EV_BOARD_CLEAR_PAGE':
          setSnapshot((prev) => {
            if (!prev) return prev;
            const pages = prev.document.pages.map((pg) =>
              pg.id === msg.pageId
                ? { ...pg, strokes: [], images: [], geometryObjects: [], latexNodes: [] }
                : pg,
            );
            return { ...prev, seq: msg.seq, pageEpoch: msg.pageEpoch, document: { ...prev.document, pages } };
          });
          return;

        case 'EV_BOARD_LASER':
          setLaser({ x: msg.x, y: msg.y, visible: msg.visible });
          return;

        case 'EV_PARTICIPANTS':
          setSnapshot((prev) =>
            prev ? { ...prev, participants: msg.participants, waiting: msg.waiting } : prev,
          );
          return;

        case 'EV_SETTINGS':
          setSnapshot((prev) => (prev ? { ...prev, settings: msg.settings } : prev));
          return;

        case 'EV_CHAT':
          setSnapshot((prev) =>
            prev ? { ...prev, chat: [...prev.chat.slice(-99), msg.message] } : prev,
          );
          return;

        case 'EV_QUIZ':
          setSnapshot((prev) =>
            prev ? { ...prev, activeQuiz: msg.activeQuiz, quizSummary: msg.summary } : prev,
          );
          return;

        case 'EV_COUNTDOWN':
          setSnapshot((prev) => (prev ? { ...prev, countdown: msg.countdown } : prev));
          return;

        case 'EV_PICKED_STUDENT':
          setPickedBanner(
            msg.studentId === participantId
              ? tr(
                  `🎯 Thầy vừa gọi bạn: ${msg.studentName}!`,
                  `🎯 The teacher called on you: ${msg.studentName}!`,
                  getLocale(),
                )
              : tr(
                  `🎯 Thầy mời bạn ${msg.studentName} trả lời`,
                  `🎯 The teacher called on ${msg.studentName}`,
                  getLocale(),
                ),
          );
          window.setTimeout(() => setPickedBanner(null), 6000);
          return;

        case 'EV_MY_PERMISSIONS':
          setCanDraw(msg.canDraw);
          setCanSpeak(msg.canSpeak);
          setChatMuted(msg.chatMuted);
          if (!msg.canSpeak && lkRoomRef.current) {
            void lkRoomRef.current.localParticipant.setMicrophoneEnabled(false);
            void lkRoomRef.current.localParticipant.setCameraEnabled(false);
            setMicOn(false);
            setCamOn(false);
          }
          if (msg.livekitToken && snapshot?.livekitUrl) {
            void connectLiveKit(snapshot.livekitUrl, msg.livekitToken);
          }
          return;
      }
    };
  };

  const toggleHand = () => {
    const next = !handRaised;
    setHandRaised(next);
    sendMsg({ type: 'STUDENT_HAND_RAISE', raised: next });
  };

  const handleSubmitQuiz = () => {
    const q = snapshot?.activeQuiz;
    if (!q || q.closed) return;
    let answer: QuizAnswerPayload | null = null;
    if (q.kind === 'multiple-choice' && quizChoice) {
      answer = { kind: 'multiple-choice', choice: quizChoice };
    } else if (q.kind === 'true-false-four') {
      answer = { kind: 'true-false-four', values: quizTF };
    } else if (q.kind === 'short-answer' && quizShort.trim()) {
      answer = { kind: 'short-answer', text: quizShort.trim() };
    }
    if (!answer) return;
    sendMsg({ type: 'STUDENT_QUIZ_SUBMIT', quizId: q.id, answer });
    setQuizSubmittedId(q.id);
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatDraft.trim()) return;
    sendMsg({ type: 'CHAT_SEND', text: chatDraft.trim() });
    setChatDraft('');
  };

  const toggleAudioMute = () => {
    const next = !audioMuted;
    setAudioMuted(next);
    if (remoteAudioBoxRef.current) {
      remoteAudioBoxRef.current.querySelectorAll('audio').forEach((a) => {
        a.muted = next;
      });
    }
  };

  const toggleStudentMic = async () => {
    if (!canSpeak || !lkRoomRef.current) return;
    const next = !micOn;
    await lkRoomRef.current.localParticipant.setMicrophoneEnabled(next);
    setMicOn(next);
  };

  const toggleStudentCam = async () => {
    if (!canSpeak || !lkRoomRef.current) return;
    const next = !camOn;
    await lkRoomRef.current.localParticipant.setCameraEnabled(next);
    setCamOn(next);
  };

  // --- JOIN / WAITING / ENDED SCREENS ---
  if (stage !== 'in-room' || !snapshot) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          background: 'radial-gradient(circle at top, #1e293b 0%, #0f172a 70%)',
          color: '#f8fafc',
          fontFamily: '"Segoe UI", system-ui, sans-serif',
          padding: 16,
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 400,
            padding: 24,
            borderRadius: 18,
            background: 'rgba(15, 23, 42, 0.92)',
            border: '1px solid rgba(96, 165, 250, 0.3)',
            boxShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  background: 'linear-gradient(135deg, #2563eb, #0ea5e9)',
                  display: 'grid',
                  placeItems: 'center',
                  fontWeight: 900,
                  fontSize: 18,
                  flexShrink: 0,
                }}
              >
                G
              </div>
              <div>
                <div style={{ fontSize: 18, fontWeight: 800 }}>Gauss Live</div>
                <div style={{ fontSize: 12, color: '#94a3b8' }}>
                  {tr(
                    'Phòng học Toán trực tuyến — Không cần cài ứng dụng',
                    'Online Math Classroom — No app install required',
                    locale,
                  )}
                </div>
              </div>
            </div>
            <LocaleSwitchPill locale={locale} />
          </div>

          {stage === 'waiting' ? (
            <div id="student-waiting-box" style={{ textAlign: 'center', padding: '18px 0' }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#93c5fd', marginBottom: 8 }}>
                {tr('Đang chờ Giáo viên duyệt vào lớp...', 'Waiting for teacher approval...', locale)}
              </div>
              <div style={{ fontSize: 13, color: '#cbd5e1' }}>
                {tr('Phòng:', 'Room:', locale)} <strong>{waitingRoomTitle || roomId}</strong>
              </div>
            </div>
          ) : stage === 'ended' ? (
            <div style={{ textAlign: 'center', padding: '16px 0' }}>
              <div style={{ fontSize: 15, color: '#fca5a5', marginBottom: 14 }}>
                {errorMsg
                  ? translateServerReason(errorMsg, locale)
                  : tr('Phòng học đã kết thúc.', 'The classroom session has ended.', locale)}
              </div>
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setStage('join');
                }}
                style={{
                  padding: '9px 18px',
                  borderRadius: 9,
                  border: 0,
                  background: '#2563eb',
                  color: '#fff',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {tr('Quay lại', 'Back', locale)}
              </button>
            </div>
          ) : (
            <form onSubmit={handleJoin} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13 }}>
                <span style={{ color: '#cbd5e1', fontWeight: 600 }}>
                  {tr('Mã phòng học', 'Room Code', locale)}
                </span>
                <input
                  id="student-join-room"
                  type="text"
                  value={roomId}
                  onChange={(e) => setRoomId(e.target.value.toUpperCase())}
                  placeholder={tr('VD: AB12CD', 'e.g. AB12CD', locale)}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 9,
                    border: '1px solid rgba(148,163,184,0.3)',
                    background: '#1e293b',
                    color: '#fff',
                    fontSize: 15,
                    fontWeight: 700,
                    letterSpacing: '0.08em',
                  }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13 }}>
                <span style={{ color: '#cbd5e1', fontWeight: 600 }}>
                  {tr('Họ và tên học sinh', 'Student Full Name', locale)}
                </span>
                <input
                  id="student-join-name"
                  type="text"
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={tr('Nhập họ tên của bạn...', 'Enter your name...', locale)}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 9,
                    border: '1px solid rgba(148,163,184,0.3)',
                    background: '#1e293b',
                    color: '#fff',
                    fontSize: 14,
                  }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13 }}>
                <span style={{ color: '#cbd5e1', fontWeight: 600 }}>
                  {tr('Mã PIN (nếu giáo viên yêu cầu)', 'Room PIN (if required)', locale)}
                </span>
                <input
                  id="student-join-pin"
                  type="password"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder={tr('Bỏ trống nếu không có PIN', 'Leave blank if no PIN', locale)}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 9,
                    border: '1px solid rgba(148,163,184,0.3)',
                    background: '#1e293b',
                    color: '#fff',
                    fontSize: 14,
                  }}
                />
              </label>

              {errorMsg && (
                <div
                  role="alert"
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'rgba(239, 68, 68, 0.14)',
                    border: '1px solid rgba(248, 113, 113, 0.45)',
                    color: '#fca5a5',
                    fontSize: 12.5,
                  }}
                >
                  {translateServerReason(errorMsg, locale)}
                </div>
              )}

              <button
                id="student-join-submit"
                type="submit"
                style={{
                  marginTop: 4,
                  padding: '11px 16px',
                  borderRadius: 10,
                  border: 0,
                  background: 'linear-gradient(135deg, #2563eb, #1d4ed8)',
                  color: '#ffffff',
                  fontSize: 15,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {tr('Vào lớp học ngay', 'Join Class Now', locale)}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // --- LIVE IN-ROOM VIEW ---
  const activePage =
    snapshot.document.pages[snapshot.document.activePageIndex] ?? snapshot.document.pages[0];
  const onlineCount = snapshot.participants.filter((p: LiveParticipant) => p.online && p.role === 'student').length;
  const activeQuiz: LiveQuizQuestion | null = snapshot.activeQuiz;
  const quizSummary: LiveQuizSummary | null = snapshot.quizSummary;

  const pillBtn = (active = false): React.CSSProperties => ({
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
    height: 32,
    padding: '0 10px',
    borderRadius: 9,
    border: `1px solid ${active ? '#60a5fa' : 'rgba(148,163,184,0.28)'}`,
    background: active ? '#2563eb' : 'rgba(30,41,59,0.88)',
    color: '#f8fafc',
    fontSize: 12,
    fontWeight: 600,
    cursor: 'pointer',
  });

  return (
    <div
      id="student-live-room"
      style={{
        position: 'relative',
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        fontFamily: '"Segoe UI", system-ui, sans-serif',
      }}
    >
      {/* 4K Razor-Sharp Vector Board Canvas (Reuses 100% Gauss Board Engines!) */}
      <StudentBoardCanvas
        page={activePage}
        viewport={snapshot.viewport}
        instruments={snapshot.instruments}
        casioMirror={snapshot.casioMirror}
        liveStrokes={liveStrokes}
        laser={laser}
        canDraw={canDraw}
        penColor={penColor}
        penSize={penSize}
        followTeacher={followTeacher}
        onLiveStroke={(pageId, stroke) => sendMsg({ type: 'STUDENT_STROKE_LIVE', pageId, stroke })}
        onCommitStroke={(pageId, stroke) => sendMsg({ type: 'STUDENT_STROKE_COMMIT', pageId, stroke })}
      />

      {/* Hidden remote audio container for LiveKit SFU */}
      <div ref={remoteAudioBoxRef} style={{ display: 'none' }} />

      {/* Teacher Webcam PiP (visible when Teacher enables Webcam in LiveKit mode) */}
      <video
        ref={teacherVideoRef}
        autoPlay
        playsInline
        style={{
          position: 'fixed',
          right: 16,
          top: 64,
          width: 220,
          borderRadius: 12,
          border: '2px solid rgba(96, 165, 250, 0.7)',
          boxShadow: '0 10px 30px rgba(0,0,0,0.4)',
          display: teacherVideoAttached ? 'block' : 'none',
          zIndex: 30,
        }}
      />

      {/* Top Compact Floating Status Bar */}
      <header
        style={{
          position: 'fixed',
          top: 10,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 40,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '6px 12px',
          borderRadius: 14,
          background: 'rgba(15, 23, 42, 0.9)',
          backdropFilter: 'blur(14px)',
          border: '1px solid rgba(148, 163, 184, 0.28)',
          color: '#f8fafc',
          fontSize: 12,
          maxWidth: 'calc(100vw - 20px)',
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontWeight: 700,
            color: '#93c5fd',
          }}
        >
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: '#22c55e',
              boxShadow: '0 0 8px #22c55e',
            }}
          />
          {snapshot.roomTitle}
        </span>

        <span style={{ color: '#94a3b8' }}>
          {tr('Trang', 'Page', locale)} {snapshot.document.activePageIndex + 1}/{snapshot.document.pages.length}
        </span>

        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#cbd5e1' }}>
          <Users size={14} /> {onlineCount} {tr('HS', 'online', locale)}
        </span>

        <LocaleSwitchPill locale={locale} />

        {countdownLeftSec !== null && (
          <span
            id="student-countdown-pill"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '2px 8px',
              borderRadius: 999,
              background: countdownLeftSec <= 10 ? '#dc2626' : '#d97706',
              color: '#fff',
              fontWeight: 800,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <Timer size={13} />
            {Math.floor(countdownLeftSec / 60)}:{String(countdownLeftSec % 60).padStart(2, '0')}
          </span>
        )}
      </header>

      {/* Random Student Pick Banner */}
      {pickedBanner && (
        <div
          id="student-picked-banner"
          style={{
            position: 'fixed',
            top: 62,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 50,
            padding: '10px 18px',
            borderRadius: 12,
            background: 'linear-gradient(135deg, #059669, #10b981)',
            color: '#fff',
            fontWeight: 800,
            fontSize: 15,
            boxShadow: '0 12px 32px rgba(0,0,0,0.4)',
          }}
        >
          {pickedBanner}
        </div>
      )}

      {/* Authorized Pen Palette when Teacher Grants Pen */}
      {canDraw && (
        <div
          id="student-pen-palette"
          style={{
            position: 'fixed',
            top: 60,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 42,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '6px 12px',
            borderRadius: 12,
            background: 'rgba(6, 78, 59, 0.94)',
            border: '1px solid rgba(52, 211, 153, 0.6)',
            color: '#ecfdf5',
            fontSize: 12,
            fontWeight: 700,
          }}
        >
          <PenLine size={14} />
          <span>{tr('Bạn được quyền viết lên bảng!', 'You have pen access to the board!', locale)}</span>
          {['#ef4444', '#2563eb', '#16a34a', '#facc15', '#ffffff'].map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setPenColor(c)}
              style={{
                width: 20,
                height: 20,
                borderRadius: '50%',
                background: c,
                border: penColor === c ? '2px solid #fff' : '1px solid rgba(0,0,0,0.3)',
                cursor: 'pointer',
              }}
            />
          ))}
          {[3, 5, 8].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setPenSize(s)}
              style={{
                width: 24,
                height: 22,
                borderRadius: 6,
                border: 0,
                background: penSize === s ? '#10b981' : 'rgba(255,255,255,0.14)',
                color: '#fff',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {s}
            </button>
          ))}
        </div>
      )}

      {/* Instant Quiz Modal (THPT 2025: A/B/C/D, Đúng/Sai 4 ý, Trả lời ngắn) */}
      {activeQuiz && (
        <div
          id="student-quiz-card"
          style={{
            position: 'fixed',
            right: 16,
            bottom: 72,
            zIndex: 45,
            width: 340,
            maxWidth: 'calc(100vw - 32px)',
            padding: 16,
            borderRadius: 16,
            background: 'rgba(15, 23, 42, 0.96)',
            border: '1px solid rgba(96, 165, 250, 0.5)',
            boxShadow: '0 18px 46px rgba(0,0,0,0.45)',
            color: '#f8fafc',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
            <strong style={{ color: '#93c5fd', fontSize: 13 }}>
              {activeQuiz.kind === 'multiple-choice'
                ? tr('📝 Trắc nghiệm A/B/C/D', '📝 Multiple Choice A/B/C/D', locale)
                : activeQuiz.kind === 'true-false-four'
                  ? tr('📝 Đúng / Sai 4 ý (THPT 2025)', '📝 True / False (4 statements)', locale)
                  : tr('📝 Trả lời ngắn (THPT 2025)', '📝 Short Answer', locale)}
            </strong>
            <span style={{ fontSize: 11, color: '#94a3b8' }}>
              {quizSummary?.totalResponses ?? 0} {tr('đã nộp', 'submitted', locale)}
            </span>
          </div>

          <div style={{ fontSize: 13.5, marginBottom: 12, lineHeight: 1.45 }}>
            {activeQuiz.prompt ||
              tr('Chọn đáp án của bạn trên bảng:', 'Choose your answer for the board question:', locale)}
          </div>

          {activeQuiz.kind === 'multiple-choice' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 12 }}>
              {(['A', 'B', 'C', 'D'] as const).map((opt) => {
                const isCorrect = activeQuiz.revealed && activeQuiz.correctChoice === opt;
                return (
                  <button
                    key={opt}
                    id={`student-quiz-opt-${opt}`}
                    type="button"
                    disabled={activeQuiz.closed}
                    onClick={() => setQuizChoice(opt)}
                    style={{
                      height: 40,
                      borderRadius: 10,
                      border: `1.5px solid ${isCorrect ? '#22c55e' : quizChoice === opt ? '#60a5fa' : 'rgba(148,163,184,0.3)'}`,
                      background: isCorrect ? '#16a34a' : quizChoice === opt ? '#2563eb' : '#1e293b',
                      color: '#fff',
                      fontSize: 16,
                      fontWeight: 800,
                      cursor: activeQuiz.closed ? 'default' : 'pointer',
                    }}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          )}

          {activeQuiz.kind === 'true-false-four' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
              {(['a', 'b', 'c', 'd'] as const).map((lbl, idx) => (
                <div
                  key={lbl}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '5px 8px',
                    borderRadius: 8,
                    background: 'rgba(30,41,59,0.8)',
                    fontSize: 12.5,
                  }}
                >
                  <span>
                    <strong>{lbl})</strong>{' '}
                    {activeQuiz.statements?.[idx] || tr(`Mệnh đề ${lbl}`, `Statement ${lbl}`, locale)}
                  </span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      disabled={activeQuiz.closed}
                      onClick={() =>
                        setQuizTF((prev) => {
                          const next = [...prev] as [boolean, boolean, boolean, boolean];
                          next[idx] = true;
                          return next;
                        })
                      }
                      style={{
                        padding: '3px 8px',
                        borderRadius: 6,
                        border: 0,
                        background: quizTF[idx] ? '#16a34a' : '#334155',
                        color: '#fff',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {tr('Đ', 'T', locale)}
                    </button>
                    <button
                      type="button"
                      disabled={activeQuiz.closed}
                      onClick={() =>
                        setQuizTF((prev) => {
                          const next = [...prev] as [boolean, boolean, boolean, boolean];
                          next[idx] = false;
                          return next;
                        })
                      }
                      style={{
                        padding: '3px 8px',
                        borderRadius: 6,
                        border: 0,
                        background: !quizTF[idx] ? '#dc2626' : '#334155',
                        color: '#fff',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {tr('S', 'F', locale)}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeQuiz.kind === 'short-answer' && (
            <input
              id="student-quiz-short-input"
              type="text"
              disabled={activeQuiz.closed}
              value={quizShort}
              onChange={(e) => setQuizShort(e.target.value)}
              placeholder={tr('Nhập kết quả ngắn (vd: 12.5)...', 'Enter short answer (e.g. 12.5)...', locale)}
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '9px 10px',
                borderRadius: 8,
                border: '1px solid rgba(148,163,184,0.35)',
                background: '#1e293b',
                color: '#fff',
                fontSize: 14,
                marginBottom: 12,
              }}
            />
          )}

          {!activeQuiz.closed ? (
            <button
              id="student-quiz-submit"
              type="button"
              onClick={handleSubmitQuiz}
              style={{
                width: '100%',
                height: 36,
                borderRadius: 9,
                border: 0,
                background: quizSubmittedId === activeQuiz.id ? '#059669' : '#2563eb',
                color: '#fff',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              <CheckCircle2 size={15} />
              {quizSubmittedId === activeQuiz.id
                ? tr('Đã nộp (Bấm để đổi đáp án)', 'Submitted (Click to update)', locale)
                : tr('Gửi đáp án', 'Submit Answer', locale)}
            </button>
          ) : (
            <div style={{ fontSize: 12.5, color: '#86efac', fontWeight: 700 }}>
              {activeQuiz.revealed
                ? activeQuiz.kind === 'multiple-choice'
                  ? tr(
                      `Đáp án đúng: ${activeQuiz.correctChoice ?? '—'}`,
                      `Correct answer: ${activeQuiz.correctChoice ?? '—'}`,
                      locale,
                    )
                  : activeQuiz.kind === 'short-answer'
                    ? tr(
                        `Đáp án đúng: ${activeQuiz.correctShort ?? '—'}`,
                        `Correct answer: ${activeQuiz.correctShort ?? '—'}`,
                        locale,
                      )
                    : `${tr('Đáp án:', 'Answers:', locale)} ${(activeQuiz.correctTF ?? [])
                        .map((v, i) => `${['a', 'b', 'c', 'd'][i]}-${v ? tr('Đ', 'T', locale) : tr('S', 'F', locale)}`)
                        .join(' · ')}`
                : tr('Giáo viên đã đóng bài kiểm tra.', 'The teacher closed this quiz.', locale)}
            </div>
          )}
        </div>
      )}

      {/* Collapsible Chat Drawer */}
      {chatOpen && (
        <aside
          id="student-chat-drawer"
          style={{
            position: 'fixed',
            left: 14,
            bottom: 66,
            zIndex: 44,
            width: 310,
            maxHeight: 360,
            display: 'flex',
            flexDirection: 'column',
            borderRadius: 14,
            background: 'rgba(15, 23, 42, 0.95)',
            border: '1px solid rgba(148,163,184,0.3)',
            boxShadow: '0 16px 40px rgba(0,0,0,0.45)',
            color: '#f8fafc',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              padding: '9px 12px',
              borderBottom: '1px solid rgba(148,163,184,0.2)',
              fontWeight: 700,
              fontSize: 13,
            }}
          >
            {tr('Trò chuyện lớp học', 'Class Chat', locale)}
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {snapshot.chat.map((m: LiveChatMessage) => (
              <div key={m.id} style={{ fontSize: 12.5, lineHeight: 1.4 }}>
                <strong style={{ color: m.authorRole === 'teacher' ? '#facc15' : '#93c5fd' }}>
                  {m.authorName}:
                </strong>{' '}
                <span>{m.text}</span>
              </div>
            ))}
          </div>
          <form
            onSubmit={handleSendChat}
            style={{
              display: 'flex',
              gap: 6,
              padding: 8,
              borderTop: '1px solid rgba(148,163,184,0.2)',
            }}
          >
            <input
              id="student-chat-input"
              type="text"
              disabled={!snapshot.settings.chatEnabled || chatMuted}
              value={chatDraft}
              onChange={(e) => setChatDraft(e.target.value)}
              placeholder={
                chatMuted
                  ? tr('Bạn đang bị tắt chat', 'Chat is muted for you', locale)
                  : tr('Nhắn tin...', 'Type a message...', locale)
              }
              style={{
                flex: 1,
                padding: '6px 9px',
                borderRadius: 8,
                border: '1px solid rgba(148,163,184,0.3)',
                background: '#1e293b',
                color: '#fff',
                fontSize: 12.5,
              }}
            />
            <button
              id="student-chat-send"
              type="submit"
              disabled={!snapshot.settings.chatEnabled || chatMuted}
              style={{ ...pillBtn(true), padding: '0 10px' }}
            >
              <Send size={13} />
            </button>
          </form>
        </aside>
      )}

      {/* Bottom Floating Student Control Bar */}
      <footer
        style={{
          position: 'fixed',
          bottom: 12,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 40,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '6px 10px',
          borderRadius: 14,
          background: 'rgba(15, 23, 42, 0.92)',
          backdropFilter: 'blur(16px)',
          border: '1px solid rgba(148, 163, 184, 0.28)',
          boxShadow: '0 10px 30px rgba(0, 0, 0, 0.35)',
        }}
      >
        <button id="student-hand-btn" type="button" onClick={toggleHand} style={pillBtn(handRaised)}>
          <Hand size={14} />
          <span>{handRaised ? tr('Hạ tay', 'Lower Hand', locale) : tr('Giơ tay', 'Raise Hand', locale)}</span>
        </button>

        {canSpeak && (
          <>
            <button type="button" onClick={() => void toggleStudentMic()} style={pillBtn(micOn)}>
              {micOn ? <Mic size={14} /> : <MicOff size={14} />}
              <span>{micOn ? tr('Tắt Mic', 'Mute Mic', locale) : tr('Bật Mic', 'Unmute Mic', locale)}</span>
            </button>
            <button type="button" onClick={() => void toggleStudentCam()} style={pillBtn(camOn)}>
              {camOn ? <Video size={14} /> : <VideoOff size={14} />}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={toggleAudioMute}
          style={pillBtn(false)}
          title={tr('Tắt/Bật loa', 'Mute/Unmute audio', locale)}
        >
          {audioMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
        </button>

        <button
          type="button"
          onClick={() => setFollowTeacher((v) => !v)}
          style={pillBtn(!followTeacher)}
          title={tr(
            'Theo khung nhìn thầy hoặc tự phóng to xem chi tiết',
            'Follow teacher view or pan/zoom freely',
            locale,
          )}
        >
          <ZoomIn size={14} />
          <span>{followTeacher ? tr('Theo thầy', 'Follow', locale) : tr('Tự do', 'Free View', locale)}</span>
        </button>

        <button id="student-chat-toggle" type="button" onClick={() => setChatOpen((v) => !v)} style={pillBtn(chatOpen)}>
          <MessageSquare size={14} />
          <span>Chat ({snapshot.chat.length})</span>
        </button>

        <button
          type="button"
          onClick={() => {
            wsRef.current?.close();
            setStage('join');
          }}
          style={{ ...pillBtn(false), color: '#fca5a5', borderColor: 'rgba(248,113,113,0.4)' }}
          title={tr('Rời lớp', 'Leave Class', locale)}
        >
          <LogOut size={14} />
        </button>
      </footer>
    </div>
  );
}
