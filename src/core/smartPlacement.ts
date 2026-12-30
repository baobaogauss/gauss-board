import { getAlgebraWidgetBounds } from './algebraEngine';
import { getSolid3DBounds } from './solid3dEngine';
import { BOARD_HEIGHT, BOARD_WIDTH, type BoardPage } from './types';

export interface BoxRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function overlapArea(a: BoxRect, b: BoxRect, pad = 20): number {
  const x1 = Math.max(a.x - pad, b.x);
  const y1 = Math.max(a.y - pad, b.y);
  const x2 = Math.min(a.x + a.width + pad, b.x + b.width);
  const y2 = Math.min(a.y + a.height + pad, b.y + b.height);
  if (x2 <= x1 || y2 <= y1) return 0;
  return (x2 - x1) * (y2 - y1);
}

export function collectOccupiedRects(page: BoardPage): BoxRect[] {
  const rects: BoxRect[] = [];

  for (const geo of page.geometryObjects) {
    if (geo.hidden) continue;
    if (geo.kind === 'solid-3d') {
      rects.push(getSolid3DBounds(geo.data));
    } else if (
      geo.kind === 'axes-graph' ||
      geo.kind === 'inequality-system' ||
      geo.kind === 'number-line' ||
      geo.kind === 'variation-table'
    ) {
      rects.push(getAlgebraWidgetBounds(geo));
    }
  }

  for (const node of page.latexNodes) {
    rects.push({
      x: node.x,
      y: node.y,
      width: node.width ?? Math.max(240, node.boxWidth ?? 320),
      height: node.height ?? 90,
    });
  }

  for (const img of page.images) {
    rects.push({
      x: img.x,
      y: img.y,
      width: img.width,
      height: img.height,
    });
  }

  return rects;
}

/**
 * Finds a clean non-overlapping top-left (x, y) position on the board for a newly
 * inserted object of size (width x height), preferring `preferredCenter` when free,
 * and otherwise picking an open quadrant/slot so Cube, Graph, Variation Table, and
 * LaTeX never pile on top of each other at the exact center.
 */
export function findSmartInsertRect(
  page: BoardPage,
  width: number,
  height: number,
  preferredCenter: { x: number; y: number },
): { x: number; y: number; cx: number; cy: number } {
  const occupied = collectOccupiedRects(page);
  const marginX = 64;
  const marginTop = 96;
  const marginBottom = 72;
  const maxX = Math.max(marginX, BOARD_WIDTH - width - marginX);
  const maxY = Math.max(marginTop, BOARD_HEIGHT - height - marginBottom);

  const clampX = (x: number) => Math.round(Math.max(marginX, Math.min(maxX, x)));
  const clampY = (y: number) => Math.round(Math.max(marginTop, Math.min(maxY, y)));

  const prefX = clampX(preferredCenter.x - width / 2);
  const prefY = clampY(preferredCenter.y - height / 2);

  const candidates: Array<{ x: number; y: number }> = [
    { x: prefX, y: prefY },
    // Clean non-overlapping board zones (left-top, right-top, left-bottom, right-bottom, mid-left, mid-right)
    { x: clampX(84), y: clampY(110) },
    { x: clampX(BOARD_WIDTH - width - 420), y: clampY(110) },
    { x: clampX(84), y: clampY(BOARD_HEIGHT - height - 110) },
    { x: clampX(BOARD_WIDTH - width - 420), y: clampY(BOARD_HEIGHT - height - 110) },
    { x: clampX(BOARD_WIDTH * 0.5 - width / 2), y: clampY(110) },
    { x: clampX(BOARD_WIDTH * 0.5 - width / 2), y: clampY(BOARD_HEIGHT - height - 110) },
    { x: clampX(BOARD_WIDTH - width - 96), y: clampY(120) },
    { x: clampX(BOARD_WIDTH - width - 96), y: clampY(BOARD_HEIGHT - height - 110) },
  ];

  // Add a 4x3 scan grid for crowded boards
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 4; col += 1) {
      const gx = marginX + ((maxX - marginX) * col) / 3;
      const gy = marginTop + ((maxY - marginTop) * row) / 2;
      candidates.push({ x: clampX(gx), y: clampY(gy) });
    }
  }

  let best = candidates[0]!;
  let bestScore = Infinity;

  for (const cand of candidates) {
    const rect: BoxRect = { x: cand.x, y: cand.y, width, height };
    let totalOverlap = 0;
    for (const occ of occupied) {
      totalOverlap += overlapArea(rect, occ, 22);
    }
    if (totalOverlap === 0) {
      return {
        x: cand.x,
        y: cand.y,
        cx: Math.round(cand.x + width / 2),
        cy: Math.round(cand.y + height / 2),
      };
    }
    const distBias =
      Math.hypot(cand.x - prefX, cand.y - prefY) * 0.05;
    const score = totalOverlap + distBias;
    if (score < bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return {
    x: best.x,
    y: best.y,
    cx: Math.round(best.x + width / 2),
    cy: Math.round(best.y + height / 2),
  };
}
