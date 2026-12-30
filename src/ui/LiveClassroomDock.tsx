import { useEffect, useState, useSyncExternalStore, type CSSProperties } from 'react';
import {
  Check,
  Copy,
  Download,
  Hand,
  ListChecks,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  PenLine,
  Power,
  Radio,
  Send,
  Shuffle,
  Timer,
  Unlock,
  UserCheck,
  UserX,
  Users,
  Video,
  VideoOff,
  X,
} from 'lucide-react';

import { useLocale, tr } from '../core/i18n';
import { liveTeacherStore } from '../core/live/liveTeacherStore';
import type { LiveMode, QuizKind } from '../core/live/protocol';

export interface LiveClassroomDockProps {
  open: boolean;
  onClose: () => void;
  onPasteQuizLatex: (latex: string) => void;
  onToast: (text: string, isError?: boolean) => void;
}

type LiveTab = 'roster' | 'quiz' | 'tools' | 'chat';

const panelStyle: CSSProperties = {
  position: 'fixed',
  top: 64,
  right: 12,
  width: 392,
  maxWidth: 'calc(100vw - 24px)',
  maxHeight: 'calc(100vh - 84px)',
  overflowY: 'auto',
  zIndex: 58,
  boxSizing: 'border-box',
  padding: 14,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  borderRadius: 16,
  background: 'rgba(15, 23, 42, 0.96)',
  backdropFilter: 'blur(18px)',
  border: '1px solid rgba(96, 165, 250, 0.3)',
  boxShadow: '0 16px 48px rgba(0, 0, 0, 0.42)',
  color: '#f8fafc',
  fontSize: 12.5,
};

const btnBase: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 5,
  height: 30,
  padding: '0 9px',
  borderRadius: 8,
  border: '1px solid rgba(148, 163, 184, 0.24)',
  background: 'rgba(30, 41, 59, 0.85)',
  color: '#e2e8f0',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
};

const inputStyle: CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '7px 10px',
  borderRadius: 8,
  border: '1px solid rgba(148, 163, 184, 0.26)',
  background: '#1e293b',
  color: '#f8fafc',
  fontSize: 12.5,
};

const DEFAULT_LIVE_SERVER_URL =
  (import.meta.env?.VITE_DEFAULT_LIVE_SERVER_URL as string | undefined)?.trim() ||
  'https://live.baobaoedu.com';
const DEFAULT_LIVE_TEACHER_SECRET =
  (import.meta.env?.VITE_DEFAULT_LIVE_SECRET as string | undefined)?.trim() || '';

export function LiveClassroomDock({
  open,
  onClose,
  onPasteQuizLatex,
  onToast,
}: LiveClassroomDockProps) {
  const locale = useLocale();
  const snap = useSyncExternalStore(
    liveTeacherStore.subscribe,
    liveTeacherStore.getSnapshot,
  );

  // Setup state before going live (defaults to production Cloud VPS https://live.baobaoedu.com!)
  const [mode, setMode] = useState<LiveMode>('cloud-vps');
  const [roomTitle, setRoomTitle] = useState(() =>
    tr('Lớp Toán Thầy — Gauss Live', 'Math Classroom — Gauss Live', locale),
  );
  const [pin, setPin] = useState('');
  const [waitingRoom, setWaitingRoom] = useState(false);
  const [serverUrl, setServerUrl] = useState(
    () => localStorage.getItem('gauss_live_server_url') || DEFAULT_LIVE_SERVER_URL,
  );
  const [teacherSecret, setTeacherSecret] = useState(
    () => localStorage.getItem('gauss_live_teacher_secret') || DEFAULT_LIVE_TEACHER_SECRET,
  );

  // Sync default unmodified room/quiz placeholders when user toggles VI/EN
  useEffect(() => {
    setRoomTitle((prev) => {
      if (prev === 'Lớp Toán Thầy — Gauss Live' || prev === 'Math Classroom — Gauss Live') {
        return tr('Lớp Toán Thầy — Gauss Live', 'Math Classroom — Gauss Live', locale);
      }
      return prev;
    });
    setQuizPrompt((prev) => {
      if (
        prev === 'Chọn đáp án đúng cho câu trên bảng:' ||
        prev === 'Choose the correct answer for the question on the board:'
      ) {
        return tr(
          'Chọn đáp án đúng cho câu trên bảng:',
          'Choose the correct answer for the question on the board:',
          locale,
        );
      }
      return prev;
    });
    setQuizTFStatements((prev) => {
      const viDef = ['Ý a)', 'Ý b)', 'Ý c)', 'Ý d)'];
      const enDef = ['Statement a)', 'Statement b)', 'Statement c)', 'Statement d)'];
      const isDefault =
        prev.every((v, i) => v === viDef[i]) || prev.every((v, i) => v === enDef[i]);
      if (isDefault) {
        return (locale === 'en' ? enDef : viDef) as [string, string, string, string];
      }
      return prev;
    });
  }, [locale]);

  // Hydrate encrypted portable Gauss Live config (travels with GaussBoard-Portable.exe!)
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await window.gaussBoard?.loadPortableSettings?.();
        const saved = res?.settings?.liveConfig;
        if (!alive || !saved) return;
        if (saved.serverUrl) {
          setServerUrl(saved.serverUrl);
          localStorage.setItem('gauss_live_server_url', saved.serverUrl);
        }
        if (saved.teacherSecret) {
          setTeacherSecret(saved.teacherSecret);
          localStorage.setItem('gauss_live_teacher_secret', saved.teacherSecret);
        }
      } catch {
        // ignore portable load errors
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Active room UI state
  const [tab, setTab] = useState<LiveTab>('roster');
  const [copied, setCopied] = useState(false);
  const [chatDraft, setChatDraft] = useState('');

  // Quiz creator state (THPT 2025 3 formats)
  const [quizKind, setQuizKind] = useState<QuizKind>('multiple-choice');
  const [quizPrompt, setQuizPrompt] = useState(() =>
    tr(
      'Chọn đáp án đúng cho câu trên bảng:',
      'Choose the correct answer for the question on the board:',
      locale,
    ),
  );
  const [quizCorrectChoice, setQuizCorrectChoice] = useState<'A' | 'B' | 'C' | 'D'>('A');
  const [quizTFStatements, setQuizTFStatements] = useState<[string, string, string, string]>(() =>
    locale === 'en'
      ? ['Statement a)', 'Statement b)', 'Statement c)', 'Statement d)']
      : ['Ý a)', 'Ý b)', 'Ý c)', 'Ý d)'],
  );
  const [quizCorrectTF, setQuizCorrectTF] = useState<[boolean, boolean, boolean, boolean]>([
    true, false, true, false,
  ]);
  const [quizCorrectShort, setQuizCorrectShort] = useState('');

  if (!open) return null;

  const isLive = snap.status === 'live';
  const students = snap.participants.filter((p) => p.role === 'student');
  const onlineStudents = students.filter((p) => p.online);
  const raisedHands = onlineStudents
    .filter((p) => p.handRaised)
    .sort((a, b) => (a.handRaisedAt ?? 0) - (b.handRaisedAt ?? 0));

  const handleStart = async () => {
    const ok = await liveTeacherStore.startSession({
      mode,
      roomTitle,
      pin,
      waitingRoom,
      serverUrl,
      teacherSecret,
    });
    if (ok) {
      // Save ONLY after verified connection succeeds (both localStorage & portable encrypted vault!)
      if (mode === 'cloud-vps') {
        const cleanUrl = serverUrl.trim();
        const cleanSecret = teacherSecret.trim();
        localStorage.setItem('gauss_live_server_url', cleanUrl);
        localStorage.setItem('gauss_live_teacher_secret', cleanSecret);
        void window.gaussBoard?.savePortableSettings?.({
          liveConfig: { serverUrl: cleanUrl, teacherSecret: cleanSecret },
        });
      }
      onToast(
        tr('Đã mở lớp học trực tuyến Gauss Live!', 'Gauss Live online classroom started!', locale),
      );
    }
  };

  const handleCopyUrl = () => {
    if (!snap.joinUrl) return;
    void navigator.clipboard.writeText(snap.joinUrl);
    setCopied(true);
    onToast(
      tr('Đã sao chép đường link gửi học sinh!', 'Copied student join link to clipboard!', locale),
    );
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleLaunchQuiz = () => {
    liveTeacherStore.startQuiz({
      kind: quizKind,
      prompt: quizPrompt,
      ...(quizKind === 'multiple-choice' ? { correctChoice: quizCorrectChoice } : {}),
      ...(quizKind === 'true-false-four'
        ? { statements: quizTFStatements, correctTF: quizCorrectTF }
        : {}),
      ...(quizKind === 'short-answer' ? { correctShort: quizCorrectShort } : {}),
    });
    onToast(
      tr('Đã phát câu hỏi Trắc nghiệm tới toàn lớp!', 'Quiz sent to the entire class!', locale),
    );
  };

  const handlePasteQuizStats = () => {
    const q = snap.activeQuiz;
    const sum = snap.quizSummary;
    if (!q || !sum) return;
    let tex = '';
    if (q.kind === 'multiple-choice') {
      const total = Math.max(1, sum.totalResponses);
      const pct = (n: number) => Math.round((n / total) * 100);
      const title = tr(
        `Kết quả trắc nghiệm (${sum.totalResponses} HS):`,
        `Quiz Results (${sum.totalResponses} students):`,
        locale,
      );
      tex = `\\begin{aligned}\\text{${title}} \\\\ A: ${sum.choiceCounts.A}\\ (${pct(sum.choiceCounts.A)}\\%),\\ B: ${sum.choiceCounts.B}\\ (${pct(sum.choiceCounts.B)}\\%),\\ C: ${sum.choiceCounts.C}\\ (${pct(sum.choiceCounts.C)}\\%),\\ D: ${sum.choiceCounts.D}\\ (${pct(sum.choiceCounts.D)}\\%)\\end{aligned}`;
    } else if (q.kind === 'true-false-four') {
      const title = tr(
        `Thống kê Đúng/Sai (${sum.totalResponses} HS):`,
        `True/False Stats (${sum.totalResponses} students):`,
        locale,
      );
      const tLbl = tr('Đ', 'T', locale);
      const fLbl = tr('S', 'F', locale);
      tex = `\\begin{aligned}\\text{${title}} \\\\ a)\\ ${sum.tfTrueCounts[0]}\\text{${tLbl}}/${sum.tfFalseCounts[0]}\\text{${fLbl}},\\ b)\\ ${sum.tfTrueCounts[1]}\\text{${tLbl}}/${sum.tfFalseCounts[1]}\\text{${fLbl}},\\ c)\\ ${sum.tfTrueCounts[2]}\\text{${tLbl}}/${sum.tfFalseCounts[2]}\\text{${fLbl}},\\ d)\\ ${sum.tfTrueCounts[3]}\\text{${tLbl}}/${sum.tfFalseCounts[3]}\\text{${fLbl}}\\end{aligned}`;
    } else {
      const top = sum.shortAnswers.slice(0, 4).map((x) => `${x.text}\\ (${x.count})`).join(',\\ ');
      const title = tr(
        `Trả lời ngắn (${sum.totalResponses} HS): `,
        `Short Answer (${sum.totalResponses} students): `,
        locale,
      );
      const noneText = tr('Chưa có', 'None yet', locale);
      tex = `\\text{${title}} ${top || `\\text{${noneText}}`}`;
    }
    onPasteQuizLatex(tex);
  };

  const handleExportCsv = async () => {
    const res = await liveTeacherStore.exportAttendanceCsv();
    if (res.saved && res.filePath) {
      onToast(
        tr(
          `Đã xuất điểm danh CSV: ${res.filePath}`,
          `Exported attendance CSV: ${res.filePath}`,
          locale,
        ),
      );
    }
  };

  return (
    <aside
      id="gauss-live-dock"
      className="gauss-live-dock glass-panel"
      aria-label={tr('Phòng dạy Online Gauss Live', 'Gauss Live Online Classroom', locale)}
      style={panelStyle}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Radio size={18} color={isLive ? '#22c55e' : '#60a5fa'} />
          <div>
            <div style={{ fontSize: 14.5, fontWeight: 800 }}>
              Gauss Live {isLive ? tr('· ĐANG PHÁT', '· LIVE', locale) : ''}
            </div>
            <div style={{ fontSize: 11, color: '#94a3b8' }}>
              {isLive
                ? tr(
                    `Mã phòng: ${snap.roomId} · ${onlineStudents.length} HS đang học`,
                    `Room: ${snap.roomId} · ${onlineStudents.length} students online`,
                    locale,
                  )
                : tr(
                    'Lớp học Online All-in-One (50–200+ HS)',
                    'All-in-One Online Classroom (50–200+ students)',
                    locale,
                  )}
            </div>
          </div>
        </div>
        <button type="button" onClick={onClose} style={{ ...btnBase, width: 28, padding: 0 }}>
          <X size={15} />
        </button>
      </header>

      {!isLive ? (
        /* PRE-LIVE SETUP FORM */
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <button
              type="button"
              id="live-mode-lan"
              onClick={() => setMode('local-lan')}
              style={{
                ...btnBase,
                height: 36,
                background: mode === 'local-lan' ? '#2563eb' : 'rgba(30,41,59,0.7)',
                borderColor: mode === 'local-lan' ? '#60a5fa' : 'rgba(148,163,184,0.2)',
              }}
            >
              {tr('Mạng LAN / Test', 'Local LAN / Test', locale)}
            </button>
            <button
              type="button"
              id="live-mode-vps"
              onClick={() => setMode('cloud-vps')}
              style={{
                ...btnBase,
                height: 36,
                background: mode === 'cloud-vps' ? '#2563eb' : 'rgba(30,41,59,0.7)',
                borderColor: mode === 'cloud-vps' ? '#60a5fa' : 'rgba(148,163,184,0.2)',
              }}
            >
              {tr('Server VPS (200+ HS)', 'Cloud VPS (200+ students)', locale)}
            </button>
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ color: '#cbd5e1', fontWeight: 600 }}>
              {tr('Tên lớp học', 'Class Title', locale)}
            </span>
            <input
              id="live-room-title-input"
              type="text"
              value={roomTitle}
              onChange={(e) => setRoomTitle(e.target.value)}
              style={inputStyle}
            />
          </label>

          {mode === 'cloud-vps' && (
            <>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ color: '#cbd5e1', fontWeight: 600 }}>
                  {tr('Địa chỉ máy chủ Gauss Live (HTTPS)', 'Gauss Live Server URL (HTTPS)', locale)}
                </span>
                <input
                  type="url"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder={tr('https://live.tenmien.vn', 'https://live.yourdomain.com', locale)}
                  style={inputStyle}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ color: '#cbd5e1', fontWeight: 600 }}>
                  {tr('Khóa bí mật Giáo viên (TEACHER_SECRET)', 'Teacher Secret Key (TEACHER_SECRET)', locale)}
                </span>
                <input
                  type="password"
                  value={teacherSecret}
                  onChange={(e) => setTeacherSecret(e.target.value)}
                  placeholder={tr('Khóa cấu hình trong file .env VPS', 'Secret key from VPS .env file', locale)}
                  style={inputStyle}
                />
              </label>
            </>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, alignItems: 'end' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ color: '#cbd5e1', fontWeight: 600 }}>
                {tr('Mã PIN (tùy chọn)', 'Room PIN (optional)', locale)}
              </span>
              <input
                id="live-pin-input"
                type="text"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder={tr('VD: 2025', 'e.g. 2025', locale)}
                style={inputStyle}
              />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, height: 34, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={waitingRoom}
                onChange={(e) => setWaitingRoom(e.target.checked)}
              />
              <span>{tr('Phòng chờ', 'Waiting Room', locale)}</span>
            </label>
          </div>

          {snap.error && (
            <div
              role="alert"
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                background: 'rgba(239,68,68,0.14)',
                border: '1px solid rgba(248,113,113,0.45)',
                color: '#fca5a5',
              }}
            >
              {snap.error}
            </div>
          )}

          <button
            id="live-start-btn"
            type="button"
            disabled={snap.status === 'starting'}
            onClick={() => void handleStart()}
            style={{
              ...btnBase,
              height: 40,
              background: 'linear-gradient(135deg, #16a34a, #059669)',
              borderColor: '#34d399',
              color: '#ffffff',
              fontSize: 13.5,
              fontWeight: 800,
            }}
          >
            <Radio size={16} />
            {snap.status === 'starting'
              ? tr('Đang khởi tạo phòng...', 'Starting classroom...', locale)
              : tr('Mở lớp Online ngay', 'Start Live Class', locale)}
          </button>

          <p style={{ margin: 0, fontSize: 11.5, color: '#94a3b8', lineHeight: 1.5 }}>
            {mode === 'local-lan'
              ? tr(
                  'Chế độ LAN nội bộ: Học sinh cùng WiFi quét QR mở trình duyệt xem bảng 4K, làm trắc nghiệm & cầm bút không cần Internet.',
                  'Local LAN mode: Students on the same WiFi scan the QR code in any browser to view the 4K board, answer quizzes & write without Internet.',
                  locale,
                )
              : tr(
                  'Chế độ Server VPS: Kết nối LiveKit SFU + Gauss Relay (thư mục gauss-live-server/), chịu tải 50–200+ học sinh chỉ 1 link duy nhất.',
                  'Cloud VPS mode: Connects to LiveKit SFU + Gauss Relay (gauss-live-server/), supporting 50–200+ students with a single link.',
                  locale,
                )}
          </p>
        </div>
      ) : (
        /* ACTIVE LIVE CLASSROOM CONSOLE */
        <>
          {/* Join URL + QR + Media Controls */}
          <div
            style={{
              display: 'flex',
              gap: 10,
              padding: 10,
              borderRadius: 12,
              background: 'rgba(30, 41, 59, 0.72)',
              border: '1px solid rgba(96, 165, 250, 0.25)',
            }}
          >
            {snap.qrDataUrl && (
              <img
                src={snap.qrDataUrl}
                alt={tr('QR vào lớp Gauss Live', 'Gauss Live Join QR Code', locale)}
                style={{ width: 78, height: 78, borderRadius: 8, background: '#fff', flexShrink: 0 }}
              />
            )}
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>
                {tr('Link gửi Zalo / Messenger cho học sinh:', 'Shareable join link for students:', locale)}
              </div>
              <div
                id="live-join-url-text"
                style={{
                  padding: '4px 7px',
                  borderRadius: 6,
                  background: '#0f172a',
                  fontSize: 11,
                  fontFamily: 'Consolas, monospace',
                  color: '#93c5fd',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {snap.joinUrl}
              </div>
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                <button id="live-copy-url-btn" type="button" onClick={handleCopyUrl} style={{ ...btnBase, height: 26 }}>
                  {copied ? <Check size={12} color="#34d399" /> : <Copy size={12} />}
                  <span>{copied ? tr('Đã chép', 'Copied', locale) : tr('Chép link', 'Copy Link', locale)}</span>
                </button>
                <button
                  type="button"
                  title={
                    snap.settings.locked
                      ? tr('Mở khóa phòng', 'Unlock room', locale)
                      : tr('Khóa phòng không cho người mới vào', 'Lock room to prevent new joins', locale)
                  }
                  onClick={() => liveTeacherStore.updateSettings({ locked: !snap.settings.locked })}
                  style={{
                    ...btnBase,
                    height: 26,
                    color: snap.settings.locked ? '#fde047' : '#cbd5e1',
                  }}
                >
                  {snap.settings.locked ? <Lock size={12} /> : <Unlock size={12} />}
                  <span>{snap.settings.locked ? tr('Đã khóa', 'Locked', locale) : tr('Khóa', 'Lock', locale)}</span>
                </button>
                <button
                  id="live-stop-btn"
                  type="button"
                  onClick={() => void liveTeacherStore.stopSession()}
                  style={{
                    ...btnBase,
                    height: 26,
                    background: 'rgba(239,68,68,0.18)',
                    borderColor: 'rgba(248,113,113,0.45)',
                    color: '#fca5a5',
                  }}
                >
                  <Power size={12} />
                  <span>{tr('Kết thúc', 'End Class', locale)}</span>
                </button>
              </div>
            </div>
          </div>

          {/* LiveKit Media Bar (when connected to VPS SFU) */}
          {snap.livekitConnected && (
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                onClick={() => void liveTeacherStore.toggleTeacherMic()}
                style={{
                  ...btnBase,
                  flex: 1,
                  background: snap.micEnabled ? '#16a34a' : '#1e293b',
                }}
              >
                {snap.micEnabled ? <Mic size={14} /> : <MicOff size={14} />}
                <span>
                  {snap.micEnabled
                    ? tr('Mic đang bật', 'Mic On', locale)
                    : tr('Bật Mic giảng', 'Turn On Mic', locale)}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void liveTeacherStore.toggleTeacherCam()}
                style={{
                  ...btnBase,
                  flex: 1,
                  background: snap.camEnabled ? '#2563eb' : '#1e293b',
                }}
              >
                {snap.camEnabled ? <Video size={14} /> : <VideoOff size={14} />}
                <span>
                  {snap.camEnabled
                    ? tr('Cam đang bật', 'Cam On', locale)
                    : tr('Bật Webcam góc', 'Turn On Webcam', locale)}
                </span>
              </button>
            </div>
          )}

          {/* 4-Tab Classroom Bar */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
            {(
              [
                ['roster', tr(`HS (${onlineStudents.length})`, `Class (${onlineStudents.length})`, locale), Users],
                ['quiz', tr('Quiz 2025', 'Quiz', locale), ListChecks],
                ['tools', tr('Tiện ích', 'Tools', locale), Timer],
                ['chat', `Chat (${snap.chat.length})`, MessageSquare],
              ] as const
            ).map(([id, lbl, Icon]) => (
              <button
                key={id}
                id={`live-tab-${id}`}
                type="button"
                onClick={() => setTab(id)}
                style={{
                  ...btnBase,
                  height: 30,
                  padding: '0 4px',
                  fontSize: 11.5,
                  background: tab === id ? '#2563eb' : 'rgba(30,41,59,0.7)',
                  borderColor: tab === id ? '#60a5fa' : 'rgba(148,163,184,0.2)',
                }}
              >
                <Icon size={13} />
                <span>{lbl}</span>
              </button>
            ))}
          </div>

          {/* TAB 1: ROSTER + WAITING ROOM + HAND RAISE + GRANT PEN/MIC */}
          {tab === 'roster' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {snap.waiting.length > 0 && (
                <div
                  style={{
                    padding: 8,
                    borderRadius: 10,
                    background: 'rgba(245, 158, 11, 0.14)',
                    border: '1px solid rgba(251, 191, 36, 0.4)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <strong style={{ color: '#fde047', fontSize: 12 }}>
                      {tr(`Phòng chờ (${snap.waiting.length})`, `Waiting Room (${snap.waiting.length})`, locale)}
                    </strong>
                    <button
                      type="button"
                      onClick={() => liveTeacherStore.admitAllWaiting()}
                      style={{ ...btnBase, height: 22, fontSize: 11, background: '#16a34a' }}
                    >
                      {tr('Duyệt tất cả', 'Admit All', locale)}
                    </button>
                  </div>
                  {snap.waiting.map((w) => (
                    <div key={w.ticketId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '3px 0' }}>
                      <span>{w.name}</span>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          onClick={() => liveTeacherStore.admitWaiting(w.ticketId)}
                          style={{ ...btnBase, height: 22, padding: '0 6px', background: '#16a34a' }}
                        >
                          <UserCheck size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => liveTeacherStore.rejectWaiting(w.ticketId)}
                          style={{ ...btnBase, height: 22, padding: '0 6px', color: '#fca5a5' }}
                        >
                          <UserX size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {raisedHands.length > 0 && (
                <div
                  style={{
                    padding: 8,
                    borderRadius: 10,
                    background: 'rgba(59, 130, 246, 0.14)',
                    border: '1px solid rgba(96, 165, 250, 0.4)',
                  }}
                >
                  <strong style={{ color: '#93c5fd', fontSize: 12, display: 'block', marginBottom: 4 }}>
                    {tr(`✋ Đang giơ tay (${raisedHands.length})`, `✋ Raised Hands (${raisedHands.length})`, locale)}
                  </strong>
                  {raisedHands.map((s) => (
                    <div key={s.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '3px 0' }}>
                      <span>{s.name}</span>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          onClick={() => liveTeacherStore.grantSpeak(s.id, true)}
                          style={{ ...btnBase, height: 22, fontSize: 11, background: '#16a34a' }}
                        >
                          {tr('Mở Mic', 'Unmute', locale)}
                        </button>
                        <button
                          type="button"
                          onClick={() => liveTeacherStore.grantPen(s.id, true)}
                          style={{ ...btnBase, height: 22, fontSize: 11, background: '#2563eb' }}
                        >
                          {tr('Cầm bút', 'Grant Pen', locale)}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 240, overflowY: 'auto' }}>
                {students.length === 0 ? (
                  <div style={{ color: '#94a3b8', textAlign: 'center', padding: '16px 0' }}>
                    {tr(
                      'Chưa có học sinh nào vào phòng. Hãy gửi link hoặc mã QR cho lớp!',
                      'No students have joined yet. Share the link or QR code with your class!',
                      locale,
                    )}
                  </div>
                ) : (
                  students.map((s) => (
                    <div
                      key={s.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                        padding: '6px 8px',
                        borderRadius: 9,
                        background: 'rgba(30,41,59,0.7)',
                        opacity: s.online ? 1 : 0.5,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <span
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            background: s.online ? '#22c55e' : '#64748b',
                            flexShrink: 0,
                          }}
                        />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>
                          {s.name}
                        </span>
                        {s.handRaised && <Hand size={13} color="#facc15" />}
                      </div>

                      {s.online && (
                        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                          <button
                            type="button"
                            title={
                              s.canDraw
                                ? tr('Thu hồi quyền cầm bút', 'Revoke pen access', locale)
                                : tr('Trao quyền cầm bút viết bảng', 'Grant pen access to board', locale)
                            }
                            onClick={() => liveTeacherStore.grantPen(s.id, !s.canDraw)}
                            style={{
                              ...btnBase,
                              height: 24,
                              padding: '0 6px',
                              background: s.canDraw ? '#059669' : '#1e293b',
                              color: s.canDraw ? '#fff' : '#cbd5e1',
                            }}
                          >
                            <PenLine size={12} />
                          </button>
                          <button
                            type="button"
                            title={
                              s.canSpeak
                                ? tr('Thu hồi Mic', 'Revoke microphone', locale)
                                : tr('Cho phép phát biểu (Mic)', 'Allow speaking (Mic)', locale)
                            }
                            onClick={() => liveTeacherStore.grantSpeak(s.id, !s.canSpeak)}
                            style={{
                              ...btnBase,
                              height: 24,
                              padding: '0 6px',
                              background: s.canSpeak ? '#2563eb' : '#1e293b',
                            }}
                          >
                            <Mic size={12} />
                          </button>
                          <button
                            type="button"
                            title={tr('Mời ra khỏi phòng', 'Remove from class', locale)}
                            onClick={() => liveTeacherStore.kickStudent(s.id, false)}
                            style={{ ...btnBase, height: 24, padding: '0 6px', color: '#fca5a5' }}
                          >
                            <UserX size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              <button
                id="live-export-csv-btn"
                type="button"
                onClick={() => void handleExportCsv()}
                style={{ ...btnBase, height: 32 }}
              >
                <Download size={14} />
                <span>{tr('Xuất Điểm danh CSV (Excel tiếng Việt)', 'Export Attendance CSV (Excel)', locale)}</span>
              </button>
            </div>
          )}

          {/* TAB 2: INSTANT QUIZ THPT 2025 (A/B/C/D, Đúng/Sai 4 ý, Trả lời ngắn) */}
          {tab === 'quiz' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
                {(
                  [
                    ['multiple-choice', 'A / B / C / D'],
                    ['true-false-four', tr('Đ/S 4 ý', 'T/F ×4', locale)],
                    ['short-answer', tr('Trả lời ngắn', 'Short Answer', locale)],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setQuizKind(k)}
                    style={{
                      ...btnBase,
                      height: 28,
                      fontSize: 11,
                      background: quizKind === k ? '#2563eb' : '#1e293b',
                    }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={quizPrompt}
                onChange={(e) => setQuizPrompt(e.target.value)}
                placeholder={tr('Nội dung câu hỏi ngắn...', 'Short question prompt...', locale)}
                style={inputStyle}
              />

              {quizKind === 'multiple-choice' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ color: '#94a3b8' }}>{tr('Đáp án đúng:', 'Correct answer:', locale)}</span>
                  {(['A', 'B', 'C', 'D'] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setQuizCorrectChoice(opt)}
                      style={{
                        ...btnBase,
                        height: 26,
                        minWidth: 32,
                        background: quizCorrectChoice === opt ? '#16a34a' : '#1e293b',
                      }}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}

              {quizKind === 'true-false-four' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {(['a', 'b', 'c', 'd'] as const).map((lbl, idx) => (
                    <div key={lbl} style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                      <input
                        type="text"
                        value={quizTFStatements[idx]}
                        onChange={(e) =>
                          setQuizTFStatements((prev) => {
                            const next = [...prev] as [string, string, string, string];
                            next[idx] = e.target.value;
                            return next;
                          })
                        }
                        style={{ ...inputStyle, padding: '4px 8px' }}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setQuizCorrectTF((prev) => {
                            const next = [...prev] as [boolean, boolean, boolean, boolean];
                            next[idx] = !next[idx];
                            return next;
                          })
                        }
                        style={{
                          ...btnBase,
                          height: 26,
                          minWidth: 44,
                          background: quizCorrectTF[idx] ? '#16a34a' : '#dc2626',
                        }}
                      >
                        {quizCorrectTF[idx] ? tr('Đúng', 'True', locale) : tr('Sai', 'False', locale)}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {quizKind === 'short-answer' && (
                <input
                  type="text"
                  value={quizCorrectShort}
                  onChange={(e) => setQuizCorrectShort(e.target.value)}
                  placeholder={tr('Đáp án đúng (vd: 12.5)', 'Correct answer (e.g. 12.5)', locale)}
                  style={inputStyle}
                />
              )}

              <button
                id="live-quiz-start-btn"
                type="button"
                onClick={handleLaunchQuiz}
                style={{ ...btnBase, height: 34, background: '#2563eb', borderColor: '#60a5fa' }}
              >
                {tr('Phát câu hỏi tới toàn lớp', 'Send Quiz to Class', locale)}
              </button>

              {snap.activeQuiz && snap.quizSummary && (
                <div
                  style={{
                    padding: 10,
                    borderRadius: 10,
                    background: 'rgba(30,41,59,0.85)',
                    border: '1px solid rgba(96,165,250,0.35)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                    <span>{tr('Thống kê trực tiếp', 'Live Results', locale)}</span>
                    <span id="live-quiz-response-count" style={{ color: '#60a5fa' }}>
                      {tr(
                        `${snap.quizSummary.totalResponses} học sinh đã nộp`,
                        `${snap.quizSummary.totalResponses} submitted`,
                        locale,
                      )}
                    </span>
                  </div>

                  {snap.activeQuiz.kind === 'multiple-choice' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {(['A', 'B', 'C', 'D'] as const).map((opt) => {
                        const c = snap.quizSummary!.choiceCounts[opt];
                        const pct =
                          snap.quizSummary!.totalResponses > 0
                            ? Math.round((c / snap.quizSummary!.totalResponses) * 100)
                            : 0;
                        return (
                          <div key={opt} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <strong style={{ width: 16 }}>{opt}</strong>
                            <div style={{ flex: 1, height: 14, borderRadius: 6, background: '#0f172a', overflow: 'hidden' }}>
                              <div
                                style={{
                                  width: `${pct}%`,
                                  height: '100%',
                                  background: snap.activeQuiz?.correctChoice === opt ? '#22c55e' : '#3b82f6',
                                }}
                              />
                            </div>
                            <span style={{ width: 58, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                              {c} ({pct}%)
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 5, marginTop: 4 }}>
                    <button type="button" onClick={() => liveTeacherStore.revealQuiz()} style={{ ...btnBase, flex: 1, background: '#059669' }}>
                      {tr('Công bố đáp án', 'Reveal Answer', locale)}
                    </button>
                    <button type="button" onClick={handlePasteQuizStats} style={{ ...btnBase, flex: 1 }}>
                      {tr('Dán lên bảng', 'Paste to Board', locale)}
                    </button>
                    <button type="button" onClick={() => liveTeacherStore.clearQuiz()} style={{ ...btnBase, color: '#fca5a5' }}>
                      {tr('Đóng', 'Close', locale)}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: CLASSIN-STYLE CLASSROOM TOOLS (COUNTDOWN + RANDOM PICKER + CHAT CONTROL) */}
          {tab === 'tools' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ padding: 10, borderRadius: 10, background: 'rgba(30,41,59,0.75)' }}>
                <strong style={{ display: 'block', marginBottom: 8 }}>
                  {tr('⏱ Đồng hồ đếm ngược cả lớp', '⏱ Class Countdown Timer', locale)}
                </strong>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {[30, 60, 120, 300].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => liveTeacherStore.setCountdown(sec)}
                      style={btnBase}
                    >
                      {sec < 60 ? `${sec}s` : tr(`${sec / 60} phút`, `${sec / 60} min`, locale)}
                    </button>
                  ))}
                  {snap.countdown && (
                    <button
                      type="button"
                      onClick={() => liveTeacherStore.stopCountdown()}
                      style={{ ...btnBase, color: '#fca5a5' }}
                    >
                      {tr('Dừng', 'Stop', locale)}
                    </button>
                  )}
                </div>
              </div>

              <div style={{ padding: 10, borderRadius: 10, background: 'rgba(30,41,59,0.75)' }}>
                <strong style={{ display: 'block', marginBottom: 8 }}>
                  {tr('🎲 Quay số gọi học sinh ngẫu nhiên', '🎲 Random Student Picker', locale)}
                </strong>
                <button
                  id="live-random-pick-btn"
                  type="button"
                  onClick={() => {
                    const picked = liveTeacherStore.pickRandomStudent();
                    if (picked) {
                      onToast(
                        tr(`Đã chọn ngẫu nhiên: ${picked.name}`, `Randomly picked: ${picked.name}`, locale),
                      );
                    } else {
                      onToast(
                        tr(
                          'Chưa có học sinh trực tuyến để quay số.',
                          'No online students available to pick.',
                          locale,
                        ),
                        true,
                      );
                    }
                  }}
                  style={{ ...btnBase, width: '100%', height: 34, background: '#7c3aed', borderColor: '#a78bfa' }}
                >
                  <Shuffle size={14} />
                  <span>{tr('Gọi ngẫu nhiên 1 học sinh', 'Pick a Random Student', locale)}</span>
                </button>
                {snap.lastPickedName && (
                  <div style={{ marginTop: 8, color: '#86efac', fontWeight: 700, textAlign: 'center' }}>
                    {tr(`🎯 Học sinh được gọi: ${snap.lastPickedName}`, `🎯 Picked student: ${snap.lastPickedName}`, locale)}
                  </div>
                )}
              </div>

              <div style={{ padding: 10, borderRadius: 10, background: 'rgba(30,41,59,0.75)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <strong>{tr('🛡 Quản trị phòng học', '🛡 Classroom Controls', locale)}</strong>
                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                  <span>{tr('Cho phép học sinh Chat', 'Allow student chat', locale)}</span>
                  <input
                    type="checkbox"
                    checked={snap.settings.chatEnabled}
                    onChange={(e) => liveTeacherStore.updateSettings({ chatEnabled: e.target.checked })}
                  />
                </label>
                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                  <span>{tr('Bật Phòng chờ duyệt vào lớp', 'Enable waiting room approval', locale)}</span>
                  <input
                    type="checkbox"
                    checked={snap.settings.waitingRoom}
                    onChange={(e) => liveTeacherStore.updateSettings({ waitingRoom: e.target.checked })}
                  />
                </label>
              </div>
            </div>
          )}

          {/* TAB 4: CLASSROOM CHAT */}
          {tab === 'chat' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div
                style={{
                  height: 220,
                  overflowY: 'auto',
                  padding: 8,
                  borderRadius: 10,
                  background: '#0f172a',
                  border: '1px solid rgba(148,163,184,0.2)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                {snap.chat.length === 0 ? (
                  <span style={{ color: '#64748b' }}>
                    {tr('Chưa có tin nhắn nào.', 'No messages yet.', locale)}
                  </span>
                ) : (
                  snap.chat.map((m) => (
                    <div key={m.id} style={{ fontSize: 12.5, lineHeight: 1.4 }}>
                      <strong style={{ color: m.authorRole === 'teacher' ? '#facc15' : '#93c5fd' }}>
                        {m.authorName}:
                      </strong>{' '}
                      <span>{m.text}</span>
                    </div>
                  ))
                )}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  liveTeacherStore.sendChat(chatDraft);
                  setChatDraft('');
                }}
                style={{ display: 'flex', gap: 6 }}
              >
                <input
                  type="text"
                  value={chatDraft}
                  onChange={(e) => setChatDraft(e.target.value)}
                  placeholder={tr('Nhắn tới toàn lớp...', 'Message the whole class...', locale)}
                  style={inputStyle}
                />
                <button type="submit" style={{ ...btnBase, background: '#2563eb' }}>
                  <Send size={13} />
                </button>
              </form>
            </div>
          )}
        </>
      )}
    </aside>
  );
}

export default LiveClassroomDock;
