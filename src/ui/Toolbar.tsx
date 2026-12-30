import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Box,
  Calculator,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crown,
  Eraser,
  FolderOpen,
  Hand,
  Highlighter,
  ImagePlus,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Minus,
  Monitor,
  MoreHorizontal,
  MousePointer2,
  Palette,
  Pause,
  PenLine,
  Play,
  Plus,
  Pointer,
  Radio,
  Redo2,
  Scan,
  Settings2,
  Shapes,
  Sigma,
  Snowflake,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  User,
  Users,
  Video,
  X,
  type LucideIcon,
} from 'lucide-react';

import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  type BoardToolPlugin,
  type LiveCursorState,
  type PageBackground,
  type PenCursorStyle,
  type PenStyle,
  type WindowRole,
} from '../core/types';
import { boardStore, type BoardStoreSnapshot } from '../core/store';
import { useAccount } from '../core/accountStore';
import { useLicense } from '../core/licenseStore';
import {
  setLocale,
  setUiTheme,
  tr,
  UI_THEME_LIST,
  useLocale,
  useUiTheme,
  type Locale,
} from '../core/i18n';
import { boardRecorder } from '../core/recorderService';
import { toolRegistry } from '../core/registry';
import { RecorderPopover } from './RecorderPopover';
import { StudentMathDrawer, type StudentMathTab } from './StudentMathDrawer';

interface ToolbarProps {
  role: WindowRole;
  snapshot: BoardStoreSnapshot;
  onPasteImageRequest: () => void;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  closePopoversTick?: number;
  isCompact?: boolean;
  geometryDockOpen?: boolean;
  onToggleGeometryDock?: () => void;
  solid3dDockOpen?: boolean;
  onToggleSolid3dDock?: () => void;
  algebraDockOpen?: boolean;
  onToggleAlgebraDock?: () => void;
  latexDockOpen?: boolean;
  onToggleLatexDock?: () => void;
  casioOpen?: boolean;
  onToggleCasio?: () => void;
  liveDockOpen?: boolean;
  liveIsActive?: boolean;
  liveOnlineCount?: number;
  onToggleLiveDock?: () => void;
  tutorDockOpen?: boolean;
  onToggleTutorDock?: () => void;
  fileMenuOpen?: boolean;
  onToggleFileMenu?: () => void;
  onExportPdf?: () => void;
  onOpenAccountModal?: () => void;
  onOpenLicenseModal?: (featureLabel?: string) => void;
}

interface ActionButtonProps {
  id?: string;
  icon: LucideIcon;
  label: string;
  title?: string;
  active?: boolean;
  disabled?: boolean;
  className?: string;
  onClick: () => void;
}

const QUICK_COLORS = [
  { value: '#0f172a', labelVi: 'Đen', labelEn: 'Black' },
  { value: '#dc2626', labelVi: 'Đỏ', labelEn: 'Red' },
  { value: '#2563eb', labelVi: 'Xanh dương', labelEn: 'Blue' },
  { value: '#16a34a', labelVi: 'Xanh lá', labelEn: 'Green' },
  { value: '#d97706', labelVi: 'Cam', labelEn: 'Orange' },
  { value: '#ffffff', labelVi: 'Trắng', labelEn: 'White' },
] as const;

const STUDENT_SIZES = [
  { value: 3, labelVi: 'Mảnh', labelEn: 'Thin' },
  { value: 5, labelVi: 'Vừa', labelEn: 'Med' },
  { value: 9, labelVi: 'Đậm', labelEn: 'Bold' },
] as const;

const TEACHER_SIZES = [3, 5, 9, 14] as const;

const PEN_STYLES: ReadonlyArray<{
  value: PenStyle;
  labelVi: string;
  labelEn: string;
  titleVi: string;
  titleEn: string;
}> = [
  {
    value: 'ballpoint',
    labelVi: 'Bút bi',
    labelEn: 'Ballpoint',
    titleVi: 'Bút bi Toán (chuẩn Microsoft Whiteboard — êm tay, tối ưu cho XP-Pen & chuột)',
    titleEn: 'Math Ballpoint (smooth feel, optimized for pen tablets & mouse)',
  },
  {
    value: 'monoline',
    labelVi: 'Đều nét',
    labelEn: 'Monoline',
    titleVi: 'Đều nét 100% — miễn nhiễm nhiễu lực nhấn bảng không dây',
    titleEn: '100% uniform width — immune to wireless tablet pressure jitter',
  },
  {
    value: 'fountain',
    labelVi: 'Thanh đậm',
    labelEn: 'Calligraphy',
    titleVi: 'Bút thanh đậm (Calligraphy) theo lực nhấn bút',
    titleEn: 'Pressure-sensitive calligraphy nib',
  },
];

const PEN_CURSORS: ReadonlyArray<{
  value: PenCursorStyle;
  labelVi: string;
  labelEn: string;
  titleVi: string;
  titleEn: string;
}> = [
  {
    value: 'arrow',
    labelVi: '↖ Mũi tên',
    labelEn: '↖ Arrow',
    titleVi: 'Con trỏ mũi tên mặc định gọn gàng',
    titleEn: 'Clean default arrow cursor',
  },
  {
    value: 'hand-pen',
    labelVi: '🖊️ Bút máy',
    labelEn: '🖊️ Stylus Pen',
    titleVi: 'Bút máy kim loại thanh mảnh (đầu ngòi khớp chính xác điểm mực)',
    titleEn: 'Sleek metallic stylus pen cursor (tip aligned to ink point)',
  },
  {
    value: 'pen-nib',
    labelVi: '✒️ Ngòi bút',
    labelEn: '✒️ Pen Nib',
    titleVi: 'Đầu ngòi bút thanh mảnh chính xác cao',
    titleEn: 'Slim precision pen nib cursor',
  },
];

const BACKGROUNDS: ReadonlyArray<{
  value: PageBackground;
  labelVi: string;
  labelEn: string;
}> = [
  { value: 'white', labelVi: 'Trắng', labelEn: 'White' },
  { value: 'grid', labelVi: 'Ô ly trắng', labelEn: 'White Grid' },
  { value: 'cream-grid', labelVi: 'Ô ly giấy kem', labelEn: 'Cream Grid' },
  { value: 'sky-grid', labelVi: 'Ô ly xanh nhạt', labelEn: 'Sky Grid' },
  { value: 'mint-grid', labelVi: 'Ô ly bạc hà', labelEn: 'Mint Grid' },
  { value: 'dots', labelVi: 'Chấm bi', labelEn: 'Dot Grid' },
  { value: 'green-grid', labelVi: 'Bảng xanh ô ly mờ', labelEn: 'Chalkboard Grid' },
  { value: 'navy-grid', labelVi: 'Bảng xanh navy ô ly', labelEn: 'Navy Blueprint' },
  { value: 'dark-grid', labelVi: 'Bảng đen ô ly mờ', labelEn: 'Dark Grid' },
  { value: 'chalkboard', labelVi: 'Bảng xanh trơn', labelEn: 'Plain Chalkboard' },
];

const TOOL_PRESENTATION: Record<
  string,
  { icon: LucideIcon; labelVi: string; labelEn: string }
> = {
  ink: { icon: PenLine, labelVi: 'Bút viết', labelEn: 'Pen' },
  pen: { icon: PenLine, labelVi: 'Bút viết', labelEn: 'Pen' },
  highlighter: { icon: Highlighter, labelVi: 'Bút nhớ', labelEn: 'Highlight' },
  eraser: { icon: Eraser, labelVi: 'Tẩy', labelEn: 'Eraser' },
  select: { icon: MousePointer2, labelVi: 'Chọn', labelEn: 'Select' },
  hand: { icon: Hand, labelVi: 'Kéo bảng', labelEn: 'Hand' },
  laser: { icon: Pointer, labelVi: 'Laser', labelEn: 'Laser' },
};

function ActionButton({
  id,
  icon: Icon,
  label,
  title,
  active,
  disabled = false,
  className = '',
  onClick,
}: ActionButtonProps) {
  return (
    <button
      id={id}
      type="button"
      className={[
        'action-button',
        active ? 'is-active' : '',
        className,
      ].filter(Boolean).join(' ')}
      title={title ?? label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
      <span className="button-label">{label}</span>
    </button>
  );
}

function ToolButton({
  tool,
  active,
  disabled,
  locale,
}: {
  tool: BoardToolPlugin;
  active: boolean;
  disabled: boolean;
  locale: Locale;
}) {
  const presentation = TOOL_PRESENTATION[tool.id] ?? {
    icon: Shapes,
    labelVi: tool.label,
    labelEn: tool.label,
  };
  const label = locale === 'en' ? presentation.labelEn : presentation.labelVi;

  const title = tool.shortcut
    ? `${label} (${tool.shortcut.toUpperCase()})`
    : label;

  return (
    <ActionButton
      icon={presentation.icon}
      label={label}
      title={title}
      active={active}
      disabled={disabled}
      onClick={() => boardStore.setActiveTool(tool.id)}
    />
  );
}

function StudentVirtualCursorOverlay({
  cursor,
}: {
  cursor: LiveCursorState | null;
}) {
  const wasDownRef = useRef(false);
  const pressedBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastHoveredBtnRef = useRef<HTMLButtonElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number; overToolbar: boolean } | null>(null);

  useEffect(() => {
    const clearHover = () => {
      if (lastHoveredBtnRef.current) {
        lastHoveredBtnRef.current.classList.remove('is-virtual-hover');
        lastHoveredBtnRef.current = null;
      }
    };

    if (!cursor || !cursor.visible) {
      wasDownRef.current = false;
      pressedBtnRef.current = null;
      clearHover();
      setPos(null);
      return;
    }

    const canvas =
      document.getElementById('board-main-canvas') ||
      document.querySelector('canvas');
    if (!canvas) {
      clearHover();
      setPos(null);
      return;
    }

    const rect = canvas.getBoundingClientRect();
    const clientX = rect.left + (cursor.x / BOARD_WIDTH) * rect.width;
    const clientY = rect.top + (cursor.y / BOARD_HEIGHT) * rect.height;

    const elements = document.elementsFromPoint(clientX, clientY);
    const uiPanelEl = elements.find((el) =>
      el.hasAttribute('data-student-ui') || Boolean(el.closest('[data-student-ui="true"]')),
    );
    const btnEl = elements.find(
      (el): el is HTMLButtonElement =>
        el instanceof HTMLButtonElement &&
        Boolean(el.closest('[data-student-ui="true"]')) &&
        !el.disabled,
    );

    if (lastHoveredBtnRef.current !== (btnEl ?? null)) {
      clearHover();
      if (btnEl) {
        btnEl.classList.add('is-virtual-hover');
        lastHoveredBtnRef.current = btnEl;
      }
    }

    // Only activate button if press STARTED on a button (never when dragging a stroke across toolbar/drawer!)
    if (cursor.isDown && !wasDownRef.current) {
      pressedBtnRef.current = btnEl ?? null;
      if (btnEl) {
        btnEl.click();
      }
    } else if (!cursor.isDown && wasDownRef.current) {
      pressedBtnRef.current = null;
    }
    wasDownRef.current = cursor.isDown;

    setPos({
      x: clientX,
      y: clientY,
      overToolbar: Boolean(uiPanelEl),
    });
  }, [cursor]);

  if (!pos || !pos.overToolbar || !cursor?.visible) {
    return null;
  }

  const isEraser = cursor.toolId === 'eraser';
  const isSelect = cursor.toolId === 'select';
  const isHand = cursor.toolId === 'hand';
  const inkColor = cursor.color || '#38bdf8';

  return (
    <div
      className="student-virtual-cursor-top"
      style={{
        left: `${pos.x}px`,
        top: `${pos.y}px`,
      }}
      aria-hidden="true"
    >
      {isEraser ? (
        <svg width="24" height="24" viewBox="-12 -12 24 24" style={{ transform: 'translate(-12px, -12px)' }}>
          <circle cx="0" cy="0" r="9" fill="rgba(56,189,248,0.16)" stroke="#0f172a" strokeWidth="2.4" />
          <circle cx="0" cy="0" r="9" fill="none" stroke="#38bdf8" strokeWidth="1.4" />
          <circle cx="0" cy="0" r="1.8" fill="#38bdf8" />
        </svg>
      ) : isSelect ? (
        <svg width="24" height="24" viewBox="0 0 24 24">
          <path
            d="M1 1 L1 20 L6 15.2 L10 22.5 L12.8 21.1 L8.8 13.8 L15.2 13.5 Z"
            fill="#ffffff"
            stroke="#0f172a"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </svg>
      ) : isHand ? (
        <svg width="24" height="24" viewBox="-12 -12 24 24" style={{ transform: 'translate(-12px, -12px)' }}>
          <circle cx="0" cy="0" r="10" fill="rgba(15,23,42,0.85)" stroke="#f8fafc" strokeWidth="1.6" />
          <text x="0" y="3.5" textAnchor="middle" fontSize="11" fill="#f8fafc">✋</text>
        </svg>
      ) : (
        <svg width="24" height="24" viewBox="0 0 24 24">
          <circle cx="1.2" cy="1.2" r="1.8" fill={inkColor} />
          <path
            d="M1.2 1.2 L6.8 4 L22 19.2 L19.2 22 L4 6.8 Z"
            fill="#f8fafc"
            stroke="#0f172a"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M6.4 4.2 L20.6 18.4 L18.4 20.6 L4.2 6.4 Z" fill={inkColor} />
          <path d="M1.2 1.2 L6.4 4.2 L4.2 6.4 Z" fill="#e2e8f0" />
        </svg>
      )}
    </div>
  );
}

function formatRecTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function Toolbar({
  role,
  snapshot,
  onPasteImageRequest,
  collapsed = false,
  onToggleCollapsed,
  isFullscreen = false,
  onToggleFullscreen,
  closePopoversTick = 0,
  isCompact = false,
  geometryDockOpen = false,
  onToggleGeometryDock,
  solid3dDockOpen = false,
  onToggleSolid3dDock,
  algebraDockOpen = false,
  onToggleAlgebraDock,
  latexDockOpen = false,
  onToggleLatexDock,
  casioOpen = false,
  onToggleCasio,
  liveDockOpen = false,
  liveIsActive = false,
  liveOnlineCount = 0,
  onToggleLiveDock,
  tutorDockOpen = false,
  onToggleTutorDock,
  fileMenuOpen = false,
  onToggleFileMenu,
  onExportPdf,
  onOpenAccountModal,
  onOpenLicenseModal,
}: ToolbarProps) {
  const { document, toolSettings, tvState, viewport } = snapshot;
  const locale = useLocale();
  const uiTheme = useUiTheme();
  const license = useLicense();
  const account = useAccount();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const rec = useSyncExternalStore(
    boardRecorder.subscribe,
    boardRecorder.getSnapshot,
  );
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [recSettingsOpen, setRecSettingsOpen] = useState(false);
  const [penPopoverOpen, setPenPopoverOpen] = useState(false);
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [geoMenuOpen, setGeoMenuOpen] = useState(false);
  const [mathMenuOpen, setMathMenuOpen] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [pageBarCollapsed, setPageBarCollapsed] = useState(false);
  const [studentMathTab, setStudentMathTab] = useState<StudentMathTab>(null);
  const studentToolbarRef = useRef<HTMLDivElement | null>(null);

  // Immediately close Student Math Drawer if Teacher revokes permission, freezes, or exits F9!
  useEffect(() => {
    if (
      role === 'student' &&
      (!tvState.studentMathEnabled || tvState.mode !== 'interactive' || tvState.frozen)
    ) {
      setStudentMathTab(null);
    }
  }, [role, tvState.studentMathEnabled, tvState.mode, tvState.frozen]);

  // Report ALL visible Student TV interactive UI rects ([data-student-ui="true"]) to Teacher (Zero-Stray-Ink Guard!)
  useEffect(() => {
    if (role !== 'student') return;
    if (tvState.mode !== 'interactive' || tvState.frozen) {
      boardStore.reportStudentUiRects([]);
      return;
    }

    const reportRects = () => {
      const canvas =
        window.document.getElementById('board-main-canvas') ||
        window.document.querySelector('canvas');
      if (!canvas) {
        boardStore.reportStudentUiRects([]);
        return;
      }
      const cr = canvas.getBoundingClientRect();
      if (cr.width <= 0 || cr.height <= 0) {
        boardStore.reportStudentUiRects([]);
        return;
      }
      const pad = 6;
      const els = window.document.querySelectorAll('[data-student-ui="true"]');
      const rects = Array.from(els)
        .map((el) => el.getBoundingClientRect())
        .filter((tr) => tr.width > 0 && tr.height > 0)
        .map((tr) => ({
          left: Math.max(0, (tr.left - pad - cr.left) / cr.width),
          top: Math.max(0, (tr.top - pad - cr.top) / cr.height),
          right: Math.min(1, (tr.right + pad - cr.left) / cr.width),
          bottom: Math.min(1, (tr.bottom + pad - cr.top) / cr.height),
        }));
      boardStore.reportStudentUiRects(rects);
    };

    const raf = window.requestAnimationFrame(reportRects);
    const timer = window.setTimeout(reportRects, 80);
    const ro = new ResizeObserver(reportRects);
    const els = window.document.querySelectorAll('[data-student-ui="true"]');
    els.forEach((el) => ro.observe(el));
    window.addEventListener('resize', reportRects);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      ro.disconnect();
      window.removeEventListener('resize', reportRects);
      boardStore.reportStudentUiRects([]);
    };
  }, [role, tvState.mode, tvState.frozen, tvState.studentMathEnabled, studentMathTab]);

  useEffect(() => {
    if (closePopoversTick > 0) {
      setPenPopoverOpen(false);
      setRecSettingsOpen(false);
      setThemePickerOpen(false);
      setGeoMenuOpen(false);
      setMathMenuOpen(false);
      setMobileDrawerOpen(false);
    }
  }, [closePopoversTick]);

  useEffect(() => {
    if (!rec.lastSavedPath) {
      return;
    }
    setSavedToast(`${t('Đã lưu video:', 'Video saved:')} ${rec.lastSavedPath}`);
    const timer = window.setTimeout(() => setSavedToast(null), 5500);
    return () => window.clearTimeout(timer);
  }, [rec.lastSavedPath, locale]);

  const handleStartRecording = () => {
    if (!license.isPro && onOpenLicenseModal) {
      onOpenLicenseModal(t('Ghi hình bài giảng 1080p', '1080p Lesson Recording'));
      return;
    }
    const canvas = window.document.querySelector('canvas');
    if (canvas) {
      void boardRecorder.start(canvas);
    }
  };

  if (role === 'student' && tvState.mode === 'clean') {
    return null;
  }

  const isStudent = role === 'student';
  const disabled = isStudent && tvState.frozen;
  const tools = toolRegistry
    .getForRole(role)
    .filter(
      (t) =>
        role === 'student' ||
        (t.id !== 'geometry' && t.id !== 'solid3d' && t.id !== 'pdf-gap'),
    );

  const isHighlighter = toolSettings.activeToolId === 'highlighter';
  const isEraser = toolSettings.activeToolId === 'eraser';

  const activeColor = isHighlighter
    ? toolSettings.highlighterColor
    : toolSettings.penColor;

  const activeSize = isHighlighter
    ? toolSettings.highlighterSize
    : isEraser
      ? toolSettings.eraserRadius
      : toolSettings.penSize;

  const activePage = document.pages[document.activePageIndex];
  const pageCount = document.pages.length;

  function changeColor(color: string): void {
    boardStore.updateToolSettings(
      isHighlighter
        ? { highlighterColor: color }
        : { penColor: color }
    );
  }

  function changeSize(size: number): void {
    if (isHighlighter) {
      boardStore.updateToolSettings({ highlighterSize: size });
    } else if (isEraser) {
      boardStore.updateToolSettings({ eraserRadius: size });
    } else {
      boardStore.updateToolSettings({ penSize: size });
    }
  }

  const toolButtons = (
    <div className="toolbar-group tool-buttons" aria-label={t('Công cụ', 'Tools')}>
      {tools.map((tool) => (
        <ToolButton
          key={tool.id}
          tool={tool}
          active={toolSettings.activeToolId === tool.id}
          disabled={disabled}
          locale={locale}
        />
      ))}
    </div>
  );

  const colorButtons = (
    <div className="toolbar-group color-buttons" aria-label={t('Màu mực', 'Ink colors')}>
      {QUICK_COLORS.map(({ value, labelVi, labelEn }) => {
        const label = locale === 'en' ? labelEn : labelVi;
        return (
          <button
            key={value}
            type="button"
            className={`color-button ${
              activeColor.toLowerCase() === value ? 'is-active' : ''
            }`}
            style={{ '--swatch-color': value } as React.CSSProperties}
            title={label}
            aria-label={locale === 'en' ? `${label} color` : `Màu ${label.toLowerCase()}`}
            aria-pressed={activeColor.toLowerCase() === value}
            disabled={disabled}
            onClick={() => changeColor(value)}
          >
            <span className="color-swatch" />
          </button>
        );
      })}

      {!isStudent && (
        <input
          type="color"
          className="custom-color"
          value={activeColor}
          title={t('Chọn màu tùy ý', 'Custom color')}
          aria-label={t('Chọn màu tùy ý', 'Custom color')}
          onChange={(event) => changeColor(event.currentTarget.value)}
        />
      )}
    </div>
  );

  const historyButtons = (
    <div className="toolbar-group history-buttons">
      <ActionButton
        icon={Undo2}
        label={t('Hoàn tác', 'Undo')}
        title={t('Hoàn tác (Ctrl+Z)', 'Undo (Ctrl+Z)')}
        disabled={disabled || !boardStore.canUndo()}
        onClick={boardStore.undo}
      />

      <ActionButton
        icon={Redo2}
        label={t('Làm lại', 'Redo')}
        title={t('Làm lại (Ctrl+Y)', 'Redo (Ctrl+Y)')}
        disabled={disabled || !boardStore.canRedo()}
        onClick={boardStore.redo}
      />

      <ActionButton
        icon={Trash2}
        label={t('Xóa nội dung', 'Clear')}
        title={t('Xóa toàn bộ nội dung trang hiện tại', 'Clear current page')}
        className="danger-button"
        disabled={disabled}
        onClick={() => boardStore.clearPage()}
      />
    </div>
  );

  if (isStudent) {
    return (
      <>
        {!tvState.frozen && (
          <div className="student-mode-badge">
            <span className="status-dot" />
            {t('Chế độ Học sinh tương tác', 'Student Interactive Mode')}
          </div>
        )}

        <div
          ref={studentToolbarRef}
          data-student-ui="true"
          className="student-toolbar glass-panel"
          role="toolbar"
          aria-label={t('Thanh công cụ học sinh', 'Student toolbar')}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {toolButtons}

          {tvState.studentMathEnabled && (
            <div className="toolbar-group student-math-group" aria-label={t('Công cụ Toán học sinh', 'Student Math Tools')}>
              <ActionButton
                id="student-tb-2d"
                icon={Shapes}
                label="2D"
                title={t('Mở bảng dựng hình 2D & Thước/Compa', 'Open 2D Geometry & Instruments')}
                active={studentMathTab === '2d' || toolSettings.activeToolId === 'geometry'}
                disabled={disabled}
                onClick={() => {
                  const next = studentMathTab === '2d' ? null : '2d';
                  setStudentMathTab(next);
                  if (next === '2d') boardStore.setActiveTool('geometry');
                }}
              />
              <ActionButton
                id="student-tb-3d"
                icon={Box}
                label="3D"
                title={t('Mở kho khối không gian 3D & Thiết diện', 'Open 3D Solids & Cross-Sections')}
                active={studentMathTab === '3d' || toolSettings.activeToolId === 'solid3d'}
                disabled={disabled}
                onClick={() => {
                  const next = studentMathTab === '3d' ? null : '3d';
                  setStudentMathTab(next);
                  if (next === '3d') boardStore.setActiveTool('solid3d');
                }}
              />
              <ActionButton
                id="student-tb-casio"
                icon={Calculator}
                label="FX-580"
                title={t('Mở máy tính khoa học GAUSS fx-580VN X', 'Open GAUSS fx-580VN X Scientific Calculator')}
                active={studentMathTab === 'casio'}
                disabled={disabled}
                onClick={() =>
                  setStudentMathTab((prev) => (prev === 'casio' ? null : 'casio'))
                }
              />
            </div>
          )}

          {colorButtons}

          <div
            className="toolbar-group size-buttons"
            aria-label={t('Độ dày nét', 'Stroke width')}
          >
            {STUDENT_SIZES.map(({ value, labelVi, labelEn }) => {
              const label = locale === 'en' ? labelEn : labelVi;
              return (
                <button
                  key={value}
                  type="button"
                  className={`size-button ${
                    activeSize === value ? 'is-active' : ''
                  }`}
                  title={label}
                  aria-label={locale === 'en' ? `${label} stroke` : `Nét ${label.toLowerCase()}`}
                  aria-pressed={activeSize === value}
                  disabled={disabled}
                  onClick={() => changeSize(value)}
                >
                  <span
                    className="size-dot"
                    style={{
                      width: value + 5,
                      height: value + 5,
                    }}
                  />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {historyButtons}
        </div>

        {tvState.studentMathEnabled && !tvState.frozen && (
          <StudentMathDrawer
            activeTab={studentMathTab}
            onClose={() => setStudentMathTab(null)}
            snapshot={snapshot}
          />
        )}

        {!tvState.frozen && (
          <StudentVirtualCursorOverlay cursor={snapshot.remoteCursor} />
        )}
      </>
    );
  }

  // Student Interactive Shield (Adversarial Debate Fix):
  // When Student Interactive mode (F9) is active on TV, UNMOUNT ALL Teacher chrome
  // (top toolbar, bottom-left page bar, bottom-right zoom bar, popovers) so 100% of
  // the Laptop screen from y=0 to y=100% is a clean collision-free drawing surface!
  if (tvState.isOpen && tvState.mode === 'interactive') {
    const mathOn = Boolean(tvState.studentMathEnabled);
    return (
      <div
        className="student-shield-cluster"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          id="student-shield-math-toggle"
          type="button"
          className={`student-shield-math-pill glass-panel${mathOn ? ' is-active' : ''}`}
          onClick={() => void window.gaussBoard?.toggleTvStudentMath?.()}
          title={t(
            'Bật hoặc tắt thanh công cụ Toán (2D · 3D · FX-580) trên màn hình Học sinh',
            'Toggle Student Math Tools (2D · 3D · FX-580) on Student TV',
          )}
        >
          {t(
            `📐 Công cụ Toán HS: ${mathOn ? 'Đang BẬT' : 'Tắt'}`,
            `📐 Student Math: ${mathOn ? 'ON' : 'OFF'}`,
          )}
        </button>
        <button
          id="student-shield-exit-btn"
          type="button"
          className="student-shield-exit-pill glass-panel"
          onClick={() => void window.gaussBoard?.setTvMode('clean')}
          title={t(
            'Thoát chế độ Học sinh tương tác và hiện lại thanh công cụ Giáo viên (F9)',
            'Exit Student Interactive Mode and restore Teacher toolbar (F9)',
          )}
        >
          {t('🔓 Thoát (F9)', '🔓 Exit (F9)')}
        </button>
      </div>
    );
  }

  const zoomPercent = Math.round((viewport?.zoom ?? 1) * 100);
  const isPenTool =
    toolSettings.activeToolId === 'pen' || toolSettings.activeToolId === 'ink';
  const hasStylePopover = (toolId: string) =>
    toolId === 'pen' ||
    toolId === 'ink' ||
    toolId === 'highlighter' ||
    toolId === 'eraser';

  const handleTeacherToolClick = (toolId: string): void => {
    if (toolSettings.activeToolId === toolId) {
      if (hasStylePopover(toolId)) {
        setPenPopoverOpen((prev) => !prev);
      }
    } else {
      boardStore.setActiveTool(toolId);
      setPenPopoverOpen(false);
    }
  };

  const penPopoverSizes: ReadonlyArray<number> = isHighlighter
    ? [18, 28, 42]
    : isEraser
      ? [14, 22, 36, 56]
      : TEACHER_SIZES;

  const penSettingsPopover = penPopoverOpen ? (
    <div
      id="pen-settings-popover"
      className={`pen-settings-popover glass-panel${collapsed ? ' is-from-mini' : ''}`}
      role="dialog"
      aria-label={t('Tùy chỉnh bút viết', 'Pen settings')}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {!isEraser && (
        <div className="pen-popover-row">
          <span className="pen-popover-label">{t('Màu', 'Color')}</span>
          {colorButtons}
        </div>
      )}

      <div className="pen-popover-row">
        <span className="pen-popover-label">
          {isEraser ? t('Cỡ tẩy', 'Eraser') : t('Độ dày', 'Width')}
        </span>
        <div className="toolbar-group size-buttons" aria-label={t('Độ dày nét', 'Stroke width')}>
          {penPopoverSizes.map((size) => (
            <button
              key={size}
              type="button"
              className={`size-button ${activeSize === size ? 'is-active' : ''}`}
              title={t(`Độ dày ${size} px`, `Width ${size} px`)}
              aria-label={t(`Độ dày ${size} pixel`, `Width ${size} pixels`)}
              aria-pressed={activeSize === size}
              onClick={() => changeSize(size)}
            >
              <span
                className="size-dot"
                style={{
                  width: Math.min(16, Math.max(4, size * (isEraser || isHighlighter ? 0.32 : 1))),
                  height: Math.min(16, Math.max(4, size * (isEraser || isHighlighter ? 0.32 : 1))),
                }}
              />
              <span>{size}</span>
            </button>
          ))}
        </div>
      </div>

      {isPenTool && (
        <>
          <div className="pen-popover-row">
            <span className="pen-popover-label">{t('Ngòi bút', 'Nib')}</span>
            <div
              className="toolbar-group pen-style-group"
              role="group"
              aria-label={t('Kiểu ngòi bút', 'Pen nib style')}
            >
              {PEN_STYLES.map(({ value, labelVi, labelEn, titleVi, titleEn }) => {
                const active = (toolSettings.penStyle ?? 'ballpoint') === value;
                return (
                  <button
                    key={value}
                    type="button"
                    id={`pen-style-${value}`}
                    className={`pen-style-btn ${active ? 'is-active' : ''}`}
                    title={locale === 'en' ? titleEn : titleVi}
                    aria-pressed={active}
                    onClick={() =>
                      boardStore.updateToolSettings({ penStyle: value })
                    }
                  >
                    {locale === 'en' ? labelEn : labelVi}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pen-popover-row">
            <span className="pen-popover-label">{t('Kiểu nét', 'Stroke')}</span>
            <div
              className="toolbar-group pen-style-group"
              role="group"
              aria-label={t('Kiểu nét liền hoặc nét đứt', 'Solid or dashed stroke')}
            >
              <button
                type="button"
                id="pen-dashed-solid"
                className={`pen-style-btn ${!toolSettings.penDashed ? 'is-active' : ''}`}
                title={t('Vẽ nét liền', 'Solid stroke')}
                aria-pressed={!toolSettings.penDashed}
                onClick={() =>
                  boardStore.updateToolSettings({ penDashed: false })
                }
              >
                {t('━ Nét liền', '━ Solid')}
              </button>
              <button
                type="button"
                id="pen-dashed-dashed"
                className={`pen-style-btn ${toolSettings.penDashed ? 'is-active' : ''}`}
                title={t('Vẽ nét đứt (dựng đường phụ, cạnh khuất)', 'Dashed stroke (auxiliary & hidden edges)')}
                aria-pressed={Boolean(toolSettings.penDashed)}
                onClick={() =>
                  boardStore.updateToolSettings({ penDashed: true })
                }
              >
                {t('┅ Nét đứt', '┅ Dashed')}
              </button>
            </div>
          </div>

          <div className="pen-popover-row">
            <span className="pen-popover-label">{t('Con trỏ', 'Cursor')}</span>
            <div
              className="toolbar-group pen-style-group"
              role="group"
              aria-label={t('Kiểu con trỏ khi viết', 'Writing cursor style')}
            >
              {PEN_CURSORS.map(({ value, labelVi, labelEn, titleVi, titleEn }) => {
                const active = (toolSettings.penCursor ?? 'arrow') === value;
                return (
                  <button
                    key={value}
                    type="button"
                    id={`pen-cursor-${value}`}
                    className={`pen-style-btn ${active ? 'is-active' : ''}`}
                    title={locale === 'en' ? titleEn : titleVi}
                    aria-pressed={active}
                    onClick={() =>
                      boardStore.updateToolSettings({ penCursor: value })
                    }
                  >
                    {locale === 'en' ? labelEn : labelVi}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pen-popover-row">
            <label className="smoothing-control">
              <span>{t('Làm đẹp chữ', 'Smoothing')}</span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={Math.round(toolSettings.smoothing * 100)}
                aria-label={t('Làm đẹp chữ', 'Stroke smoothing')}
                onChange={(event) =>
                  boardStore.updateToolSettings({
                    smoothing: event.currentTarget.valueAsNumber / 100,
                  })
                }
              />
              <output>{Math.round(toolSettings.smoothing * 100)}%</output>
            </label>

            <button
              type="button"
              className={`toggle-pill ${toolSettings.holdToShape ? 'is-active' : ''}`}
              aria-pressed={toolSettings.holdToShape}
              title={t('Giữ bút cuối nét để tự nắn hình', 'Hold at end of stroke to snap shape')}
              onClick={() =>
                boardStore.updateToolSettings({
                  holdToShape: !toolSettings.holdToShape,
                })
              }
            >
              <span className="toggle-indicator" />
              {t('Tự nắn hình', 'Auto-Shape')}
            </button>
          </div>
        </>
      )}
    </div>
  ) : null;

  return (
    <>
      {collapsed ? (
        <div
          id="toolbar-mini-pill"
          className="teacher-mini-pill glass-panel"
          role="toolbar"
          aria-label={t('Cụm công cụ thu gọn', 'Compact toolbar')}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {onToggleCollapsed && (
            <button
              type="button"
              id="toolbar-expand-btn"
              className="action-button mini-expand-btn"
              title={t('Hiện đầy đủ thanh công cụ (Tab)', 'Show full toolbar (Tab)')}
              aria-label={t('Hiện thanh công cụ', 'Show toolbar')}
              onClick={() => {
                setPenPopoverOpen(false);
                onToggleCollapsed();
              }}
            >
              <ChevronDown size={17} strokeWidth={2.2} aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            className={`action-button icon-only pen-swatch-btn ${isPenTool ? 'is-active' : ''}`}
            title={t('Bút viết (P) — Bấm lại để đổi màu, cỡ nét & kiểu ngòi', 'Pen (P) — Click again for color, width & nib')}
            aria-label={t('Bút viết', 'Pen')}
            aria-pressed={isPenTool}
            onClick={() => handleTeacherToolClick('pen')}
          >
            <PenLine size={17} strokeWidth={2} aria-hidden="true" />
            <span
              className="tool-color-dot"
              style={{ background: toolSettings.penColor }}
            />
          </button>

          <button
            type="button"
            className={`action-button icon-only ${isEraser ? 'is-active' : ''}`}
            title={t('Tẩy (E)', 'Eraser (E)')}
            aria-label={t('Tẩy', 'Eraser')}
            aria-pressed={isEraser}
            onClick={() => handleTeacherToolClick('eraser')}
          >
            <Eraser size={17} strokeWidth={2} aria-hidden="true" />
          </button>

          <button
            type="button"
            className={`action-button icon-only ${toolSettings.activeToolId === 'hand' ? 'is-active' : ''}`}
            title={t('Kéo bảng (H hoặc giữ Space)', 'Pan board (H or hold Space)')}
            aria-label={t('Kéo bảng', 'Hand / Pan')}
            aria-pressed={toolSettings.activeToolId === 'hand'}
            onClick={() => handleTeacherToolClick('hand')}
          >
            <Hand size={17} strokeWidth={2} aria-hidden="true" />
          </button>

          <button
            type="button"
            className="action-button icon-only"
            title={t('Hoàn tác (Ctrl+Z)', 'Undo (Ctrl+Z)')}
            aria-label={t('Hoàn tác', 'Undo')}
            disabled={!boardStore.canUndo()}
            onClick={boardStore.undo}
          >
            <Undo2 size={17} strokeWidth={2} aria-hidden="true" />
          </button>

          {rec.status !== 'idle' && (
            <div className="mini-rec-indicator">
              <span className={`rec-timer-pill ${rec.status === 'paused' ? 'is-paused' : ''}`}>
                <span className="rec-dot" />
                {rec.status === 'saving' ? t('Lưu...', 'Saving...') : formatRecTime(rec.elapsedMs)}
              </span>
              {rec.status !== 'saving' && (
                <button
                  type="button"
                  className="action-button icon-only rec-stop-button"
                  title={t('Dừng & Lưu video', 'Stop & Save video')}
                  aria-label={t('Dừng ghi hình', 'Stop recording')}
                  onClick={() => {
                    void boardRecorder.stopAndSave();
                  }}
                >
                  <Square size={14} aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {tvState.frozen && (
            <button
              type="button"
              className="action-button icon-only tv-freeze-button is-active"
              title={t('TV đang Đóng băng — Bấm hoặc F10 để thả', 'TV Frozen — Click or press F10 to unfreeze')}
              aria-label={t('Thả đóng băng TV', 'Unfreeze TV')}
              onClick={() => {
                void boardStore.toggleTvFreeze();
              }}
            >
              <Snowflake size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      ) : isCompact ? (
        <>
          {/* COMPACT / MOBILE PHONE TOP BAR (Single non-wrapping row, 0px overlap) */}
          <header
            id="teacher-floating-toolbar"
            className="teacher-toolbar teacher-toolbar--compact glass-panel"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="compact-top-row">
              {onToggleFileMenu && (
                <button
                  type="button"
                  id="toolbar-file-menu-btn"
                  className={`action-button icon-only file-menu-trigger ${fileMenuOpen ? 'is-active' : ''}`}
                  title={t('Tệp (.gboard / PDF)', 'File (.gboard / PDF)')}
                  aria-label={t('Menu Tệp', 'File Menu')}
                  aria-pressed={fileMenuOpen}
                  onClick={() => {
                    setPenPopoverOpen(false);
                    setMobileDrawerOpen(false);
                    onToggleFileMenu();
                  }}
                >
                  <FolderOpen size={17} strokeWidth={1.9} aria-hidden="true" />
                  {snapshot.isDirty && <span className="file-dirty-dot" />}
                </button>
              )}

              <button
                type="button"
                id="tool-btn-pen"
                className={`action-button icon-only pen-swatch-btn ${isPenTool ? 'is-active' : ''}`}
                title={t('Bút viết (chạm lại để chỉnh màu/cỡ)', 'Pen (tap again for color/size)')}
                aria-label={t('Bút viết', 'Pen')}
                aria-pressed={isPenTool}
                onClick={() => {
                  setMobileDrawerOpen(false);
                  handleTeacherToolClick('pen');
                }}
              >
                <PenLine size={17} strokeWidth={1.9} aria-hidden="true" />
                <span className="tool-color-dot" style={{ background: toolSettings.penColor }} />
              </button>

              <button
                type="button"
                id="tool-btn-eraser"
                className={`action-button icon-only ${isEraser ? 'is-active' : ''}`}
                title={t('Tẩy', 'Eraser')}
                aria-label={t('Tẩy', 'Eraser')}
                aria-pressed={isEraser}
                onClick={() => {
                  setMobileDrawerOpen(false);
                  handleTeacherToolClick('eraser');
                }}
              >
                <Eraser size={17} strokeWidth={1.9} aria-hidden="true" />
              </button>

              <button
                type="button"
                id="tool-btn-select"
                className={`action-button icon-only ${toolSettings.activeToolId === 'select' ? 'is-active' : ''}`}
                title={t('Chọn đối tượng', 'Select')}
                aria-label={t('Chọn', 'Select')}
                aria-pressed={toolSettings.activeToolId === 'select'}
                onClick={() => {
                  setMobileDrawerOpen(false);
                  handleTeacherToolClick('select');
                }}
              >
                <MousePointer2 size={17} strokeWidth={1.9} aria-hidden="true" />
              </button>

              <button
                type="button"
                id="tool-btn-hand"
                className={`action-button icon-only ${toolSettings.activeToolId === 'hand' ? 'is-active' : ''}`}
                title={t('Kéo bảng', 'Pan board')}
                aria-label={t('Kéo bảng', 'Hand')}
                aria-pressed={toolSettings.activeToolId === 'hand'}
                onClick={() => {
                  setMobileDrawerOpen(false);
                  handleTeacherToolClick('hand');
                }}
              >
                <Hand size={17} strokeWidth={1.9} aria-hidden="true" />
              </button>

              <button
                type="button"
                className="action-button icon-only"
                title={t('Hoàn tác', 'Undo')}
                aria-label={t('Hoàn tác', 'Undo')}
                disabled={!boardStore.canUndo()}
                onClick={boardStore.undo}
              >
                <Undo2 size={16} strokeWidth={1.9} aria-hidden="true" />
              </button>

              <button
                type="button"
                className="action-button icon-only"
                title={t('Làm lại', 'Redo')}
                aria-label={t('Làm lại', 'Redo')}
                disabled={!boardStore.canRedo()}
                onClick={boardStore.redo}
              >
                <Redo2 size={16} strokeWidth={1.9} aria-hidden="true" />
              </button>

              {onOpenAccountModal && (
                <button
                  id="toolbar-account-btn"
                  type="button"
                  className={`action-button icon-only ${account.user ? 'is-account-signed-in' : ''}`}
                  title={
                    account.user
                      ? `${account.user.fullName} (${account.user.email})`
                      : t('Đăng nhập / Đăng ký tài khoản', 'Sign In / Create Account')
                  }
                  aria-label={t('Tài khoản', 'Account')}
                  onClick={() => {
                    setPenPopoverOpen(false);
                    setMobileDrawerOpen(false);
                    onOpenAccountModal();
                  }}
                >
                  <User size={16} strokeWidth={2} aria-hidden="true" />
                </button>
              )}

              <button
                type="button"
                id="mobile-tools-drawer-btn"
                className={`action-button icon-only ${
                  mobileDrawerOpen ||
                  geometryDockOpen ||
                  solid3dDockOpen ||
                  algebraDockOpen ||
                  latexDockOpen ||
                  casioOpen ||
                  tutorDockOpen ||
                  liveDockOpen
                    ? 'is-active'
                    : ''
                }`}
                title={t('Mở toàn bộ công cụ Toán, TV, Ghi hình & Giao diện', 'All Math Tools, TV, Recording & Theme')}
                aria-label={t('Công cụ thêm', 'More tools')}
                aria-expanded={mobileDrawerOpen}
                onClick={() => {
                  setPenPopoverOpen(false);
                  setRecSettingsOpen(false);
                  setMobileDrawerOpen((v) => !v);
                }}
              >
                <MoreHorizontal size={18} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>
          </header>

          {mobileDrawerOpen && (
            <div
              id="mobile-tools-drawer"
              className="mobile-tools-drawer glass-panel"
              role="dialog"
              aria-label={t('Công cụ & Cài đặt Gauss Board', 'Gauss Board Tools & Settings')}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div className="mobile-drawer-head">
                <strong>{t('Công cụ Toán học & Bảng viết', 'Math Tools & Board')}</strong>
                <button
                  type="button"
                  className="action-button icon-only"
                  aria-label={t('Đóng', 'Close')}
                  onClick={() => setMobileDrawerOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>

              <div className="mobile-drawer-grid">
                <button
                  type="button"
                  className={`mobile-drawer-btn ${toolSettings.activeToolId === 'highlighter' ? 'is-active' : ''}`}
                  onClick={() => {
                    handleTeacherToolClick('highlighter');
                    setMobileDrawerOpen(false);
                  }}
                >
                  <Highlighter size={17} />
                  <span>{t('Bút nhớ', 'Highlight')}</span>
                </button>

                <button
                  type="button"
                  className={`mobile-drawer-btn ${toolSettings.activeToolId === 'laser' ? 'is-active' : ''}`}
                  onClick={() => {
                    handleTeacherToolClick('laser');
                    setMobileDrawerOpen(false);
                  }}
                >
                  <Pointer size={17} />
                  <span>Laser</span>
                </button>

                <button
                  type="button"
                  className="mobile-drawer-btn"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    onPasteImageRequest();
                  }}
                >
                  <ImagePlus size={17} />
                  <span>{t('Chèn Ảnh', 'Image')}</span>
                </button>

                <button
                  type="button"
                  className="mobile-drawer-btn danger-button"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    boardStore.clearPage();
                  }}
                >
                  <Trash2 size={17} />
                  <span>{t('Xóa trang', 'Clear')}</span>
                </button>

                {onToggleGeometryDock && (
                  <button
                    type="button"
                    id="toolbar-geo-2d-opt"
                    className={`mobile-drawer-btn ${geometryDockOpen ? 'is-active' : ''}`}
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onToggleGeometryDock();
                    }}
                  >
                    <Shapes size={17} />
                    <span>{t('Hình học 2D', '2D Geo')}</span>
                  </button>
                )}

                {onToggleSolid3dDock && (
                  <button
                    type="button"
                    id="toolbar-geo-3d-opt"
                    className={`mobile-drawer-btn ${solid3dDockOpen ? 'is-active' : ''}`}
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onToggleSolid3dDock();
                    }}
                  >
                    <Box size={17} />
                    <span>{t('Hình học 3D', '3D Solids')}</span>
                  </button>
                )}

                {onToggleAlgebraDock && (
                  <button
                    type="button"
                    id="toolbar-algebra-opt"
                    className={`mobile-drawer-btn ${algebraDockOpen ? 'is-active' : ''}`}
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onToggleAlgebraDock();
                    }}
                  >
                    <ChartNoAxesCombined size={17} />
                    <span>{t('Đồ thị & BBT', 'Algebra')}</span>
                  </button>
                )}

                {onToggleLatexDock && (
                  <button
                    type="button"
                    id="toolbar-latex-opt"
                    className={`mobile-drawer-btn ${latexDockOpen ? 'is-active' : ''}`}
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onToggleLatexDock();
                    }}
                  >
                    <Sigma size={17} />
                    <span>LaTeX</span>
                  </button>
                )}

                {onToggleCasio && (
                  <button
                    type="button"
                    id="toolbar-casio-btn"
                    className={`mobile-drawer-btn ${casioOpen ? 'is-active' : ''}`}
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onToggleCasio();
                    }}
                  >
                    <Calculator size={17} />
                    <span>FX-580</span>
                  </button>
                )}

                {onToggleTutorDock && (
                  <button
                    type="button"
                    id="toolbar-tutor-btn"
                    className={`mobile-drawer-btn ${tutorDockOpen ? 'is-active' : ''}`}
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onToggleTutorDock();
                    }}
                  >
                    <Sparkles size={17} color="#facc15" />
                    <span>{t('Trợ giảng AI', 'AI Tutor')}</span>
                  </button>
                )}

                {onToggleLiveDock && (
                  <button
                    type="button"
                    id="toolbar-live-btn"
                    className={`mobile-drawer-btn ${liveDockOpen || liveIsActive ? 'is-active' : ''}`}
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onToggleLiveDock();
                    }}
                  >
                    <Radio size={17} />
                    <span>{liveIsActive ? `Live (${liveOnlineCount})` : t('Online', 'Live')}</span>
                  </button>
                )}

                <button
                  type="button"
                  className={`mobile-drawer-btn ${tvState.isOpen ? 'is-active' : ''}`}
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    void (tvState.isOpen ? boardStore.closeTvWindow() : boardStore.openTvWindow());
                  }}
                >
                  <Monitor size={17} />
                  <span>{tvState.isOpen ? t('Tắt TV', 'Close TV') : t('Chiếu TV', 'Open TV')}</span>
                </button>

                <button
                  type="button"
                  className={`mobile-drawer-btn ${rec.status !== 'idle' ? 'rec-stop-button' : ''}`}
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    if (rec.status === 'idle') {
                      handleStartRecording();
                    } else {
                      void boardRecorder.stopAndSave();
                    }
                  }}
                >
                  {rec.status === 'idle' ? <Video size={17} /> : <Square size={16} />}
                  <span>{rec.status === 'idle' ? t('Ghi hình', 'Record') : t('Dừng ghi', 'Stop Rec')}</span>
                </button>

                {onOpenLicenseModal && (
                  <button
                    type="button"
                    className="mobile-drawer-btn"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onOpenLicenseModal();
                    }}
                  >
                    <Crown size={17} color={license.isPro ? '#34d399' : '#fbbf24'} />
                    <span>{license.isPro ? 'Pro' : t('Kích hoạt Pro', 'Pro Key')}</span>
                  </button>
                )}

                {onToggleFullscreen && (
                  <button
                    type="button"
                    className={`mobile-drawer-btn ${isFullscreen ? 'is-active' : ''}`}
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      onToggleFullscreen();
                    }}
                  >
                    {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
                    <span>{t('Toàn MH', 'Fullscreen')}</span>
                  </button>
                )}
              </div>

              <div className="mobile-drawer-settings">
                <div className="mobile-drawer-row">
                  <span>{t('Nền bảng', 'Board')}</span>
                  <select
                    id="page-background-select"
                    value={activePage?.background ?? 'white'}
                    aria-label={t('Nền trang', 'Page background')}
                    onChange={(event) =>
                      boardStore.setPageBackground(event.currentTarget.value as PageBackground)
                    }
                  >
                    {BACKGROUNDS.map(({ value, labelVi, labelEn }) => (
                      <option key={value} value={value}>
                        {locale === 'en' ? labelEn : labelVi}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="mobile-drawer-row">
                  <span>{t('Ngôn ngữ', 'Language')}</span>
                  <div className="locale-switcher" role="group">
                    <button
                      type="button"
                      className={`locale-switcher-btn ${locale === 'vi' ? 'is-active' : ''}`}
                      onClick={() => setLocale('vi')}
                    >
                      VI
                    </button>
                    <button
                      type="button"
                      className={`locale-switcher-btn ${locale === 'en' ? 'is-active' : ''}`}
                      onClick={() => setLocale('en')}
                    >
                      EN
                    </button>
                  </div>
                </div>

                <div className="mobile-drawer-row">
                  <span>{t('Giao diện', 'Theme')}</span>
                  <div className="mobile-theme-pills">
                    {UI_THEME_LIST.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={`mobile-theme-pill ${uiTheme === item.id ? 'is-active' : ''}`}
                        onClick={() => setUiTheme(item.id)}
                      >
                        {item.id}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      ) : (
        <header
          id="teacher-floating-toolbar"
          className={`teacher-toolbar glass-panel${isFullscreen ? ' has-fs-controls' : ''}`}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="teacher-dock-row">
            {onToggleFileMenu && (
              <button
                type="button"
                id="toolbar-file-menu-btn"
                className={`action-button file-menu-trigger ${fileMenuOpen ? 'is-active' : ''}`}
                title={t('Lưu/Mở bài giảng (.gboard), Nhập PDF, Xuất PDF (Ctrl+S / Ctrl+O)', 'Save/Open Lesson (.gboard), Import/Export PDF (Ctrl+S / Ctrl+O)')}
                aria-label={t('Menu Tệp', 'File Menu')}
                aria-pressed={fileMenuOpen}
                onClick={() => {
                  setPenPopoverOpen(false);
                  onToggleFileMenu();
                }}
              >
                <FolderOpen size={17} strokeWidth={1.9} aria-hidden="true" />
                <span className="button-label">{t('Tệp', 'File')}</span>
                {snapshot.isDirty && (
                  <span className="file-dirty-dot" title={t('Có thay đổi chưa lưu', 'Unsaved changes')} />
                )}
              </button>
            )}

            <span className="dock-divider" aria-hidden="true" />

            <div className="toolbar-group tool-buttons" aria-label={t('Công cụ viết', 'Writing tools')}>
              {tools.map((tool) => {
                const presentation = TOOL_PRESENTATION[tool.id] ?? {
                  icon: Shapes,
                  labelVi: tool.label,
                  labelEn: tool.label,
                };
                const label = locale === 'en' ? presentation.labelEn : presentation.labelVi;
                const Icon = presentation.icon;
                const active = toolSettings.activeToolId === tool.id;
                const isPen = tool.id === 'pen' || tool.id === 'ink';
                const isHl = tool.id === 'highlighter';
                const supportsPop = hasStylePopover(tool.id);
                const swatchColor = isPen
                  ? toolSettings.penColor
                  : isHl
                    ? toolSettings.highlighterColor
                    : null;
                const tooltip = supportsPop
                  ? `${label}${tool.shortcut ? ` (${tool.shortcut.toUpperCase()})` : ''} — ${t('Bấm lại để chỉnh màu, cỡ nét', 'Click again for color & size')}`
                  : `${label}${tool.shortcut ? ` (${tool.shortcut.toUpperCase()})` : ''}`;

                return (
                  <button
                    key={tool.id}
                    type="button"
                    id={`tool-btn-${tool.id}`}
                    className={`action-button${active ? ' is-active' : ''}${swatchColor ? ' pen-swatch-btn' : ''}`}
                    title={tooltip}
                    aria-label={label}
                    aria-pressed={active}
                    onClick={() => handleTeacherToolClick(tool.id)}
                  >
                    <Icon size={17} strokeWidth={1.9} aria-hidden="true" />
                    {swatchColor && (
                      <span
                        className="tool-color-dot"
                        style={{ background: swatchColor }}
                      />
                    )}
                    <span className="button-label compact-hide-label">
                      {label}
                    </span>
                    {supportsPop && active && (
                      <ChevronDown size={12} strokeWidth={2.3} className="tool-caret" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>

            <span className="dock-divider" aria-hidden="true" />

            <div className="toolbar-group history-buttons">
              <ActionButton
                icon={Undo2}
                label={t('Hoàn tác', 'Undo')}
                title={t('Hoàn tác (Ctrl+Z)', 'Undo (Ctrl+Z)')}
                className="icon-only"
                disabled={!boardStore.canUndo()}
                onClick={boardStore.undo}
              />
              <ActionButton
                icon={Redo2}
                label={t('Làm lại', 'Redo')}
                title={t('Làm lại (Ctrl+Y)', 'Redo (Ctrl+Y)')}
                className="icon-only"
                disabled={!boardStore.canRedo()}
                onClick={boardStore.redo}
              />
              <ActionButton
                icon={Trash2}
                label={t('Xóa', 'Clear')}
                title={t('Xóa toàn bộ nội dung trang hiện tại', 'Clear current page')}
                className="icon-only danger-button"
                onClick={() => boardStore.clearPage()}
              />
            </div>

            <span className="dock-divider" aria-hidden="true" />

            <div className="toolbar-group math-tools-group" aria-label={t('Học liệu & Công cụ Toán', 'Math Tools & Media')}>
              <ActionButton
                icon={ImagePlus}
                label={t('Ảnh', 'Image')}
                title={t('Chèn ảnh từ tệp hoặc dán bằng Ctrl+V', 'Insert image from file or paste (Ctrl+V)')}
                className="icon-only"
                onClick={onPasteImageRequest}
              />

              {/* Grouped Geometry Dropdown: 2D + 3D */}
              {(onToggleGeometryDock || onToggleSolid3dDock) && (
                <div className="toolbar-dropdown-wrap">
                  <button
                    type="button"
                    id="toolbar-geometry-group-btn"
                    className={`action-button${geometryDockOpen || solid3dDockOpen || geoMenuOpen ? ' is-active' : ''}`}
                    title={t('Công cụ Hình học (2D phẳng & 3D không gian)', 'Geometry Tools (2D Plane & 3D Solid)')}
                    aria-label={t('Hình học', 'Geometry')}
                    aria-expanded={geoMenuOpen}
                    onClick={() => {
                      setPenPopoverOpen(false);
                      setMathMenuOpen(false);
                      setThemePickerOpen(false);
                      setRecSettingsOpen(false);
                      setGeoMenuOpen((v) => !v);
                    }}
                  >
                    <Shapes size={16} strokeWidth={1.9} aria-hidden="true" />
                    <span className="button-label">{t('Hình học', 'Geometry')}</span>
                    <ChevronDown size={12} strokeWidth={2.3} className="tool-caret" aria-hidden="true" />
                  </button>

                  {geoMenuOpen && (
                    <div
                      id="toolbar-geo-popover"
                      className="toolbar-group-popover glass-panel"
                      role="menu"
                      aria-label={t('Chọn công cụ Hình học', 'Choose Geometry Tool')}
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      {onToggleGeometryDock && (
                        <button
                          type="button"
                          id="toolbar-geo-2d-opt"
                          role="menuitem"
                          aria-label="2D"
                          className={`toolbar-popover-item${geometryDockOpen ? ' is-active' : ''}`}
                          onClick={() => {
                            setGeoMenuOpen(false);
                            onToggleGeometryDock();
                          }}
                        >
                          <Shapes size={16} strokeWidth={1.9} aria-hidden="true" />
                          <span className="toolbar-popover-text">
                            <strong>{t('Hình học 2D', '2D Geometry')}</strong>
                            <small>{t('22 công cụ GeoGebra, Thước, Ê-ke, Compa', '22 dynamic tools, Ruler, Compass')}</small>
                          </span>
                        </button>
                      )}
                      {onToggleSolid3dDock && (
                        <button
                          type="button"
                          id="toolbar-geo-3d-opt"
                          role="menuitem"
                          aria-label="3D"
                          className={`toolbar-popover-item${solid3dDockOpen ? ' is-active' : ''}`}
                          onClick={() => {
                            setGeoMenuOpen(false);
                            onToggleSolid3dDock();
                          }}
                        >
                          <Box size={16} strokeWidth={1.9} aria-hidden="true" />
                          <span className="toolbar-popover-text">
                            <strong>{t('Hình học 3D', '3D Solids')}</strong>
                            <small>{t('10 khối SGK, Cắt thiết diện, Trục Oxyz', '10 3D solids, Cross-sections, Oxyz')}</small>
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Grouped Algebra & LaTeX Dropdown */}
              {(onToggleAlgebraDock || onToggleLatexDock) && (
                <div className="toolbar-dropdown-wrap">
                  <button
                    type="button"
                    id="toolbar-math-group-btn"
                    className={`action-button${algebraDockOpen || latexDockOpen || mathMenuOpen ? ' is-active' : ''}`}
                    title={t('Đại số (Đồ thị 60fps, Bảng biến thiên, Hệ BPT) & Công thức LaTeX', 'Algebra (60fps Graphs, Variation Table) & KaTeX LaTeX')}
                    aria-label={t('Đại số & LaTeX', 'Algebra & LaTeX')}
                    aria-expanded={mathMenuOpen}
                    onClick={() => {
                      setPenPopoverOpen(false);
                      setGeoMenuOpen(false);
                      setThemePickerOpen(false);
                      setRecSettingsOpen(false);
                      setMathMenuOpen((v) => !v);
                    }}
                  >
                    <ChartNoAxesCombined size={16} strokeWidth={1.9} aria-hidden="true" />
                    <span className="button-label">{t('ĐS · LaTeX', 'Math · fx')}</span>
                    <ChevronDown size={12} strokeWidth={2.3} className="tool-caret" aria-hidden="true" />
                  </button>

                  {mathMenuOpen && (
                    <div
                      id="toolbar-math-popover"
                      className="toolbar-group-popover glass-panel"
                      role="menu"
                      aria-label={t('Chọn Đại số hoặc LaTeX', 'Choose Algebra or LaTeX')}
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      {onToggleAlgebraDock && (
                        <button
                          type="button"
                          id="toolbar-algebra-opt"
                          role="menuitem"
                          aria-label={t('Đại số', 'Algebra')}
                          className={`toolbar-popover-item${algebraDockOpen ? ' is-active' : ''}`}
                          onClick={() => {
                            setMathMenuOpen(false);
                            onToggleAlgebraDock();
                          }}
                        >
                          <ChartNoAxesCombined size={16} strokeWidth={1.9} aria-hidden="true" />
                          <span className="toolbar-popover-text">
                            <strong>{t('Đại số & Đồ thị', 'Algebra & Graphs')}</strong>
                            <small>{t('Đồ thị 60fps, Bảng biến thiên, Hệ BPT, Trục số', '60fps Graphs, Variation Table, Inequalities')}</small>
                          </span>
                        </button>
                      )}
                      {onToggleLatexDock && (
                        <button
                          type="button"
                          id="toolbar-latex-opt"
                          role="menuitem"
                          aria-label="LaTeX"
                          className={`toolbar-popover-item${latexDockOpen ? ' is-active' : ''}`}
                          onClick={() => {
                            setMathMenuOpen(false);
                            onToggleLatexDock();
                          }}
                        >
                          <Sigma size={16} strokeWidth={1.9} aria-hidden="true" />
                          <span className="toolbar-popover-text">
                            <strong>{t('Công thức LaTeX', 'LaTeX Formula')}</strong>
                            <small>{t('Soạn thảo KaTeX sắc nét (phím L)', 'Crisp KaTeX math editor (L)')}</small>
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {onToggleCasio && (
                <button
                  type="button"
                  id="toolbar-casio-btn"
                  className={`action-button${casioOpen ? ' is-active' : ''}`}
                  title={t('Máy tính khoa học GAUSS fx-580VN X / fx-880BTG (phím K)', 'GAUSS fx-580VN X / fx-880BTG Scientific Calculator (K)')}
                  aria-label={t('Máy tính fx-580 / fx-880', 'Scientific Calculator fx-580 / fx-880')}
                  aria-pressed={casioOpen}
                  onClick={() => {
                    setPenPopoverOpen(false);
                    setGeoMenuOpen(false);
                    setMathMenuOpen(false);
                    onToggleCasio();
                  }}
                >
                  <Calculator size={16} strokeWidth={1.9} aria-hidden="true" />
                  <span className="button-label">FX-580</span>
                </button>
              )}
              {onToggleTutorDock && (
                <button
                  type="button"
                  id="toolbar-tutor-btn"
                  className={`action-button${tutorDockOpen ? ' is-active' : ''}`}
                  title={t('Trợ giảng AI Tự động Hóa Bài Giảng (3 Cấp độ · Hiệu ứng Hình học · Chữ viết tay)', 'AI Lesson Tutor (Verified Geometry · Animated Proofs · Voice)')}
                  aria-label={t('Trợ giảng AI', 'AI Tutor')}
                  aria-pressed={tutorDockOpen}
                  onClick={() => {
                    setPenPopoverOpen(false);
                    setGeoMenuOpen(false);
                    setMathMenuOpen(false);
                    onToggleTutorDock();
                  }}
                >
                  <Sparkles size={15} strokeWidth={2} color="#facc15" aria-hidden="true" />
                  <span className="button-label">{t('Trợ giảng', 'AI')}</span>
                </button>
              )}
              {onToggleLiveDock && (
                <button
                  type="button"
                  id="toolbar-live-btn"
                  className={`action-button${liveDockOpen || liveIsActive ? ' is-active' : ''}`}
                  title={t('Phòng dạy Online All-in-One Gauss Live (50–200+ học sinh)', 'Gauss Live Online Classroom (50–200+ students)')}
                  aria-label={t('Dạy Online Gauss Live', 'Gauss Live Online Classroom')}
                  aria-pressed={liveDockOpen}
                  onClick={() => {
                    setPenPopoverOpen(false);
                    setGeoMenuOpen(false);
                    setMathMenuOpen(false);
                    onToggleLiveDock();
                  }}
                  style={
                    liveIsActive
                      ? {
                          background: 'rgba(22, 163, 74, 0.25)',
                          borderColor: 'rgba(52, 211, 153, 0.7)',
                          color: '#86efac',
                        }
                      : undefined
                  }
                >
                  <Radio size={17} strokeWidth={2} aria-hidden="true" />
                  <span className="button-label">
                    {liveIsActive ? `Live (${liveOnlineCount})` : t('Online', 'Live')}
                  </span>
                </button>
              )}
            </div>

            <div className="dock-right-cluster">
              <div className="tv-control-group" aria-label={t('Điều khiển TV', 'TV Controls')}>
                <button
                  type="button"
                  className={`tv-primary-button ${tvState.isOpen ? 'tv-is-open' : ''}`}
                  title={tvState.targetDisplayLabel}
                  onClick={() => {
                    void (
                      tvState.isOpen
                        ? boardStore.closeTvWindow()
                        : boardStore.openTvWindow()
                    );
                  }}
                >
                  <Monitor size={15} aria-hidden="true" />
                  <span>{tvState.isOpen ? t('Tắt TV', 'TV') : 'TV'}</span>
                  {tvState.monitorCount > 1 && (
                    <span className="monitor-badge">
                      {`${tvState.monitorCount}${t('MH', 'D')}`}
                    </span>
                  )}
                </button>

                <ActionButton
                  icon={tvState.mode === 'interactive' ? Users : Monitor}
                  label={tvState.mode === 'interactive' ? t('HS', 'Student') : t('Sạch', 'Clean')}
                  title={
                    tvState.mode === 'interactive'
                      ? t('TV: Học sinh tương tác (F9 để chuyển)', 'TV: Student Interactive Mode (F9)')
                      : t('TV: Màn hình sạch (F9 để chuyển)', 'TV: Clean Presentation Mode (F9)')
                  }
                  active={tvState.mode === 'interactive'}
                  className="tv-mode-button icon-only"
                  onClick={() => {
                    void boardStore.toggleTvMode();
                  }}
                />

                <ActionButton
                  icon={Snowflake}
                  label={t('Đóng băng', 'Freeze')}
                  title={t('Đóng băng hoặc tiếp tục trình chiếu TV (F10)', 'Freeze or resume Student TV (F10)')}
                  active={tvState.frozen}
                  className="tv-freeze-button icon-only"
                  onClick={() => {
                    void boardStore.toggleTvFreeze();
                  }}
                />
              </div>

              <div className="rec-control-group" aria-label={t('Ghi hình bài giảng', 'Lesson Recording')}>
                {rec.status === 'idle' ? (
                  <>
                    <ActionButton
                      icon={Video}
                      label={t('Ghi', 'Rec')}
                      title={t(`Ghi hình bài giảng ${rec.quality} (ghi thẳng xuống đĩa)`, `Record lesson ${rec.quality} (direct-to-disk)`)}
                      className="rec-start-button"
                      onClick={handleStartRecording}
                    />
                    <ActionButton
                      icon={rec.micEnabled ? Mic : MicOff}
                      label={rec.micEnabled ? t('Micro bật', 'Mic On') : t('Micro tắt', 'Mic Off')}
                      title={rec.micEnabled ? t('Micro đang bật (bấm để tắt)', 'Microphone On (click to mute)') : t('Micro đang tắt (bấm để bật)', 'Microphone Off (click to unmute)')}
                      className="icon-only"
                      active={rec.micEnabled}
                      onClick={() => boardRecorder.setMicEnabled(!rec.micEnabled)}
                    />
                    <button
                      type="button"
                      className={`action-button icon-only rec-settings-btn ${recSettingsOpen ? 'is-active' : ''}`}
                      title={t('Cài đặt Ghi hình Pro (1080p/720p, Micro, Webcam PiP, Phục hồi)', 'Pro Recording Settings (1080p/720p, Mic, Webcam PiP, Recovery)')}
                      aria-label={t('Cài đặt Ghi hình Pro', 'Pro Recording Settings')}
                      aria-pressed={recSettingsOpen}
                      onClick={() => {
                        setPenPopoverOpen(false);
                        setThemePickerOpen(false);
                        setRecSettingsOpen((v) => !v);
                      }}
                    >
                      <Settings2 size={16} aria-hidden="true" />
                      {rec.recoverable.length > 0 && (
                        <span className="rec-recovery-dot" title={t('Có bản quay chưa lưu cần phục hồi', 'Unsaved recording available for recovery')} />
                      )}
                    </button>
                  </>
                ) : (
                  <>
                    <span
                      className={`rec-timer-pill ${rec.status === 'paused' ? 'is-paused' : ''}`}
                      role="status"
                      title={t(
                        `Đang ghi đĩa: ${(rec.bytesWritten / (1024 * 1024)).toFixed(1)} MB (${rec.outputWidth}x${rec.outputHeight})`,
                        `Recording to disk: ${(rec.bytesWritten / (1024 * 1024)).toFixed(1)} MB (${rec.outputWidth}x${rec.outputHeight})`,
                      )}
                    >
                      <span className="rec-dot" />
                      {rec.status === 'saving'
                        ? t('Lưu...', 'Saving...')
                        : formatRecTime(rec.elapsedMs)}
                    </span>

                    {rec.micEnabled && rec.status === 'recording' && (
                      <span className="rec-mini-vu" title={t('Mức âm lượng Micro trực tiếp', 'Live Microphone Level')} aria-hidden="true">
                        {[0.12, 0.3, 0.5, 0.72, 0.9].map((thresh, idx) => (
                          <span
                            key={thresh}
                            className={`rec-mini-vu-bar ${rec.audioLevel >= thresh ? (idx >= 4 ? 'is-hot' : idx >= 3 ? 'is-mid' : 'is-ok') : ''}`}
                          />
                        ))}
                      </span>
                    )}

                    {rec.status !== 'saving' && (
                      <>
                        <ActionButton
                          icon={rec.status === 'paused' ? Play : Pause}
                          label={rec.status === 'paused' ? t('Tiếp tục', 'Resume') : t('Tạm dừng', 'Pause')}
                          title={rec.status === 'paused' ? t('Tiếp tục ghi hình', 'Resume recording') : t('Tạm dừng ghi hình', 'Pause recording')}
                          className="icon-only"
                          onClick={() =>
                            rec.status === 'paused'
                              ? boardRecorder.resume()
                              : boardRecorder.pause()
                          }
                        />
                        <ActionButton
                          icon={Square}
                          label={t('Dừng', 'Stop')}
                          title={t('Dừng ghi hình và lưu file video', 'Stop recording and save video')}
                          className="rec-stop-button icon-only"
                          onClick={() => {
                            void boardRecorder.stopAndSave();
                          }}
                        />
                      </>
                    )}
                  </>
                )}
              </div>

              <span className="dock-divider" aria-hidden="true" />

              {/* 1-Click Bilingual Switcher (VI | EN) */}
              <div
                id="locale-switcher"
                className="locale-switcher"
                role="group"
                aria-label={t('Ngôn ngữ giao diện', 'Interface Language')}
              >
                <button
                  id="locale-btn-vi"
                  type="button"
                  className={`locale-switcher-btn ${locale === 'vi' ? 'is-active' : ''}`}
                  title="Tiếng Việt"
                  aria-pressed={locale === 'vi'}
                  onClick={() => setLocale('vi')}
                >
                  VI
                </button>
                <button
                  id="locale-btn-en"
                  type="button"
                  className={`locale-switcher-btn ${locale === 'en' ? 'is-active' : ''}`}
                  title="English"
                  aria-pressed={locale === 'en'}
                  onClick={() => setLocale('en')}
                >
                  EN
                </button>
              </div>

              {/* 1-Click UI Theme Switcher (Classic / Atelier / Swiss / Obsidian) */}
              <div className="theme-picker-wrap">
                <button
                  id="theme-picker-btn"
                  type="button"
                  className={`action-button icon-only ${themePickerOpen ? 'is-active' : ''}`}
                  title={t('Đổi giao diện 1 chạm (Classic / Atelier / Swiss / Obsidian)', '1-Click UI Theme (Classic / Atelier / Swiss / Obsidian)')}
                  aria-label={t('Đổi giao diện', 'Switch UI Theme')}
                  aria-pressed={themePickerOpen}
                  onClick={() => {
                    setPenPopoverOpen(false);
                    setRecSettingsOpen(false);
                    setThemePickerOpen((v) => !v);
                  }}
                >
                  <Palette size={16} strokeWidth={2} aria-hidden="true" />
                </button>

                {themePickerOpen && (
                  <div
                    id="theme-picker-popover"
                    className="theme-picker-popover"
                    role="dialog"
                    aria-label={t('Chọn giao diện Gauss Board', 'Choose Gauss Board Theme')}
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <div className="theme-picker-title">
                      {t('Giao diện 1 chạm (Oil UI)', '1-Click UI Theme (Oil UI)')}
                    </div>
                    {UI_THEME_LIST.map((item) => {
                      const active = uiTheme === item.id;
                      return (
                        <button
                          key={item.id}
                          id={`theme-opt-${item.id}`}
                          type="button"
                          className={`theme-option-btn ${active ? 'is-active' : ''}`}
                          aria-pressed={active}
                          onClick={() => {
                            setUiTheme(item.id);
                            setThemePickerOpen(false);
                          }}
                        >
                          <span className="theme-swatches" aria-hidden="true">
                            {item.swatches.map((hex) => (
                              <span
                                key={hex}
                                className="theme-swatch-dot"
                                style={{ background: hex }}
                              />
                            ))}
                          </span>
                          <span className="theme-option-meta">
                            <span className="theme-option-name">
                              {locale === 'en' ? item.nameEn : item.nameVi}
                            </span>
                            <span className="theme-option-desc">
                              {locale === 'en' ? item.descEn : item.descVi}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 1-Click Account Sign In / Profile */}
              {onOpenAccountModal && (
                <button
                  id="toolbar-account-btn"
                  type="button"
                  className={`action-button icon-only ${account.user ? 'is-account-signed-in' : ''}`}
                  title={
                    account.user
                      ? `${account.user.fullName} (${account.user.email}) — ${t('Quản lý tài khoản', 'Manage Account')}`
                      : t('Đăng nhập / Đăng ký tài khoản Gauss Board', 'Sign In / Create Gauss Board Account')
                  }
                  aria-label={t('Tài khoản Gauss Board', 'Gauss Board Account')}
                  onClick={() => {
                    setPenPopoverOpen(false);
                    setRecSettingsOpen(false);
                    setThemePickerOpen(false);
                    onOpenAccountModal();
                  }}
                >
                  <User size={15} strokeWidth={2.1} aria-hidden="true" />
                </button>
              )}

              {/* 1-Click License Status / Activate Pro */}
              {onOpenLicenseModal && (
                <button
                  id="toolbar-license-btn"
                  type="button"
                  className={`action-button icon-only ${license.isPro ? '' : 'is-active'}`}
                  title={
                    license.isPro
                      ? t('Gauss Board Pro đã kích hoạt (bấm để xem Mã Máy / Bản quyền)', 'Gauss Board Pro Activated (click for License / Machine ID)')
                      : t('Phiên bản Free — Bấm để kích hoạt Gauss Board Pro', 'Free Edition — Click to activate Gauss Board Pro')
                  }
                  aria-label={t('Bản quyền Pro', 'Pro License')}
                  onClick={() => {
                    setPenPopoverOpen(false);
                    setRecSettingsOpen(false);
                    setThemePickerOpen(false);
                    onOpenLicenseModal();
                  }}
                  style={
                    license.isPro
                      ? { color: '#34d399', borderColor: 'rgba(52, 211, 153, 0.35)' }
                      : { background: 'rgba(245, 158, 11, 0.2)', borderColor: 'rgba(251, 191, 36, 0.6)', color: '#fbbf24' }
                  }
                >
                  <Crown size={15} strokeWidth={2.1} aria-hidden="true" />
                </button>
              )}

              <div className="toolbar-group workspace-actions" aria-label={t('Hiển thị', 'View')}>
                {onToggleFullscreen && (
                  <button
                    type="button"
                    id="toolbar-present-btn"
                    className={`action-button icon-only present-toggle-btn ${isFullscreen ? 'is-active' : ''}`}
                    title={
                      isFullscreen
                        ? t('Thoát chế độ Trình chiếu Toàn màn hình (F11)', 'Exit Fullscreen Present Mode (F11)')
                        : t('Chế độ Trình chiếu Toàn màn hình — Present Mode (F11)', 'Fullscreen Present Mode (F11)')
                    }
                    aria-label={t('Chế độ Toàn màn hình', 'Fullscreen Mode')}
                    aria-pressed={isFullscreen}
                    onClick={onToggleFullscreen}
                  >
                    {isFullscreen ? (
                      <Minimize2 size={16} strokeWidth={2} aria-hidden="true" />
                    ) : (
                      <Maximize2 size={16} strokeWidth={2} aria-hidden="true" />
                    )}
                  </button>
                )}

                {onToggleCollapsed && (
                  <button
                    type="button"
                    id="toolbar-collapse-btn"
                    className="action-button icon-only"
                    title={t('Ẩn thanh công cụ để lấy tối đa không gian viết (Tab)', 'Collapse toolbar for maximum canvas space (Tab)')}
                    aria-label={t('Ẩn thanh công cụ', 'Collapse toolbar')}
                    onClick={() => {
                      setPenPopoverOpen(false);
                      setRecSettingsOpen(false);
                      setThemePickerOpen(false);
                      onToggleCollapsed();
                    }}
                  >
                    <ChevronUp size={17} strokeWidth={2.2} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </header>
      )}

      {penSettingsPopover}

      {isFullscreen && (
        <div
          id="present-window-controls"
          className="present-window-controls glass-panel"
          aria-label={t('Điều khiển cửa sổ toàn màn hình', 'Fullscreen window controls')}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="win-ctrl-btn"
            title={t('Thu nhỏ xuống thanh tác vụ', 'Minimize window')}
            aria-label={t('Thu nhỏ cửa sổ', 'Minimize window')}
            onClick={() => window.gaussBoard?.minimizeWindow?.()}
          >
            <Minus size={14} strokeWidth={2.2} />
          </button>
          <button
            type="button"
            className="win-ctrl-btn"
            title={t('Thoát Toàn màn hình (F11)', 'Exit Fullscreen (F11)')}
            aria-label={t('Thoát Toàn màn hình', 'Exit Fullscreen')}
            onClick={onToggleFullscreen}
          >
            <Minimize2 size={14} strokeWidth={2.1} />
          </button>
          <button
            type="button"
            className="win-ctrl-btn is-close"
            title={t('Đóng Gauss Board', 'Close Gauss Board')}
            aria-label={t('Đóng ứng dụng', 'Close application')}
            onClick={() => window.gaussBoard?.closeWindow?.()}
          >
            <X size={14} strokeWidth={2.2} />
          </button>
        </div>
      )}

      <RecorderPopover
        open={recSettingsOpen}
        onClose={() => setRecSettingsOpen(false)}
        onStartRecording={handleStartRecording}
        onExportPdf={onExportPdf}
      />

      {(savedToast || rec.notice || rec.error) && (
        <div
          className={`rec-toast ${(rec.error || rec.notice) && !savedToast ? 'is-warning' : ''}`}
          role="status"
        >
          <span>{savedToast ?? rec.error ?? rec.notice}</span>
          {savedToast && onExportPdf && (
            <button
              type="button"
              id="rec-toast-export-pdf-btn"
              onClick={() => {
                setSavedToast(null);
                onExportPdf();
              }}
              style={{
                background: '#0ea5e9',
                color: '#ffffff',
                fontWeight: 700,
                borderColor: 'rgba(125, 211, 252, 0.5)',
              }}
            >
              {t('Xuất thêm PDF', 'Also Export PDF')}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setSavedToast(null);
              boardRecorder.clearNotice();
            }}
          >
            {t('Đóng', 'Close')}
          </button>
        </div>
      )}

      {tvState.frozen && !collapsed && (
        <div className="freeze-banner" role="status">
          <Snowflake size={18} aria-hidden="true" />
          <span>
            {locale === 'en' ? (
              <>
                Student TV is <strong>FROZEN</strong> (F10 to resume) — you can safely prepare other pages
              </>
            ) : (
              <>
                Màn hình TV đang <strong>ĐÓNG BĂNG</strong> (F10 để thả) — Bạn có thể xem/chuẩn bị trang khác an toàn
              </>
            )}
          </span>
        </div>
      )}

      {!collapsed && isCompact && (
        <footer
          id="mobile-bottom-bar"
          className="mobile-bottom-bar glass-panel"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="mobile-bottom-group" aria-label={t('Chuyển trang', 'Pages')}>
            <ActionButton
              icon={ChevronLeft}
              label={t('Trang trước', 'Prev')}
              className="icon-only"
              disabled={document.activePageIndex <= 0}
              onClick={() => boardStore.setPage(document.activePageIndex - 1)}
            />
            <span className="page-counter">
              {document.activePageIndex + 1}/{pageCount}
            </span>
            <ActionButton
              icon={ChevronRight}
              label={t('Trang sau', 'Next')}
              className="icon-only"
              disabled={document.activePageIndex >= pageCount - 1}
              onClick={() => boardStore.setPage(document.activePageIndex + 1)}
            />
            <ActionButton
              icon={Plus}
              label={t('Thêm trang', 'Add Page')}
              className="icon-only"
              onClick={boardStore.addPage}
            />
          </div>

          <div className="mobile-bottom-group" aria-label={t('Thu phóng', 'Zoom')}>
            <button
              type="button"
              id="zoom-out-btn"
              className="action-button icon-only"
              aria-label={t('Thu nhỏ', 'Zoom out')}
              onClick={() => boardStore.zoomBy(1 / 1.2)}
            >
              <Minus size={15} strokeWidth={2.2} aria-hidden="true" />
            </button>
            <button
              type="button"
              id="zoom-reset-btn"
              className="zoom-percent-btn"
              aria-label={`${zoomPercent}%`}
              onClick={boardStore.resetViewport}
            >
              {zoomPercent}%
            </button>
            <button
              type="button"
              id="zoom-in-btn"
              className="action-button icon-only"
              aria-label={t('Phóng to', 'Zoom in')}
              onClick={() => boardStore.zoomBy(1.2)}
            >
              <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
            </button>
            <button
              type="button"
              id="zoom-fit-btn"
              className="action-button icon-only"
              aria-label={t('Căn vừa', 'Fit')}
              onClick={boardStore.fitContentViewport}
            >
              <Scan size={15} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        </footer>
      )}

      {!collapsed && !isCompact && (
        <>
          <footer
            id="page-toolbar"
            className={`page-toolbar glass-panel${pageBarCollapsed ? ' is-collapsed' : ''}`}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {pageBarCollapsed ? (
              <button
                id="page-toolbar-expand-btn"
                type="button"
                className="action-button"
                title={t('Mở rộng thanh Trang & Nền bảng', 'Expand Page & Background bar')}
                onClick={() => setPageBarCollapsed(false)}
              >
                <span className="page-counter" style={{ minWidth: 'auto' }}>
                  {document.activePageIndex + 1}/{pageCount}
                </span>
                <ChevronRight size={14} strokeWidth={2.2} aria-hidden="true" />
              </button>
            ) : (
              <>
                <div className="toolbar-group page-navigation">
                  <ActionButton
                    icon={ChevronLeft}
                    label={t('Trang trước', 'Prev Page')}
                    title={t('Trang trước (PageUp)', 'Previous Page (PageUp)')}
                    className="icon-only"
                    disabled={document.activePageIndex <= 0}
                    onClick={() =>
                      boardStore.setPage(document.activePageIndex - 1)
                    }
                  />

                  <span className="page-counter">
                    {document.activePageIndex + 1}/{pageCount}
                  </span>

                  <ActionButton
                    icon={ChevronRight}
                    label={t('Trang sau', 'Next Page')}
                    title={t('Trang sau (PageDown)', 'Next Page (PageDown)')}
                    className="icon-only"
                    disabled={document.activePageIndex >= pageCount - 1}
                    onClick={() =>
                      boardStore.setPage(document.activePageIndex + 1)
                    }
                  />

                  <ActionButton
                    icon={Plus}
                    label={t('Trang', 'Page')}
                    title={t('Thêm trang mới', 'Add new page')}
                    className="icon-only"
                    onClick={boardStore.addPage}
                  />

                  {pageCount > 1 && (
                    <ActionButton
                      icon={Trash2}
                      label={t('Xóa trang', 'Delete page')}
                      title={t('Xóa trang hiện tại', 'Delete current page')}
                      className="icon-only danger-button"
                      onClick={() =>
                        boardStore.deletePage(document.activePageIndex)
                      }
                    />
                  )}
                </div>

                <label className="background-control">
                  <select
                    id="page-background-select"
                    value={activePage?.background ?? 'white'}
                    aria-label={t('Nền trang', 'Page background')}
                    onChange={(event) =>
                      boardStore.setPageBackground(
                        event.currentTarget.value as PageBackground
                      )
                    }
                  >
                    {BACKGROUNDS.map(({ value, labelVi, labelEn }) => (
                      <option key={value} value={value}>
                        {locale === 'en' ? labelEn : labelVi}
                      </option>
                    ))}
                  </select>
                </label>

                <button
                  id="page-toolbar-collapse-btn"
                  type="button"
                  className="action-button icon-only"
                  title={t('Thu gọn thanh Trang & Nền góc trái dưới', 'Collapse Page & Background bar')}
                  aria-label={t('Thu gọn thanh Trang & Nền', 'Collapse Page bar')}
                  onClick={() => setPageBarCollapsed(true)}
                >
                  <ChevronLeft size={14} strokeWidth={2.2} aria-hidden="true" />
                </button>
              </>
            )}
          </footer>

          <div
            id="zoom-toolbar"
            className="zoom-toolbar glass-panel"
            role="group"
            aria-label={t('Phóng to thu nhỏ bảng', 'Board zoom controls')}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              id="zoom-out-btn"
              className="action-button icon-only"
              title={t('Thu nhỏ (Ctrl + -)', 'Zoom out (Ctrl + -)')}
              aria-label={t('Thu nhỏ', 'Zoom out')}
              onClick={() => boardStore.zoomBy(1 / 1.2)}
            >
              <Minus size={15} strokeWidth={2.2} aria-hidden="true" />
            </button>

            <button
              type="button"
              id="zoom-reset-btn"
              className="zoom-percent-btn"
              title={t('Bấm để đặt lại 100% và căn giữa bảng (Ctrl + 0)', 'Reset to 100% and center board (Ctrl + 0)')}
              aria-label={t(`Tỷ lệ phóng to ${zoomPercent} phần trăm`, `Zoom level ${zoomPercent} percent`)}
              onClick={boardStore.resetViewport}
            >
              {zoomPercent}%
            </button>

            <button
              type="button"
              id="zoom-in-btn"
              className="action-button icon-only"
              title={t('Phóng to (Ctrl + +)', 'Zoom in (Ctrl + +)')}
              aria-label={t('Phóng to', 'Zoom in')}
              onClick={() => boardStore.zoomBy(1.2)}
            >
              <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
            </button>

            <button
              type="button"
              id="zoom-fit-btn"
              className="action-button icon-only"
              title={t('Căn vừa toàn bộ nội dung trên trang', 'Fit all page content')}
              aria-label={t('Căn vừa nội dung', 'Fit content')}
              onClick={boardStore.fitContentViewport}
            >
              <Scan size={15} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        </>
      )}
    </>
  );
}

export default Toolbar;