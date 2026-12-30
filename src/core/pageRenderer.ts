import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  getBackgroundBaseColor,
  isDarkBackground,
  type BoardPage,
  type PageBackground,
} from './types';
import { renderStroke } from './inkEngine';
import { renderGeometryLayer } from './geometryEngine';
import { renderBoardImageItem } from './pdfGapEngine';
import {
  ensureInlineLatexReady,
  ensureLatexNodeReady,
  renderLatexLayer,
  type InlineLatexRequest,
} from './latexEngine';
import {
  collectAlgebraLatexRequests,
  getAlgebraWidgetBounds,
} from './algebraEngine';
import { collectVariationTableLatexRequests } from './variationEngine';
import { getSolid3DBounds } from './solid3dEngine';
import { tr } from './i18n';

export interface WorldRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function drawBoardBackground(
  ctx: CanvasRenderingContext2D,
  background: PageBackground,
  scaleX: number,
  scaleY: number,
  bounds?: WorldRect,
): void {
  const minX = bounds ? bounds.minX : 0;
  const minY = bounds ? bounds.minY : 0;
  const maxX = bounds ? bounds.maxX : BOARD_WIDTH;
  const maxY = bounds ? bounds.maxY : BOARD_HEIGHT;
  const width = maxX - minX;
  const height = maxY - minY;

  ctx.save();

  try {
    ctx.fillStyle = getBackgroundBaseColor(background);
    ctx.fillRect(minX, minY, width, height);

    if (
      background === 'grid' ||
      background === 'dark-grid' ||
      background === 'green-grid' ||
      background === 'navy-grid' ||
      background === 'cream-grid' ||
      background === 'mint-grid' ||
      background === 'sky-grid'
    ) {
      const step = 40;
      const startX = Math.floor(minX / step) * step;
      const endX = Math.ceil(maxX / step) * step;
      const startY = Math.floor(minY / step) * step;
      const endY = Math.ceil(maxY / step) * step;

      switch (background) {
        case 'dark-grid':
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
          break;
        case 'green-grid':
          ctx.strokeStyle = 'rgba(225, 250, 236, 0.125)';
          break;
        case 'navy-grid':
          ctx.strokeStyle = 'rgba(205, 228, 255, 0.11)';
          break;
        case 'cream-grid':
          ctx.strokeStyle = 'rgba(155, 136, 104, 0.22)';
          break;
        case 'mint-grid':
          ctx.strokeStyle = 'rgba(66, 132, 102, 0.19)';
          break;
        case 'sky-grid':
          ctx.strokeStyle = 'rgba(90, 145, 220, 0.21)';
          break;
        default:
          ctx.strokeStyle = '#dbe5ef';
          break;
      }

      ctx.lineWidth = 1 / Math.max(scaleX, 0.01);
      ctx.beginPath();

      for (let x = startX; x <= endX; x += step) {
        const alignedX = Math.round(x * scaleX) / scaleX;
        ctx.moveTo(alignedX, minY);
        ctx.lineTo(alignedX, maxY);
      }

      ctx.stroke();

      ctx.lineWidth = 1 / Math.max(scaleY, 0.01);
      ctx.beginPath();

      for (let y = startY; y <= endY; y += step) {
        const alignedY = Math.round(y * scaleY) / scaleY;
        ctx.moveTo(minX, alignedY);
        ctx.lineTo(maxX, alignedY);
      }

      ctx.stroke();
    }

    if (background === 'dots') {
      const step = 36;
      const startX = Math.floor(minX / step) * step;
      const endX = Math.ceil(maxX / step) * step;
      const startY = Math.floor(minY / step) * step;
      const endY = Math.ceil(maxY / step) * step;

      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();

      for (let y = startY; y <= endY; y += step) {
        for (let x = startX; x <= endX; x += step) {
          ctx.moveTo(x + 1.4, y);
          ctx.arc(x, y, 1.4, 0, Math.PI * 2);
        }
      }

      ctx.fill();
    }
  } finally {
    ctx.restore();
  }
}

export function computePageExportRect(
  page: BoardPage,
  fitToContent = false,
): WorldRect {
  let minX = fitToContent ? Infinity : 0;
  let minY = fitToContent ? Infinity : 0;
  let maxX = fitToContent ? -Infinity : BOARD_WIDTH;
  let maxY = fitToContent ? -Infinity : BOARD_HEIGHT;
  let hasContent = false;

  const expand = (x: number, y: number): void => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    hasContent = true;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const stroke of page.strokes) {
    if (stroke.shape?.type === 'line') {
      expand(stroke.shape.x1, stroke.shape.y1);
      expand(stroke.shape.x2, stroke.shape.y2);
    } else if (stroke.shape?.type === 'circle') {
      expand(stroke.shape.cx - stroke.shape.r, stroke.shape.cy - stroke.shape.r);
      expand(stroke.shape.cx + stroke.shape.r, stroke.shape.cy + stroke.shape.r);
    } else {
      for (const pt of stroke.points) {
        expand(pt.x, pt.y);
      }
    }
  }
  for (const item of page.images) {
    expand(item.x, item.y);
    expand(item.x + item.width, item.y + item.height);
  }
  for (const node of page.latexNodes) {
    expand(node.x, node.y);
    expand(node.x + (node.width ?? 220), node.y + (node.height ?? 90));
  }
  for (const geo of page.geometryObjects) {
    if (
      geo.kind === 'axes-graph' ||
      geo.kind === 'inequality-system' ||
      geo.kind === 'number-line' ||
      geo.kind === 'variation-table'
    ) {
      const b = getAlgebraWidgetBounds(geo);
      expand(b.x, b.y);
      expand(b.x + b.width, b.y + b.height);
    } else if (geo.kind === 'solid-3d') {
      const b = getSolid3DBounds(geo.data);
      expand(b.x, b.y);
      expand(b.x + b.width, b.y + b.height);
    } else if (geo.kind === 'point-free') {
      expand(geo.x, geo.y);
    }
  }

  if (fitToContent) {
    if (!hasContent || !Number.isFinite(minX)) {
      return { minX: 0, minY: 0, maxX: BOARD_WIDTH, maxY: BOARD_HEIGHT };
    }
    const pad = 64;
    minX -= pad;
    minY -= pad;
    maxX += pad;
    maxY += pad;
    // Enforce a sensible minimum crop size (960x540) centered on content so small items stay crisp without excessive zoom
    const minSpanW = 960;
    const minSpanH = 540;
    const curW = maxX - minX;
    const curH = maxY - minY;
    if (curW < minSpanW) {
      const cx = (minX + maxX) / 2;
      minX = cx - minSpanW / 2;
      maxX = cx + minSpanW / 2;
    }
    if (curH < minSpanH) {
      const cy = (minY + maxY) / 2;
      minY = cy - minSpanH / 2;
      maxY = cy + minSpanH / 2;
    }
    return { minX, minY, maxX, maxY };
  }

  // Add subtle margin only if content extended beyond the default 1920x1080 board
  if (minX < 0 || minY < 0 || maxX > BOARD_WIDTH || maxY > BOARD_HEIGHT) {
    minX -= 40;
    minY -= 40;
    maxX += 40;
    maxY += 40;
  }

  return { minX, minY, maxX, maxY };
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();

    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  }).catch(() => null);
}

export async function renderBoardPageOffscreen(
  page: BoardPage,
  options?: { width?: number; height?: number; fitToContent?: boolean },
): Promise<HTMLCanvasElement> {
  const width = options?.width ?? BOARD_WIDTH;
  const height = options?.height ?? BOARD_HEIGHT;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');

  if (!ctx) {
    throw new Error(
      tr(
        'Không thể khởi tạo canvas để kết xuất trang bảng.',
        'Unable to initialize canvas to render board page.',
      ),
    );
  }

  const exportRect = computePageExportRect(page, Boolean(options?.fitToContent));
  const contentW = Math.max(1, exportRect.maxX - exportRect.minX);
  const contentH = Math.max(1, exportRect.maxY - exportRect.minY);
  const uniformScale = Math.min(canvas.width / contentW, canvas.height / contentH);
  const offsetX =
    (canvas.width - contentW * uniformScale) / 2 - exportRect.minX * uniformScale;
  const offsetY =
    (canvas.height - contentH * uniformScale) / 2 - exportRect.minY * uniformScale;

  const visibleBounds: WorldRect = {
    minX: -offsetX / uniformScale,
    minY: -offsetY / uniformScale,
    maxX: (canvas.width - offsetX) / uniformScale,
    maxY: (canvas.height - offsetY) / uniformScale,
  };

  const isDarkBg = isDarkBackground(page.background);

  ctx.setTransform(uniformScale, 0, 0, uniformScale, offsetX, offsetY);

  const inlineLatexReqs: InlineLatexRequest[] = [];
  for (const geo of page.geometryObjects) {
    if (
      geo.kind === 'axes-graph' ||
      geo.kind === 'inequality-system' ||
      geo.kind === 'number-line'
    ) {
      inlineLatexReqs.push(...collectAlgebraLatexRequests(geo, isDarkBg));
    } else if (geo.kind === 'variation-table') {
      inlineLatexReqs.push(...collectVariationTableLatexRequests(geo, isDarkBg));
    }
  }

  const [loadedImages] = await Promise.all([
    Promise.all(
      page.images.map(async (item) => ({
        item,
        image: await loadImage(item.src),
      })),
    ),
    Promise.all(
      page.latexNodes.map((node) => ensureLatexNodeReady(node)),
    ),
    ensureInlineLatexReady(inlineLatexReqs),
  ]);

  drawBoardBackground(
    ctx,
    page.background,
    uniformScale,
    uniformScale,
    visibleBounds,
  );

  ctx.save();

  try {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    for (const { item, image } of loadedImages) {
      if (image) {
        renderBoardImageItem(ctx, item, image, isDarkBg, visibleBounds);
      }
    }
  } finally {
    ctx.restore();
  }

  if (page.geometryObjects.length > 0) {
    renderGeometryLayer(ctx, page.geometryObjects, isDarkBg);
  }

  if (page.latexNodes.length > 0) {
    renderLatexLayer(ctx, page.latexNodes, isDarkBg);
  }

  for (const stroke of page.strokes) {
    ctx.save();

    try {
      renderStroke(ctx, stroke);
    } finally {
      ctx.restore();
    }
  }

  return canvas;
}
