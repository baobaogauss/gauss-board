import { hitTestStroke } from '../core/inkEngine';
import { tr } from '../core/i18n';
import type {
  BoardPluginContext,
  BoardPointerEvent,
  BoardToolPlugin,
  StrokeItem,
  WindowRole,
} from '../core/types';

interface EraserState {
  pageId: string;
  x: number;
  y: number;
  isDown: boolean;
}

const states = new Map<WindowRole, EraserState>();

function distPointToSegSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-8) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const cx = ax + dx * t;
  const cy = ay + dy * t;
  const ex = px - cx;
  const ey = py - cy;
  return ex * ex + ey * ey;
}

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const orient = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const o1 = orient(ax, ay, bx, by, cx, cy);
  const o2 = orient(ax, ay, bx, by, dx, dy);
  const o3 = orient(cx, cy, dx, dy, ax, ay);
  const o4 = orient(cx, cy, dx, dy, bx, by);
  if (
    ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) &&
    ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))
  ) {
    return true;
  }
  return false;
}

function distSegToSegSq(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): number {
  if (segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy)) return 0;
  return Math.min(
    distPointToSegSq(ax, ay, cx, cy, dx, dy),
    distPointToSegSq(bx, by, cx, cy, dx, dy),
    distPointToSegSq(cx, cy, ax, ay, bx, by),
    distPointToSegSq(dx, dy, ax, ay, bx, by),
  );
}

/**
 * Continuous sweep hit-test along segment (x1, y1) -> (x2, y2) with radius `radius`
 * so fast eraser swipes NEVER skip over strokes between pointer samples.
 */
function hitTestStrokeAlongSegment(
  stroke: StrokeItem,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  radius: number,
): boolean {
  const threshold = Math.max(1, radius) + Math.max(1, stroke.size) * 0.5;
  const thresholdSq = threshold * threshold;

  if (stroke.shape?.type === 'line') {
    return (
      distSegToSegSq(
        x1,
        y1,
        x2,
        y2,
        stroke.shape.x1,
        stroke.shape.y1,
        stroke.shape.x2,
        stroke.shape.y2,
      ) <= thresholdSq
    );
  }

  if (stroke.shape?.type === 'circle') {
    // Distance from circle center to sweep segment
    const dMin = Math.sqrt(
      distPointToSegSq(stroke.shape.cx, stroke.shape.cy, x1, y1, x2, y2),
    );
    const dMax = Math.max(
      Math.hypot(x1 - stroke.shape.cx, y1 - stroke.shape.cy),
      Math.hypot(x2 - stroke.shape.cx, y2 - stroke.shape.cy),
    );
    const r = stroke.shape.r;
    return dMin <= r + threshold && dMax >= Math.max(0, r - threshold);
  }

  const pts = stroke.points;
  if (pts.length === 0) return false;
  if (pts.length === 1) {
    return distPointToSegSq(pts[0]!.x, pts[0]!.y, x1, y1, x2, y2) <= thresholdSq;
  }

  // Fast AABB reject against the sweep capsule
  const sweepMinX = Math.min(x1, x2) - threshold;
  const sweepMaxX = Math.max(x1, x2) + threshold;
  const sweepMinY = Math.min(y1, y2) - threshold;
  const sweepMaxY = Math.max(y1, y2) + threshold;

  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    if (
      Math.max(a.x, b.x) < sweepMinX ||
      Math.min(a.x, b.x) > sweepMaxX ||
      Math.max(a.y, b.y) < sweepMinY ||
      Math.min(a.y, b.y) > sweepMaxY
    ) {
      continue;
    }
    if (distSegToSegSq(x1, y1, x2, y2, a.x, a.y, b.x, b.y) <= thresholdSq) {
      return true;
    }
  }
  return false;
}

function eraseAlong(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  ctx: BoardPluginContext,
): void {
  const radius = ctx.getToolSettings().eraserRadius;
  const isPoint = Math.hypot(toX - fromX, toY - fromY) < 0.5;

  const hitIds = ctx
    .getPage()
    .strokes.filter((stroke) =>
      isPoint
        ? hitTestStroke(stroke, toX, toY, radius)
        : hitTestStrokeAlongSegment(stroke, fromX, fromY, toX, toY, radius),
    )
    .map((stroke) => stroke.id);

  if (hitIds.length > 0) {
    ctx.removeStrokes(hitIds);
  }
}

export const eraserPlugin: BoardToolPlugin = {
  id: 'eraser',
  get label(): string {
    return tr('Tẩy nét', 'Eraser');
  },
  group: 'draw',
  shortcut: 'E',
  availableOnStudentTV: true,
  cursorStyle: 'none',

  onPointerDown(event, ctx): void {
    states.set(ctx.role, {
      pageId: ctx.getPage().id,
      x: event.x,
      y: event.y,
      isDown: true,
    });

    eraseAlong(event.x, event.y, event.x, event.y, ctx);
    ctx.requestRender();
  },

  onPointerMove(event, ctx): void {
    const pageId = ctx.getPage().id;
    const previous = states.get(ctx.role);

    const isDown =
      previous?.pageId === pageId && previous.isDown;
    const prevX = previous?.pageId === pageId ? previous.x : event.x;
    const prevY = previous?.pageId === pageId ? previous.y : event.y;

    states.set(ctx.role, {
      pageId,
      x: event.x,
      y: event.y,
      isDown,
    });

    if (isDown) {
      eraseAlong(prevX, prevY, event.x, event.y, ctx);
    }

    ctx.requestRender();
  },

  onPointerUp(event, ctx): void {
    const previous = states.get(ctx.role);
    const pageId = ctx.getPage().id;

    if (previous?.isDown && previous.pageId === pageId) {
      eraseAlong(previous.x, previous.y, event.x, event.y, ctx);
    }

    states.set(ctx.role, {
      pageId,
      x: event.x,
      y: event.y,
      isDown: false,
    });

    ctx.requestRender();
  },

  onCancel(ctx): void {
    if (states.delete(ctx.role)) {
      ctx.requestRender();
    }
  },

  renderOverlay(ctx2d, pluginCtx): void {
    const state = states.get(pluginCtx.role);

    if (!state || state.pageId !== pluginCtx.getPage().id) {
      return;
    }

    const radius = Math.max(
      1,
      pluginCtx.getToolSettings().eraserRadius,
    );

    ctx2d.save();

    ctx2d.beginPath();
    ctx2d.arc(state.x, state.y, radius, 0, Math.PI * 2);

    if (state.isDown) {
      ctx2d.fillStyle = 'rgba(148, 163, 184, 0.16)';
      ctx2d.fill();
    }

    // Dual outlines remain visible on both light and dark pages.
    ctx2d.lineWidth = 4;
    ctx2d.strokeStyle = 'rgba(15, 23, 42, 0.85)';
    ctx2d.stroke();

    ctx2d.lineWidth = 2;
    ctx2d.strokeStyle = '#ffffff';
    ctx2d.stroke();

    ctx2d.restore();
  },
};