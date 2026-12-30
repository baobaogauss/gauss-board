import { useMemo, useState, useSyncExternalStore, type CSSProperties, type ClipboardEvent as ReactClipboardEvent } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calculator,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Edit3,
  FileDown,
  Image as ImageIcon,
  KeyRound,
  PenTool,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Type,
  Undo2,
  Video,
  Volume2,
  X,
} from 'lucide-react';

import { useLocale, tr } from '../core/i18n';
import { boardStore } from '../core/store';
import { renderLatexPreviewHtml } from '../core/latexEngine';
import { tutorStore } from '../core/tutor/tutorStore';
import { listAvailableGeminiModels } from '../core/tutor/aiTutorClient';
import { narrationService } from '../core/tutor/narrationService';
import {
  formatCurriculumBadge,
  getChaptersForGrade,
  getCurriculumLabel,
} from '../core/tutor/curriculumVN';
import type { BuiltinDemoId } from '../core/tutor/symbolicTutor';
import type {
  CurriculumGrade,
  TutorLevel,
  VisualCue,
} from '../core/tutor/types';

export interface LessonTutorDockProps {
  open: boolean;
  onClose: () => void;
  onExportPdf?: () => void;
}

const panelStyle: CSSProperties = {
  position: 'fixed',
  top: 64,
  right: 12,
  width: 404,
  maxWidth: 'calc(100vw - 24px)',
  maxHeight: 'calc(100vh - 84px)',
  overflowY: 'auto',
  zIndex: 57,
  boxSizing: 'border-box',
  padding: 14,
  display: 'flex',
  flexDirection: 'column',
  gap: 11,
  borderRadius: 16,
  background: 'rgba(15, 23, 42, 0.96)',
  backdropFilter: 'blur(20px)',
  border: '1px solid rgba(96, 165, 250, 0.34)',
  boxShadow: '0 18px 50px rgba(0, 0, 0, 0.45)',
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
  border: '1px solid rgba(148, 163, 184, 0.28)',
  background: '#1e293b',
  color: '#f8fafc',
  fontSize: 12.5,
  fontFamily: 'inherit',
};

const LEVEL_META: ReadonlyArray<{
  id: TutorLevel;
  labelVi: string;
  labelEn: string;
  dot: string;
  descVi: string;
  descEn: string;
}> = [
  {
    id: 'weak',
    labelVi: 'HS Yếu',
    labelEn: 'Foundation',
    dot: '#22c55e',
    descVi: 'Nhắc định lý nền, chia rất chi tiết',
    descEn: 'Recalls core theorems, detailed step-by-step',
  },
  {
    id: 'standard',
    labelVi: 'Trung bình',
    labelEn: 'Standard',
    dot: '#3b82f6',
    descVi: 'Chuẩn tự luận & THPT 2025',
    descEn: 'Exam-grade rigorous written solution',
  },
  {
    id: 'advanced',
    labelVi: 'HS Giỏi',
    labelEn: 'Advanced',
    dot: '#a855f7',
    descVi: 'Tư duy nhanh, tối ưu & mở rộng',
    descEn: 'Concise, optimal reasoning & extensions',
  },
];

const BUILTIN_DEMOS: ReadonlyArray<{ id: BuiltinDemoId; labelVi: string; labelEn: string }> = [
  { id: 'demo-g7-triangles', labelVi: 'Toán 7 HK1 · Δ Bằng nhau', labelEn: 'Grade 7 · Congruent Δ' },
  { id: 'demo-g9-cyclic', labelVi: 'Toán 9 · Tứ giác nội tiếp', labelEn: 'Grade 9 · Cyclic Quad' },
  { id: 'demo-g12-cubic', labelVi: 'Toán 12 · Khảo sát hàm bậc 3', labelEn: 'Grade 12 · Cubic Curve' },
  { id: 'demo-g11-pyramid', labelVi: 'Toán 11 · Chóp SA ⊥ đáy', labelEn: 'Grade 11 · 3D Pyramid' },
];

const CUE_BADGE_MAP: Record<VisualCue['kind'], { labelVi: string; labelEn: string; color: string }> = {
  'pulse-parallel': { labelVi: '// Song song', labelEn: '// Parallel', color: '#34d399' },
  'mark-equal-segments': { labelVi: '= Cạnh bằng', labelEn: '= Equal Sides', color: '#facc15' },
  'flash-angle': { labelVi: '∠ Góc', labelEn: '∠ Angle', color: '#f87171' },
  'highlight-polygon': { labelVi: '⬟ Tô hình', labelEn: '⬟ Polygon', color: '#38bdf8' },
  'highlight-circle': { labelVi: '○ Đường tròn', labelEn: '○ Circle', color: '#4ade80' },
  'reveal-aux-line': { labelVi: 'Đường phụ', labelEn: 'Aux Line', color: '#c084fc' },
};

function KatexPreviewLine({
  tex,
  handwriting,
  color,
}: {
  tex: string;
  handwriting: boolean;
  color?: string;
}) {
  const rendered = useMemo(() => renderLatexPreviewHtml(tex), [tex]);
  if (!rendered.ok) {
    return <span style={{ color }}>{tex}</span>;
  }
  return (
    <span
      className={handwriting ? 'katex-handwriting tutor-katex-inline' : 'tutor-katex-inline'}
      style={{
        display: 'block',
        fontSize: 13.5,
        lineHeight: 1.35,
        color: color ?? 'inherit',
        overflowX: 'auto',
        overflowY: 'hidden',
        textAlign: 'left',
      }}
      dangerouslySetInnerHTML={{ __html: rendered.html }}
    />
  );
}

export function LessonTutorDock({ open, onClose, onExportPdf }: LessonTutorDockProps) {
  const locale = useLocale();
  const snap = useSyncExternalStore(tutorStore.subscribe, tutorStore.getSnapshot);
  const boardSnap = useSyncExternalStore(boardStore.subscribe, boardStore.getSnapshot);
  const narrationSnap = useSyncExternalStore(
    narrationService.subscribe,
    narrationService.getSnapshot,
  );
  const [promptDraft, setPromptDraft] = useState('');
  const [pastedImageDataUrl, setPastedImageDataUrl] = useState<string | null>(null);
  const [pasteFeedback, setPasteFeedback] = useState<string | null>(null);
  const [removeOrigImg, setRemoveOrigImg] = useState(true);
  const [showApiConfig, setShowApiConfig] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [stepDraft, setStepDraft] = useState('');
  const [liveModels, setLiveModels] = useState<string[]>([]);
  const [scanningModels, setScanningModels] = useState(false);
  const [codexInfo, setCodexInfo] = useState<{
    available: boolean;
    codexPath: string | null;
    error?: string;
  } | null>(null);
  const [showManualWeb, setShowManualWeb] = useState(false);
  const [manualJsonDraft, setManualJsonDraft] = useState('');
  const [manualCopyMsg, setManualCopyMsg] = useState<string | null>(null);

  const handleCheckCodex = async () => {
    const fn = window.gaussBoard?.codexStatus;
    if (!fn) {
      setCodexInfo({
        available: false,
        codexPath: null,
        error: tr(
          'Chỉ khả dụng trên bản Gauss Board Desktop.',
          'Only available in the Gauss Board Desktop app.',
          locale,
        ),
      });
      return;
    }
    const status = await fn();
    setCodexInfo(status);
  };

  const handleScanGeminiModels = async () => {
    if (!snap.aiConfig.apiKey.trim()) return;
    setScanningModels(true);
    try {
      const models = await listAvailableGeminiModels(snap.aiConfig.apiKey, true);
      setLiveModels(models);
      if (models.length > 0) {
        tutorStore.setAiConfig({ model: models[0]! });
      }
    } finally {
      setScanningModels(false);
    }
  };

  const handleCopyManualPrompt = async () => {
    const existingProbNode = activeBoardPage?.latexNodes.find(
      (n) => n.tutorTag === 'problem-only' || n.tutorTag === 'problem',
    );
    const effectivePrompt =
      promptDraft.trim() || existingProbNode?.rawSourceText?.trim() || '';
    const text = tutorStore.getManualCopyPrompt(effectivePrompt);
    try {
      await navigator.clipboard.writeText(text);
      setManualCopyMsg(
        tr(
          '✅ Đã copy Prompt chuẩn Gauss! Dán vào ChatGPT Plus / Gemini Pro (kèm ảnh nếu có), rồi copy JSON dán vào ô bên dưới.',
          '✅ Copied Gauss Prompt! Paste it into ChatGPT Plus / Gemini Pro (attach image if any), then paste the returned JSON below.',
          locale,
        ),
      );
    } catch {
      setManualCopyMsg(
        tr(
          'Không truy cập được Clipboard. Vui lòng thử lại.',
          'Unable to access clipboard. Please try again.',
          locale,
        ),
      );
    }
  };

  const handleImportManualJson = () => {
    const ok = tutorStore.importManualJson(manualJsonDraft, promptDraft, true);
    if (ok) {
      setManualJsonDraft('');
      setShowManualWeb(false);
      setManualCopyMsg(null);
    }
  };

  if (!open) return null;

  const activeBoardPage =
    boardSnap.document.pages[boardSnap.document.activePageIndex] ??
    boardSnap.document.pages[0];
  const pageImages = activeBoardPage?.images ?? [];
  const latestImage = pageImages[pageImages.length - 1] ?? null;
  const steps = snap.script ? (snap.script.levels[snap.level] ?? []) : [];
  const sections = snap.script ? (snap.script.sections?.[snap.level] ?? []) : [];
  const sectionById = new Map(sections.map((s) => [s.id, s]));
  const revealedSet = new Set(snap.revealedIds);
  const revealedSecSet = new Set(snap.revealedSectionIds);
  const activeStep = snap.activeStepId
    ? steps.find((s) => s.id === snap.activeStepId) ?? null
    : null;
  const violations = snap.script?.violations ?? [];
  const constructionSteps = snap.script ? tutorStore.getConstructionSteps() : [];

  if (collapsed) {
    return (
      <div
        id="gauss-tutor-dock-mini"
        style={{
          position: 'fixed',
          top: 64,
          right: 12,
          zIndex: 57,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 10px',
          borderRadius: 999,
          background: 'rgba(15, 23, 42, 0.94)',
          border: '1px solid rgba(96, 165, 250, 0.4)',
          boxShadow: '0 10px 28px rgba(0, 0, 0, 0.4)',
          color: '#f8fafc',
          fontSize: 12,
          fontWeight: 700,
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <Sparkles size={14} color="#facc15" />
        <span>
          {tr('Trợ giảng', 'AI Tutor', locale)} {snap.script ? `(${snap.revealedCount}/${steps.length})` : ''}
        </span>
        {snap.script && (
          <>
            <button
              type="button"
              onClick={() => tutorStore.prevStep()}
              disabled={snap.revealedCount <= 0}
              style={{ ...btnBase, height: 24, padding: '0 6px' }}
              title={tr('Lùi bước (Alt + ←)', 'Previous step (Alt + ←)', locale)}
            >
              <ChevronLeft size={13} />
            </button>
            <button
              type="button"
              onClick={() => tutorStore.nextStep()}
              disabled={snap.revealedCount >= steps.length}
              style={{
                ...btnBase,
                height: 24,
                padding: '0 8px',
                background: '#16a34a',
                borderColor: '#4ade80',
                color: '#fff',
              }}
              title={tr('Tiếp bước (Alt + →)', 'Next step (Alt + →)', locale)}
            >
              {tr('Tiếp', 'Next', locale)} <ChevronRight size={13} />
            </button>
          </>
        )}
        <button
          type="button"
          id="tutor-expand-btn"
          onClick={() => setCollapsed(false)}
          style={{ ...btnBase, height: 24, padding: '0 8px', color: '#93c5fd' }}
        >
          {tr('Mở rộng', 'Expand', locale)}
        </button>
      </div>
    );
  }

  const sourceLabel = (src: NonNullable<typeof snap.script>['source']) => {
    switch (src) {
      case 'offline-symbolic':
        return tr('⚡ Giải Offline trên máy (0đ API)', '⚡ Solved Locally Offline (0 API calls)', locale);
      case 'local-cache':
        return tr('💾 Đọc từ bộ nhớ đệm (0đ API)', '💾 Loaded from Local Cache (0 API calls)', locale);
      case 'ai-gemini':
        return tr('✨ AI Gemini (đã lưu cache)', '✨ AI Gemini (cached)', locale);
      case 'ai-openai':
        return tr('✨ AI OpenAI (đã lưu cache)', '✨ AI OpenAI (cached)', locale);
      case 'ai-codex':
        return tr('⚡ ChatGPT Plus · Codex cục bộ (0đ API)', '⚡ ChatGPT Plus · Local Codex (0 API cost)', locale);
      case 'manual-json':
        return tr('📋 Web ChatGPT Plus / Gemini Pro (0đ)', '📋 Web ChatGPT Plus / Gemini Pro (0 API cost)', locale);
    }
  };

  const readImageFileToDraft = (file: Blob) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPastedImageDataUrl(reader.result);
        setPasteFeedback(
          tr('Đã dán ảnh đề bài vào Trợ giảng!', 'Pasted problem image into AI Tutor!', locale),
        );
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDockPaste = (e: ReactClipboardEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        (target.tagName === 'TEXTAREA' && target.id !== 'tutor-problem-input'))
    ) {
      e.stopPropagation();
      return;
    }

    const dt = e.clipboardData;
    if (!dt) return;

    const plainText = dt.getData('text/plain')?.trim() ?? '';
    let imageFile: File | null = null;
    for (const item of Array.from(dt.items ?? [])) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        imageFile = item.getAsFile();
        if (imageFile) break;
      }
    }

    // Always block the global window paste handler so nothing leaks onto the canvas
    e.stopPropagation();

    // Case 1: Clipboard has text (e.g. copied from Word/PDF/Web, even if Word also attaches a bitmap!)
    if (plainText) {
      if (target?.id === 'tutor-problem-input') {
        setPasteFeedback(tr('Đã dán văn bản đề bài.', 'Pasted problem text.', locale));
        return;
      }
      e.preventDefault();
      setPromptDraft((prev) => (prev ? `${prev}\n${plainText}` : plainText));
      setPasteFeedback(tr('Đã dán văn bản đề bài.', 'Pasted problem text.', locale));
      return;
    }

    // Case 2: Clipboard is an image/screenshot (Win+Shift+S, Zalo, Snipping Tool...)
    if (imageFile) {
      e.preventDefault();
      readImageFileToDraft(imageFile);
    }
  };

  const handlePasteButtonClick = async () => {
    setPasteFeedback(null);
    try {
      if (navigator.clipboard?.read) {
        const items = await navigator.clipboard.read();
        for (const clipItem of items) {
          if (clipItem.types.includes('text/plain')) {
            const blob = await clipItem.getType('text/plain');
            const text = (await blob.text()).trim();
            if (text) {
              setPromptDraft(text);
              setPasteFeedback(
                tr('Đã dán đề bài từ bộ nhớ tạm.', 'Pasted problem from clipboard.', locale),
              );
              return;
            }
          }
          const imgType = clipItem.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await clipItem.getType(imgType);
            readImageFileToDraft(blob);
            return;
          }
        }
      }
      if (navigator.clipboard?.readText) {
        const text = (await navigator.clipboard.readText()).trim();
        if (text) {
          setPromptDraft(text);
          setPasteFeedback(
            tr('Đã dán đề bài từ bộ nhớ tạm.', 'Pasted problem from clipboard.', locale),
          );
          return;
        }
      }
      setPasteFeedback(
        tr(
          'Bộ nhớ tạm đang trống. Hãy Copy chữ hoặc Chụp màn hình đề rồi bấm lại.',
          'Clipboard is empty. Copy text or take a screenshot first, then click Paste.',
          locale,
        ),
      );
    } catch {
      setPasteFeedback(
        tr(
          'Hãy bấm vào ô đề bài rồi nhấn Ctrl + V để dán.',
          'Click the problem box and press Ctrl + V to paste.',
          locale,
        ),
      );
    }
  };

  const handleGenerateFromText = async (forceAi = false) => {
    // Seamless fallback: if teacher pasted an image onto the board (or rewrote it already), reuse it automatically!
    const existingProbNode = activeBoardPage?.latexNodes.find(
      (n) => n.tutorTag === 'problem-only' || n.tutorTag === 'problem',
    );
    const effectivePrompt =
      promptDraft.trim() || existingProbNode?.rawSourceText?.trim() || '';
    const effectiveImage =
      pastedImageDataUrl ?? (!effectivePrompt && latestImage ? latestImage.src : null);

    const needsKey = snap.aiConfig.provider !== 'codex-cli';
    if (effectiveImage && needsKey && !snap.aiConfig.apiKey.trim()) {
      setShowApiConfig(true);
    }
    const ok = await tutorStore.generateLesson({
      rawPrompt: effectivePrompt,
      imageDataUrl: effectiveImage,
      removeOriginalImage: Boolean(effectiveImage && !pastedImageDataUrl && removeOrigImg),
      forceAi: forceAi || Boolean(effectiveImage),
    });
    if (ok) {
      setPastedImageDataUrl(null);
      setPasteFeedback(null);
    }
  };

  const handleRewriteProblem = async () => {
    const useBoardImage = !pastedImageDataUrl && !promptDraft.trim() && latestImage;
    const img = pastedImageDataUrl ?? (useBoardImage ? latestImage!.src : null);
    if (img && snap.aiConfig.provider !== 'codex-cli' && !snap.aiConfig.apiKey.trim()) {
      setShowApiConfig(true);
    }
    const res = await tutorStore.rewriteProblem({
      rawPrompt: promptDraft,
      imageDataUrl: img,
      removeImageId: useBoardImage && removeOrigImg ? latestImage!.id : null,
    });
    if (res.ok) {
      // Auto-populate the clean transcribed problem into the prompt box so clicking "Soạn bài giảng" next requires ZERO re-pasting!
      if (res.plainText) {
        setPromptDraft(res.plainText);
      }
      setPastedImageDataUrl(null);
      setPasteFeedback(
        tr(
          'Đề đã sẵn sàng — bấm "Soạn bài giảng" ngay bên trên nếu muốn AI giải tiếp!',
          'Problem is ready — click "Generate Lesson" above to solve with AI!',
          locale,
        ),
      );
    }
  };

  const handleDigitizeBoardImage = async () => {
    if (!latestImage) return;
    if (snap.aiConfig.provider !== 'codex-cli' && !snap.aiConfig.apiKey.trim()) {
      setShowApiConfig(true);
    }
    await tutorStore.generateLesson({
      rawPrompt: promptDraft,
      imageDataUrl: latestImage.src,
      removeOriginalImage: removeOrigImg,
      forceAi: true,
    });
  };

  return (
    <aside
      id="gauss-tutor-dock"
      className="gauss-tutor-dock glass-panel"
      aria-label={tr('Trợ giảng AI Tự động Hóa Bài Giảng', 'AI Interactive Math Tutor', locale)}
      style={panelStyle}
      onPointerDown={(e) => e.stopPropagation()}
      onPaste={handleDockPaste}
    >
      {/* Header */}
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Sparkles size={18} color="#facc15" />
          <div>
            <div style={{ fontSize: 14.5, fontWeight: 800 }}>
              {tr('Trợ giảng AI Tự động', 'AI Math Tutor', locale)}
            </div>
            <div style={{ fontSize: 11, color: '#94a3b8' }}>
              {tr(
                'Số hóa đề · 3 Cấp độ · Hiệu ứng hình 60fps',
                'Digitize · 3 Levels · 60fps Geometry Cues',
                locale,
              )}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            id="tutor-api-toggle-btn"
            title={tr(
              'Cài đặt khóa Gemini / OpenAI API (cho ảnh đề & bài khó)',
              'Configure Gemini / OpenAI / Codex settings (for images & complex proofs)',
              locale,
            )}
            onClick={() => setShowApiConfig((v) => !v)}
            style={{
              ...btnBase,
              width: 28,
              padding: 0,
              color: snap.aiConfig.apiKey ? '#4ade80' : '#facc15',
            }}
          >
            <KeyRound size={14} />
          </button>
          <button
            type="button"
            id="tutor-collapse-btn"
            title={tr('Thu gọn thành thanh mini để xem trọn bảng', 'Collapse to mini bar', locale)}
            onClick={() => setCollapsed(true)}
            style={{ ...btnBase, padding: '0 8px', fontSize: 11, color: '#93c5fd' }}
          >
            {tr('Thu gọn', 'Minimize', locale)}
          </button>
          <button
            type="button"
            onClick={onClose}
            style={{ ...btnBase, width: 28, padding: 0 }}
            aria-label={tr('Đóng bảng Trợ giảng', 'Close AI Tutor panel', locale)}
          >
            <X size={15} />
          </button>
        </div>
      </header>

      {/* Collapsible AI API Settings (Gemini / OpenAI) */}
      {showApiConfig && (
        <div
          style={{
            padding: 10,
            borderRadius: 10,
            background: 'rgba(30, 41, 59, 0.85)',
            border: '1px solid rgba(250, 204, 21, 0.35)',
            display: 'flex',
            flexDirection: 'column',
            gap: 7,
          }}
        >
          <div style={{ fontSize: 11.5, fontWeight: 700, color: '#fde047' }}>
            {tr(
              'Chọn nguồn AI (3 cách: ChatGPT Plus 0đ · Gemini API · OpenAI API)',
              'AI Provider (3 modes: ChatGPT Plus Free · Gemini API · OpenAI API)',
              locale,
            )}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 5 }}>
            <button
              type="button"
              id="tutor-provider-codex"
              onClick={() => {
                tutorStore.setAiConfig({ provider: 'codex-cli', model: 'chatgpt-plus-codex' });
                void handleCheckCodex();
              }}
              style={{
                ...btnBase,
                padding: '0 6px',
                fontSize: 10.5,
                background: snap.aiConfig.provider === 'codex-cli' ? '#059669' : '#1e293b',
                borderColor:
                  snap.aiConfig.provider === 'codex-cli' ? '#34d399' : 'rgba(148,163,184,0.24)',
              }}
            >
              {tr('ChatGPT+ (0đ)', 'ChatGPT+ (Free)', locale)}
            </button>
            <button
              type="button"
              id="tutor-provider-gemini"
              onClick={() =>
                tutorStore.setAiConfig({
                  provider: 'gemini',
                  model:
                    snap.aiConfig.reasoningMode === 'deep'
                      ? 'gemini-pro-latest'
                      : 'gemini-flash-latest',
                })
              }
              style={{
                ...btnBase,
                padding: '0 6px',
                fontSize: 10.5,
                background: snap.aiConfig.provider === 'gemini' ? '#2563eb' : '#1e293b',
              }}
            >
              Gemini API
            </button>
            <button
              type="button"
              id="tutor-provider-openai"
              onClick={() =>
                tutorStore.setAiConfig({
                  provider: 'openai',
                  model: snap.aiConfig.reasoningMode === 'deep' ? 'o4-mini' : 'gpt-4.1',
                })
              }
              style={{
                ...btnBase,
                padding: '0 6px',
                fontSize: 10.5,
                background: snap.aiConfig.provider === 'openai' ? '#2563eb' : '#1e293b',
              }}
            >
              OpenAI / Custom
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <button
              type="button"
              onClick={() =>
                tutorStore.setAiConfig({
                  reasoningMode: 'fast',
                  model:
                    snap.aiConfig.provider === 'codex-cli'
                      ? 'chatgpt-plus-codex'
                      : snap.aiConfig.provider === 'gemini'
                        ? 'gemini-flash-latest'
                        : 'gpt-4.1',
                })
              }
              style={{
                ...btnBase,
                fontSize: 11,
                background:
                  (snap.aiConfig.reasoningMode ?? 'fast') === 'fast'
                    ? 'rgba(16, 185, 129, 0.28)'
                    : '#1e293b',
                borderColor:
                  (snap.aiConfig.reasoningMode ?? 'fast') === 'fast'
                    ? '#10b981'
                    : 'rgba(148, 163, 184, 0.24)',
              }}
            >
              {tr('⚡ Chuẩn nhanh (~10s)', '⚡ Fast (~10s)', locale)}
            </button>
            <button
              type="button"
              onClick={() =>
                tutorStore.setAiConfig({
                  reasoningMode: 'deep',
                  model:
                    snap.aiConfig.provider === 'codex-cli'
                      ? 'chatgpt-plus-codex'
                      : snap.aiConfig.provider === 'gemini'
                        ? 'gemini-pro-latest'
                        : 'o4-mini',
                })
              }
              style={{
                ...btnBase,
                fontSize: 11,
                background:
                  snap.aiConfig.reasoningMode === 'deep'
                    ? 'rgba(168, 85, 247, 0.3)'
                    : '#1e293b',
                borderColor:
                  snap.aiConfig.reasoningMode === 'deep'
                    ? '#a855f7'
                    : 'rgba(148, 163, 184, 0.24)',
              }}
            >
              {tr('🧠 Chuyên sâu (Hình khó)', '🧠 Deep (Hard Geometry)', locale)}
            </button>
          </div>

          {snap.aiConfig.provider === 'codex-cli' ? (
            <div
              style={{
                padding: '7px 9px',
                borderRadius: 8,
                background: 'rgba(6, 78, 59, 0.32)',
                border: '1px solid rgba(52, 211, 153, 0.4)',
                fontSize: 11,
                color: '#a7f3d0',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>
                  {tr(
                    'Dùng trực tiếp ChatGPT Plus qua Codex CLI (0đ API)',
                    'Use ChatGPT Plus directly via Local Codex CLI ($0 API)',
                    locale,
                  )}
                </strong>
                <button
                  type="button"
                  onClick={() => void handleCheckCodex()}
                  style={{ ...btnBase, height: 22, padding: '0 7px', fontSize: 10 }}
                >
                  {tr('Kiểm tra', 'Check', locale)}
                </button>
              </div>
              {codexInfo ? (
                codexInfo.available ? (
                  <span style={{ color: '#4ade80' }}>
                    {tr(
                      '✅ Đã sẵn sàng! Không cần nhập API Key — hỗ trợ cả văn bản & ảnh đề.',
                      '✅ Ready! No API key needed — supports both text & problem images.',
                      locale,
                    )}
                  </span>
                ) : (
                  <span style={{ color: '#fca5a5' }}>⚠️ {codexInfo.error}</span>
                )
              ) : (
                <span>
                  {tr(
                    'Bấm "Kiểm tra" hoặc soạn bài ngay — hệ thống tự tìm codex.exe trên máy.',
                    'Click "Check" or generate a lesson — codex.exe is auto-detected.',
                    locale,
                  )}
                </span>
              )}
            </div>
          ) : (
            <>
              <input
                type="password"
                value={snap.aiConfig.apiKey}
                onChange={(e) => tutorStore.setAiConfig({ apiKey: e.target.value })}
                placeholder={
                  snap.aiConfig.provider === 'gemini'
                    ? tr(
                        'Dán Gemini API Key (AIza... — Google AI Pro có sẵn $10/tháng)',
                        'Paste Gemini API Key (AIza...)',
                        locale,
                      )
                    : tr(
                        'Dán OpenAI / DeepSeek / OpenRouter API Key (sk-...)',
                        'Paste OpenAI / DeepSeek / OpenRouter API Key (sk-...)',
                        locale,
                      )
                }
                style={inputStyle}
              />
              {snap.aiConfig.provider === 'openai' && (
                <input
                  type="text"
                  value={snap.aiConfig.baseUrl ?? ''}
                  onChange={(e) => tutorStore.setAiConfig({ baseUrl: e.target.value })}
                  placeholder={tr(
                    'Base URL tùy chọn (để trống = OpenAI; vd: https://api.deepseek.com/v1)',
                    'Optional Base URL (blank = OpenAI; e.g. https://api.deepseek.com/v1)',
                    locale,
                  )}
                  style={inputStyle}
                />
              )}
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  type="text"
                  value={snap.aiConfig.model}
                  onChange={(e) => tutorStore.setAiConfig({ model: e.target.value })}
                  placeholder={tr(
                    'Tự động chọn model mới nhất từ Key (Gemini 4 / 3.5)',
                    'Auto-select latest model from key',
                    locale,
                  )}
                  style={{ ...inputStyle, flex: 1 }}
                />
                {snap.aiConfig.provider === 'gemini' && (
                  <button
                    type="button"
                    onClick={handleScanGeminiModels}
                    disabled={scanningModels || !snap.aiConfig.apiKey.trim()}
                    title={tr(
                      'Quét danh sách model thật đang khả dụng trên API Key của bạn',
                      'Scan live models available for your API key',
                      locale,
                    )}
                    style={{
                      ...btnBase,
                      height: 32,
                      padding: '0 8px',
                      fontSize: 11,
                      whiteSpace: 'nowrap',
                      background: '#0f766e',
                      borderColor: '#14b8a6',
                      opacity: scanningModels || !snap.aiConfig.apiKey.trim() ? 0.55 : 1,
                    }}
                  >
                    {scanningModels
                      ? tr('Đang quét...', 'Scanning...', locale)
                      : tr('🔄 Quét model', '🔄 Scan Models', locale)}
                  </button>
                )}
              </div>
              {liveModels.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {liveModels.slice(0, 6).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => tutorStore.setAiConfig({ model: m })}
                      style={{
                        padding: '2px 7px',
                        borderRadius: 999,
                        fontSize: 10.5,
                        cursor: 'pointer',
                        border:
                          snap.aiConfig.model === m
                            ? '1px solid #38bdf8'
                            : '1px solid rgba(148,163,184,0.28)',
                        background:
                          snap.aiConfig.model === m
                            ? 'rgba(56,189,248,0.22)'
                            : 'rgba(15,23,42,0.7)',
                        color: snap.aiConfig.model === m ? '#7dd3fc' : '#cbd5e1',
                      }}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
          <div style={{ fontSize: 10.5, color: '#94a3b8' }}>
            {tr(
              'Khóa chỉ lưu cục bộ trên máy tính của thầy. Các dạng đại số / bài mẫu chạy 100% offline không cần key.',
              'Keys are stored locally only. Built-in algebra & showcase demos run 100% offline with no key.',
              locale,
            )}
          </div>
        </div>
      )}

      {/* Curriculum Lock — SGK Toán Kết nối tri thức 2026: Lớp → Chương → Bài */}
      <div
        style={{
          padding: 9,
          borderRadius: 10,
          background: 'rgba(30, 41, 59, 0.72)',
          border: '1px solid rgba(96, 165, 250, 0.25)',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 11.5, fontWeight: 700, color: '#93c5fd', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <BookOpen size={13} />
            {tr('Khóa chương trình SGK Kết nối tri thức', 'Curriculum Scope Lock (Grades 6–12)', locale)}
          </span>
          <span style={{ fontSize: 10.5, color: '#94a3b8' }}>
            {tr('Chống giải vượt cấp', 'No out-of-scope theorems', locale)}
          </span>
        </div>
        <select
          id="tutor-grade-select"
          value={snap.lockedGrade === null ? 'auto' : String(snap.lockedGrade)}
          onChange={(e) => {
            const v = e.target.value;
            tutorStore.setCurriculumLock(
              v === 'auto' ? null : (Number(v) as CurriculumGrade),
              snap.lockedSemester,
            );
          }}
          style={{ ...inputStyle, padding: '5px 8px', fontSize: 12 }}
        >
          <option value="auto">
            {tr('Tự nhận diện Lớp / Bài', 'Auto-detect Grade / Topic', locale)}
          </option>
          {([6, 7, 8, 9, 10, 11, 12] as const).map((g) => (
            <option key={g} value={String(g)}>
              {tr(`Khóa Toán Lớp ${g}`, `Lock Grade ${g} Math`, locale)}
            </option>
          ))}
        </select>
        {snap.lockedGrade !== null && (
          <select
            id="tutor-chapter-select"
            value={snap.lockedChapterId ?? ''}
            onChange={(e) => tutorStore.setCurriculumChapter(e.target.value || null)}
            style={{ ...inputStyle, padding: '5px 8px', fontSize: 12 }}
          >
            <option value="">
              {tr(
                `Cả năm (mọi chương của lớp ${snap.lockedGrade})`,
                `Full Year (all Grade ${snap.lockedGrade} chapters)`,
                locale,
              )}
            </option>
            {getChaptersForGrade(snap.lockedGrade).map((c) => (
              <option key={c.id} value={c.id}>
                {c.semester === 1 ? tr('HK1', 'Sem 1', locale) : tr('HK2', 'Sem 2', locale)} ·{' '}
                {getCurriculumLabel(c.id, c.title, locale)}
              </option>
            ))}
          </select>
        )}
        {snap.lockedGrade !== null && snap.lockedChapterId && (
          <select
            id="tutor-lesson-select"
            value={snap.lockedLessonId ?? ''}
            onChange={(e) => tutorStore.setCurriculumLesson(e.target.value || null)}
            style={{ ...inputStyle, padding: '5px 8px', fontSize: 12 }}
          >
            <option value="">
              {tr('Đến hết chương này', 'Up to end of this chapter', locale)}
            </option>
            {(
              getChaptersForGrade(snap.lockedGrade).find((c) => c.id === snap.lockedChapterId)
                ?.lessons ?? []
            ).map((l) => (
              <option key={l.id} value={l.id}>
                {getCurriculumLabel(l.id, l.title, locale)}
              </option>
            ))}
          </select>
        )}
        {snap.lockedLessonId && (
          <div style={{ fontSize: 10.5, color: '#86efac' }}>
            {tr(
              'Chỉ được dùng kiến thức từ bài đã chọn trở về trước — cấm kiến thức bài sau.',
              'Restricted to concepts from this lesson or earlier — later theorems are blocked.',
              locale,
            )}
          </div>
        )}
      </div>

      {/* Problem Input & Quick Demos (when no active lesson OR collapsible) */}
      {!snap.script ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: '#cbd5e1' }}>
              {tr('Nhập hoặc Ctrl+V (chữ / ảnh chụp đề):', 'Type or Ctrl+V (text / problem screenshot):', locale)}
            </span>
            <button
              id="tutor-paste-btn"
              type="button"
              onClick={() => void handlePasteButtonClick()}
              title={tr(
                'Dán nhanh văn bản hoặc ảnh chụp đề từ bộ nhớ tạm',
                'Quick-paste problem text or screenshot from clipboard',
                locale,
              )}
              style={{
                ...btnBase,
                height: 24,
                padding: '0 8px',
                fontSize: 11,
                color: '#7dd3fc',
                borderColor: 'rgba(56, 189, 248, 0.35)',
              }}
            >
              <ClipboardPaste size={12} />
              <span>{tr('Dán đề', 'Paste', locale)}</span>
            </button>
          </div>

          <textarea
            id="tutor-problem-input"
            rows={3}
            value={promptDraft}
            onChange={(e) => setPromptDraft(e.target.value)}
            placeholder={tr(
              'Nhập hoặc Ctrl+V đề bài (chữ hoặc ảnh chụp màn hình Win+Shift+S đều nhận trực tiếp ở đây)...',
              'Type or Ctrl+V a math problem (text or screenshot directly here)...',
              locale,
            )}
            style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.45 }}
          />

          {pastedImageDataUrl && (
            <div
              id="tutor-pasted-image-preview"
              style={{
                padding: 8,
                borderRadius: 10,
                background: 'rgba(16, 185, 129, 0.14)',
                border: '1px solid rgba(52, 211, 153, 0.45)',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <img
                src={pastedImageDataUrl}
                alt={tr('Ảnh đề bài đã dán', 'Pasted problem image', locale)}
                style={{
                  width: 68,
                  height: 46,
                  objectFit: 'cover',
                  borderRadius: 6,
                  border: '1px solid rgba(255,255,255,0.2)',
                  background: '#0f172a',
                }}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: '#6ee7b7' }}>
                  {tr('Đã nhận ảnh đề bài', 'Problem image attached', locale)}
                </div>
                <div style={{ fontSize: 10.5, color: '#94a3b8' }}>
                  {tr(
                    'Bấm nút bên dưới để AI số hóa thành KaTeX & dựng hình.',
                    'Click below to digitize into KaTeX & construct figure with AI.',
                    locale,
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPastedImageDataUrl(null);
                  setPasteFeedback(null);
                }}
                style={{ ...btnBase, width: 24, height: 24, padding: 0 }}
                title={tr('Gỡ ảnh đã dán', 'Remove attached image', locale)}
              >
                <X size={13} />
              </button>
            </div>
          )}

          {pasteFeedback && !snap.error && (
            <div style={{ fontSize: 11, color: '#7dd3fc' }}>{pasteFeedback}</div>
          )}

          {/* Figure Mode Selector: Auto / With Figure / No Figure (faster for Algebra!) */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 5 }}>
            {(
              [
                {
                  id: 'auto',
                  label: tr('🤖 Tự động', '🤖 Auto', locale),
                  title: tr(
                    'Hình học tự vẽ hình, Đại số thuần chỉ viết lời giải',
                    'Auto-draw for geometry/graphs, solution-only for pure algebra',
                    locale,
                  ),
                },
                {
                  id: 'with-figure',
                  label: tr('📐 Có vẽ hình', '📐 With Figure', locale),
                  title: tr(
                    'Bắt buộc dựng hình giải tích / đồ thị',
                    'Always construct analytic figure / graph',
                    locale,
                  ),
                },
                {
                  id: 'no-figure',
                  label: tr('📝 Không hình', '📝 No Figure', locale),
                  title: tr(
                    'Chỉ giải tự luận tràn rộng, không vẽ hình (nhanh hơn 35%)',
                    'Full-width solution only, no diagram (35% faster)',
                    locale,
                  ),
                },
              ] as const
            ).map((fm) => {
              const active = snap.figureMode === fm.id;
              return (
                <button
                  key={fm.id}
                  id={`tutor-figmode-${fm.id}`}
                  type="button"
                  title={fm.title}
                  onClick={() => tutorStore.setFigureMode(fm.id)}
                  style={{
                    ...btnBase,
                    height: 26,
                    padding: '0 6px',
                    fontSize: 11,
                    background: active ? 'rgba(56, 189, 248, 0.24)' : 'rgba(30, 41, 59, 0.7)',
                    borderColor: active ? '#38bdf8' : 'rgba(148, 163, 184, 0.22)',
                    color: active ? '#e0f2fe' : '#cbd5e1',
                  }}
                >
                  {fm.label}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            <button
              id="tutor-generate-btn"
              type="button"
              disabled={snap.busy}
              onClick={() => void handleGenerateFromText(false)}
              style={{
                ...btnBase,
                flex: 1,
                height: 36,
                background: pastedImageDataUrl
                  ? 'linear-gradient(135deg, #059669, #047857)'
                  : 'linear-gradient(135deg, #2563eb, #1d4ed8)',
                borderColor: pastedImageDataUrl ? '#34d399' : '#60a5fa',
                color: '#ffffff',
                fontWeight: 700,
              }}
            >
              <Sparkles size={14} />
              <span>
                {snap.busy
                  ? tr('Đang soạn bài...', 'Generating lesson...', locale)
                  : pastedImageDataUrl
                    ? tr('Số hóa ảnh đề & Soạn bài giảng (AI)', 'Digitize Image & Generate Lesson (AI)', locale)
                    : tr('Soạn bài giảng (0đ trước)', 'Generate Lesson (Offline First)', locale)}
              </span>
            </button>
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            <button
              id="tutor-rewrite-btn"
              type="button"
              disabled={snap.busy}
              onClick={() => void handleRewriteProblem()}
              title={tr(
                'Chỉ viết lại đề gọn đẹp ở góc bảng để thầy tự giảng — đề chữ chạy 0 đồng offline',
                'Format only the problem statement cleanly onto the board — text runs offline',
                locale,
              )}
              style={{
                ...btnBase,
                flex: 1,
                height: 32,
                background: 'rgba(250, 204, 21, 0.16)',
                borderColor: 'rgba(250, 204, 21, 0.55)',
                color: '#fde047',
                fontWeight: 700,
              }}
            >
              <Edit3 size={13} />
              <span>
                {tr(
                  '✨ Viết lại đề (chỉ đưa đề gọn lên bảng)',
                  '✨ Format Problem Only (place cleanly on board)',
                  locale,
                )}
              </span>
            </button>
          </div>

          {/* Way 2 (0 VND): 1-Click Copy Prompt <-> Paste JSON with Web ChatGPT Plus / Gemini Pro */}
          <div
            style={{
              padding: 8,
              borderRadius: 10,
              background: 'rgba(30, 41, 59, 0.6)',
              border: '1px solid rgba(148, 163, 184, 0.22)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <button
              type="button"
              id="tutor-manual-web-toggle"
              onClick={() => setShowManualWeb((v) => !v)}
              style={{
                ...btnBase,
                width: '100%',
                height: 28,
                justifyContent: 'space-between',
                background: 'transparent',
                border: 'none',
                padding: '0 2px',
                color: '#93c5fd',
                fontSize: 11.5,
              }}
            >
              <span>
                {tr(
                  '📋 Dùng Web ChatGPT Plus / Gemini Pro (Copy ↔ Dán JSON · 0đ)',
                  '📋 Use Web ChatGPT Plus / Gemini Pro (Copy ↔ Paste JSON · $0)',
                  locale,
                )}
              </span>
              <span>{showManualWeb ? '▲' : '▼'}</span>
            </button>
            {showManualWeb && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <button
                  type="button"
                  id="tutor-copy-prompt-btn"
                  onClick={() => void handleCopyManualPrompt()}
                  style={{
                    ...btnBase,
                    width: '100%',
                    height: 30,
                    background: 'rgba(56, 189, 248, 0.18)',
                    borderColor: 'rgba(56, 189, 248, 0.5)',
                    color: '#7dd3fc',
                  }}
                >
                  {tr(
                    '📋 1. Copy Prompt chuẩn Gauss (dán sang ChatGPT+ / Gemini Pro)',
                    '📋 1. Copy Gauss Prompt (paste into ChatGPT+ / Gemini Pro)',
                    locale,
                  )}
                </button>
                {manualCopyMsg && (
                  <div style={{ fontSize: 10.5, color: '#86efac', lineHeight: 1.35 }}>
                    {manualCopyMsg}
                  </div>
                )}
                <textarea
                  id="tutor-manual-json-input"
                  rows={3}
                  value={manualJsonDraft}
                  onChange={(e) => setManualJsonDraft(e.target.value)}
                  placeholder={tr(
                    '2. Dán nguyên khối JSON từ ChatGPT Plus / Gemini Pro vào đây...',
                    '2. Paste the full JSON response from ChatGPT Plus / Gemini Pro here...',
                    locale,
                  )}
                  style={{ ...inputStyle, resize: 'vertical', fontSize: 11.5 }}
                />
                <button
                  type="button"
                  id="tutor-import-json-btn"
                  disabled={!manualJsonDraft.trim()}
                  onClick={handleImportManualJson}
                  style={{
                    ...btnBase,
                    width: '100%',
                    height: 32,
                    background: 'linear-gradient(135deg, #059669, #10b981)',
                    borderColor: '#34d399',
                    color: '#ffffff',
                    opacity: manualJsonDraft.trim() ? 1 : 0.5,
                  }}
                >
                  {tr(
                    '📥 3. Nạp JSON → Dựng hình giải tích & Kiểm định 100%',
                    '📥 3. Import JSON → Solve Geometry & Verify 100%',
                    locale,
                  )}
                </button>
              </div>
            )}
          </div>

          {/* 1-Click Digitize Pasted Image on Board */}
          {latestImage && (
            <div
              style={{
                padding: 8,
                borderRadius: 10,
                background: 'rgba(16, 185, 129, 0.12)',
                border: '1px solid rgba(52, 211, 153, 0.38)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11.5 }}>
                <span style={{ color: '#6ee7b7', fontWeight: 700 }}>
                  {tr(
                    `Phát hiện ảnh đề trên bảng (${pageImages.length} ảnh)`,
                    `Detected problem image on board (${pageImages.length})`,
                    locale,
                  )}
                </span>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={removeOrigImg}
                    onChange={(e) => setRemoveOrigImg(e.target.checked)}
                  />
                  {tr('Thay ảnh mờ', 'Replace image', locale)}
                </label>
              </div>
              <button
                id="tutor-digitize-img-btn"
                type="button"
                disabled={snap.busy}
                onClick={() => void handleDigitizeBoardImage()}
                style={{
                  ...btnBase,
                  height: 32,
                  background: '#059669',
                  borderColor: '#34d399',
                  color: '#ffffff',
                }}
              >
                <ImageIcon size={14} />
                <span>
                  {tr(
                    'Số hóa ảnh đề → KaTeX & Dựng hình (AI)',
                    'Digitize Board Image → KaTeX & Figure (AI)',
                    locale,
                  )}
                </span>
              </button>
            </div>
          )}

          {/* Instant 0-VND Interactive Textbook Showcase Demos */}
          <div>
            <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 5 }}>
              {tr(
                'Chạy thử ngay bài mẫu chuẩn SGK (0 đồng · Đầy đủ hiệu ứng hình học):',
                'Try instant interactive demos (Offline · Full geometry cues):',
                locale,
              )}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
              {BUILTIN_DEMOS.map((demo) => (
                <button
                  key={demo.id}
                  id={`tutor-${demo.id}`}
                  type="button"
                  onClick={() => tutorStore.loadDemo(demo.id)}
                  style={{
                    ...btnBase,
                    height: 30,
                    fontSize: 11,
                    justifyContent: 'flex-start',
                    padding: '0 8px',
                    background: 'rgba(30, 41, 59, 0.9)',
                  }}
                >
                  {locale === 'en' ? demo.labelEn : demo.labelVi}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        /* ACTIVE INTERACTIVE LESSON PRESENTER */
        <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
          {/* Detected Curriculum & Source Status */}
          <div
            style={{
              padding: '8px 10px',
              borderRadius: 10,
              background: 'rgba(30, 41, 59, 0.85)',
              border: '1px solid rgba(96, 165, 250, 0.3)',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <strong style={{ fontSize: 12.5, color: '#f8fafc' }}>{snap.script.title}</strong>
              <button
                type="button"
                title={tr('Soạn bài khác', 'New problem', locale)}
                onClick={() => tutorStore.clearLesson()}
                style={{ ...btnBase, height: 22, padding: '0 6px', fontSize: 11 }}
              >
                <RotateCcw size={11} />
                <span>{tr('Bài mới', 'New', locale)}</span>
              </button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 11 }}>
              <span
                id="tutor-curriculum-badge"
                style={{
                  padding: '2px 7px',
                  borderRadius: 999,
                  background: 'rgba(59, 130, 246, 0.22)',
                  color: '#93c5fd',
                  fontWeight: 700,
                }}
              >
                {formatCurriculumBadge(snap.script.curriculum, locale)}
              </span>
              <span style={{ color: '#86efac' }}>{sourceLabel(snap.script.source)}</span>
            </div>

            {violations.length === 0 ? (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, color: '#4ade80' }}>
                <CheckCircle2 size={12} />
                <span>
                  {tr(
                    'Đúng phạm vi kiến thức — 0 lỗi vượt cấp!',
                    'Within curriculum scope — 0 out-of-scope violations!',
                    locale,
                  )}
                </span>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11, color: '#fbbf24' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 700 }}>
                  <AlertTriangle size={12} />
                  {tr(
                    `Cảnh báo kiến thức vượt cấp (${violations.length}):`,
                    `Out-of-scope warnings (${violations.length}):`,
                    locale,
                  )}
                </span>
                {violations.map((v, i) => (
                  <span key={i} style={{ paddingLeft: 16 }}>
                    • {tr('Bước', 'Step', locale)} {v.stepIndex + 1}: {v.term} ({v.reason})
                  </span>
                ))}
              </div>
            )}

            {snap.script.verification && (
              snap.script.verification.passed ? (
                <div
                  data-testid="tutor-verify-pass"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 11,
                    color: '#34d399',
                    fontWeight: 600,
                  }}
                >
                  <CheckCircle2 size={12} />
                  <span>
                    {tr(
                      `Kiểm định Toán & Hình học: 100% Đạt (${snap.script.verification.passedChecks}/${snap.script.verification.totalChecks}${snap.script.verification.repairRounds > 0 ? ` · tự sửa ${snap.script.verification.repairRounds} vòng` : ''})`,
                      `Math & Geometry Verified: 100% Passed (${snap.script.verification.passedChecks}/${snap.script.verification.totalChecks}${snap.script.verification.repairRounds > 0 ? ` · auto-repaired ${snap.script.verification.repairRounds}x` : ''})`,
                      locale,
                    )}
                  </span>
                </div>
              ) : (
                <div
                  data-testid="tutor-verify-warn"
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 3,
                    fontSize: 11,
                    color: '#fca5a5',
                    padding: '6px 8px',
                    borderRadius: 8,
                    background: 'rgba(127, 29, 29, 0.35)',
                    border: '1px solid rgba(248, 113, 113, 0.4)',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 700 }}>
                    <AlertTriangle size={12} />
                    {tr(
                      `Cảnh báo kiểm định Toán học (${snap.script.verification.issues.filter((i) => i.severity === 'error').length} lỗi):`,
                      `Math verification warnings (${snap.script.verification.issues.filter((i) => i.severity === 'error').length} error(s)):`,
                      locale,
                    )}
                  </span>
                  {snap.script.verification.issues
                    .filter((i) => i.severity === 'error')
                    .slice(0, 5)
                    .map((iss, idx) => (
                      <span key={idx} style={{ paddingLeft: 14 }}>
                        •{' '}
                        {iss.stepIndex !== undefined
                          ? `${tr('Dòng', 'Line', locale)} ${iss.stepIndex + 1}: `
                          : ''}
                        {iss.message} {iss.measured ? `(${iss.measured})` : ''}
                      </span>
                    ))}
                </div>
              )
            )}
          </div>

          {/* 3-Level Pedagogical Switcher */}
          <div>
            <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>
              {tr('Mức độ giảng dạy (đổi ngay trên lớp):', 'Teaching Level (switch live):', locale)}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
              {LEVEL_META.map((lv) => {
                const active = snap.level === lv.id;
                return (
                  <button
                    key={lv.id}
                    id={`tutor-level-${lv.id}`}
                    type="button"
                    title={locale === 'en' ? lv.descEn : lv.descVi}
                    aria-pressed={active}
                    onClick={() => tutorStore.setLevel(lv.id)}
                    style={{
                      ...btnBase,
                      height: 32,
                      background: active ? 'rgba(37, 99, 235, 0.35)' : 'rgba(30, 41, 59, 0.75)',
                      borderColor: active ? '#60a5fa' : 'rgba(148, 163, 184, 0.22)',
                      color: active ? '#ffffff' : '#cbd5e1',
                    }}
                  >
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                        background: lv.dot,
                        flexShrink: 0,
                      }}
                    />
                    <span>{locale === 'en' ? lv.labelEn : lv.labelVi}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2 Text Style Switcher: LaTeX SGK vs Animated Handwriting */}
          <div>
            <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>
              {tr('Hình thức chữ viết trình diễn:', 'Board Typography Style:', locale)}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <button
                id="tutor-style-latex"
                type="button"
                aria-pressed={snap.textStyle === 'latex'}
                onClick={() => tutorStore.setTextStyle('latex')}
                style={{
                  ...btnBase,
                  height: 32,
                  background: snap.textStyle === 'latex' ? '#2563eb' : 'rgba(30, 41, 59, 0.75)',
                  borderColor: snap.textStyle === 'latex' ? '#60a5fa' : 'rgba(148,163,184,0.22)',
                  color: snap.textStyle === 'latex' ? '#ffffff' : '#cbd5e1',
                }}
              >
                <Type size={13} />
                <span>{tr('Chuẩn LaTeX SGK', 'Textbook LaTeX', locale)}</span>
              </button>
              <button
                id="tutor-style-handwriting"
                type="button"
                aria-pressed={snap.textStyle === 'handwriting'}
                onClick={() => tutorStore.setTextStyle('handwriting')}
                style={{
                  ...btnBase,
                  height: 32,
                  background: snap.textStyle === 'handwriting' ? '#059669' : 'rgba(30, 41, 59, 0.75)',
                  borderColor: snap.textStyle === 'handwriting' ? '#34d399' : 'rgba(148,163,184,0.22)',
                  color: snap.textStyle === 'handwriting' ? '#ffffff' : '#cbd5e1',
                }}
              >
                <PenTool size={13} />
                <span>{tr('Chữ viết tay', 'Handwriting', locale)}</span>
              </button>
            </div>
          </div>

          {/* Voice (VieNeu · Hải Đăng / EN WAV) + Auto presentation + Export */}
          <div
            id="tutor-auto-panel"
            style={{
              padding: 10,
              borderRadius: 12,
              background: 'rgba(15, 23, 42, 0.9)',
              border: '1px solid rgba(52, 211, 153, 0.35)',
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                <input
                  id="tutor-voice-toggle"
                  type="checkbox"
                  checked={narrationSnap.enabled}
                  onChange={(e) => narrationService.setEnabled(e.target.checked)}
                />
                <Volume2 size={14} color="#6ee7b7" />
                <span>
                  {tr(`Giọng đọc ${narrationSnap.voice}`, 'Voice Narration (EN)', locale)}
                </span>
              </label>
              <div style={{ display: 'inline-flex', gap: 4 }}>
                <button
                  id="tutor-voice-pick-btn"
                  type="button"
                  onClick={async () => {
                    const res = await window.gaussBoard?.ttsPickPython?.();
                    if (res && !res.canceled) {
                      await narrationService.refreshStatus();
                    }
                  }}
                  style={{ ...btnBase, height: 24, padding: '0 7px', fontSize: 10.5 }}
                  title={tr(
                    'Chọn file python.exe trong thư mục voice_env trên máy này (tự lưu đi theo app)',
                    'Select python.exe inside voice_env for local TTS engine',
                    locale,
                  )}
                >
                  {tr('📂 Chọn giọng', '📂 Voice Env', locale)}
                </button>
                <button
                  id="tutor-voice-warm-btn"
                  type="button"
                  disabled={narrationSnap.warming}
                  onClick={() => void narrationService.warmUp()}
                  style={{ ...btnBase, height: 24, padding: '0 8px', fontSize: 11 }}
                  title={tr(
                    'Nạp sẵn mô hình giọng nói để câu đầu tiên không bị chậm',
                    'Pre-load TTS model so the first sentence plays immediately',
                    locale,
                  )}
                >
                  {narrationSnap.warming
                    ? tr('Đang nạp…', 'Loading…', locale)
                    : narrationSnap.available
                      ? tr('✓ Sẵn sàng', '✓ Ready', locale)
                      : tr('Nạp giọng', 'Warm Up', locale)}
                </button>
              </div>
            </div>
            {narrationSnap.error && (
              <div style={{ fontSize: 10.5, color: '#fbbf24' }}>
                {tr(
                  `Giọng đọc chưa sẵn sàng — sẽ chạy im lặng theo nhịp viết (${narrationSnap.error.slice(0, 90)})`,
                  `WAV TTS not ready — using fallback/silent pacing (${narrationSnap.error.slice(0, 90)})`,
                  locale,
                )}
              </div>
            )}

            {!snap.autoRunning ? (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                <button
                  id="tutor-auto-run-btn"
                  type="button"
                  onClick={() => void tutorStore.runAuto({ record: false })}
                  style={{
                    ...btnBase,
                    height: 36,
                    background: 'linear-gradient(135deg, #2563eb, #4f46e5)',
                    borderColor: '#818cf8',
                    color: '#fff',
                    fontWeight: 800,
                  }}
                  title={tr(
                    'Tự trình chiếu: đề → vẽ hình → từng dòng lời giải, có giọng đọc',
                    'Auto-present: problem → figure → line-by-line solution with voice',
                    locale,
                  )}
                >
                  <Play size={14} />
                  <span>{tr('Chạy tự động toàn bài', 'Auto-Present Lesson', locale)}</span>
                </button>
                <button
                  id="tutor-auto-record-btn"
                  type="button"
                  onClick={() => void tutorStore.runAuto({ record: true })}
                  style={{
                    ...btnBase,
                    height: 36,
                    background: 'linear-gradient(135deg, #dc2626, #be123c)',
                    borderColor: '#fb7185',
                    color: '#fff',
                    fontWeight: 800,
                  }}
                  title={tr(
                    'Tự chạy toàn bộ bài giảng và lưu thành Video 1080p có giọng đọc',
                    'Auto-present the full lesson and save as a narrated 1080p video',
                    locale,
                  )}
                >
                  <Video size={14} />
                  <span>{tr('Tự chạy & Lưu Video', 'Auto & Record Video', locale)}</span>
                </button>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {snap.autoPaused ? (
                  <button
                    id="tutor-auto-resume-btn"
                    type="button"
                    onClick={() => tutorStore.resumeAuto()}
                    style={{ ...btnBase, height: 34, background: '#16a34a', color: '#fff', fontWeight: 800 }}
                  >
                    <Play size={14} />
                    <span>{tr('Tiếp tục', 'Resume', locale)}</span>
                  </button>
                ) : (
                  <button
                    id="tutor-auto-pause-btn"
                    type="button"
                    onClick={() => tutorStore.pauseAuto()}
                    style={{ ...btnBase, height: 34, background: '#d97706', color: '#fff', fontWeight: 800 }}
                  >
                    <Pause size={14} />
                    <span>{tr('Tạm dừng', 'Pause', locale)}</span>
                  </button>
                )}
                <button
                  id="tutor-auto-stop-btn"
                  type="button"
                  onClick={() => tutorStore.stopAuto()}
                  style={{ ...btnBase, height: 34, background: '#b91c1c', color: '#fff', fontWeight: 800 }}
                >
                  <Square size={13} />
                  <span>
                    {snap.autoRecording
                      ? tr('Dừng & Lưu video', 'Stop & Save Video', locale)
                      : tr('Dừng', 'Stop', locale)}
                  </span>
                </button>
              </div>
            )}

            {snap.autoRunning && (
              <div style={{ fontSize: 11.5, color: '#6ee7b7', fontWeight: 700 }}>
                {snap.autoRecording ? tr('🔴 Đang ghi hình · ', '🔴 Recording · ', locale) : '▶ '}
                {snap.autoLabel || tr('Đang chạy…', 'Running…', locale)}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 6, alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: 6 }}>
                {onExportPdf && (
                  <button
                    id="tutor-export-pdf-btn"
                    type="button"
                    onClick={onExportPdf}
                    style={{ ...btnBase, height: 28, color: '#7dd3fc', flex: 1 }}
                    title={tr('Xuất toàn bộ bảng bài giảng thành file PDF', 'Export board lesson to PDF', locale)}
                  >
                    <FileDown size={13} />
                    <span>{tr('Xuất PDF', 'Export PDF', locale)}</span>
                  </button>
                )}
              </div>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#94a3b8' }}>
                {tr('Tốc độ', 'Speed', locale)}
                <select
                  id="tutor-speed-select"
                  value={String(snap.speed)}
                  onChange={(e) => tutorStore.setSpeed(Number(e.target.value))}
                  style={{ ...inputStyle, width: 70, padding: '3px 5px', fontSize: 11.5 }}
                >
                  <option value="0.5">{tr('0.5× (Rất chậm)', '0.5× (Very Slow)', locale)}</option>
                  <option value="0.75">{tr('0.75× (Chậm)', '0.75× (Slow)', locale)}</option>
                  <option value="1">{tr('1× (Vừa giảng)', '1× (Normal)', locale)}</option>
                  <option value="1.25">{tr('1.25× (Nhanh)', '1.25× (Fast)', locale)}</option>
                </select>
              </label>
            </div>
          </div>

          {/* Board Anchor Placement (Figure & Solution) + Sticky Figure Follow */}
          <div
            id="tutor-anchor-panel"
            style={{
              padding: 9,
              borderRadius: 12,
              background: 'rgba(15, 23, 42, 0.88)',
              border: '1px solid rgba(148, 163, 184, 0.28)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: '#cbd5e1' }}>
                {tr('📍 Vị trí vẽ Hình & Lời giải trên bảng', '📍 Figure & Solution Board Anchors', locale)}
              </span>
              {(snap.figureAnchor || snap.solutionAnchor) && (
                <button
                  id="tutor-reset-anchors-btn"
                  type="button"
                  onClick={() => tutorStore.resetAnchors()}
                  style={{ ...btnBase, height: 22, padding: '0 7px', fontSize: 10.5 }}
                >
                  {tr('↺ Mặc định', '↺ Reset', locale)}
                </button>
              )}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <button
                id="tutor-pick-figure-btn"
                type="button"
                onClick={() => tutorStore.setPickMode('figure')}
                style={{
                  ...btnBase,
                  height: 30,
                  fontSize: 11.5,
                  background:
                    snap.pickMode === 'figure'
                      ? '#d97706'
                      : snap.figureAnchor
                        ? 'rgba(217, 119, 6, 0.22)'
                        : 'rgba(30, 41, 59, 0.85)',
                  borderColor: snap.pickMode === 'figure' ? '#fbbf24' : 'rgba(148, 163, 184, 0.28)',
                  color: snap.pickMode === 'figure' ? '#fff' : '#fde047',
                }}
              >
                {snap.pickMode === 'figure'
                  ? tr('🎯 Chấm vị trí Hình…', '🎯 Click Figure Spot…', locale)
                  : snap.figureAnchor
                    ? `${tr('📍 Hình', '📍 Fig', locale)} (${snap.figureAnchor.x},${snap.figureAnchor.y})`
                    : tr('📍 Chọn vị trí Hình', '📍 Set Figure Spot', locale)}
              </button>
              <button
                id="tutor-pick-solution-btn"
                type="button"
                onClick={() => tutorStore.setPickMode('solution')}
                style={{
                  ...btnBase,
                  height: 30,
                  fontSize: 11.5,
                  background:
                    snap.pickMode === 'solution'
                      ? '#0284c7'
                      : snap.solutionAnchor
                        ? 'rgba(2, 132, 199, 0.22)'
                        : 'rgba(30, 41, 59, 0.85)',
                  borderColor: snap.pickMode === 'solution' ? '#38bdf8' : 'rgba(148, 163, 184, 0.28)',
                  color: snap.pickMode === 'solution' ? '#fff' : '#7dd3fc',
                }}
              >
                {snap.pickMode === 'solution'
                  ? tr('🎯 Chấm vị trí Lời giải…', '🎯 Click Solution Spot…', locale)
                  : snap.solutionAnchor
                    ? `${tr('📍 Giải', '📍 Sol', locale)} (${snap.solutionAnchor.x},${snap.solutionAnchor.y})`
                    : tr('📍 Chọn vị trí Lời giải', '📍 Set Solution Spot', locale)}
              </button>
            </div>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#cbd5e1', cursor: 'pointer' }}>
              <input
                id="tutor-follow-figure-toggle"
                type="checkbox"
                checked={snap.followFigure}
                onChange={(e) => tutorStore.setFollowFigure(e.target.checked)}
              />
              <span>
                {tr(
                  '🧲 Hình vẽ tự đi theo lời giải khi bài dài xuống trang',
                  '🧲 Sticky figure follows long solutions when scrolling',
                  locale,
                )}
              </span>
            </label>
          </div>

          {/* Step-by-step figure construction */}
          {constructionSteps.length > 0 && (
            <div
              id="tutor-construction-panel"
              style={{
                padding: 10,
                borderRadius: 12,
                background: 'rgba(15, 23, 42, 0.9)',
                border: '1px solid rgba(250, 204, 21, 0.32)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <strong style={{ fontSize: 12, color: '#fde047' }}>
                  {tr(
                    `✏️ Dựng hình từng bước (${snap.constructionRevealed}/${constructionSteps.length})`,
                    `✏️ Step-by-Step Construction (${snap.constructionRevealed}/${constructionSteps.length})`,
                    locale,
                  )}
                </strong>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button
                    id="tutor-construct-undo-btn"
                    type="button"
                    disabled={snap.constructionRevealed <= 0 || snap.autoRunning}
                    onClick={() => tutorStore.undoConstruction()}
                    style={{ ...btnBase, height: 24, padding: '0 7px', fontSize: 11 }}
                    title={tr('Xóa bước vẽ vừa rồi', 'Undo last construction step', locale)}
                  >
                    <Undo2 size={11} />
                  </button>
                  <button
                    id="tutor-construct-seq-btn"
                    type="button"
                    disabled={
                      snap.autoRunning || snap.constructionRevealed >= constructionSteps.length
                    }
                    onClick={() => void tutorStore.playConstructionSequence()}
                    style={{ ...btnBase, height: 24, padding: '0 8px', fontSize: 11, color: '#fde047' }}
                    title={tr('Máy tự vẽ lần lượt từng bước còn lại', 'Animate remaining construction steps', locale)}
                  >
                    <Play size={11} />
                    <span>{tr('Vẽ tuần tự', 'Play All', locale)}</span>
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 150, overflowY: 'auto' }}>
                {constructionSteps.map((cs, i) => {
                  const done = i < snap.constructionRevealed;
                  const isNext = i === snap.constructionRevealed;
                  return (
                    <button
                      key={cs.id}
                      id={`tutor-construct-step-${i}`}
                      type="button"
                      disabled={snap.autoRunning || done}
                      onClick={() => void tutorStore.drawConstructionTo(i)}
                      style={{
                        ...btnBase,
                        height: 'auto',
                        minHeight: 28,
                        padding: '5px 8px',
                        justifyContent: 'flex-start',
                        textAlign: 'left',
                        fontSize: 11.5,
                        background: done
                          ? 'rgba(22, 163, 74, 0.2)'
                          : isNext
                            ? 'rgba(250, 204, 21, 0.18)'
                            : 'rgba(30, 41, 59, 0.7)',
                        borderColor: done
                          ? 'rgba(74, 222, 128, 0.5)'
                          : isNext
                            ? 'rgba(250, 204, 21, 0.6)'
                            : 'rgba(148, 163, 184, 0.2)',
                        color: done ? '#86efac' : '#e2e8f0',
                      }}
                    >
                      <span style={{ fontWeight: 800 }}>{done ? '✓' : `${i + 1}.`}</span>
                      <span>{cs.title}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 1:1 Exam-Grade Proof Lines (rendered identically to the chalkboard via KaTeX!) */}
          {steps.length > 0 && (
            <div
              id="tutor-solution-panel"
              style={{
                padding: 10,
                borderRadius: 12,
                background: 'rgba(15, 23, 42, 0.92)',
                border: '1px solid rgba(96, 165, 250, 0.35)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <strong style={{ fontSize: 12, color: '#93c5fd' }}>
                  {tr(
                    `📝 Bài giải chuẩn đi thi (${snap.revealedCount}/${steps.length} dòng)`,
                    `📝 Exam-Grade Solution (${snap.revealedCount}/${steps.length} lines)`,
                    locale,
                  )}
                </strong>
                <span style={{ fontSize: 10.5, color: '#94a3b8' }}>
                  {tr('Bấm dòng nào viết dòng đó', 'Click any line to write it', locale)}
                </span>
              </div>
              <style>{`
                .tutor-katex-inline .katex-display { margin: 0 !important; text-align: left !important; }
                .tutor-katex-inline .katex { font-size: 1em !important; }
              `}</style>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 260, overflowY: 'auto' }}>
                {steps.map((st, i) => {
                  const shown = revealedSet.has(st.id);
                  const isActive = snap.activeStepId === st.id;
                  const showSecHeader =
                    st.sectionId && st.sectionId !== steps[i - 1]?.sectionId;
                  const secObj = st.sectionId ? sectionById.get(st.sectionId) : undefined;
                  const uniqueCueKinds = Array.from(
                    new Set((st.visualCues ?? []).map((c) => c.kind)),
                  );
                  return (
                    <div key={st.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {showSecHeader && secObj && (
                        <button
                          id={`tutor-section-btn-${secObj.id}`}
                          type="button"
                          disabled={snap.autoRunning}
                          onClick={() => tutorStore.toggleSection(secObj.id)}
                          title={
                            revealedSecSet.has(secObj.id)
                              ? tr('Bấm lại để ẨN tiêu đề câu này khỏi bảng', 'Click again to HIDE this heading', locale)
                              : tr('Bấm để HIỆN dòng đề câu này lên bảng trước khi giải', 'Click to SHOW this part heading on the board', locale)
                          }
                          className="tutor-section-heading"
                          style={{
                            ...btnBase,
                            height: 'auto',
                            minHeight: 30,
                            padding: '5px 8px',
                            justifyContent: 'flex-start',
                            alignItems: 'center',
                            gap: 6,
                            marginTop: i > 0 ? 5 : 0,
                            background:
                              snap.activeSectionId === secObj.id && !snap.activeStepId
                                ? 'rgba(234, 179, 8, 0.28)'
                                : revealedSecSet.has(secObj.id)
                                  ? 'rgba(234, 179, 8, 0.14)'
                                  : 'rgba(30, 41, 59, 0.85)',
                            borderColor:
                              snap.activeSectionId === secObj.id && !snap.activeStepId
                                ? '#facc15'
                                : revealedSecSet.has(secObj.id)
                                  ? 'rgba(250, 204, 21, 0.5)'
                                  : 'rgba(250, 204, 21, 0.28)',
                          }}
                        >
                          <span
                            style={{
                              fontSize: 10.5,
                              fontWeight: 800,
                              color: revealedSecSet.has(secObj.id) ? '#fde047' : '#94a3b8',
                              flexShrink: 0,
                            }}
                          >
                            {revealedSecSet.has(secObj.id) ? '✓' : '▸'}
                          </span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <KatexPreviewLine
                              tex={secObj.headerLatex}
                              handwriting={snap.textStyle === 'handwriting'}
                              color="#fde047"
                            />
                          </div>
                        </button>
                      )}
                      <div style={{ display: 'flex', alignItems: 'stretch', gap: 4 }}>
                        <button
                          id={`tutor-solution-step-${i}`}
                          data-step-id={st.id}
                          type="button"
                          aria-current={isActive ? 'step' : undefined}
                          disabled={snap.autoRunning}
                          onClick={() => tutorStore.toggleLine(st.id)}
                          title={
                            shown
                              ? tr('Đang hiện — bấm lại để TẮT (ẩn) dòng này khỏi bảng', 'Visible — click again to HIDE this line', locale)
                              : tr('Bấm để HIỆN và viết dòng này lên bảng', 'Click to SHOW and write this line on the board', locale)
                          }
                          style={{
                            ...btnBase,
                            flex: 1,
                            height: 'auto',
                            minHeight: 32,
                            padding: '6px 8px',
                            flexDirection: 'column',
                            alignItems: 'stretch',
                            justifyContent: 'flex-start',
                            gap: 4,
                            background: isActive
                              ? 'rgba(37, 99, 235, 0.34)'
                              : shown
                                ? 'rgba(22, 163, 74, 0.14)'
                                : 'rgba(30, 41, 59, 0.72)',
                            borderColor: isActive
                              ? '#60a5fa'
                              : shown
                                ? 'rgba(74, 222, 128, 0.42)'
                                : 'rgba(148, 163, 184, 0.2)',
                            color: isActive ? '#e0f2fe' : shown ? '#f8fafc' : '#cbd5e1',
                          }}
                        >
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, width: '100%' }}>
                          <span
                            style={{
                              fontSize: 10.5,
                              fontWeight: 800,
                              color: shown ? '#4ade80' : '#64748b',
                              marginTop: 2,
                              flexShrink: 0,
                            }}
                          >
                            {shown ? '✓' : `${i + 1}.`}
                          </span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <KatexPreviewLine
                              tex={st.latex}
                              handwriting={snap.textStyle === 'handwriting'}
                            />
                          </div>
                        </div>
                        {uniqueCueKinds.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, paddingLeft: 18 }}>
                            {uniqueCueKinds.map((kind) => {
                              const meta = CUE_BADGE_MAP[kind];
                              return (
                                <span
                                  key={kind}
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 700,
                                    padding: '1px 6px',
                                    borderRadius: 999,
                                    background: 'rgba(15, 23, 42, 0.75)',
                                    border: `1px solid ${meta.color}66`,
                                    color: meta.color,
                                  }}
                                >
                                  {locale === 'en' ? meta.labelEn : meta.labelVi}
                                </span>
                              );
                            })}
                          </div>
                        )}
                        </button>
                        {shown && (
                          <button
                            id={`tutor-solution-replay-${i}`}
                            type="button"
                            disabled={snap.autoRunning}
                            onClick={() => tutorStore.revealLine(st.id)}
                            title={tr('Chiếu lại hiệu ứng viết & giọng đọc cho dòng này', 'Replay writing animation & narration', locale)}
                            style={{
                              ...btnBase,
                              width: 28,
                              height: 'auto',
                              padding: 0,
                              flexShrink: 0,
                              color: '#93c5fd',
                              background: 'rgba(30, 41, 59, 0.78)',
                            }}
                          >
                            <RotateCcw size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Step-by-Step Presentation Controls (Click / Alt+→ / Presenter Clicker) */}
          <div
            style={{
              padding: 10,
              borderRadius: 12,
              background: 'rgba(15, 23, 42, 0.9)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr auto', gap: 6, alignItems: 'center' }}>
              <button
                id="tutor-prev-step-btn"
                type="button"
                disabled={snap.revealedCount <= 0}
                onClick={() => tutorStore.prevStep()}
                style={{
                  ...btnBase,
                  height: 36,
                  opacity: snap.revealedCount <= 0 ? 0.45 : 1,
                }}
              >
                <ChevronLeft size={16} />
                <span>{tr('Lùi', 'Prev', locale)}</span>
              </button>

              <div style={{ textAlign: 'center', fontWeight: 800, fontSize: 13, color: '#7dd3fc' }}>
                {tr('Bước', 'Step', locale)} {snap.revealedCount} / {steps.length}
              </div>

              <button
                id="tutor-next-step-btn"
                type="button"
                disabled={snap.revealedCount >= steps.length}
                onClick={() => tutorStore.nextStep()}
                style={{
                  ...btnBase,
                  height: 36,
                  padding: '0 14px',
                  background:
                    snap.revealedCount >= steps.length
                      ? 'rgba(30,41,59,0.7)'
                      : 'linear-gradient(135deg, #16a34a, #059669)',
                  borderColor: snap.revealedCount >= steps.length ? 'rgba(148,163,184,0.2)' : '#34d399',
                  color: '#ffffff',
                  fontWeight: 800,
                }}
              >
                <span>{tr('Tiếp bước', 'Next Step', locale)}</span>
                <ChevronRight size={16} />
              </button>
            </div>

            <div style={{ fontSize: 10.5, color: '#94a3b8', textAlign: 'center' }}>
              {tr('Phím tắt trình chiếu:', 'Shortcuts:', locale)}{' '}
              <strong>Alt + →</strong> ({tr('Tiếp', 'Next', locale)}) ·{' '}
              <strong>Alt + ←</strong> ({tr('Lùi', 'Prev', locale)})
            </div>

            {/* Active Step Socratic Prompt (Teacher-only!) & Casio Macro */}
            {activeStep && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#e2e8f0' }}>
                  {activeStep.title}
                </div>

                {activeStep.socraticPrompt && (
                  <div
                    style={{
                      padding: '6px 8px',
                      borderRadius: 8,
                      background: 'rgba(250, 204, 21, 0.12)',
                      border: '1px solid rgba(250, 204, 21, 0.3)',
                      color: '#fef08a',
                      fontSize: 11.5,
                      lineHeight: 1.4,
                    }}
                  >
                    💡{' '}
                    <strong>
                      {tr('Gợi ý hỏi lớp (ẩn trên TV):', 'Socratic Prompt (hidden on TV):', locale)}
                    </strong>{' '}
                    {activeStep.socraticPrompt}
                  </div>
                )}

                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {activeStep.casioKeys && activeStep.casioKeys.length > 0 && (
                    <button
                      id="tutor-run-casio-btn"
                      type="button"
                      disabled={snap.casioRunning}
                      onClick={() => tutorStore.runCurrentStepCasio()}
                      title={activeStep.casioHint}
                      style={{
                        ...btnBase,
                        height: 28,
                        background: 'rgba(37, 99, 235, 0.25)',
                        borderColor: 'rgba(96, 165, 250, 0.5)',
                        color: '#93c5fd',
                      }}
                    >
                      <Calculator size={13} />
                      <span>
                        {snap.casioRunning
                          ? tr('Đang bấm Casio...', 'Running Casio...', locale)
                          : tr('Bấm mẫu Casio', 'Run Casio Macro', locale)}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (editingStepId === activeStep.id) {
                        setEditingStepId(null);
                      } else {
                        setEditingStepId(activeStep.id);
                        setStepDraft(activeStep.latex);
                      }
                    }}
                    style={{ ...btnBase, height: 28 }}
                  >
                    <Edit3 size={12} />
                    <span>{tr('Sửa dòng này', 'Edit Line', locale)}</span>
                  </button>

                  {onExportPdf && (
                    <button
                      type="button"
                      onClick={onExportPdf}
                      style={{ ...btnBase, height: 28, color: '#7dd3fc' }}
                    >
                      <FileDown size={12} />
                      <span>{tr('Xuất PDF', 'Export PDF', locale)}</span>
                    </button>
                  )}
                </div>

                {editingStepId === activeStep.id && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <textarea
                      rows={2}
                      value={stepDraft}
                      onChange={(e) => setStepDraft(e.target.value)}
                      style={{ ...inputStyle, fontFamily: 'Consolas, monospace', fontSize: 11.5 }}
                    />
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 5 }}>
                      <button
                        type="button"
                        onClick={() => setEditingStepId(null)}
                        style={{ ...btnBase, height: 24, fontSize: 11 }}
                      >
                        {tr('Hủy', 'Cancel', locale)}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          tutorStore.updateStepLatex(editingStepId, stepDraft);
                          setEditingStepId(null);
                        }}
                        style={{ ...btnBase, height: 24, fontSize: 11, background: '#16a34a', color: '#fff' }}
                      >
                        {tr('Cập nhật bảng', 'Update Board', locale)}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {snap.error && (
        <div
          role="alert"
          style={{
            padding: '8px 10px',
            borderRadius: 8,
            background: 'rgba(239, 68, 68, 0.14)',
            border: '1px solid rgba(248, 113, 113, 0.4)',
            color: '#fca5a5',
            fontSize: 11.5,
          }}
        >
          {snap.error}
        </div>
      )}

      {snap.notice && (
        <div
          role="status"
          style={{
            padding: '7px 10px',
            borderRadius: 8,
            background: 'rgba(16, 185, 129, 0.14)',
            border: '1px solid rgba(52, 211, 153, 0.35)',
            color: '#6ee7b7',
            fontSize: 11.5,
          }}
        >
          {snap.notice}
        </div>
      )}
    </aside>
  );
}

export default LessonTutorDock;