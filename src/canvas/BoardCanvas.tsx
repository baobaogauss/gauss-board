import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  PointerEvent as ReactPointerEvent,
  ReactElement,
} from 'react';

import { boardStore } from '../core/store';
import { useLocale, type Locale } from '../core/i18n';
import { graphPlaybackStore } from '../core/graphPlaybackStore';
import { renderPedagogicalGraphOverlays } from '../core/pedagogicalGraphEngine';
import { renderBoardImageItem } from '../core/pdfGapEngine';

import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  DEFAULT_VIEWPORT,
  MAX_ZOOM,
  MIN_ZOOM,
  getBackgroundBaseColor,
  isDarkBackground,
} from '../core/types';
import type {
  BoardPage,
  BoardPluginContext,
  BoardPointerEvent,
  LiveCursorState,
  MathInstrumentsState,
  MultiSelection,
  PageBackground,
  StrokeItem,
  ToolSettings,
  TvDisplayState,
  ViewportState,
  WindowRole,
} from '../core/types';

import { toolRegistry } from '../core/registry';
import { renderStroke } from '../core/inkEngine';
import { drawBoardBackground, type WorldRect } from '../core/pageRenderer';
import {
  hitTestLatexNode,
  renderLatexLayer,
  renderSingleLatexNodeClipped,
} from '../core/latexEngine';
import { tutorStore } from '../core/tutor/tutorStore';
import {
  renderTutorPendingGeo,
  renderTutorVisualCues,
} from '../core/tutor/visualEffectsEngine';
import {
  hitTestGeometryPoint,
  renderGeometryLayer,
  resolveGeometry,
} from '../core/geometryEngine';
import { hitTestSolid3DPoint } from '../core/solid3dEngine';
import { getGeometryHighlightIds } from '../plugins/geometryPlugin';
import {
  InstrumentInteractionController,
  renderMathInstruments,
} from '../plugins/mathInstruments';
import { calculatorStore } from '../core/casio/calculatorStore';
import { renderCalculatorMirrorOverlay } from '../core/casio/calculatorMirror';

export interface BoardCanvasProps {
  page: BoardPage;
  toolSettings: ToolSettings;
  tvState: TvDisplayState;
  instruments: MathInstrumentsState;
  viewport: ViewportState;
  role: WindowRole;
  selectedImageId: string | null;
  selectedLatexId: string | null;
  selectedGeoId?: string | null;
  selection?: MultiSelection;
  liveStrokes: Record<
    WindowRole,
    { pageId: string; stroke: StrokeItem } | null
  >;
  remoteCursor: LiveCursorState | null;
  renderVersion: number;
  pluginContext: BoardPluginContext;
  showFrameGuide?: boolean;
  onCanvasInteractStart?: () => void;
}

interface StageSize {
  width: number;
  height: number;
  dpr: number;
}

interface CameraMetrics {
  baseScale: number;
  cssScale: number;
  pxScale: number;
  offsetCssX: number;
  offsetCssY: number;
  offsetPxX: number;
  offsetPxY: number;
  visibleBounds: WorldRect;
}

function computeCameraMetrics(
  stage: StageSize,
  viewport: ViewportState,
  role: WindowRole = 'teacher',
): CameraMetrics {
  const width = Math.max(1, stage.width);
  const height = Math.max(1, stage.height);
  const dpr = Math.max(1, stage.dpr);

  // On Student TV, adapt baseScale to fit 100% of Teacher's visible world rectangle
  // (preventing left/right or top/bottom clipping when PC & TV aspect ratios differ, while keeping full-bleed background).
  let baseScale = Math.min(width / BOARD_WIDTH, height / BOARD_HEIGHT);
  if (
    role === 'student' &&
    viewport.teacherAspect &&
    Number.isFinite(viewport.teacherAspect) &&
    viewport.teacherAspect > 0.2
  ) {
    const tW = Math.max(BOARD_WIDTH, BOARD_HEIGHT * viewport.teacherAspect);
    const tH = Math.max(BOARD_HEIGHT, BOARD_WIDTH / viewport.teacherAspect);
    baseScale = Math.min(width / tW, height / tH);
  }

  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, viewport.zoom || 1));
  const cssScale = Math.max(0.0001, baseScale * zoom);
  const pxScale = cssScale * dpr;

  const offsetCssX =
    width / 2 + viewport.panX * baseScale - (BOARD_WIDTH / 2) * cssScale;
  const offsetCssY =
    height / 2 + viewport.panY * baseScale - (BOARD_HEIGHT / 2) * cssScale;
  const offsetPxX = offsetCssX * dpr;
  const offsetPxY = offsetCssY * dpr;

  const backingW = Math.max(1, Math.round(width * dpr));
  const backingH = Math.max(1, Math.round(height * dpr));

  const visibleBounds: WorldRect = {
    minX: -offsetPxX / pxScale,
    minY: -offsetPxY / pxScale,
    maxX: (backingW - offsetPxX) / pxScale,
    maxY: (backingH - offsetPxY) / pxScale,
  };

  return {
    baseScale,
    cssScale,
    pxScale,
    offsetCssX,
    offsetCssY,
    offsetPxX,
    offsetPxY,
    visibleBounds,
  };
}

function drawStrokeLayer(
  ctx: CanvasRenderingContext2D,
  stroke: StrokeItem,
): void {
  ctx.save();
  renderStroke(ctx, stroke);
  ctx.restore();
}

function drawInteractiveCursor(
  ctx: CanvasRenderingContext2D,
  cursor: LiveCursorState,
): void {
  if (!cursor.visible) {
    return;
  }

  const isEraser = cursor.toolId === 'eraser';
  const isSelect = cursor.toolId === 'select';
  const isHand = cursor.toolId === 'hand';
  const inkColor = cursor.color || '#38bdf8';

  ctx.save();
  ctx.translate(cursor.x, cursor.y);

  if (isEraser) {
    // Keep a slim translucent circle ONLY for Eraser so students see erase radius clearly
    const radius = Math.max(10, Math.min(24, cursor.size * 0.9));
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fillStyle = cursor.isDown
      ? 'rgba(56, 189, 248, 0.16)'
      : 'rgba(255, 255, 255, 0.08)';
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#0f172a';
    ctx.stroke();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = '#38bdf8';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 1.8, 0, Math.PI * 2);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    ctx.restore();
    return;
  }

  if (isSelect) {
    // Crisp slim pointer arrow with exact hotspot at (0, 0)
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 20);
    ctx.lineTo(5.2, 15.2);
    ctx.lineTo(9.2, 22.5);
    ctx.lineTo(12, 21.1);
    ctx.lineTo(8, 13.8);
    ctx.lineTo(14.5, 13.5);
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#0f172a';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
    return;
  }

  if (isHand) {
    // Compact hand indicator for panning
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#f8fafc';
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✋', 0, 0.5);
    ctx.restore();
    return;
  }

  // Default: Razor-sharp slim angled pen (24px), exact nib tip at (0, 0)!
  // Body width ~4px angled down-right so student sees the EXACT writing point clearly!
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Exact 1.8px ink-contact dot right at (0, 0)
  ctx.beginPath();
  ctx.arc(0, 0, cursor.isDown ? 2.1 : 1.6, 0, Math.PI * 2);
  ctx.fillStyle = inkColor;
  ctx.fill();

  // Outer dark outline for contrast on BOTH white and dark-green/black boards
  ctx.beginPath();
  ctx.moveTo(0.8, 0.8);
  ctx.lineTo(6.5, 3.6);
  ctx.lineTo(22, 19.1);
  ctx.lineTo(19.1, 22);
  ctx.lineTo(3.6, 6.5);
  ctx.closePath();
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.stroke();

  // Slim white highlight body
  ctx.fillStyle = '#f8fafc';
  ctx.fill();

  // Colored ink collar along the slim pen shaft (4px wide)
  ctx.beginPath();
  ctx.moveTo(6.2, 3.8);
  ctx.lineTo(20.6, 18.2);
  ctx.lineTo(18.2, 20.6);
  ctx.lineTo(3.8, 6.2);
  ctx.closePath();
  ctx.fillStyle = inkColor;
  ctx.fill();

  // Fine metallic nib tip pointing cleanly to (0, 0)
  ctx.beginPath();
  ctx.moveTo(0.8, 0.8);
  ctx.lineTo(6.2, 3.8);
  ctx.lineTo(3.8, 6.2);
  ctx.closePath();
  ctx.fillStyle = '#e2e8f0';
  ctx.fill();

  ctx.restore();
  ctx.restore();
}

function buildPenCursorCss(
  kind: 'arrow' | 'hand-pen' | 'pen-nib',
  inkColor: string,
): string {
  if (kind === 'arrow') return 'default';
  const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(inkColor) ? inkColor : '#38bdf8';

  if (kind === 'pen-nib') {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'>
      <path d='M2 2 L10 5 L19 14 L14 19 L5 10 Z' fill='${safeColor}' stroke='#0f172a' stroke-width='1.5' stroke-linejoin='round'/>
      <path d='M2 2 L7 4 L4 7 Z' fill='#ffffff' stroke='#0f172a' stroke-width='1'/>
      <circle cx='2' cy='2' r='1.5' fill='${safeColor}' stroke='#ffffff' stroke-width='0.8'/>
    </svg>`;
    return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}") 2 2, crosshair`;
  }

  // Compact, lively 32x32 mini hand holding a colored pen (exact tip at 2, 2)
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32' viewBox='0 0 32 32'>
    <path d='M2 2 L7.5 4.2 L19.5 16.2 L16.2 19.5 L4.2 7.5 Z' fill='${safeColor}' stroke='#0f172a' stroke-width='1.3' stroke-linejoin='round'/>
    <path d='M2 2 L6.6 3.9 L3.9 6.6 Z' fill='#f8fafc' stroke='#0f172a' stroke-width='0.9'/>
    <circle cx='2' cy='2' r='1.3' fill='${safeColor}' stroke='#ffffff' stroke-width='0.7'/>
    <path d='M12.5 11.2 C14.6 9.3 17.6 9.5 19.4 11.3 L24.5 16.4 C27.2 19.1 27.6 23.4 25.0 26.0 C22.5 28.5 18.6 28.2 15.8 25.4 L11.4 21.0 C10.3 19.9 10.4 18.2 11.5 17.2 C12.4 16.3 13.7 16.4 14.7 17.2 L16.5 18.6' fill='#fcd3b6' stroke='#7c4a2d' stroke-width='1.3' stroke-linecap='round' stroke-linejoin='round'/>
    <path d='M10.2 12.6 C11.5 11.3 13.4 11.4 14.6 12.6 L18.2 16.2 C19.1 17.1 19.0 18.5 18.0 19.4 C17.1 20.2 15.7 20.1 14.8 19.2 L10.3 14.8 C9.5 14.0 9.5 13.2 10.2 12.6 Z' fill='#fde0c8' stroke='#7c4a2d' stroke-width='1.2' stroke-linejoin='round'/>
  </svg>`;
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}") 2 2, crosshair`;
}

function drawHandPenOnCanvas(
  ctx: CanvasRenderingContext2D,
  cursor: LiveCursorState,
): void {
  const safeColor = cursor.color || '#38bdf8';
  ctx.save();
  ctx.translate(cursor.x, cursor.y);

  // Crisp ink dot right at the tip (0, 0)
  ctx.fillStyle = safeColor;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Sleek metallic pen angled naturally down-right (45 deg)
  ctx.rotate(0.76);

  // Sharp platinum nib cone
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(10, -3.1);
  ctx.lineTo(10, 3.1);
  ctx.closePath();
  ctx.fillStyle = '#e2e8f0';
  ctx.fill();
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Gold collar
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(9.5, -3.4, 2.8, 6.8);

  // Anodized barrel
  const grad = ctx.createLinearGradient(0, -3.8, 0, 3.8);
  grad.addColorStop(0, '#334155');
  grad.addColorStop(0.35, '#64748b');
  grad.addColorStop(1, '#0f172a');
  ctx.beginPath();
  ctx.roundRect(12, -3.7, 24, 7.4, [1.2, 3.7, 3.7, 1.2]);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.32)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // Ink color ring near cap
  ctx.fillStyle = safeColor;
  ctx.fillRect(28.5, -3.5, 3, 7);

  ctx.restore();
}

function drawLaserPointer(
  ctx: CanvasRenderingContext2D,
  cursor: LiveCursorState,
  penCursorStyle?: 'arrow' | 'hand-pen' | 'pen-nib',
): void {
  if (!cursor.visible) {
    return;
  }

  if (
    penCursorStyle === 'hand-pen' &&
    (cursor.toolId === 'pen' || cursor.toolId === 'highlighter')
  ) {
    drawHandPenOnCanvas(ctx, cursor);
    return;
  }

  const color =
    cursor.toolId === 'eraser' ||
    cursor.toolId === 'highlighter'
      ? '#38bdf8'
      : '#ef4444';

  ctx.save();

  const glow = ctx.createRadialGradient(
    cursor.x,
    cursor.y,
    1,
    cursor.x,
    cursor.y,
    20,
  );

  glow.addColorStop(0, `${color}a0`);
  glow.addColorStop(0.4, `${color}50`);
  glow.addColorStop(1, `${color}00`);

  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cursor.x, cursor.y, 20, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;

  ctx.beginPath();
  ctx.arc(cursor.x, cursor.y, 5.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';

  ctx.beginPath();
  ctx.arc(cursor.x, cursor.y, 2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

interface DelegatedInkPresenter {
  updateInkTrailStartPoint: (
    event: PointerEvent,
    style: { color: string; diameter: number },
  ) => void;
}

const WORLD_COORD_LIMIT = 24000;

function nativeEventToBoardPoint(
  nativeEvt: PointerEvent,
  rect: DOMRect,
  metrics: CameraMetrics,
): BoardPointerEvent {
  const cssX = nativeEvt.clientX - rect.left;
  const cssY = nativeEvt.clientY - rect.top;
  const x = (cssX - metrics.offsetCssX) / metrics.cssScale;
  const y = (cssY - metrics.offsetCssY) / metrics.cssScale;

  const pressure =
    nativeEvt.pointerType === 'mouse'
      ? 0.5
      : Math.min(1, Math.max(0, nativeEvt.pressure));

  const timestamp =
    Number.isFinite(nativeEvt.timeStamp) && nativeEvt.timeStamp > 0
      ? nativeEvt.timeStamp
      : performance.now();

  return {
    x: Math.max(-WORLD_COORD_LIMIT, Math.min(WORLD_COORD_LIMIT, x)),
    y: Math.max(-WORLD_COORD_LIMIT, Math.min(WORLD_COORD_LIMIT, y)),
    pressure,
    t: timestamp,
    pointerType: nativeEvt.pointerType,
    button: nativeEvt.button,
    buttons: nativeEvt.buttons,
    shiftKey: nativeEvt.shiftKey,
  };
}

function toBoardPointerEvent(
  event: ReactPointerEvent<HTMLCanvasElement>,
  metrics: CameraMetrics,
  includeCoalesced = false,
): BoardPointerEvent {
  const rect = event.currentTarget.getBoundingClientRect();
  const base = nativeEventToBoardPoint(event.nativeEvent, rect, metrics);

  if (
    includeCoalesced &&
    typeof event.nativeEvent.getCoalescedEvents === 'function'
  ) {
    const rawCoalesced = event.nativeEvent.getCoalescedEvents();
    if (rawCoalesced && rawCoalesced.length > 0) {
      base.coalesced = rawCoalesced.map((subEvt) =>
        nativeEventToBoardPoint(subEvt, rect, metrics),
      );
    }
  }

  return base;
}

function isInsideCanvas(
  event: ReactPointerEvent<HTMLCanvasElement>,
): boolean {
  const rect = event.currentTarget.getBoundingClientRect();

  return (
    event.clientX >= rect.left &&
    event.clientX <= rect.right &&
    event.clientY >= rect.top &&
    event.clientY <= rect.bottom
  );
}

function createCursor(
  event: BoardPointerEvent,
  settings: ToolSettings,
  role: WindowRole,
  isDown: boolean,
  visible = true,
): LiveCursorState {
  let color = settings.penColor;
  let size = settings.penSize;

  if (settings.activeToolId === 'eraser') {
    color = '#38bdf8';
    size = settings.eraserRadius;
  } else if (settings.activeToolId === 'highlighter') {
    color = settings.highlighterColor;
    size = settings.highlighterSize;
  }

  return {
    visible,
    x: event.x,
    y: event.y,
    source: role,
    toolId: settings.activeToolId,
    color,
    size,
    isDown,
  };
}

export function BoardCanvas({
  page,
  toolSettings,
  tvState,
  instruments,
  viewport = DEFAULT_VIEWPORT,
  role,
  selectedImageId,
  selectedLatexId,
  selectedGeoId,
  selection,
  liveStrokes,
  remoteCursor,
  renderVersion,
  pluginContext,
  showFrameGuide = false,
  onCanvasInteractStart,
}: BoardCanvasProps): ReactElement {
  const locale = useLocale();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const instrumentControllerRef = useRef<InstrumentInteractionController>(
    new InstrumentInteractionController(),
  );

  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(
    new Map(),
  );
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const locusTrailRef = useRef<Map<string, { color: string; points: Array<{ x: number; y: number }> }>>(new Map());
  const locusEpochRef = useRef<{ pageId: string; clearEpoch: number }>({
    pageId: page.id,
    clearEpoch: toolSettings.locusClearEpoch,
  });
  const staticMetaRef = useRef<{
    width: number;
    height: number;
    pageId: string;
    background: PageBackground;
    panX: number;
    panY: number;
    zoom: number;
    pxScale: number;
    imagesRef: BoardPage['images'];
    geoRef: BoardPage['geometryObjects'];
    latexRef: BoardPage['latexNodes'];
    strokesRef: BoardPage['strokes'];
    strokesCount: number;
    lastStrokeRef: StrokeItem | null;
    imageVersion: number;
    latexVersion: number;
    geoHighlightKey: string;
    locale: Locale;
  } | null>(null);

  const activePointerIdRef = useRef<number | null>(null);
  const virtualToolbarPointerIdRef = useRef<number | null>(null);
  const panGestureRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    zoom: number;
  } | null>(null);
  const touchPointsRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{
    dist: number;
    midCssX: number;
    midCssY: number;
    viewport: ViewportState;
  } | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);
  const [isPanningUi, setIsPanningUi] = useState(false);

  const broadcastFrameRef = useRef<number | null>(null);
  const latestCursorRef = useRef<LiveCursorState | null>(null);
  const latestContextRef = useRef(pluginContext);
  const latestViewportRef = useRef(viewport);
  const inkPresenterRef = useRef<DelegatedInkPresenter | null>(null);
  const paintCompositeRef = useRef<() => void>(() => {});

  latestContextRef.current = pluginContext;
  latestViewportRef.current = viewport;

  const [imageVersion, setImageVersion] = useState(0);
  const [latexVersion, setLatexVersion] = useState(0);
  const [casioVersion, setCasioVersion] = useState(0);
  const [tutorVersion, setTutorVersion] = useState(0);

  const [localCursor, setLocalCursor] =
    useState<LiveCursorState | null>(null);

  const [stageSize, setStageSize] = useState<StageSize>({
    width: 0,
    height: 0,
    dpr: 1,
  });

  const interactive =
    role === 'teacher' ||
    (tvState.mode === 'interactive' && !tvState.frozen);

  const registeredPlugin = toolRegistry.get(
    toolSettings.activeToolId,
  );

  const activePlugin =
    interactive &&
    (
      role === 'teacher' ||
      registeredPlugin?.availableOnStudentTV
    )
      ? registeredPlugin
      : undefined;

  const backingWidth = Math.max(
    1,
    Math.round(stageSize.width * stageSize.dpr),
  );

  const backingHeight = Math.max(
    1,
    Math.round(stageSize.height * stageSize.dpr),
  );

  const cameraMetrics = computeCameraMetrics(stageSize, viewport, role);
  const cameraMetricsRef = useRef(cameraMetrics);
  cameraMetricsRef.current = cameraMetrics;

  // Broadcast Teacher window aspect ratio so Student TV fits 100% of Teacher's edges without clipping.
  useEffect(() => {
    if (role !== 'teacher') return;
    if (stageSize.width > 0 && stageSize.height > 0) {
      boardStore.setTeacherAspect(stageSize.width / stageSize.height);
    }
  }, [role, stageSize.width, stageSize.height]);

  // Measure the container: full-bleed 100% edge-to-edge canvas on Teacher & TV.
  useLayoutEffect(() => {
    const container = containerRef.current;

    if (!container) {
      return;
    }

    const updateSize = (): void => {
      const availableWidth = container.clientWidth;
      const availableHeight = container.clientHeight;
      const dpr = window.devicePixelRatio || 1;

      const width = Math.max(0, availableWidth);
      const height = Math.max(0, availableHeight);

      setStageSize((previous) => {
        if (
          previous.width === width &&
          previous.height === height &&
          previous.dpr === dpr
        ) {
          return previous;
        }

        return { width, height, dpr };
      });
    };

    const observer = new ResizeObserver(() => {
      updateSize();
    });

    let dprMediaQuery: MediaQueryList | null = null;

    function watchDevicePixelRatio(): void {
      dprMediaQuery?.removeEventListener(
        'change',
        handleDprChange,
      );

      const dpr = window.devicePixelRatio || 1;

      dprMediaQuery = window.matchMedia(
        `(resolution: ${dpr}dppx)`,
      );

      dprMediaQuery.addEventListener(
        'change',
        handleDprChange,
      );
    }

    function handleDprChange(): void {
      updateSize();
      watchDevicePixelRatio();
    }

    observer.observe(container);

    window.addEventListener('resize', updateSize);
    watchDevicePixelRatio();
    updateSize();

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateSize);

      dprMediaQuery?.removeEventListener(
        'change',
        handleDprChange,
      );
    };
  }, []);

  // Cancel active gestures when the page, tool, or display mode changes.
  useLayoutEffect(() => {
    const contextForScope = latestContextRef.current;

    setLocalCursor(null);

    return () => {
      const ctx =
        latestContextRef.current.role === role
          ? latestContextRef.current
          : contextForScope;

      const pointerId = activePointerIdRef.current;
      activePointerIdRef.current = null;

      activePlugin?.onCancel?.(ctx);

      const canvas = canvasRef.current;

      if (
        canvas &&
        pointerId !== null &&
        canvas.hasPointerCapture(pointerId)
      ) {
        canvas.releasePointerCapture(pointerId);
      }

      if (broadcastFrameRef.current !== null) {
        window.clearTimeout(broadcastFrameRef.current);
        broadcastFrameRef.current = null;
      }

      const cursor = latestCursorRef.current;

      if (cursor) {
        ctx.broadcastCursor({
          ...cursor,
          visible: false,
          isDown: false,
        });
      }

      latestCursorRef.current = null;
    };
  }, [
    page.id,
    role,
    toolSettings.activeToolId,
    interactive,
    activePlugin,
  ]);

  // Request Chromium/Windows OS-level DelegatedInkTrailPresenter for ultra-low-latency stylus trails.
  useEffect(() => {
    const canvas = canvasRef.current;
    const nav = navigator as Navigator & {
      ink?: {
        requestPresenter?: (opts: {
          presentationArea: Element | null;
        }) => Promise<DelegatedInkPresenter>;
      };
    };

    if (!canvas || !nav.ink?.requestPresenter) {
      return;
    }

    let cancelled = false;
    void nav.ink
      .requestPresenter({ presentationArea: canvas })
      .then((presenter) => {
        if (!cancelled) {
          inkPresenterRef.current = presenter;
        }
      })
      .catch(() => {
        inkPresenterRef.current = null;
      });

    return () => {
      cancelled = true;
      inkPresenterRef.current = null;
    };
  }, []);

  // Repaint Student TV overlay whenever synced Casio calculator updates
  useEffect(() => {
    if (role !== 'student') return;
    return calculatorStore.subscribe(() => {
      setCasioVersion((v) => v + 1);
    });
  }, [role]);

  // Drive 60fps animation loop ONLY while Tutor Visual Proof Cues or Handwriting Reveal are active!
  useEffect(() => {
    let rafId = 0;

    const scheduleIfAnimating = () => {
      const vis = tutorStore.getVisualState();
      const now = performance.now();
      const hasActiveReveal =
        Object.values(vis.revealStarts).some(
          (start) => now - start < vis.revealDurationMs + 140,
        ) ||
        Boolean(
          vis.pendingGeo &&
            now - vis.pendingGeo.startedAt < vis.pendingGeo.durationMs + 260,
        );
      if (vis.active && (vis.cues.length > 0 || hasActiveReveal)) {
        if (!rafId) {
          const tick = () => {
            rafId = 0;
            setTutorVersion((t) => (t + 1) % 1000000);
            const cur = tutorStore.getVisualState();
            const tNow = performance.now();
            const stillRevealing =
              Object.values(cur.revealStarts).some(
                (start) => tNow - start < cur.revealDurationMs + 140,
              ) ||
              Boolean(
                cur.pendingGeo &&
                  tNow - cur.pendingGeo.startedAt < cur.pendingGeo.durationMs + 260,
              );
            if (cur.active && (cur.cues.length > 0 || stillRevealing)) {
              rafId = window.requestAnimationFrame(tick);
            }
          };
          rafId = window.requestAnimationFrame(tick);
        }
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const unsub = tutorStore.subscribe(() => {
      setTutorVersion((t) => (t + 1) % 1000000);
      scheduleIfAnimating();
    });
    scheduleIfAnimating();

    return () => {
      unsub();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Repaint static layer whenever an inline KaTeX label (graph/variation table) finishes decoding.
  useEffect(() => {
    const onReady = (): void => {
      setLatexVersion((v) => v + 1);
    };
    window.addEventListener('gauss:latex-asset-ready', onReady);
    return () => {
      window.removeEventListener('gauss:latex-asset-ready', onReady);
    };
  }, []);

  // Direct imperative live-stroke repaint channel coalesced to display rAF (0 React re-renders during writing).
  useEffect(() => {
    let rafId: number | null = null;
    const unsub = boardStore.subscribeLiveStrokes(() => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        paintCompositeRef.current();
      });
    });
    return () => {
      unsub();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

  // Spacebar temporary Hand-Pan shortcut (Teacher window only)
  useEffect(() => {
    if (role !== 'teacher') return;

    const isEditable = (target: EventTarget | null): boolean =>
      target instanceof HTMLElement &&
      (target.isContentEditable ||
        target.closest('input, textarea, select') !== null);

    const onKeyDown = (ev: KeyboardEvent): void => {
      if (ev.code === 'Space' && !ev.repeat && !isEditable(ev.target)) {
        ev.preventDefault();
        setSpacePressed(true);
      }
    };

    const onKeyUp = (ev: KeyboardEvent): void => {
      if (ev.code === 'Space') {
        setSpacePressed(false);
      }
    };

    const onBlur = (): void => {
      setSpacePressed(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [role]);

  // Non-passive wheel listener for smooth cursor-anchored Ctrl+Wheel zoom & pan
  useEffect(() => {
    if (role !== 'teacher') return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const cur = latestViewportRef.current;
      const metrics = cameraMetricsRef.current;

      if (event.ctrlKey || event.metaKey) {
        // Cursor-anchored smooth zoom (also handles touchpad pinch-to-zoom)
        const zoomFactor = Math.exp(-event.deltaY * 0.0024);
        const nextZoom = Math.min(
          MAX_ZOOM,
          Math.max(MIN_ZOOM, cur.zoom * zoomFactor),
        );
        if (Math.abs(nextZoom - cur.zoom) < 1e-4) return;

        const cssX = event.clientX - rect.left;
        const cssY = event.clientY - rect.top;
        const worldX = (cssX - metrics.offsetCssX) / metrics.cssScale;
        const worldY = (cssY - metrics.offsetCssY) / metrics.cssScale;

        const nextPanX =
          (cssX - rect.width / 2) / metrics.baseScale -
          (worldX - BOARD_WIDTH / 2) * nextZoom;
        const nextPanY =
          (cssY - rect.height / 2) / metrics.baseScale -
          (worldY - BOARD_HEIGHT / 2) * nextZoom;

        boardStore.setViewport({
          panX: nextPanX,
          panY: nextPanY,
          zoom: nextZoom,
        });
      } else {
        // Wheel pan (Shift+Wheel scrolls horizontally when using a 1D wheel mouse)
        const dx =
          event.shiftKey && Math.abs(event.deltaX) < 1
            ? event.deltaY
            : event.deltaX;
        const dy =
          event.shiftKey && Math.abs(event.deltaX) < 1 ? 0 : event.deltaY;

        boardStore.setViewport({
          panX: cur.panX - dx / metrics.baseScale,
          panY: cur.panY - dy / metrics.baseScale,
          zoom: cur.zoom,
        });
      }
    };

    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      canvas.removeEventListener('wheel', handleWheel);
    };
  }, [role]);

  // Release image loading callbacks when the canvas is unmounted.
  useLayoutEffect(() => {
    const cache = imageCacheRef.current;

    return () => {
      for (const image of cache.values()) {
        image.onload = null;
        image.onerror = null;
      }

      cache.clear();
    };
  }, []);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');

    if (
      !canvas ||
      !ctx ||
      stageSize.width <= 0 ||
      stageSize.height <= 0
    ) {
      return;
    }

    const metrics = computeCameraMetrics(stageSize, viewport, role);
    const pxScale = metrics.pxScale;
    const isDarkBg = isDarkBackground(page.background);

    // Ensure offscreen static layer canvas matches backing size
    let staticCanvas = staticCanvasRef.current;
    if (!staticCanvas) {
      staticCanvas = document.createElement('canvas');
      staticCanvasRef.current = staticCanvas;
    }
    if (staticCanvas.width !== canvas.width || staticCanvas.height !== canvas.height) {
      staticCanvas.width = canvas.width;
      staticCanvas.height = canvas.height;
      staticMetaRef.current = null;
    }

    const highlightIds =
      role === 'teacher' && toolSettings.activeToolId === 'geometry'
        ? getGeometryHighlightIds()
        : undefined;

    const tutorVisForStatic = tutorStore.getVisualState();
    const nowForStatic = performance.now();
    const activeRevealIds = new Set<string>();
    if (tutorVisForStatic.active) {
      for (const [nid, startMs] of Object.entries(tutorVisForStatic.revealStarts)) {
        if (nowForStatic - startMs < tutorVisForStatic.revealDurationMs) {
          activeRevealIds.add(nid);
        }
      }
    }

    const showHiddenGhost =
      role === 'teacher' &&
      (Boolean(toolSettings.showHiddenGeometry) ||
        (toolSettings.activeToolId === 'geometry' &&
          toolSettings.geoMode === 'toggle-hidden'));

    const geoHighlightKey =
      (highlightIds && highlightIds.size > 0
        ? Array.from(highlightIds).join(',')
        : '') +
      (activeRevealIds.size > 0
        ? `|rev:${Array.from(activeRevealIds).join(',')}`
        : '') +
      `|ghost:${showHiddenGhost ? 1 : 0}`;

    const meta = staticMetaRef.current;
    const lastStrokeRef =
      page.strokes.length > 0
        ? page.strokes[page.strokes.length - 1]
        : null;

    const strokesUnchangedOrPureAppend =
      meta !== null &&
      (page.strokes === meta.strokesRef ||
        (page.strokes.length > meta.strokesCount &&
          (meta.strokesCount === 0 ||
            page.strokes[meta.strokesCount - 1] === meta.lastStrokeRef)));

    const canIncrementalAppend =
      meta !== null &&
      meta.width === canvas.width &&
      meta.height === canvas.height &&
      meta.pageId === page.id &&
      meta.background === page.background &&
      Math.abs(meta.panX - viewport.panX) < 1e-3 &&
      Math.abs(meta.panY - viewport.panY) < 1e-3 &&
      Math.abs(meta.zoom - viewport.zoom) < 1e-4 &&
      Math.abs(meta.pxScale - pxScale) < 1e-4 &&
      meta.imagesRef === page.images &&
      meta.geoRef === page.geometryObjects &&
      meta.latexRef === page.latexNodes &&
      meta.imageVersion === imageVersion &&
      meta.latexVersion === latexVersion &&
      meta.geoHighlightKey === geoHighlightKey &&
      meta.locale === locale &&
      strokesUnchangedOrPureAppend;

    const staticCtx = staticCanvas.getContext('2d');
    if (staticCtx) {
      staticCtx.setTransform(
        pxScale,
        0,
        0,
        pxScale,
        metrics.offsetPxX,
        metrics.offsetPxY,
      );
      staticCtx.globalAlpha = 1;
      staticCtx.globalCompositeOperation = 'source-over';

      if (canIncrementalAppend) {
        // O(1) Fast Path: only paint newly appended stroke(s)!
        if (page.strokes.length > meta.strokesCount) {
          for (let i = meta.strokesCount; i < page.strokes.length; i += 1) {
            drawStrokeLayer(staticCtx, page.strokes[i]);
          }
          meta.strokesRef = page.strokes;
          meta.strokesCount = page.strokes.length;
          meta.lastStrokeRef = lastStrokeRef;
        }
      } else {
        // Full static layer rebuild (only on page switch, undo, erase, resize, pan/zoom, image/geo change)
        staticCtx.save();
        staticCtx.setTransform(1, 0, 0, 1, 0, 0);
        staticCtx.clearRect(0, 0, staticCanvas.width, staticCanvas.height);
        staticCtx.restore();

        // Layer 1 — Infinite edge-to-edge page background.
        drawBoardBackground(
          staticCtx,
          page.background,
          pxScale,
          pxScale,
          metrics.visibleBounds,
        );

        // Layer 2 — Cached raster images.
        const cache = imageCacheRef.current;
        const activeSources = new Set(page.images.map((image) => image.src));

        for (const [source, cachedImage] of cache) {
          if (!activeSources.has(source)) {
            cachedImage.onload = null;
            cachedImage.onerror = null;
            cache.delete(source);
          }
        }

        staticCtx.save();
        staticCtx.imageSmoothingEnabled = true;
        staticCtx.imageSmoothingQuality = 'high';

        for (const item of page.images) {
          let image = cache.get(item.src);

          if (!image) {
            image = new Image();
            cache.set(item.src, image);
            image.onload = (): void => {
              setImageVersion((version) => version + 1);
            };
            image.src = item.src;
          }

          if (image.complete && image.naturalWidth > 0) {
            renderBoardImageItem(
              staticCtx,
              item,
              image,
              isDarkBg,
              metrics.visibleBounds,
            );
          }
        }

        staticCtx.restore();

        // Layer 2b — Dynamic Geometry Engine + Locus Trail Sampling.
        if (
          locusEpochRef.current.pageId !== page.id ||
          locusEpochRef.current.clearEpoch !== toolSettings.locusClearEpoch
        ) {
          locusTrailRef.current.clear();
          locusEpochRef.current = {
            pageId: page.id,
            clearEpoch: toolSettings.locusClearEpoch,
          };
        }

        if (page.geometryObjects.length > 0) {
          const geoScene = renderGeometryLayer(
            staticCtx,
            page.geometryObjects,
            isDarkBg,
            highlightIds,
            showHiddenGhost,
          );
          for (const pt of geoScene.points.values()) {
            if (!pt.traceEnabled) continue;
            let trail = locusTrailRef.current.get(pt.id);
            if (!trail) {
              trail = { color: pt.traceColor ?? '#e11d48', points: [] };
              locusTrailRef.current.set(pt.id, trail);
            }
            const last = trail.points[trail.points.length - 1];
            if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 3) {
              trail.points.push({ x: pt.x, y: pt.y });
              if (trail.points.length > 1500) {
                trail.points.shift();
              }
            }
          }
        }

        // Layer 2c — Offline KaTeX / Handwriting formula nodes (skip actively revealing handwriting nodes so they animate at 60fps!)
        if (page.latexNodes.length > 0) {
          renderLatexLayer(
            staticCtx,
            page.latexNodes,
            isDarkBg,
            () => {
              setLatexVersion((version) => version + 1);
            },
            activeRevealIds.size > 0 ? activeRevealIds : undefined,
          );
        }

        // Layer 3 — Committed strokes (Path2D cached).
        for (const stroke of page.strokes) {
          drawStrokeLayer(staticCtx, stroke);
        }

        staticMetaRef.current = {
          width: canvas.width,
          height: canvas.height,
          pageId: page.id,
          background: page.background,
          panX: viewport.panX,
          panY: viewport.panY,
          zoom: viewport.zoom,
          pxScale,
          imagesRef: page.images,
          geoRef: page.geometryObjects,
          latexRef: page.latexNodes,
          strokesRef: page.strokes,
          strokesCount: page.strokes.length,
          lastStrokeRef,
          imageVersion,
          latexVersion,
          geoHighlightKey,
          locale,
        };
      }
    }

    const paintComposite = (): void => {
      // Blit cached static board in ~0.1ms (GPU-accelerated)
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(staticCanvas, 0, 0);

      // Switch to logical world camera coords for dynamic overlays only
      ctx.setTransform(
        pxScale,
        0,
        0,
        pxScale,
        metrics.offsetPxX,
        metrics.offsetPxY,
      );

      // Layer 3b — Dynamic Locus Trails (synced 60fps across Teacher & TV with zero IPC overhead)
      if (
        locusEpochRef.current.pageId !== page.id ||
        locusEpochRef.current.clearEpoch !== toolSettings.locusClearEpoch
      ) {
        locusTrailRef.current.clear();
        locusEpochRef.current = {
          pageId: page.id,
          clearEpoch: toolSettings.locusClearEpoch,
        };
      }

      if (locusTrailRef.current.size > 0) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const trail of locusTrailRef.current.values()) {
          if (trail.points.length < 2) continue;
          ctx.strokeStyle = trail.color;
          ctx.lineWidth = 3.2;
          ctx.globalAlpha = 0.88;
          ctx.beginPath();
          ctx.moveTo(trail.points[0].x, trail.points[0].y);
          for (let i = 1; i < trail.points.length; i += 1) {
            const prev = trail.points[i - 1];
            const cur = trail.points[i];
            if (Math.hypot(cur.x - prev.x, cur.y - prev.y) > 120) {
              ctx.moveTo(cur.x, cur.y);
            } else {
              ctx.lineTo(cur.x, cur.y);
            }
          }
          ctx.stroke();
        }
        ctx.restore();
      }

      // Layer 3c — Active Lesson Tutor 60fps Geometric Visual-Proof Effects & Handwriting Reveal!
      // Layer 3d — 60fps Ephemeral Pedagogical Function Graph Overlays + Synced BBT Highlight!
      if (page.geometryObjects.length > 0) {
        renderPedagogicalGraphOverlays(ctx, page, isDarkBg, Date.now());
      }

      const tutorVis = tutorStore.getVisualState();
      if (tutorVis.active) {
        const nowMs = performance.now();
        if (tutorVis.cues.length > 0 && page.geometryObjects.length > 0) {
          renderTutorVisualCues(ctx, page.geometryObjects, tutorVis.cues, nowMs);
        }
        if (
          tutorVis.pendingGeo &&
          nowMs - tutorVis.pendingGeo.startedAt < tutorVis.pendingGeo.durationMs + 260
        ) {
          renderTutorPendingGeo(ctx, page.geometryObjects, tutorVis.pendingGeo, nowMs);
        }
        {
          for (const node of page.latexNodes) {
            const startMs = tutorVis.revealStarts[node.id];
            if (startMs === undefined) continue;
            const elapsed = nowMs - startMs;
            if (elapsed >= 0 && elapsed < tutorVis.revealDurationMs) {
              const p = Math.min(1, elapsed / Math.max(1, tutorVis.revealDurationMs));
              renderSingleLatexNodeClipped(ctx, node, isDarkBg, p, () => {
                setLatexVersion((version) => version + 1);
              });
            }
          }
        }
      }

      // Layer 4 — Both windows' active live strokes (read imperatively from fast store channel).
      const currentLiveStrokes = boardStore.getLiveStrokes();
      const teacherLive = currentLiveStrokes.teacher ?? liveStrokes.teacher;

      if (teacherLive?.pageId === page.id) {
        drawStrokeLayer(ctx, teacherLive.stroke);
      }

      const studentLive = currentLiveStrokes.student ?? liveStrokes.student;

      if (studentLive?.pageId === page.id) {
        drawStrokeLayer(ctx, studentLive.stroke);
      }

      // Layer 5 — Active tool overlay.
      if (interactive && activePlugin?.renderOverlay) {
        ctx.save();
        activePlugin.renderOverlay(ctx, pluginContext);
        ctx.restore();
      }

      // Layer 5b — Visual Math Instruments (Ruler, Set Square, Protractor, Compass).
      if (
        instruments.ruler.visible ||
        instruments.setSquare.visible ||
        instruments.protractor.visible ||
        instruments.compass.visible
      ) {
        renderMathInstruments(
          ctx,
          instruments,
          isDarkBg,
          instrumentControllerRef.current.getActiveHit(),
          instrumentControllerRef.current.getArcPreview(),
        );
      }

      // Layer 5c — Synced GAUSS fx-580/880 Calculator Mirror on Student TV (pinned in 1920×1080 TV screen space).
      if (role === 'student') {
        const casioMirror = calculatorStore.getMirror();
        if (casioMirror.visible && casioMirror.showOnTv) {
          const tvBaseScale = Math.min(stageSize.width / BOARD_WIDTH, stageSize.height / BOARD_HEIGHT) * stageSize.dpr;
          const tvOffX = (canvas.width - BOARD_WIDTH * tvBaseScale) / 2;
          const tvOffY = (canvas.height - BOARD_HEIGHT * tvBaseScale) / 2;
          ctx.save();
          ctx.setTransform(tvBaseScale, 0, 0, tvBaseScale, tvOffX, tvOffY);
          renderCalculatorMirrorOverlay(ctx, casioMirror);
          ctx.restore();
        }
      }

      // Layer 6 — Student TV cursors and clean-mode laser.
      if (role === 'student') {
        if (tvState.mode === 'interactive') {
          if (remoteCursor?.visible) {
            drawInteractiveCursor(ctx, remoteCursor);
          }

          if (interactive && localCursor?.visible) {
            drawInteractiveCursor(ctx, localCursor);
          }
        } else if (
          tvState.mode === 'clean' &&
          toolSettings.showTeacherLaserOnCleanTv &&
          remoteCursor?.visible &&
          remoteCursor.source === 'teacher'
        ) {
          drawLaserPointer(ctx, remoteCursor, toolSettings.penCursor);
        }
      }
    };

    paintCompositeRef.current = paintComposite;
    paintComposite();
  }, [
    page,
    toolSettings,
    tvState,
    instruments,
    viewport,
    role,
    selectedImageId,
    selectedLatexId,
    selectedGeoId,
    selection,
    liveStrokes,
    remoteCursor,
    localCursor,
    renderVersion,
    pluginContext,
    activePlugin,
    interactive,
    stageSize,
    imageVersion,
    latexVersion,
    casioVersion,
    tutorVersion,
    locale,
  ]);

  // 60fps Ephemeral Pedagogical Graph Playback Loop (ZERO Undo, ZERO static rebuild, stops when idle!)
  useEffect(() => {
    let rafId: number | null = null;

    const tick = (): void => {
      rafId = null;
      paintCompositeRef.current();
      if (graphPlaybackStore.hasAnyPlaying()) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const kick = (): void => {
      paintCompositeRef.current();
      if (graphPlaybackStore.hasAnyPlaying() && rafId === null) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const unsub = graphPlaybackStore.subscribe(kick);
    kick();

    return () => {
      unsub();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

  function queueCursor(cursor: LiveCursorState): void {
    latestCursorRef.current = cursor;
    // localCursor is only drawn on interactive Student TV; skipping React setState on Teacher gives 0 re-renders while writing.
    if (role === 'student') {
      setLocalCursor(cursor);
    }

    // Send immediately when >= 16ms elapsed, otherwise coalesce cleanly (works even when window is unfocused).
    if (broadcastFrameRef.current !== null) {
      return;
    }

    latestContextRef.current.broadcastCursor(cursor);
    broadcastFrameRef.current = window.setTimeout(() => {
      broadcastFrameRef.current = null;

      const latest = latestCursorRef.current;

      if (latest && latest !== cursor) {
        latestContextRef.current.broadcastCursor(latest);
      }
    }, 16);
  }

  function hideCursor(): void {
    const previous = latestCursorRef.current;

    if (!previous) {
      return;
    }

    queueCursor({
      ...previous,
      visible: false,
      isDown: false,
    });
  }

  function handlePointerDown(
    event: ReactPointerEvent<HTMLCanvasElement>,
  ): void {
    onCanvasInteractStart?.();

    // Zero-Stray-Ink Guard (Adversarial Debate Fix #1):
    // When Teacher tablet clicks inside Student TV's reported toolbar rect in interactive mode,
    // lock this pointerId exclusively for toolbar clicking and NEVER start ink/pan/select!
    if (
      role === 'teacher' &&
      tvState.isOpen &&
      tvState.mode === 'interactive' &&
      !tvState.frozen &&
      event.button === 0
    ) {
      const uiRects = boardStore.getStudentUiRects();
      const canvasRect = event.currentTarget.getBoundingClientRect();
      if (uiRects.length > 0 && canvasRect.width > 0 && canvasRect.height > 0) {
        const nx = (event.clientX - canvasRect.left) / canvasRect.width;
        const ny = (event.clientY - canvasRect.top) / canvasRect.height;
        const hitAnyUi = uiRects.some(
          (r) => nx >= r.left && nx <= r.right && ny >= r.top && ny <= r.bottom,
        );
        if (hitAnyUi) {
          event.preventDefault();
          virtualToolbarPointerIdRef.current = event.pointerId;
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            // ignore
          }
          const pointer = toBoardPointerEvent(event, cameraMetricsRef.current, true);
          // Bypass 16ms coalesce so fast taps on Student TV buttons NEVER get dropped!
          const cur = createCursor(pointer, toolSettings, role, true);
          latestCursorRef.current = cur;
          latestContextRef.current.broadcastCursor(cur);
          return;
        }
      }
    }

    // Interactive Tutor anchor placement: Teacher clicks anywhere on board to place Figure or Solution!
    if (role === 'teacher' && tutorStore.getSnapshot().pickMode !== 'none') {
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const pt = nativeEventToBoardPoint(
          event.nativeEvent,
          rect,
          cameraMetricsRef.current,
        );
        event.preventDefault();
        event.stopPropagation();
        tutorStore.applyPickedPoint(pt.x, pt.y);
      }
      return;
    }

    // Multi-touch pinch-zoom & 2-finger pan (Teacher window)
    if (role === 'teacher' && event.pointerType === 'touch') {
      touchPointsRef.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });

      if (touchPointsRef.current.size === 2) {
        // Cancel any in-progress single-finger drawing stroke before starting pinch/pan
        if (activePointerIdRef.current !== null) {
          activePlugin?.onCancel?.(pluginContext);
          activePointerIdRef.current = null;
        }
        panGestureRef.current = null;
        setIsPanningUi(true);

        const pts = Array.from(touchPointsRef.current.values());
        const rect = event.currentTarget.getBoundingClientRect();
        const dist = Math.max(
          1,
          Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
        );
        const midCssX = (pts[0].x + pts[1].x) / 2 - rect.left;
        const midCssY = (pts[0].y + pts[1].y) / 2 - rect.top;
        pinchStartRef.current = {
          dist,
          midCssX,
          midCssY,
          viewport: { ...latestViewportRef.current },
        };
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // ignore
        }
        event.preventDefault();
        return;
      }
    }

    // Pan gesture: Hand tool, Spacebar + left-drag, or Middle mouse drag
    // Enabled on BOTH Teacher AND interactive Student TV (bidirectional SYNC_VIEWPORT!)
    const isPanTrigger =
      (role === 'teacher' || interactive) &&
      (event.button === 1 ||
        (event.button === 0 &&
          (toolSettings.activeToolId === 'hand' || spacePressed)));

    if (isPanTrigger && panGestureRef.current === null) {
      event.preventDefault();
      panGestureRef.current = {
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startPanX: latestViewportRef.current.panX,
        startPanY: latestViewportRef.current.panY,
        zoom: latestViewportRef.current.zoom,
      };
      setIsPanningUi(true);
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Ignore capture errors
      }
      return;
    }

    const allowRightButton =
      role === 'teacher' &&
      event.button === 2 &&
      toolSettings.activeToolId === 'select';

    if (
      !interactive ||
      !activePlugin ||
      activePointerIdRef.current !== null ||
      (event.button !== 0 && !allowRightButton)
    ) {
      return;
    }

    event.preventDefault();

    activePointerIdRef.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore capture errors for synthetic/ended pointers.
    }

    const pointer = toBoardPointerEvent(event, cameraMetricsRef.current);
    if (role === 'teacher') {
      boardStore.setLastPointerWorld(pointer.x, pointer.y, true);
    }

    if (
      instrumentControllerRef.current.tryPointerDown(pointer, pluginContext)
    ) {
      queueCursor(
        createCursor(pointer, toolSettings, role, true),
      );
      return;
    }

    activePlugin.onPointerDown?.(pointer, pluginContext);

    queueCursor(
      createCursor(pointer, toolSettings, role, true),
    );
  }

  function handlePointerMove(
    event: ReactPointerEvent<HTMLCanvasElement>,
  ): void {
    // Locked virtual-toolbar pointer: ONLY move virtual cursor on TV, never draw ink!
    if (virtualToolbarPointerIdRef.current === event.pointerId) {
      event.preventDefault();
      const pointer = toBoardPointerEvent(event, cameraMetricsRef.current, true);
      queueCursor(createCursor(pointer, toolSettings, role, true));
      return;
    }

    // Active 2-finger pinch/pan update
    if (
      role === 'teacher' &&
      event.pointerType === 'touch' &&
      touchPointsRef.current.has(event.pointerId)
    ) {
      touchPointsRef.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });

      if (touchPointsRef.current.size === 2 && pinchStartRef.current) {
        event.preventDefault();
        const pts = Array.from(touchPointsRef.current.values());
        const rect = event.currentTarget.getBoundingClientRect();
        const dist = Math.max(
          1,
          Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
        );
        const midCssX = (pts[0].x + pts[1].x) / 2 - rect.left;
        const midCssY = (pts[0].y + pts[1].y) / 2 - rect.top;

        const start = pinchStartRef.current;
        const baseScale = cameraMetricsRef.current.baseScale;
        const nextZoom = Math.min(
          MAX_ZOOM,
          Math.max(MIN_ZOOM, start.viewport.zoom * (dist / start.dist)),
        );

        const startCssScale = baseScale * start.viewport.zoom;
        const startOffsetX =
          rect.width / 2 +
          start.viewport.panX * baseScale -
          (BOARD_WIDTH / 2) * startCssScale;
        const startOffsetY =
          rect.height / 2 +
          start.viewport.panY * baseScale -
          (BOARD_HEIGHT / 2) * startCssScale;

        const worldMidX = (start.midCssX - startOffsetX) / startCssScale;
        const worldMidY = (start.midCssY - startOffsetY) / startCssScale;

        const nextPanX =
          (midCssX - rect.width / 2) / baseScale -
          (worldMidX - BOARD_WIDTH / 2) * nextZoom;
        const nextPanY =
          (midCssY - rect.height / 2) / baseScale -
          (worldMidY - BOARD_HEIGHT / 2) * nextZoom;

        boardStore.setViewport({
          panX: nextPanX,
          panY: nextPanY,
          zoom: nextZoom,
        });
        return;
      }
    }

    // Active pan drag update
    const panGesture = panGestureRef.current;
    if (panGesture && panGesture.pointerId === event.pointerId) {
      event.preventDefault();
      const baseScale = cameraMetricsRef.current.baseScale;
      const dxCss = event.clientX - panGesture.startClientX;
      const dyCss = event.clientY - panGesture.startClientY;
      boardStore.setViewport({
        panX: panGesture.startPanX + dxCss / baseScale,
        panY: panGesture.startPanY + dyCss / baseScale,
        zoom: panGesture.zoom,
      });
      return;
    }

    if (!interactive) {
      return;
    }

    const activePointerId = activePointerIdRef.current;

    if (
      activePointerId !== null &&
      activePointerId !== event.pointerId
    ) {
      return;
    }

    const isDown = activePointerId === event.pointerId;
    const metrics = cameraMetricsRef.current;
    const pointer = toBoardPointerEvent(event, metrics, isDown);
    if (role === 'teacher') {
      boardStore.setLastPointerWorld(pointer.x, pointer.y, true);
    }

    if (isDown) {
      event.preventDefault();

      // Hint OS compositor to draw zero-latency delegated ink bridge directly under the stylus tip.
      if (
        inkPresenterRef.current &&
        (toolSettings.activeToolId === 'pen' ||
          toolSettings.activeToolId === 'ink') &&
        stageSize.width > 0
      ) {
        try {
          const cssDiameter = Math.max(
            1.5,
            toolSettings.penSize * metrics.cssScale,
          );
          inkPresenterRef.current.updateInkTrailStartPoint(event.nativeEvent, {
            color: toolSettings.penColor,
            diameter: cssDiameter,
          });
        } catch {
          // Ignore unsupported platform/event combinations.
        }
      }
    }

    if (
      isDown &&
      instrumentControllerRef.current.isDragging() &&
      instrumentControllerRef.current.onPointerMove(pointer, pluginContext)
    ) {
      queueCursor(
        createCursor(pointer, toolSettings, role, isDown),
      );
      return;
    }

    activePlugin?.onPointerMove?.(pointer, pluginContext);

    queueCursor(
      createCursor(pointer, toolSettings, role, isDown),
    );
  }

  function handlePointerUp(
    event: ReactPointerEvent<HTMLCanvasElement>,
  ): void {
    if (virtualToolbarPointerIdRef.current === event.pointerId) {
      virtualToolbarPointerIdRef.current = null;
      event.preventDefault();
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      const pointer = toBoardPointerEvent(event, cameraMetricsRef.current, false);
      const cur = createCursor(pointer, toolSettings, role, false);
      latestCursorRef.current = cur;
      latestContextRef.current.broadcastCursor(cur);
      return;
    }

    if (event.pointerType === 'touch') {
      touchPointsRef.current.delete(event.pointerId);
      if (touchPointsRef.current.size < 2 && pinchStartRef.current) {
        pinchStartRef.current = null;
        setIsPanningUi(false);
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
        return;
      }
    }

    if (
      panGestureRef.current &&
      panGestureRef.current.pointerId === event.pointerId
    ) {
      panGestureRef.current = null;
      setIsPanningUi(false);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      return;
    }

    if (
      !interactive ||
      activePointerIdRef.current !== event.pointerId
    ) {
      return;
    }

    event.preventDefault();

    const pointer = toBoardPointerEvent(event, cameraMetricsRef.current);
    if (role === 'teacher') {
      boardStore.setLastPointerWorld(pointer.x, pointer.y, true);
    }
    const canvas = event.currentTarget;

    activePointerIdRef.current = null;

    try {
      if (instrumentControllerRef.current.isDragging()) {
        instrumentControllerRef.current.onPointerUp(pointer, pluginContext);
      } else {
        activePlugin?.onPointerUp?.(pointer, pluginContext);
      }
    } finally {
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }

      const visible =
        event.pointerType !== 'touch' &&
        isInsideCanvas(event);

      if (!visible) {
        activePlugin?.onCancel?.(pluginContext);
      }

      queueCursor(
        createCursor(
          pointer,
          toolSettings,
          role,
          false,
          visible,
        ),
      );
    }
  }

  function cancelPointer(
    event: ReactPointerEvent<HTMLCanvasElement>,
  ): void {
    if (event.pointerType === 'touch') {
      touchPointsRef.current.delete(event.pointerId);
      if (touchPointsRef.current.size < 2) {
        pinchStartRef.current = null;
        setIsPanningUi(false);
      }
    }

    if (
      panGestureRef.current &&
      panGestureRef.current.pointerId === event.pointerId
    ) {
      panGestureRef.current = null;
      setIsPanningUi(false);
    }

    if (activePointerIdRef.current !== event.pointerId) {
      return;
    }

    activePointerIdRef.current = null;

    activePlugin?.onCancel?.(pluginContext);

    if (
      event.currentTarget.hasPointerCapture(event.pointerId)
    ) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    hideCursor();
  }

  function handlePointerLeave(): void {
    if (role === 'teacher') {
      const last = boardStore.getLastPointerWorld();
      boardStore.setLastPointerWorld(last.x, last.y, false);
    }
    if (
      !interactive ||
      activePointerIdRef.current !== null ||
      panGestureRef.current !== null
    ) {
      return;
    }

    activePlugin?.onCancel?.(pluginContext);
    hideCursor();
  }

  const penCursorCss = useMemo(
    () =>
      buildPenCursorCss(
        toolSettings.penCursor ?? 'arrow',
        toolSettings.activeToolId === 'highlighter'
          ? toolSettings.highlighterColor
          : toolSettings.penColor,
      ),
    [
      toolSettings.penCursor,
      toolSettings.activeToolId,
      toolSettings.penColor,
      toolSettings.highlighterColor,
    ],
  );

  const tutorPickActive =
    role === 'teacher' && tutorStore.getSnapshot().pickMode !== 'none';

  const cursorStyle = !interactive
    ? 'default'
    : role === 'student'
      ? 'none'
      : tutorPickActive
        ? 'crosshair'
        : isPanningUi
        ? 'grabbing'
        : spacePressed || toolSettings.activeToolId === 'hand'
          ? 'grab'
          : toolSettings.activeToolId === 'pen' ||
              toolSettings.activeToolId === 'highlighter'
            ? penCursorCss
            : activePlugin?.cursorStyle ?? 'default';

  function handleDoubleClick(
    event: React.MouseEvent<HTMLCanvasElement>,
  ): void {
    if (role !== 'teacher') return;
    if (toolSettings.activeToolId === 'hand') {
      boardStore.resetViewport();
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const metrics = cameraMetricsRef.current;
    const bx = (event.clientX - rect.left - metrics.offsetCssX) / metrics.cssScale;
    const by = (event.clientY - rect.top - metrics.offsetCssY) / metrics.cssScale;

    const hitLatex = hitTestLatexNode(page.latexNodes, bx, by);
    if (hitLatex) {
      window.dispatchEvent(
        new CustomEvent('gauss:edit-latex', {
          detail: { id: hitLatex.id },
        }),
      );
      return;
    }

    const scene = resolveGeometry(page.geometryObjects);
    const pt2d = hitTestGeometryPoint(scene, bx, by, 22);
    if (pt2d) {
      window.dispatchEvent(
        new CustomEvent('gauss:rename-point', {
          detail: { scope: '2d', id: pt2d.id, currentLabel: pt2d.label },
        }),
      );
      return;
    }

    for (let i = page.geometryObjects.length - 1; i >= 0; i -= 1) {
      const obj = page.geometryObjects[i];
      if (obj.kind !== 'solid-3d') continue;
      const hit3d = hitTestSolid3DPoint(obj.data, bx, by, 18);
      if (hit3d) {
        window.dispatchEvent(
          new CustomEvent('gauss:rename-point', {
            detail: {
              scope: '3d',
              solidId: obj.id,
              pointId: hit3d.id,
              isEdgePoint: hit3d.isEdgePoint,
              currentLabel: hit3d.label,
            },
          }),
        );
        return;
      }
    }
  }

  // Subtle non-recorded 16:9 safe-frame guide shown ONLY when Teacher window aspect != 16:9 and TV/Recording is active.
  const aspectDiff =
    stageSize.width > 0 && stageSize.height > 0
      ? Math.abs(stageSize.width / stageSize.height - 16 / 9)
      : 0;
  const displaySafeGuide =
    role === 'teacher' && showFrameGuide && aspectDiff > 0.025;
  const guideWidth = Math.min(stageSize.width, (stageSize.height * 16) / 9);
  const guideHeight = Math.min(stageSize.height, (stageSize.width * 9) / 16);

  return (
    <div
      ref={containerRef}
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '100%',
        height: '100%',
        minWidth: 0,
        minHeight: 0,
        overflow: 'hidden',
        backgroundColor: getBackgroundBaseColor(page.background),
      }}
    >
      <canvas
        id="board-main-canvas"
        ref={canvasRef}
        width={backingWidth}
        height={backingHeight}
        aria-label="Gauss Board"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={cancelPointer}
        onLostPointerCapture={cancelPointer}
        onPointerLeave={handlePointerLeave}
        onDoubleClick={handleDoubleClick}
        onContextMenu={(event) => event.preventDefault()}
        style={{
          display: 'block',
          flexShrink: 0,
          width: `${stageSize.width}px`,
          height: `${stageSize.height}px`,
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
          cursor: cursorStyle,
        }}
      />

      {displaySafeGuide && (
        <div
          className="tv-frame-guide"
          aria-hidden="true"
          style={{
            width: `${guideWidth}px`,
            height: `${guideHeight}px`,
            borderColor: isDarkBackground(page.background)
              ? 'rgba(226, 232, 240, 0.22)'
              : 'rgba(15, 23, 42, 0.16)',
          }}
        />
      )}
    </div>
  );
}

export default BoardCanvas;