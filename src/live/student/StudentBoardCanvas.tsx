import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';

import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  DEFAULT_VIEWPORT,
  getBackgroundBaseColor,
  isDarkBackground,
  type BoardPage,
  type MathInstrumentsState,
  type StrokeItem,
  type ViewportState,
} from '../../core/types';
import type { CasioMirrorState } from '../../core/casio/types';
import { drawBoardBackground, type WorldRect } from '../../core/pageRenderer';
import { renderGeometryLayer } from '../../core/geometryEngine';
import { renderLatexLayer } from '../../core/latexEngine';
import { polishCompletedStroke, renderStroke } from '../../core/inkEngine';
import { renderBoardImageItem } from '../../core/pdfGapEngine';
import { renderMathInstruments } from '../../plugins/mathInstruments';
import { renderCalculatorMirrorOverlay } from '../../core/casio/calculatorMirror';

export interface StudentBoardCanvasProps {
  page: BoardPage;
  viewport: ViewportState;
  instruments: MathInstrumentsState;
  casioMirror: CasioMirrorState;
  liveStrokes: Map<string, { pageId: string; stroke: StrokeItem }>;
  laser: { x: number; y: number; visible: boolean };
  canDraw: boolean;
  penColor: string;
  penSize: number;
  followTeacher: boolean;
  onLiveStroke: (pageId: string, stroke: StrokeItem | null) => void;
  onCommitStroke: (pageId: string, stroke: StrokeItem) => void;
}

export function StudentBoardCanvas({
  page,
  viewport,
  instruments,
  casioMirror,
  liveStrokes,
  laser,
  canDraw,
  penColor,
  penSize,
  followTeacher,
  onLiveStroke,
  onCommitStroke,
}: StudentBoardCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const [stage, setStage] = useState({ width: 0, height: 0, dpr: 1 });
  const [assetTick, setAssetTick] = useState(0);
  const [localZoom, setLocalZoom] = useState(1);
  const [localPan, setLocalPan] = useState({ x: 0, y: 0 });

  const activeStrokeRef = useRef<StrokeItem | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const lastLiveEmitRef = useRef(0);
  const panDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);

  useEffect(() => {
    if (followTeacher) {
      setLocalZoom(1);
      setLocalPan({ x: 0, y: 0 });
    }
  }, [followTeacher]);

  useEffect(() => {
    const onReady = () => setAssetTick((t) => t + 1);
    window.addEventListener('gauss:latex-asset-ready', onReady);
    return () => window.removeEventListener('gauss:latex-asset-ready', onReady);
  }, []);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      setStage({
        width: Math.max(1, el.clientWidth),
        height: Math.max(1, el.clientHeight),
        dpr: Math.min(3, window.devicePixelRatio || 1),
      });
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    measure();
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  const computeCamera = () => {
    const width = Math.max(1, stage.width);
    const height = Math.max(1, stage.height);
    const dpr = Math.max(1, stage.dpr);

    let baseScale = Math.min(width / BOARD_WIDTH, height / BOARD_HEIGHT);
    if (
      viewport.teacherAspect &&
      Number.isFinite(viewport.teacherAspect) &&
      viewport.teacherAspect > 0.2
    ) {
      const tW = Math.max(BOARD_WIDTH, BOARD_HEIGHT * viewport.teacherAspect);
      const tH = Math.max(BOARD_HEIGHT, BOARD_WIDTH / viewport.teacherAspect);
      baseScale = Math.min(width / tW, height / tH);
    }

    const effZoom = (viewport.zoom || 1) * (followTeacher ? 1 : localZoom);
    const cssScale = Math.max(0.0001, baseScale * effZoom);
    const pxScale = cssScale * dpr;

    const effPanX = (viewport.panX || 0) + (followTeacher ? 0 : localPan.x);
    const effPanY = (viewport.panY || 0) + (followTeacher ? 0 : localPan.y);

    const offsetCssX = width / 2 + effPanX * baseScale - (BOARD_WIDTH / 2) * cssScale;
    const offsetCssY = height / 2 + effPanY * baseScale - (BOARD_HEIGHT / 2) * cssScale;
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
    return { baseScale, cssScale, pxScale, offsetCssX, offsetCssY, offsetPxX, offsetPxY, backingW, backingH, visibleBounds };
  };

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || stage.width <= 0 || stage.height <= 0) return;

    const cam = computeCamera();
    if (canvas.width !== cam.backingW || canvas.height !== cam.backingH) {
      canvas.width = cam.backingW;
      canvas.height = cam.backingH;
    }

    const isDarkBg = isDarkBackground(page.background);

    ctx.setTransform(cam.pxScale, 0, 0, cam.pxScale, cam.offsetPxX, cam.offsetPxY);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // 1. Background
    drawBoardBackground(ctx, page.background, cam.pxScale, cam.pxScale, cam.visibleBounds);

    // 2. Images
    const cache = imageCacheRef.current;
    for (const item of page.images) {
      let img = cache.get(item.src);
      if (!img) {
        img = new Image();
        cache.set(item.src, img);
        img.onload = () => setAssetTick((t) => t + 1);
        img.src = item.src;
      }
      if (img.complete && img.naturalWidth > 0) {
        renderBoardImageItem(ctx, item, img, isDarkBg, cam.visibleBounds);
      }
    }

    // 3. Geometry 2D / 3D / Graphs / BBT
    if (page.geometryObjects.length > 0) {
      renderGeometryLayer(ctx, page.geometryObjects, isDarkBg);
    }

    // 4. Offline KaTeX LaTeX nodes
    if (page.latexNodes.length > 0) {
      renderLatexLayer(ctx, page.latexNodes, isDarkBg, () => setAssetTick((t) => t + 1));
    }

    // 5. Committed Strokes
    for (const stroke of page.strokes) {
      ctx.save();
      renderStroke(ctx, stroke);
      ctx.restore();
    }

    // 6. Live Strokes (Teacher + other granted students + local student preview)
    for (const entry of liveStrokes.values()) {
      if (entry.pageId === page.id) {
        ctx.save();
        renderStroke(ctx, entry.stroke);
        ctx.restore();
      }
    }
    if (activeStrokeRef.current) {
      ctx.save();
      renderStroke(ctx, activeStrokeRef.current);
      ctx.restore();
    }

    // 7. Visual Math Instruments
    if (
      instruments.ruler.visible ||
      instruments.setSquare.visible ||
      instruments.protractor.visible ||
      instruments.compass.visible
    ) {
      renderMathInstruments(ctx, instruments, isDarkBg);
    }

    // 8. Teacher Laser Dot
    if (laser.visible) {
      ctx.save();
      const glow = ctx.createRadialGradient(laser.x, laser.y, 1, laser.x, laser.y, 18);
      glow.addColorStop(0, 'rgba(239,68,68,0.75)');
      glow.addColorStop(1, 'rgba(239,68,68,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(laser.x, laser.y, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(laser.x, laser.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 9. Synced GAUSS fx-580 / fx-880 Calculator Mirror (pinned in 1920x1080 screen space)
    if (casioMirror.visible && casioMirror.showOnTv) {
      const sBase = Math.min(stage.width / BOARD_WIDTH, stage.height / BOARD_HEIGHT) * stage.dpr;
      const offX = (cam.backingW - BOARD_WIDTH * sBase) / 2;
      const offY = (cam.backingH - BOARD_HEIGHT * sBase) / 2;
      ctx.save();
      ctx.setTransform(sBase, 0, 0, sBase, offX, offY);
      renderCalculatorMirrorOverlay(ctx, casioMirror);
      ctx.restore();
    }
  }, [
    page,
    viewport,
    instruments,
    casioMirror,
    liveStrokes,
    laser,
    stage,
    assetTick,
    followTeacher,
    localZoom,
    localPan,
  ]);

  const clientToWorld = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    const cam = computeCamera();
    if (!rect) return { x: 960, y: 540 };
    return {
      x: (clientX - rect.left - cam.offsetCssX) / cam.cssScale,
      y: (clientY - rect.top - cam.offsetCssY) / cam.cssScale,
    };
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;

    // Free local pan when student is in "Tự phóng to" mode and not drawing
    if (!canDraw && !followTeacher) {
      e.currentTarget.setPointerCapture(e.pointerId);
      panDragRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: localPan.x,
        startPanY: localPan.y,
      };
      return;
    }

    if (!canDraw || activePointerIdRef.current !== null) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    activePointerIdRef.current = e.pointerId;
    const pt = clientToWorld(e.clientX, e.clientY);
    const stroke: StrokeItem = {
      id: `stu-st-${crypto.randomUUID()}`,
      kind: 'calligraphy',
      penStyle: 'ballpoint',
      color: penColor,
      size: penSize,
      opacity: 1,
      smoothing: 0.45,
      points: [
        {
          x: pt.x,
          y: pt.y,
          pressure: e.pointerType === 'mouse' ? 0.5 : Math.max(0.2, e.pressure || 0.5),
          t: performance.now(),
        },
      ],
    };
    activeStrokeRef.current = stroke;
    onLiveStroke(page.id, stroke);
    setAssetTick((t) => t + 1);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const pan = panDragRef.current;
    if (pan && pan.pointerId === e.pointerId) {
      const cam = computeCamera();
      setLocalPan({
        x: pan.startPanX + (e.clientX - pan.startClientX) / cam.baseScale,
        y: pan.startPanY + (e.clientY - pan.startClientY) / cam.baseScale,
      });
      return;
    }

    if (activePointerIdRef.current !== e.pointerId || !activeStrokeRef.current) return;
    e.preventDefault();
    const pt = clientToWorld(e.clientX, e.clientY);
    const stroke = activeStrokeRef.current;
    const prev = stroke.points[stroke.points.length - 1];
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 1.5) return;

    stroke.points.push({
      x: pt.x,
      y: pt.y,
      pressure: e.pointerType === 'mouse' ? 0.5 : Math.max(0.2, e.pressure || 0.5),
      t: performance.now(),
    });

    const now = performance.now();
    if (now - lastLiveEmitRef.current >= 24) {
      lastLiveEmitRef.current = now;
      onLiveStroke(page.id, { ...stroke, points: stroke.points.slice() });
    }
    setAssetTick((t) => t + 1);
  };

  const finishStroke = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (panDragRef.current?.pointerId === e.pointerId) {
      panDragRef.current = null;
      return;
    }
    if (activePointerIdRef.current !== e.pointerId || !activeStrokeRef.current) return;
    activePointerIdRef.current = null;
    const raw = activeStrokeRef.current;
    activeStrokeRef.current = null;
    onLiveStroke(page.id, null);

    const polished = polishCompletedStroke(raw.points, raw.smoothing, raw.size);
    onCommitStroke(page.id, { ...raw, points: polished });
    setAssetTick((t) => t + 1);
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (followTeacher) return;
    const factor = Math.exp(-e.deltaY * 0.002);
    setLocalZoom((z) => Math.max(0.5, Math.min(3.5, z * factor)));
  };

  return (
    <div
      ref={containerRef}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        background: getBackgroundBaseColor(page.background),
      }}
    >
      <canvas
        ref={canvasRef}
        id="student-live-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        onWheel={handleWheel}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
          touchAction: 'none',
          cursor: canDraw ? 'default' : followTeacher ? 'default' : 'grab',
        }}
      />
    </div>
  );
}

export { DEFAULT_VIEWPORT };
