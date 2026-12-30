import type {
  BoardImageItem,
  BoardPage,
  GeometryObjectItem,
  LatexItem,
  PdfAnswerGap,
  PdfGapPattern,
  StrokeItem,
} from './types';

export interface PdfStripRect {
  index: number;
  srcRatioTop: number;
  srcRatioBottom: number;
  worldTop: number;
  worldHeight: number;
}

export interface PdfGapRect {
  index: number;
  gap: PdfAnswerGap;
  /** Y coordinate where this gap begins in world coordinates */
  worldTop: number;
  /** Y coordinate where this gap ends in world coordinates */
  worldBottom: number;
  worldHeight: number;
}

export interface PdfImageLayout {
  baseHeight: number;
  totalHeight: number;
  gaps: PdfAnswerGap[];
  strips: PdfStripRect[];
  gapRects: PdfGapRect[];
}

export type PdfPointerHit =
  | { kind: 'gap-handle'; gap: PdfAnswerGap; gapIndex: number; rect: PdfGapRect }
  | { kind: 'gap-body'; gap: PdfAnswerGap; gapIndex: number; rect: PdfGapRect }
  | { kind: 'strip'; stripIndex: number; cutRatio: number };

export const DEFAULT_GAP_PATTERN: PdfGapPattern = 'lined';
export const DEFAULT_GAP_LINE_SPACING = 38;
export const DEFAULT_AUTO_GAP_HEIGHT = 260;
export const MIN_CUT_RATIO = 0.02;
export const MAX_CUT_RATIO = 0.98;
export const MIN_GAP_CUT_SEPARATION = 0.015;

export function isPdfExpandableImage(item: BoardImageItem): boolean {
  return Boolean(item.pdfMeta?.isPdfPage || (item.gaps && item.gaps.length > 0));
}

export function getImageBaseHeight(item: BoardImageItem): number {
  if (
    item.pdfMeta &&
    typeof item.pdfMeta.baseHeight === 'number' &&
    Number.isFinite(item.pdfMeta.baseHeight) &&
    item.pdfMeta.baseHeight > 0
  ) {
    return item.pdfMeta.baseHeight;
  }
  const gapSum = (item.gaps ?? []).reduce(
    (acc, g) => acc + Math.max(0, Number.isFinite(g.height) ? g.height : 0),
    0,
  );
  return Math.max(1, item.height - gapSum);
}

export function normalizePdfGaps(gaps: readonly PdfAnswerGap[] | undefined): PdfAnswerGap[] {
  if (!gaps || gaps.length === 0) return [];
  const cleaned = gaps
    .filter((g) => g && Number.isFinite(g.cutRatio) && Number.isFinite(g.height))
    .map((g) => ({
      ...g,
      cutRatio: Math.max(MIN_CUT_RATIO, Math.min(MAX_CUT_RATIO, g.cutRatio)),
      height: Math.max(0, Math.min(3600, g.height)),
      pattern: g.pattern ?? DEFAULT_GAP_PATTERN,
      lineSpacing:
        typeof g.lineSpacing === 'number' && Number.isFinite(g.lineSpacing)
          ? Math.max(16, Math.min(120, g.lineSpacing))
          : DEFAULT_GAP_LINE_SPACING,
    }))
    .sort((a, b) => a.cutRatio - b.cutRatio);

  // Deduplicate cuts that are too close together
  const result: PdfAnswerGap[] = [];
  for (const gap of cleaned) {
    const prev = result[result.length - 1];
    if (prev && Math.abs(gap.cutRatio - prev.cutRatio) < 0.004) {
      continue;
    }
    result.push(gap);
  }
  return result;
}

export function computePdfImageLayout(item: BoardImageItem): PdfImageLayout {
  const baseHeight = getImageBaseHeight(item);
  const gaps = normalizePdfGaps(item.gaps);

  const strips: PdfStripRect[] = [];
  const gapRects: PdfGapRect[] = [];

  let cursorY = item.y;
  let prevRatio = 0;

  for (let i = 0; i < gaps.length; i++) {
    const gap = gaps[i];
    const stripRatioH = Math.max(0, gap.cutRatio - prevRatio);
    const stripWorldH = stripRatioH * baseHeight;
    strips.push({
      index: i,
      srcRatioTop: prevRatio,
      srcRatioBottom: gap.cutRatio,
      worldTop: cursorY,
      worldHeight: stripWorldH,
    });
    cursorY += stripWorldH;

    const gapH = Math.max(0, gap.height);
    gapRects.push({
      index: i,
      gap,
      worldTop: cursorY,
      worldBottom: cursorY + gapH,
      worldHeight: gapH,
    });
    cursorY += gapH;
    prevRatio = gap.cutRatio;
  }

  // Final strip from last cutRatio to 1.0
  const tailRatioH = Math.max(0, 1 - prevRatio);
  const tailWorldH = tailRatioH * baseHeight;
  strips.push({
    index: gaps.length,
    srcRatioTop: prevRatio,
    srcRatioBottom: 1,
    worldTop: cursorY,
    worldHeight: tailWorldH,
  });
  cursorY += tailWorldH;

  return {
    baseHeight,
    totalHeight: cursorY - item.y,
    gaps,
    strips,
    gapRects,
  };
}

export function withUpdatedPdfGaps(
  item: BoardImageItem,
  nextGaps: readonly PdfAnswerGap[],
): BoardImageItem {
  const baseHeight = getImageBaseHeight(item);
  const normalized = normalizePdfGaps(nextGaps);
  const totalGapHeight = normalized.reduce((sum, g) => sum + g.height, 0);
  const nextHeight = baseHeight + totalGapHeight;

  return {
    ...item,
    height: nextHeight,
    pdfMeta: {
      isPdfPage: true,
      ...(item.pdfMeta ?? {}),
      baseHeight,
    },
    gaps: normalized,
  };
}

export function scalePdfImageItem(
  item: BoardImageItem,
  nextX: number,
  nextY: number,
  nextWidth: number,
  nextHeight: number,
): BoardImageItem {
  if (!isPdfExpandableImage(item)) {
    return {
      ...item,
      x: nextX,
      y: nextY,
      width: nextWidth,
      height: nextHeight,
    };
  }

  const prevTotalH = Math.max(1, item.height);
  const sy = nextHeight / prevTotalH;
  const prevBaseH = getImageBaseHeight(item);
  const nextBaseH = Math.max(20, prevBaseH * sy);
  const nextGaps = (item.gaps ?? []).map((g) => ({
    ...g,
    height: Math.max(0, g.height * sy),
    lineSpacing: Math.max(
      16,
      Math.min(120, (g.lineSpacing ?? DEFAULT_GAP_LINE_SPACING) * sy),
    ),
  }));
  const sumGaps = nextGaps.reduce((acc, g) => acc + g.height, 0);

  return {
    ...item,
    x: nextX,
    y: nextY,
    width: nextWidth,
    height: nextBaseH + sumGaps,
    pdfMeta: {
      isPdfPage: true,
      ...(item.pdfMeta ?? {}),
      baseHeight: nextBaseH,
    },
    gaps: nextGaps,
  };
}

export function getCutWorldY(item: BoardImageItem, cutRatio: number): number {
  const layout = computePdfImageLayout(item);
  let extraY = 0;
  for (const g of layout.gaps) {
    if (g.cutRatio < cutRatio - 1e-6) {
      extraY += g.height;
    } else {
      break;
    }
  }
  return item.y + cutRatio * layout.baseHeight + extraY;
}

export function hitTestPdfImageY(
  item: BoardImageItem,
  worldY: number,
  handleTolWorld = 18,
): PdfPointerHit | null {
  const layout = computePdfImageLayout(item);
  if (worldY < item.y - handleTolWorld || worldY > item.y + layout.totalHeight + handleTolWorld) {
    return null;
  }

  // Priority 1: Bottom resize handle of any existing gap (check nearest first)
  let bestHandle: { gap: PdfAnswerGap; gapIndex: number; rect: PdfGapRect; dist: number } | null = null;
  for (const rect of layout.gapRects) {
    const dist = Math.abs(worldY - rect.worldBottom);
    if (dist <= handleTolWorld && (!bestHandle || dist < bestHandle.dist)) {
      bestHandle = { gap: rect.gap, gapIndex: rect.index, rect, dist };
    }
  }
  if (bestHandle) {
    return {
      kind: 'gap-handle',
      gap: bestHandle.gap,
      gapIndex: bestHandle.gapIndex,
      rect: bestHandle.rect,
    };
  }

  // Priority 2: Inside an existing gap body
  for (const rect of layout.gapRects) {
    if (rect.worldHeight > 0 && worldY >= rect.worldTop && worldY <= rect.worldBottom) {
      return {
        kind: 'gap-body',
        gap: rect.gap,
        gapIndex: rect.index,
        rect,
      };
    }
  }

  // Priority 3: Inside a source strip -> exact inverse linear mapping to cutRatio
  for (const strip of layout.strips) {
    if (worldY >= strip.worldTop && worldY <= strip.worldTop + strip.worldHeight + 0.5) {
      const localT =
        strip.worldHeight > 1e-3
          ? Math.max(0, Math.min(1, (worldY - strip.worldTop) / strip.worldHeight))
          : 0;
      const cutRatio =
        strip.srcRatioTop + localT * (strip.srcRatioBottom - strip.srcRatioTop);
      return {
        kind: 'strip',
        stripIndex: strip.index,
        cutRatio: Math.max(MIN_CUT_RATIO, Math.min(MAX_CUT_RATIO, cutRatio)),
      };
    }
  }

  return null;
}

export function snapCutRatioToWhitespace(
  item: BoardImageItem,
  rawCutRatio: number,
  maxDeltaRatio = 0.024,
): { cutRatio: number; snapped: boolean } {
  const clamped = Math.max(MIN_CUT_RATIO, Math.min(MAX_CUT_RATIO, rawCutRatio));
  const bands = item.pdfMeta?.whitespaceBands;
  if (!bands || bands.length === 0) {
    return { cutRatio: clamped, snapped: false };
  }

  const existing = item.gaps ?? [];
  let best = clamped;
  let bestDist = maxDeltaRatio;
  let snapped = false;

  for (const band of bands) {
    if (band < MIN_CUT_RATIO || band > MAX_CUT_RATIO) continue;
    const collides = existing.some(
      (g) => Math.abs(g.cutRatio - band) < MIN_GAP_CUT_SEPARATION,
    );
    if (collides) continue;
    const dist = Math.abs(band - clamped);
    if (dist < bestDist) {
      bestDist = dist;
      best = band;
      snapped = true;
    }
  }

  return { cutRatio: best, snapped };
}

/**
 * Shared high-precision image & notebook answer-gap renderer.
 * Used identically across Teacher BoardCanvas, Student TV, Gauss Live Web Student, and PDF Export.
 */
export function renderBoardImageItem(
  ctx: CanvasRenderingContext2D,
  item: BoardImageItem,
  image: HTMLImageElement,
  _isDarkBg: boolean,
  visibleBounds?: { minX: number; minY: number; maxX: number; maxY: number },
): void {
  const alpha =
    typeof item.opacity === 'number' && Number.isFinite(item.opacity)
      ? Math.max(0.05, Math.min(1, item.opacity))
      : 1;

  const gaps = item.gaps;
  if (!gaps || gaps.length === 0) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(image, item.x, item.y, item.width, item.height);
    ctx.restore();
    return;
  }

  const layout = computePdfImageLayout(item);
  const natW = image.naturalWidth;
  const natH = image.naturalHeight;
  if (natW <= 0 || natH <= 0) return;

  ctx.save();
  ctx.globalAlpha = alpha;

  // 1. Draw each PDF source strip cleanly with rounded integer source bounds (zero sub-pixel seams)
  for (const strip of layout.strips) {
    if (strip.worldHeight <= 0.25) continue;
    if (
      visibleBounds &&
      (strip.worldTop + strip.worldHeight < visibleBounds.minY - 8 ||
        strip.worldTop > visibleBounds.maxY + 8)
    ) {
      continue;
    }

    const sy0 = Math.max(0, Math.min(natH - 1, Math.round(strip.srcRatioTop * natH)));
    const sy1 = Math.max(sy0 + 1, Math.min(natH, Math.round(strip.srcRatioBottom * natH)));
    const sh = sy1 - sy0;
    if (sh <= 0) continue;

    ctx.drawImage(
      image,
      0,
      sy0,
      natW,
      sh,
      item.x,
      strip.worldTop,
      item.width,
      strip.worldHeight,
    );
  }

  // 2. Draw each expanded notebook answer gap
  for (const rect of layout.gapRects) {
    if (rect.worldHeight <= 0.5) continue;
    if (
      visibleBounds &&
      (rect.worldBottom < visibleBounds.minY - 8 ||
        rect.worldTop > visibleBounds.maxY + 8)
    ) {
      continue;
    }

    renderNotebookGap(ctx, item.x, rect.worldTop, item.width, rect.worldHeight, rect.gap);
  }

  ctx.restore();
}

function renderNotebookGap(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  gap: PdfAnswerGap,
): void {
  const pattern: PdfGapPattern = gap.pattern ?? DEFAULT_GAP_PATTERN;
  const spacing = Math.max(
    18,
    Math.min(100, gap.lineSpacing ?? DEFAULT_GAP_LINE_SPACING),
  );

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();

  // Seamless paper background matching the PDF sheet
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, width, height);

  if (pattern === 'lined') {
    // Subtle vertical left notebook margin line (soft rose-red, classic student notebook)
    const marginOffset = Math.min(68, Math.max(32, width * 0.048));
    const marginX = x + marginOffset;
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.16)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(marginX, y);
    ctx.lineTo(marginX, y + height);
    ctx.stroke();

    // Faint horizontal notebook ruling lines
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let ly = y + spacing; ly < y + height - 4; ly += spacing) {
      const snappedY = Math.round(ly) + 0.5;
      ctx.moveTo(x + 12, snappedY);
      ctx.lineTo(x + width - 12, snappedY);
    }
    ctx.stroke();
  } else if (pattern === 'grid') {
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let ly = y + spacing; ly < y + height - 2; ly += spacing) {
      const snappedY = Math.round(ly) + 0.5;
      ctx.moveTo(x, snappedY);
      ctx.lineTo(x + width, snappedY);
    }
    for (let lx = x + spacing; lx < x + width - 2; lx += spacing) {
      const snappedX = Math.round(lx) + 0.5;
      ctx.moveTo(snappedX, y);
      ctx.lineTo(snappedX, y + height);
    }
    ctx.stroke();
  } else if (pattern === 'dots') {
    ctx.fillStyle = 'rgba(100, 116, 139, 0.32)';
    ctx.beginPath();
    for (let ly = y + spacing * 0.8; ly < y + height - 6; ly += spacing) {
      for (let lx = x + spacing * 0.8; lx < x + width - 6; lx += spacing) {
        ctx.moveTo(lx + 1.5, ly);
        ctx.arc(lx, ly, 1.5, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }

  // Subtle dashed hairline borders at top & bottom of the answer gap
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(x + 4, y + 0.5);
  ctx.lineTo(x + width - 4, y + 0.5);
  ctx.moveTo(x + 4, y + height - 0.5);
  ctx.lineTo(x + width - 4, y + height - 0.5);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.restore();
}

// -----------------------------------------------------------------------------
// Column-Scoped Lossless Annotation Shifting
// -----------------------------------------------------------------------------

function getStrokeBounds(stroke: StrokeItem): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  if (stroke.shape?.type === 'line') {
    return {
      minX: Math.min(stroke.shape.x1, stroke.shape.x2),
      minY: Math.min(stroke.shape.y1, stroke.shape.y2),
      maxX: Math.max(stroke.shape.x1, stroke.shape.x2),
      maxY: Math.max(stroke.shape.y1, stroke.shape.y2),
    };
  }
  if (stroke.shape?.type === 'circle') {
    return {
      minX: stroke.shape.cx - stroke.shape.r,
      minY: stroke.shape.cy - stroke.shape.r,
      maxX: stroke.shape.cx + stroke.shape.r,
      maxY: stroke.shape.cy + stroke.shape.r,
    };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of stroke.points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  return { minX, minY, maxX, maxY };
}

function overlapsColumn(
  minX: number,
  maxX: number,
  colMinX: number,
  colMaxX: number,
): boolean {
  const centerX = (minX + maxX) / 2;
  return centerX >= colMinX && centerX <= colMaxX;
}

function translateStrokeY(stroke: StrokeItem, deltaY: number): StrokeItem {
  return {
    ...stroke,
    points: stroke.points.map((pt) => ({ ...pt, y: pt.y + deltaY })),
    shape:
      stroke.shape?.type === 'line'
        ? {
            ...stroke.shape,
            y1: stroke.shape.y1 + deltaY,
            y2: stroke.shape.y2 + deltaY,
          }
        : stroke.shape?.type === 'circle'
          ? {
              ...stroke.shape,
              cy: stroke.shape.cy + deltaY,
            }
          : stroke.shape,
  };
}

function translateGeometryY(
  geo: GeometryObjectItem,
  cutWorldY: number,
  deltaY: number,
  colMinX: number,
  colMaxX: number,
): GeometryObjectItem {
  if (geo.kind === 'point-free') {
    if (
      geo.x >= colMinX &&
      geo.x <= colMaxX &&
      geo.y >= cutWorldY - 6
    ) {
      return { ...geo, y: geo.y + deltaY };
    }
    return geo;
  }
  if (
    geo.kind === 'axes-graph' ||
    geo.kind === 'inequality-system'
  ) {
    if (
      geo.originX >= colMinX &&
      geo.originX <= colMaxX &&
      geo.originY >= cutWorldY - 6
    ) {
      return { ...geo, originY: geo.originY + deltaY };
    }
    return geo;
  }
  if (geo.kind === 'variation-table' || geo.kind === 'number-line') {
    const cx = geo.x + geo.width / 2;
    if (cx >= colMinX && cx <= colMaxX && geo.y >= cutWorldY - 6) {
      return { ...geo, y: geo.y + deltaY };
    }
    return geo;
  }
  if (geo.kind === 'solid-3d') {
    if (
      geo.data.cx >= colMinX &&
      geo.data.cx <= colMaxX &&
      geo.data.cy >= cutWorldY - 6
    ) {
      return {
        ...geo,
        data: { ...geo.data, cy: geo.data.cy + deltaY },
      };
    }
    return geo;
  }
  return geo;
}

/**
 * Shifts annotations belonging to the target PDF image's horizontal column
 * that lie below `cutWorldY` by `deltaY`.
 * Handwriting in the opposite half (in Split 50/50 mode) is 100% untouched.
 */
export function shiftPageAnnotationsForPdfGap(
  originPage: BoardPage,
  colMinX: number,
  colMaxX: number,
  cutWorldY: number,
  deltaY: number,
): {
  strokes: StrokeItem[];
  latexNodes: LatexItem[];
  geometryObjects: GeometryObjectItem[];
} {
  if (Math.abs(deltaY) < 0.01) {
    return {
      strokes: originPage.strokes,
      latexNodes: originPage.latexNodes,
      geometryObjects: originPage.geometryObjects,
    };
  }

  const strokes = originPage.strokes.map((stroke) => {
    const b = getStrokeBounds(stroke);
    if (
      overlapsColumn(b.minX, b.maxX, colMinX, colMaxX) &&
      b.minY >= cutWorldY - 6
    ) {
      return translateStrokeY(stroke, deltaY);
    }
    return stroke;
  });

  const latexNodes = originPage.latexNodes.map((node) => {
    const w = node.width ?? 160;
    if (
      overlapsColumn(node.x, node.x + w, colMinX, colMaxX) &&
      node.y >= cutWorldY - 6
    ) {
      return { ...node, y: node.y + deltaY };
    }
    return node;
  });

  const geometryObjects = originPage.geometryObjects.map((geo) =>
    translateGeometryY(geo, cutWorldY, deltaY, colMinX, colMaxX),
  );

  return { strokes, latexNodes, geometryObjects };
}
