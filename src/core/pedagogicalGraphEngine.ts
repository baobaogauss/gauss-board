import { compileGraphEvaluator } from './algebraEngine';
import { graphPlaybackStore } from './graphPlaybackStore';
import { getLocale, tr } from './i18n';
import { renderVariationTableSyncCursor } from './variationEngine';
import type {
  BoardPage,
  GeometryObjectItem,
  GraphPlaybackState,
  GraphRiemannMethod,
} from './types';

// =============================================================================
// Pedagogical Function Graph Engine (60fps Ephemeral Overlay)
// 1. Point-by-Point Formation -> Nested Density Convergence -> Continuous Curve
// 2. Live Point Tracer M(x, f(x)) + One-Sided Verified Tangent + BBT Sync
// 3. Visual Riemann Sums + Adaptive Simpson Reference + Pole Guard
// 4. Animated Graph Transformations: |f(x)|, f(|x|), f(x - a) + b
// =============================================================================

type AxesGraphItem = Extract<GeometryObjectItem, { kind: 'axes-graph' }>;
type VariationTableItem = Extract<GeometryObjectItem, { kind: 'variation-table' }>;

export interface DerivativeAnalysis {
  valid: boolean;
  y: number;
  slope: number;
  status:
    | 'increasing'
    | 'decreasing'
    | 'extremum-max'
    | 'extremum-min'
    | 'inflection-zero'
    | 'cusp'
    | 'undefined';
}

export interface RiemannAnalysis {
  valid: boolean;
  divergent: boolean;
  riemannSum: number;
  simpsonRef: number;
  errorAbs: number;
  panels: Array<{
    x0: number;
    x1: number;
    y0: number;
    y1: number;
    sampleX: number;
    sampleY: number;
  }>;
}

function fmtNum(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '—';
  const rounded = Number(v.toFixed(digits));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

/**
 * Rigorous one-sided derivative check at x0:
 * - Rejects poles / undefined points (e.g. 1/x at x=0)
 * - Rejects non-differentiable cusps/corners (e.g. |x| at x=0 where left=-1, right=+1)
 * - Distinguishes genuine extrema (sign change of f') from stationary inflections (x^3 at 0)
 */
export function analyzeDerivativeAt(
  fn: (x: number) => number,
  x0: number,
): DerivativeAnalysis {
  const y0 = fn(x0);
  if (!Number.isFinite(y0) || Math.abs(y0) > 1e6) {
    return { valid: false, y: NaN, slope: NaN, status: 'undefined' };
  }

  const h1 = 1e-4;
  const h2 = 2e-5;
  const yl1 = fn(x0 - h1);
  const yr1 = fn(x0 + h1);
  const yl2 = fn(x0 - h2);
  const yr2 = fn(x0 + h2);

  if (
    !Number.isFinite(yl1) ||
    !Number.isFinite(yr1) ||
    !Number.isFinite(yl2) ||
    !Number.isFinite(yr2)
  ) {
    return { valid: false, y: y0, slope: NaN, status: 'undefined' };
  }

  // Detect jump discontinuity around x0
  if (Math.abs(yr2 - yl2) > 0.25 && Math.abs(yr2 - yl2) > Math.abs(yr1 - yl1) * 0.75) {
    return { valid: false, y: y0, slope: NaN, status: 'undefined' };
  }

  const dLeft1 = (y0 - yl1) / h1;
  const dRight1 = (yr1 - y0) / h1;
  const dLeft2 = (y0 - yl2) / h2;
  const dRight2 = (yr2 - y0) / h2;

  if (
    !Number.isFinite(dLeft2) ||
    !Number.isFinite(dRight2) ||
    Math.abs(dLeft2) > 1e4 ||
    Math.abs(dRight2) > 1e4
  ) {
    return { valid: false, y: y0, slope: NaN, status: 'undefined' };
  }

  // One-sided agreement test (catches |x| at 0 where dLeft=-1, dRight=+1!)
  const diffLR = Math.abs(dRight2 - dLeft2);
  const scaleLR = Math.max(1, Math.abs(dLeft2), Math.abs(dRight2));
  if (diffLR > 0.08 * scaleLR) {
    return { valid: false, y: y0, slope: NaN, status: 'cusp' };
  }

  // Convergence check (catches vertical cusps like x^(2/3) where slope blows up as h shrinks)
  const slope1 = (dLeft1 + dRight1) * 0.5;
  const slope2 = (dLeft2 + dRight2) * 0.5;
  if (Math.abs(slope2 - slope1) > 0.35 * Math.max(1, Math.abs(slope2))) {
    return { valid: false, y: y0, slope: NaN, status: 'cusp' };
  }

  const slope = Math.abs(slope2) < 0.035 ? 0 : slope2;
  if (slope === 0) {
    // Check sign change of derivative on a slightly wider window to distinguish extremum vs inflection!
    const probe = 0.04;
    const fLeft = (fn(x0 - probe + 1e-4) - fn(x0 - probe - 1e-4)) / 2e-4;
    const fRight = (fn(x0 + probe + 1e-4) - fn(x0 + probe - 1e-4)) / 2e-4;
    if (fLeft > 0.01 && fRight < -0.01) {
      return { valid: true, y: y0, slope: 0, status: 'extremum-max' };
    }
    if (fLeft < -0.01 && fRight > 0.01) {
      return { valid: true, y: y0, slope: 0, status: 'extremum-min' };
    }
    return { valid: true, y: y0, slope: 0, status: 'inflection-zero' };
  }

  return {
    valid: true,
    y: y0,
    slope,
    status: slope > 0 ? 'increasing' : 'decreasing',
  };
}

/**
 * Adaptive Simpson quadrature with pole / divergence detection on [a, b].
 * Prevents false symmetric cancellation on divergent integrals like ∫_{-1}^{1} 1/x dx!
 */
export function computeRiemannAndIntegral(
  fn: (x: number) => number,
  aRaw: number,
  bRaw: number,
  nRaw: number,
  method: GraphRiemannMethod,
): RiemannAnalysis {
  const a = Math.min(aRaw, bRaw);
  const b = Math.max(aRaw, bRaw);
  const n = Math.max(2, Math.min(120, Math.round(nRaw)));
  if (!Number.isFinite(a) || !Number.isFinite(b) || b - a < 1e-6) {
    return { valid: false, divergent: false, riemannSum: 0, simpsonRef: 0, errorAbs: 0, panels: [] };
  }

  // Dense probe scan for vertical poles / singularities inside [a, b]
  const probeSteps = 240;
  let maxAbsVal = 0;
  let prevY = fn(a);
  for (let i = 0; i <= probeSteps; i += 1) {
    const px = a + ((b - a) * i) / probeSteps;
    const py = fn(px);
    if (!Number.isFinite(py) || Math.abs(py) > 500) {
      return { valid: false, divergent: true, riemannSum: NaN, simpsonRef: NaN, errorAbs: NaN, panels: [] };
    }
    if (i > 0 && Number.isFinite(prevY)) {
      const jump = Math.abs(py - prevY);
      // Detect vertical pole sign-flip blowup (e.g. 1/x between -0.004 and +0.004)
      if (jump > 80 && Math.sign(py) !== Math.sign(prevY) && (Math.abs(py) > 25 || Math.abs(prevY) > 25)) {
        return { valid: false, divergent: true, riemannSum: NaN, simpsonRef: NaN, errorAbs: NaN, panels: [] };
      }
    }
    maxAbsVal = Math.max(maxAbsVal, Math.abs(py));
    prevY = py;
  }

  // Also explicitly test x = 0 if 0 lies inside [a, b] (classic 1/x, ln|x| singularity!)
  if (a <= 0 && b >= 0) {
    const yZero = fn(0);
    const yNearPos = fn(1e-6);
    const yNearNeg = fn(-1e-6);
    if (!Number.isFinite(yZero) || Math.abs(yZero) > 500 || Math.abs(yNearPos) > 500 || Math.abs(yNearNeg) > 500) {
      return { valid: false, divergent: true, riemannSum: NaN, simpsonRef: NaN, errorAbs: NaN, panels: [] };
    }
  }

  const dx = (b - a) / n;
  const panels: RiemannAnalysis['panels'] = [];
  let riemannSum = 0;

  for (let i = 0; i < n; i += 1) {
    const x0 = a + i * dx;
    const x1 = x0 + dx;
    const y0 = fn(x0);
    const y1 = fn(x1);
    const sampleX =
      method === 'left' ? x0 : method === 'right' ? x1 : (x0 + x1) * 0.5;
    const sampleY = fn(sampleX);

    if (!Number.isFinite(y0) || !Number.isFinite(y1) || !Number.isFinite(sampleY)) {
      return { valid: false, divergent: true, riemannSum: NaN, simpsonRef: NaN, errorAbs: NaN, panels: [] };
    }

    const panelArea =
      method === 'trapezoid' ? 0.5 * (y0 + y1) * dx : sampleY * dx;
    riemannSum += panelArea;
    panels.push({ x0, x1, y0, y1, sampleX, sampleY });
  }

  // Composite Simpson reference (200 even subintervals)
  const simpsonN = 200;
  const h = (b - a) / simpsonN;
  let sSum = fn(a) + fn(b);
  for (let i = 1; i < simpsonN; i += 1) {
    const v = fn(a + i * h);
    if (!Number.isFinite(v)) {
      return { valid: false, divergent: true, riemannSum: NaN, simpsonRef: NaN, errorAbs: NaN, panels: [] };
    }
    sSum += (i % 2 === 0 ? 2 : 4) * v;
  }
  const simpsonRef = (sSum * h) / 3;

  return {
    valid: Number.isFinite(simpsonRef) && maxAbsVal < 500,
    divergent: false,
    riemannSum,
    simpsonRef,
    errorAbs: Math.abs(riemannSum - simpsonRef),
    panels,
  };
}

/** Generate nested sample x-coordinates so earlier dots stay put as density rises! */
function buildNestedPoints(xMin: number, xMax: number, count: number): number[] {
  const span = xMax - xMin;
  // Clean integer/half-integer base seeds first (for textbook tables like -2, -1, 0, 1, 2)
  const baseStart = Math.ceil(xMin + span * 0.14);
  const baseEnd = Math.floor(xMax - span * 0.14);
  const xs: number[] = [];
  const used = new Set<string>();
  const addX = (val: number) => {
    const k = val.toFixed(4);
    if (!used.has(k) && val > xMin + 0.05 && val < xMax - 0.05) {
      used.add(k);
      xs.push(val);
    }
  };

  // Level 0: nice integer coordinates (e.g. -2, -1, 0, 1, 2)
  const stepInt = Math.max(1, Math.round((baseEnd - baseStart) / 6));
  for (let v = baseStart; v <= baseEnd; v += stepInt) {
    addX(v);
  }
  if (xs.length < 5) {
    for (let i = 0; i < 5; i += 1) {
      addX(xMin + span * (0.12 + (0.76 * i) / 4));
    }
  }

  // Dyadic nested refinement levels across [xMin, xMax]
  let divisions = 8;
  while (xs.length < count && divisions <= 512) {
    for (let i = 1; i < divisions; i += 2) {
      addX(xMin + (span * i) / divisions);
      if (xs.length >= count) break;
    }
    divisions *= 2;
  }

  return xs.slice(0, count);
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  isDarkBg: boolean,
  align: CanvasTextAlign = 'left',
): void {
  ctx.save();
  ctx.font = '700 13px "Segoe UI", system-ui, sans-serif';
  const padX = 10;
  const h = 26;
  const w = ctx.measureText(text).width + padX * 2;
  const bx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  const by = y - h / 2;
  ctx.fillStyle = isDarkBg ? 'rgba(11, 17, 32, 0.86)' : 'rgba(255, 255, 255, 0.92)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(bx, by, w, h, 7);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + padX, y);
  ctx.restore();
}

function drawSmoothBranchCurve(
  ctx: CanvasRenderingContext2D,
  sampleFn: (x: number) => { sx: number; sy: number } | null,
  xStart: number,
  xEnd: number,
  steps: number,
  color: string,
  lineWidth: number,
  alpha = 1,
  rectBottom: number,
  rectTop: number,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);

  const maxJumpPx = Math.max(180, (rectBottom - rectTop) * 0.65);
  let penDown = false;
  let prevSy = 0;

  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const x = xStart + ((xEnd - xStart) * i) / steps;
    const pt = sampleFn(x);
    if (!pt || !Number.isFinite(pt.sx) || !Number.isFinite(pt.sy)) {
      penDown = false;
      continue;
    }
    if (penDown && Math.abs(pt.sy - prevSy) > maxJumpPx) {
      penDown = false;
    }
    if (!penDown) {
      ctx.moveTo(pt.sx, pt.sy);
      penDown = true;
    } else {
      ctx.lineTo(pt.sx, pt.sy);
    }
    prevSy = pt.sy;
  }
  ctx.stroke();
  ctx.restore();
}

function findLinkedBbt(
  page: BoardPage,
  graph: AxesGraphItem,
  targetExpr: string,
): VariationTableItem | null {
  const bbts = page.geometryObjects.filter(
    (g): g is VariationTableItem => g.kind === 'variation-table' && !g.hidden,
  );
  if (bbts.length === 0) return null;

  if (graph.lesson?.variationTableId) {
    const exact = bbts.find((b) => b.id === graph.lesson?.variationTableId);
    if (exact) return exact;
  }

  // Auto-link only if a unique same-page BBT matches the normalized expression
  const norm = (s: string) => s.replace(/\s+/g, '').replace(/^y=/i, '').toLowerCase();
  const targetNorm = norm(targetExpr);
  const matches = bbts.filter((b) => norm(b.expr) === targetNorm);
  return matches.length === 1 ? matches[0]! : null;
}

/**
 * Main 60fps entry point invoked inside BoardCanvas's `paintComposite()`.
 * Draws pedagogical overlays for all active graphs on `page` plus synced BBT cursors!
 */
export function renderPedagogicalGraphOverlays(
  ctx: CanvasRenderingContext2D,
  page: BoardPage,
  isDarkBg: boolean,
  nowMs = Date.now(),
): void {
  const locale = getLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);

  for (const geo of page.geometryObjects) {
    if (geo.kind !== 'axes-graph' || geo.hidden || !geo.lesson) continue;

    const lesson = geo.lesson;
    const spec =
      geo.functions.find((f) => f.id === lesson.functionId) ?? geo.functions[0];
    if (!spec) continue;

    const fn = compileGraphEvaluator(spec.expr, geo.paramM ?? 0);
    if (!fn) continue;

    const unitX = geo.unitPx;
    const unitY = geo.unitPxY ?? geo.unitPx;
    const rectLeft = geo.originX + geo.xMin * unitX;
    const rectRight = geo.originX + geo.xMax * unitX;
    const rectTop = geo.originY - geo.yMax * unitY;
    const rectBottom = geo.originY - geo.yMin * unitY;
    const rectW = rectRight - rectLeft;
    const rectH = rectBottom - rectTop;
    if (rectW < 20 || rectH < 20) continue;

    const toScreenX = (x: number) => geo.originX + x * unitX;
    const toScreenY = (y: number) => geo.originY - y * unitY;
    const curveColor = spec.color || (isDarkBg ? '#38bdf8' : '#2563eb');
    const pb: GraphPlaybackState | null = graphPlaybackStore.get(geo.id);
    const val = pb ? graphPlaybackStore.evaluateValue(pb, nowMs) : null;

    // -------------------------------------------------------------------------
    // MODE 1: POINT-BY-POINT FORMATION -> NESTED DENSITY -> CONTINUOUS CURVE
    // -------------------------------------------------------------------------
    if (lesson.mode.kind === 'points') {
      const phase = pb?.phase === 'points-density' ? 'points-density' : 'points-step';
      const stepSeeds = buildNestedPoints(geo.xMin, geo.xMax, Math.max(5, lesson.mode.startCount));

      ctx.save();
      ctx.beginPath();
      ctx.rect(rectLeft, rectTop, rectW, rectH);
      ctx.clip();

      if (phase === 'points-step') {
        const revealedRaw = val ?? 1;
        const revealedCount = Math.max(0, Math.min(stepSeeds.length, Math.ceil(revealedRaw)));
        const fracNewest = revealedRaw - Math.floor(revealedRaw);
        const rayProg = fracNewest === 0 ? 1 : Math.min(1, fracNewest * 1.6);

        const tableRows: Array<{ x: number; y: number }> = [];

        for (let i = 0; i < revealedCount; i += 1) {
          const px = stepSeeds[i]!;
          const py = fn(px);
          if (!Number.isFinite(py) || py < geo.yMin - 0.5 || py > geo.yMax + 0.5) continue;
          const sx = toScreenX(px);
          const sy = toScreenY(py);
          const isNewest = i === revealedCount - 1;
          tableRows.push({ x: px, y: py });

          // Draw dashed projection rays from Ox and Oy!
          ctx.save();
          ctx.strokeStyle = isNewest
            ? (isDarkBg ? '#fbbf24' : '#d97706')
            : (isDarkBg ? 'rgba(251, 191, 36, 0.36)' : 'rgba(217, 119, 6, 0.32)');
          ctx.lineWidth = isNewest ? 2 : 1.2;
          ctx.setLineDash([5, 4]);
          const r = isNewest ? rayProg : 1;
          // Ray from (px, 0) -> (px, py)
          ctx.beginPath();
          ctx.moveTo(sx, geo.originY);
          ctx.lineTo(sx, geo.originY + (sy - geo.originY) * r);
          ctx.stroke();
          // Ray from (0, py) -> (px, py)
          ctx.beginPath();
          ctx.moveTo(geo.originX, sy);
          ctx.lineTo(geo.originX + (sx - geo.originX) * r, sy);
          ctx.stroke();
          ctx.restore();

          // Plot glowing point M_i(x_i, y_i)
          if (!isNewest || rayProg >= 0.72) {
            ctx.save();
            ctx.fillStyle = isNewest ? '#f59e0b' : curveColor;
            ctx.beginPath();
            ctx.arc(sx, sy, isNewest ? 6.5 : 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = isDarkBg ? '#ffffff' : '#0f172a';
            ctx.lineWidth = 1.6;
            ctx.stroke();

            // Coordinate label for newest (or sparse points)
            if (isNewest || revealedCount <= 7) {
              const coordTxt = `(${fmtNum(px, 1)}; ${fmtNum(py, 1)})`;
              ctx.font = `${isNewest ? '700' : '600'} 12px "Segoe UI", sans-serif`;
              ctx.fillStyle = isNewest
                ? (isDarkBg ? '#fde047' : '#b45309')
                : (isDarkBg ? '#e2e8f0' : '#1e293b');
              ctx.textAlign = 'left';
              ctx.textBaseline = 'bottom';
              ctx.fillText(coordTxt, sx + 8, sy - 6);
            }
            ctx.restore();
          }
        }

        // Compact live (x | y) table on canvas (last 5 rows) so Student TV & Video see it!
        const recent = tableRows.slice(-5);
        if (recent.length > 0) {
          const tx = rectLeft + 12;
          const ty = rectTop + 46;
          const colW = 72;
          const rowH = 22;
          const th = (recent.length + 1) * rowH;
          ctx.save();
          ctx.fillStyle = isDarkBg ? 'rgba(11, 17, 32, 0.78)' : 'rgba(255, 255, 255, 0.88)';
          ctx.strokeStyle = isDarkBg ? 'rgba(148, 163, 184, 0.45)' : 'rgba(51, 65, 85, 0.4)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.roundRect(tx, ty, colW * 2, th, 6);
          ctx.fill();
          ctx.stroke();

          ctx.font = '700 12px "Segoe UI", sans-serif';
          ctx.fillStyle = isDarkBg ? '#93c5fd' : '#1d4ed8';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('x', tx + colW * 0.5, ty + rowH * 0.5);
          ctx.fillText('y = f(x)', tx + colW * 1.5, ty + rowH * 0.5);

          ctx.beginPath();
          ctx.moveTo(tx + colW, ty);
          ctx.lineTo(tx + colW, ty + th);
          ctx.moveTo(tx, ty + rowH);
          ctx.lineTo(tx + colW * 2, ty + rowH);
          ctx.stroke();

          ctx.font = '600 12px Consolas, monospace';
          for (let r = 0; r < recent.length; r += 1) {
            const row = recent[r]!;
            const ry = ty + (r + 1.5) * rowH;
            ctx.fillStyle = r === recent.length - 1
              ? (isDarkBg ? '#fde047' : '#b45309')
              : (isDarkBg ? '#f1f5f9' : '#0f172a');
            ctx.fillText(fmtNum(row.x, 1), tx + colW * 0.5, ry);
            ctx.fillText(fmtNum(row.y, 2), tx + colW * 1.5, ry);
          }
          ctx.restore();
        }
      } else {
        // Phase 2: Nested density convergence (u in [0..1]: 5 -> 15 -> 40 -> 150 -> continuous curve!)
        const u = Math.max(0, Math.min(1, val ?? 0));
        const maxDots = Math.max(40, lesson.mode.endCount || 150);
        const dotCount = Math.max(
          5,
          Math.round(5 * Math.pow(maxDots / 5, Math.min(1, u / 0.85))),
        );
        const dots = buildNestedPoints(geo.xMin, geo.xMax, dotCount);
        const curveAlpha = u > 0.72 ? Math.min(1, (u - 0.72) / 0.25) : 0;
        const dotAlpha = u > 0.86 ? Math.max(0, 1 - (u - 0.86) / 0.14) : 1;
        const dotRadius = Math.max(2.0, 5.2 - u * 3.0);

        if (dotAlpha > 0.02) {
          ctx.save();
          ctx.globalAlpha = dotAlpha;
          ctx.fillStyle = curveColor;
          for (const px of dots) {
            const py = fn(px);
            if (!Number.isFinite(py) || py < geo.yMin - 0.5 || py > geo.yMax + 0.5) continue;
            ctx.beginPath();
            ctx.arc(toScreenX(px), toScreenY(py), dotRadius, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        if (curveAlpha > 0.01) {
          drawSmoothBranchCurve(
            ctx,
            (x) => {
              const y = fn(x);
              return Number.isFinite(y) ? { sx: toScreenX(x), sy: toScreenY(y) } : null;
            },
            geo.xMin,
            geo.xMax,
            Math.max(240, Math.round(rectW * 0.7)),
            curveColor,
            2.8,
            curveAlpha,
            rectBottom,
            rectTop,
          );
        }

        const statusLabel =
          u >= 0.98
            ? t('N → ∞ · Đồ thị đường cong liền nét', 'N → ∞ · Continuous Function Curve')
            : t(`Mật độ điểm: N = ${dotCount} điểm (x; f(x))`, `Point Density: N = ${dotCount} points (x, f(x))`);
        drawBadge(ctx, statusLabel, rectLeft + 14, rectBottom - 22, curveColor, isDarkBg);
      }

      ctx.restore();
    }

    // -------------------------------------------------------------------------
    // MODE 2: LIVE POINT TRACER + ONE-SIDED VERIFIED TANGENT + BBT SYNC
    // -------------------------------------------------------------------------
    if (lesson.mode.kind === 'tracer') {
      const x0 = val ?? (lesson.mode.startX + lesson.mode.endX) * 0.5;
      const deriv = analyzeDerivativeAt(fn, x0);

      ctx.save();
      ctx.beginPath();
      ctx.rect(rectLeft, rectTop, rectW, rectH);
      ctx.clip();

      if (Number.isFinite(deriv.y) && deriv.y >= geo.yMin - 0.5 && deriv.y <= geo.yMax + 0.5) {
        const sx = toScreenX(x0);
        const sy = toScreenY(deriv.y);

        // Perpendicular dashed projections to Ox and Oy
        ctx.save();
        ctx.strokeStyle = isDarkBg ? 'rgba(251, 191, 36, 0.72)' : 'rgba(217, 119, 6, 0.75)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(sx, geo.originY);
        ctx.lineTo(sx, sy);
        ctx.lineTo(geo.originX, sy);
        ctx.stroke();
        ctx.restore();

        // Color-coded verified tangent line!
        if (lesson.mode.showTangent) {
          if (deriv.valid) {
            const tanColor =
              deriv.status === 'increasing'
                ? '#10b981'
                : deriv.status === 'decreasing'
                  ? '#f43f5e'
                  : '#f59e0b';

            // Exact screen tangent vector supporting independent unitPxY!
            const vx = unitX;
            const vy = -deriv.slope * unitY;
            const len = Math.hypot(vx, vy) || 1;
            const ux = vx / len;
            const uy = vy / len;
            const halfLenPx = Math.min(180, Math.max(95, rectW * 0.22));

            ctx.save();
            ctx.strokeStyle = tanColor;
            ctx.lineWidth = 2.8;
            ctx.beginPath();
            ctx.moveTo(sx - ux * halfLenPx, sy - uy * halfLenPx);
            ctx.lineTo(sx + ux * halfLenPx, sy + uy * halfLenPx);
            ctx.stroke();
            ctx.restore();

            const slopeTag =
              deriv.status === 'extremum-max'
                ? t(`f'(${fmtNum(x0)}) = 0 · Cực đại`, `f'(${fmtNum(x0)}) = 0 · Local Max`)
                : deriv.status === 'extremum-min'
                  ? t(`f'(${fmtNum(x0)}) = 0 · Cực tiểu`, `f'(${fmtNum(x0)}) = 0 · Local Min`)
                  : deriv.status === 'inflection-zero'
                    ? t(`f'(${fmtNum(x0)}) = 0 · Điểm uốn ngang`, `f'(${fmtNum(x0)}) = 0 · Stationary Inflection`)
                    : deriv.status === 'increasing'
                      ? t(`f'(${fmtNum(x0)}) = +${fmtNum(deriv.slope)} > 0 (Đồng biến)`, `f'(${fmtNum(x0)}) = +${fmtNum(deriv.slope)} > 0 (Increasing)`)
                      : t(`f'(${fmtNum(x0)}) = ${fmtNum(deriv.slope)} < 0 (Nghịch biến)`, `f'(${fmtNum(x0)}) = ${fmtNum(deriv.slope)} < 0 (Decreasing)`);
            drawBadge(ctx, slopeTag, rectLeft + 14, rectBottom - 22, tanColor, isDarkBg);
          } else {
            const warnTxt =
              deriv.status === 'cusp'
                ? t(`x = ${fmtNum(x0)} · Điểm gãy khúc (không có tiếp tuyến)`, `x = ${fmtNum(x0)} · Corner/Cusp (non-differentiable)`)
                : t(`x = ${fmtNum(x0)} · Không xác định`, `x = ${fmtNum(x0)} · Undefined`);
            drawBadge(ctx, warnTxt, rectLeft + 14, rectBottom - 22, '#f59e0b', isDarkBg);
          }
        }

        // Moving point M(x0, f(x0))
        ctx.save();
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(sx, sy, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = isDarkBg ? '#ffffff' : '#0f172a';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();

        drawBadge(
          ctx,
          `M(${fmtNum(x0)}; ${fmtNum(deriv.y)})`,
          Math.min(rectRight - 140, Math.max(rectLeft + 10, sx + 12)),
          Math.max(rectTop + 20, sy - 22),
          '#fbbf24',
          isDarkBg,
        );
      } else {
        drawBadge(
          ctx,
          t(`x = ${fmtNum(x0)} · Ngoài khung / Không xác định`, `x = ${fmtNum(x0)} · Offscreen / Undefined`),
          rectLeft + 14,
          rectBottom - 22,
          '#f43f5e',
          isDarkBg,
        );
      }

      ctx.restore();

      // Synchronized BBT Highlight!
      if (lesson.mode.syncBbt) {
        const bbt = findLinkedBbt(page, geo, spec.expr);
        if (bbt) {
          renderVariationTableSyncCursor(ctx, bbt, x0, isDarkBg);
        }
      }
    }

    // -------------------------------------------------------------------------
    // MODE 3: VISUAL RIEMANN SUMS & ADAPTIVE SIMPSON INTEGRAL
    // -------------------------------------------------------------------------
    if (lesson.mode.kind === 'integral') {
      const nLive = Math.max(2, Math.min(120, Math.round(val ?? lesson.mode.n)));
      const res = computeRiemannAndIntegral(
        fn,
        lesson.mode.a,
        lesson.mode.b,
        nLive,
        lesson.mode.method,
      );

      ctx.save();
      ctx.beginPath();
      ctx.rect(rectLeft, rectTop, rectW, rectH);
      ctx.clip();

      if (res.valid && !res.divergent) {
        for (const p of res.panels) {
          const sx0 = toScreenX(p.x0);
          const sx1 = toScreenX(p.x1);
          const syZero = geo.originY;
          const pos =
            lesson.mode.method === 'trapezoid'
              ? p.y0 + p.y1 >= 0
              : p.sampleY >= 0;

          ctx.fillStyle = pos
            ? (isDarkBg ? 'rgba(16, 185, 129, 0.28)' : 'rgba(5, 150, 105, 0.24)')
            : (isDarkBg ? 'rgba(244, 63, 94, 0.28)' : 'rgba(225, 29, 72, 0.24)');
          ctx.strokeStyle = pos
            ? (isDarkBg ? 'rgba(52, 211, 153, 0.78)' : 'rgba(5, 150, 105, 0.72)')
            : (isDarkBg ? 'rgba(251, 113, 133, 0.78)' : 'rgba(225, 29, 72, 0.72)');
          ctx.lineWidth = nLive > 60 ? 0.6 : 1.1;

          ctx.beginPath();
          if (lesson.mode.method === 'trapezoid') {
            ctx.moveTo(sx0, syZero);
            ctx.lineTo(sx0, toScreenY(p.y0));
            ctx.lineTo(sx1, toScreenY(p.y1));
            ctx.lineTo(sx1, syZero);
            ctx.closePath();
          } else {
            const syVal = toScreenY(p.sampleY);
            ctx.rect(sx0, Math.min(syZero, syVal), Math.max(0.5, sx1 - sx0), Math.abs(syVal - syZero));
          }
          ctx.fill();
          ctx.stroke();
        }

        const readout = `n=${nLive} · Sₙ = ${fmtNum(res.riemannSum, 3)} · ∫ ≈ ${fmtNum(res.simpsonRef, 3)} · Δ = ${fmtNum(res.errorAbs, 3)}`;
        drawBadge(ctx, readout, rectLeft + 14, rectBottom - 22, '#10b981', isDarkBg);
      } else {
        drawBadge(
          ctx,
          t(
            `Cảnh báo: Có điểm gián đoạn / cực trong [${fmtNum(lesson.mode.a)}; ${fmtNum(lesson.mode.b)}] — tích phân phân kỳ!`,
            `Warning: Singularity/pole inside [${fmtNum(lesson.mode.a)}, ${fmtNum(lesson.mode.b)}] — improper/divergent integral!`,
          ),
          rectLeft + 14,
          rectBottom - 22,
          '#f43f5e',
          isDarkBg,
        );
      }

      ctx.restore();
    }

    // -------------------------------------------------------------------------
    // MODE 4: ANIMATED GRAPH TRANSFORMATIONS (|f(x)|, f(|x|), f(x - a) + b)
    // -------------------------------------------------------------------------
    if (lesson.mode.kind === 'transform') {
      const morphT = Math.max(0, Math.min(1, val ?? 1));
      const op = lesson.mode.op;
      const morphColor = isDarkBg ? '#f472b6' : '#db2777';
      const steps = Math.max(260, Math.round(rectW * 0.75));

      ctx.save();
      ctx.beginPath();
      ctx.rect(rectLeft, rectTop, rectW, rectH);
      ctx.clip();

      if (op === 'absY') {
        drawSmoothBranchCurve(
          ctx,
          (x) => {
            const y = fn(x);
            if (!Number.isFinite(y)) return null;
            const yt = (1 - morphT) * y + morphT * Math.abs(y);
            return { sx: toScreenX(x), sy: toScreenY(yt) };
          },
          geo.xMin,
          geo.xMax,
          steps,
          morphColor,
          3.0,
          1,
          rectBottom,
          rectTop,
        );
        drawBadge(
          ctx,
          `y = |f(x)| · ${Math.round(morphT * 100)}%`,
          rectLeft + 14,
          rectBottom - 22,
          morphColor,
          isDarkBg,
        );
      } else if (op === 'absX') {
        // 1) Fade out old left branch (x < 0)
        if (morphT < 0.98 && geo.xMin < 0) {
          drawSmoothBranchCurve(
            ctx,
            (x) => {
              const y = fn(x);
              return Number.isFinite(y) ? { sx: toScreenX(x), sy: toScreenY(y) } : null;
            },
            geo.xMin,
            0,
            Math.max(80, Math.round(steps * 0.45)),
            curveColor,
            2.2,
            Math.max(0, 1 - morphT * 1.2),
            rectBottom,
            rectTop,
          );
        }
        // 2) Keep right branch (x >= 0) solid
        if (geo.xMax > 0) {
          drawSmoothBranchCurve(
            ctx,
            (x) => {
              const y = fn(x);
              return Number.isFinite(y) ? { sx: toScreenX(x), sy: toScreenY(y) } : null;
            },
            0,
            geo.xMax,
            Math.max(120, Math.round(steps * 0.55)),
            morphColor,
            3.0,
            1,
            rectBottom,
            rectTop,
          );
          // 3) Sweep reflected copy of right branch across Oy via x_t = (1 - 2t) * x
          drawSmoothBranchCurve(
            ctx,
            (x) => {
              const y = fn(x);
              if (!Number.isFinite(y)) return null;
              const xt = (1 - 2 * morphT) * x;
              return { sx: toScreenX(xt), sy: toScreenY(y) };
            },
            0,
            Math.max(Math.abs(geo.xMin), geo.xMax),
            Math.max(120, Math.round(steps * 0.55)),
            morphColor,
            3.0,
            0.95,
            rectBottom,
            rectTop,
          );
        }
        drawBadge(
          ctx,
          `y = f(|x|) · ${Math.round(morphT * 100)}%`,
          rectLeft + 14,
          rectBottom - 22,
          morphColor,
          isDarkBg,
        );
      } else {
        // Translate: y = f(x - a) + b  (sample widened domain so no clipped blank gap slides in!)
        const aShift = lesson.mode.shiftA ?? 2;
        const bShift = lesson.mode.shiftB ?? 1;
        const dx = morphT * aShift;
        const dy = morphT * bShift;
        const padX = Math.abs(aShift) + 1;
        drawSmoothBranchCurve(
          ctx,
          (x) => {
            const y = fn(x);
            if (!Number.isFinite(y)) return null;
            return { sx: toScreenX(x + dx), sy: toScreenY(y + dy) };
          },
          geo.xMin - padX,
          geo.xMax + padX,
          steps + 80,
          morphColor,
          3.0,
          1,
          rectBottom,
          rectTop,
        );
        drawBadge(
          ctx,
          `y = f(x ${aShift >= 0 ? '-' : '+'} ${Math.abs(aShift)}) ${bShift >= 0 ? '+' : '-'} ${Math.abs(bShift)} · ${Math.round(morphT * 100)}%`,
          rectLeft + 14,
          rectBottom - 22,
          morphColor,
          isDarkBg,
        );
      }

      ctx.restore();
    }
  }
}
