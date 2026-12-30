import type {
  BoardImageItem,
  BoardPage,
  BoardPlugin,
  BoardPluginContext,
  BoardPointerEvent,
  PdfAnswerGap,
} from '../core/types';
import {
  DEFAULT_GAP_LINE_SPACING,
  DEFAULT_GAP_PATTERN,
  computePdfImageLayout,
  getCutWorldY,
  hitTestPdfImageY,
  isPdfExpandableImage,
  snapCutRatioToWhitespace,
} from '../core/pdfGapEngine';
import { boardStore } from '../core/store';
import { tr } from '../core/i18n';

type GapHoverState =
  | {
      kind: 'strip';
      imageId: string;
      cutRatio: number;
      cutWorldY: number;
      snapped: boolean;
      x: number;
      width: number;
    }
  | {
      kind: 'gap-handle';
      imageId: string;
      gapId: string;
      worldBottom: number;
      worldTop: number;
      x: number;
      width: number;
    }
  | {
      kind: 'gap-btn';
      action: 'add-200' | 'remove';
      imageId: string;
      gapId: string;
    }
  | null;

interface ActiveGapDrag {
  mode: 'create' | 'resize';
  pageId: string;
  imageId: string;
  gapId: string;
  originPage: BoardPage;
  originImage: BoardImageItem;
  startY: number;
  cutRatio: number;
  cutWorldY: number;
  initialHeight: number;
  colMinX: number;
  colMaxX: number;
  started: boolean;
  lastHeight: number;
  lastDeltaY: number;
  rafPending: boolean;
  latestNextGaps: PdfAnswerGap[];
}

const CREATE_DRAG_THRESHOLD = 8;

let hoverState: GapHoverState = null;
let activeDrag: ActiveGapDrag | null = null;

function findTargetImage(
  page: BoardPage,
  x: number,
  y: number,
  tol = 18,
): BoardImageItem | null {
  // Check top-most PDF images first, then any image
  for (let i = page.images.length - 1; i >= 0; i--) {
    const img = page.images[i];
    if (!isPdfExpandableImage(img)) continue;
    if (
      x >= img.x - tol &&
      x <= img.x + img.width + tol &&
      y >= img.y - tol &&
      y <= img.y + img.height + tol
    ) {
      return img;
    }
  }
  for (let i = page.images.length - 1; i >= 0; i--) {
    const img = page.images[i];
    if (
      x >= img.x - tol &&
      x <= img.x + img.width + tol &&
      y >= img.y - tol &&
      y <= img.y + img.height + tol
    ) {
      return img;
    }
  }
  return null;
}

function getGapActionButtons(
  img: BoardImageItem,
  worldBottom: number,
  invZ: number,
): {
  addBtn: { x: number; y: number; w: number; h: number };
  delBtn: { x: number; y: number; w: number; h: number };
} {
  const btnH = 24 * invZ;
  const addW = 54 * invZ;
  const delW = 28 * invZ;
  const pad = 8 * invZ;
  const y = worldBottom - btnH / 2;
  const delX = img.x + img.width - pad - delW;
  const addX = delX - 6 * invZ - addW;
  return {
    addBtn: { x: addX, y, w: addW, h: btnH },
    delBtn: { x: delX, y, w: delW, h: btnH },
  };
}

function pointInBox(
  px: number,
  py: number,
  box: { x: number; y: number; w: number; h: number },
): boolean {
  return px >= box.x && px <= box.x + box.w && py >= box.y && py <= box.y + box.h;
}

function flushDragPreview(): void {
  if (!activeDrag) return;
  activeDrag.rafPending = false;
  if (!activeDrag.started) return;

  boardStore.previewPdfGapDrag({
    pageId: activeDrag.pageId,
    imageId: activeDrag.imageId,
    originPage: activeDrag.originPage,
    nextGaps: activeDrag.latestNextGaps,
    shiftCutY: activeDrag.cutWorldY,
    shiftDeltaY: activeDrag.lastDeltaY,
    colMinX: activeDrag.colMinX,
    colMaxX: activeDrag.colMaxX,
  });
}

function scheduleDragPreview(): void {
  if (!activeDrag || activeDrag.rafPending) return;
  activeDrag.rafPending = true;
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => flushDragPreview());
  } else {
    flushDragPreview();
  }
}

export const pdfGapPlugin: BoardPlugin = {
  id: 'pdf-gap',
  name: 'Kéo giãn câu hỏi',
  group: 'utility',
  availableOnStudentTV: false,
  cursorStyle: 'ns-resize',

  onPointerDown(event: BoardPointerEvent, ctx: BoardPluginContext): void {
    if (event.button !== 0) return;
    const page = ctx.getPage();
    const zoom = Math.max(0.25, boardStore.getSnapshot().viewport.zoom || 1);
    const invZ = 1 / zoom;
    const img = findTargetImage(page, event.x, event.y, 18 * invZ);
    if (!img) {
      hoverState = null;
      return;
    }

    const layout = computePdfImageLayout(img);

    // 1. Check inline quick action buttons (+200 / remove) on each existing gap
    for (const rect of layout.gapRects) {
      const { addBtn, delBtn } = getGapActionButtons(img, rect.worldBottom, invZ);
      if (pointInBox(event.x, event.y, addBtn)) {
        boardStore.adjustPdfGapHeight(img.id, rect.gap.id, 200, page.id);
        return;
      }
      if (pointInBox(event.x, event.y, delBtn)) {
        boardStore.removePdfGap(img.id, rect.gap.id, page.id);
        return;
      }
    }

    const hit = hitTestPdfImageY(img, event.y, 18 * invZ);
    if (!hit) return;

    const colMinX = img.x - 24;
    const colMaxX = img.x + img.width + 24;

    if (hit.kind === 'gap-handle' || hit.kind === 'gap-body') {
      activeDrag = {
        mode: 'resize',
        pageId: page.id,
        imageId: img.id,
        gapId: hit.gap.id,
        originPage: page,
        originImage: img,
        startY: event.y,
        cutRatio: hit.gap.cutRatio,
        cutWorldY: hit.rect.worldBottom,
        initialHeight: hit.gap.height,
        colMinX,
        colMaxX,
        started: true,
        lastHeight: hit.gap.height,
        lastDeltaY: 0,
        rafPending: false,
        latestNextGaps: [...(img.gaps ?? [])],
      };
      return;
    }

    if (hit.kind === 'strip') {
      const snapped = snapCutRatioToWhitespace(img, hit.cutRatio);
      const cutWorldY = getCutWorldY(img, snapped.cutRatio);
      const gapId = `pdf-gap-${crypto.randomUUID()}`;
      activeDrag = {
        mode: 'create',
        pageId: page.id,
        imageId: img.id,
        gapId,
        originPage: page,
        originImage: img,
        startY: event.y,
        cutRatio: snapped.cutRatio,
        cutWorldY,
        initialHeight: 0,
        colMinX,
        colMaxX,
        started: false,
        lastHeight: 0,
        lastDeltaY: 0,
        rafPending: false,
        latestNextGaps: [...(img.gaps ?? [])],
      };
    }
  },

  onPointerMove(event: BoardPointerEvent, ctx: BoardPluginContext): void {
    const zoom = Math.max(0.25, boardStore.getSnapshot().viewport.zoom || 1);
    const invZ = 1 / zoom;

    if (activeDrag) {
      const dy = event.y - activeDrag.startY;
      if (activeDrag.mode === 'create') {
        if (!activeDrag.started && dy >= CREATE_DRAG_THRESHOLD) {
          activeDrag.started = true;
        }
        if (!activeDrag.started) return;

        const nextHeight = Math.max(24, Math.min(3600, dy));
        const pattern =
          activeDrag.originImage.pdfMeta?.defaultGapPattern ?? DEFAULT_GAP_PATTERN;
        const newGap: PdfAnswerGap = {
          id: activeDrag.gapId,
          cutRatio: activeDrag.cutRatio,
          height: nextHeight,
          pattern,
          lineSpacing: DEFAULT_GAP_LINE_SPACING,
        };
        activeDrag.lastHeight = nextHeight;
        activeDrag.lastDeltaY = nextHeight;
        activeDrag.latestNextGaps = [
          ...(activeDrag.originImage.gaps ?? []),
          newGap,
        ];
        scheduleDragPreview();
      } else {
        const nextHeight = Math.max(0, Math.min(3600, activeDrag.initialHeight + dy));
        const deltaY = nextHeight - activeDrag.initialHeight;
        activeDrag.lastHeight = nextHeight;
        activeDrag.lastDeltaY = deltaY;
        activeDrag.latestNextGaps = (activeDrag.originImage.gaps ?? []).map((g) =>
          g.id === activeDrag!.gapId ? { ...g, height: nextHeight } : g,
        );
        scheduleDragPreview();
      }
      return;
    }

    // Hover state update (for live scissor guide line & handle highlight)
    const page = ctx.getPage();
    const img = findTargetImage(page, event.x, event.y, 18 * invZ);
    if (!img) {
      hoverState = null;
      return;
    }

    const layout = computePdfImageLayout(img);
    for (const rect of layout.gapRects) {
      const { addBtn, delBtn } = getGapActionButtons(img, rect.worldBottom, invZ);
      if (pointInBox(event.x, event.y, addBtn)) {
        hoverState = { kind: 'gap-btn', action: 'add-200', imageId: img.id, gapId: rect.gap.id };
        return;
      }
      if (pointInBox(event.x, event.y, delBtn)) {
        hoverState = { kind: 'gap-btn', action: 'remove', imageId: img.id, gapId: rect.gap.id };
        return;
      }
    }

    const hit = hitTestPdfImageY(img, event.y, 18 * invZ);
    if (!hit) {
      hoverState = null;
      return;
    }

    if (hit.kind === 'gap-handle' || hit.kind === 'gap-body') {
      hoverState = {
        kind: 'gap-handle',
        imageId: img.id,
        gapId: hit.gap.id,
        worldBottom: hit.rect.worldBottom,
        worldTop: hit.rect.worldTop,
        x: img.x,
        width: img.width,
      };
    } else {
      const snapped = snapCutRatioToWhitespace(img, hit.cutRatio);
      hoverState = {
        kind: 'strip',
        imageId: img.id,
        cutRatio: snapped.cutRatio,
        cutWorldY: getCutWorldY(img, snapped.cutRatio),
        snapped: snapped.snapped,
        x: img.x,
        width: img.width,
      };
    }
  },

  onPointerUp(_event: BoardPointerEvent, _ctx: BoardPluginContext): void {
    if (!activeDrag) return;
    const drag = activeDrag;
    activeDrag = null;

    if (!drag.started) return;

    if (drag.mode === 'resize' && drag.lastHeight < 12) {
      // Collapse gap cleanly if dragged all the way shut
      const filtered = (drag.originImage.gaps ?? []).filter(
        (g) => g.id !== drag.gapId,
      );
      boardStore.commitPdfGapDrag({
        pageId: drag.pageId,
        imageId: drag.imageId,
        originPage: drag.originPage,
        nextGaps: filtered,
        shiftCutY: drag.cutWorldY,
        shiftDeltaY: -drag.initialHeight,
        colMinX: drag.colMinX,
        colMaxX: drag.colMaxX,
      });
      return;
    }

    boardStore.commitPdfGapDrag({
      pageId: drag.pageId,
      imageId: drag.imageId,
      originPage: drag.originPage,
      nextGaps: drag.latestNextGaps,
      shiftCutY: drag.cutWorldY,
      shiftDeltaY: drag.lastDeltaY,
      colMinX: drag.colMinX,
      colMaxX: drag.colMaxX,
    });
  },

  onCancel(): void {
    if (activeDrag) {
      const drag = activeDrag;
      activeDrag = null;
      boardStore.cancelPdfGapDrag(drag.pageId, drag.imageId, drag.originPage);
    }
    hoverState = null;
  },

  renderOverlay(ctx2d: CanvasRenderingContext2D, pluginCtx: BoardPluginContext): void {
    // Teacher-only overlay: NEVER rendered on Student TV, Video 1080p, or PDF export
    if (pluginCtx.role !== 'teacher') return;

    const page = pluginCtx.getPage();
    const zoom = Math.max(0.25, boardStore.getSnapshot().viewport.zoom || 1);
    const invZ = 1 / zoom;

    ctx2d.save();

    // 1. Draw interactive resize grip bars on all existing gaps of PDF images
    for (const img of page.images) {
      if (!img.gaps || img.gaps.length === 0) continue;
      const layout = computePdfImageLayout(img);

      for (const rect of layout.gapRects) {
        const isHovered =
          (hoverState?.kind === 'gap-handle' && hoverState.gapId === rect.gap.id) ||
          (activeDrag?.gapId === rect.gap.id);

        // Bottom handle line
        ctx2d.strokeStyle = isHovered ? '#2563eb' : 'rgba(37, 99, 235, 0.55)';
        ctx2d.lineWidth = (isHovered ? 2.5 : 1.5) * invZ;
        ctx2d.beginPath();
        ctx2d.moveTo(img.x, rect.worldBottom);
        ctx2d.lineTo(img.x + img.width, rect.worldBottom);
        ctx2d.stroke();

        // Center grip pill
        const pillW = 148 * invZ;
        const pillH = 24 * invZ;
        const pillX = img.x + img.width / 2 - pillW / 2;
        const pillY = rect.worldBottom - pillH / 2;
        ctx2d.fillStyle = isHovered ? '#2563eb' : 'rgba(15, 23, 42, 0.86)';
        ctx2d.strokeStyle = 'rgba(147, 197, 253, 0.85)';
        ctx2d.lineWidth = 1.2 * invZ;
        ctx2d.beginPath();
        ctx2d.roundRect(pillX, pillY, pillW, pillH, 12 * invZ);
        ctx2d.fill();
        ctx2d.stroke();

        ctx2d.fillStyle = '#ffffff';
        ctx2d.font = `600 ${Math.round(11.5 * invZ)}px system-ui, -apple-system, sans-serif`;
        ctx2d.textAlign = 'center';
        ctx2d.textBaseline = 'middle';
        const label = rect.gap.label
          ? `↕ ${rect.gap.label} · ${Math.round(rect.worldHeight)}px`
          : tr(
              `↕ Kéo giãn · ${Math.round(rect.worldHeight)}px`,
              `↕ Drag · ${Math.round(rect.worldHeight)}px`,
            );
        ctx2d.fillText(label, img.x + img.width / 2, rect.worldBottom);

        // Right-side quick buttons: [+200] and [×]
        const { addBtn, delBtn } = getGapActionButtons(img, rect.worldBottom, invZ);
        const addHover =
          hoverState?.kind === 'gap-btn' &&
          hoverState.gapId === rect.gap.id &&
          hoverState.action === 'add-200';
        const delHover =
          hoverState?.kind === 'gap-btn' &&
          hoverState.gapId === rect.gap.id &&
          hoverState.action === 'remove';

        ctx2d.fillStyle = addHover ? '#1d4ed8' : 'rgba(30, 41, 59, 0.9)';
        ctx2d.beginPath();
        ctx2d.roundRect(addBtn.x, addBtn.y, addBtn.w, addBtn.h, 8 * invZ);
        ctx2d.fill();
        ctx2d.fillStyle = '#93c5fd';
        ctx2d.fillText('+200', addBtn.x + addBtn.w / 2, addBtn.y + addBtn.h / 2);

        ctx2d.fillStyle = delHover ? '#dc2626' : 'rgba(30, 41, 59, 0.9)';
        ctx2d.beginPath();
        ctx2d.roundRect(delBtn.x, delBtn.y, delBtn.w, delBtn.h, 8 * invZ);
        ctx2d.fill();
        ctx2d.fillStyle = '#fca5a5';
        ctx2d.fillText('×', delBtn.x + delBtn.w / 2, delBtn.y + delBtn.h / 2);
      }
    }

    // 2. Draw live scissor guide line when hovering over a PDF strip (not dragging)
    if (!activeDrag && hoverState?.kind === 'strip') {
      const { x, width, cutWorldY, snapped } = hoverState;
      ctx2d.strokeStyle = snapped ? '#10b981' : '#2563eb';
      ctx2d.lineWidth = 2 * invZ;
      ctx2d.setLineDash([8 * invZ, 5 * invZ]);
      ctx2d.beginPath();
      ctx2d.moveTo(x, cutWorldY);
      ctx2d.lineTo(x + width, cutWorldY);
      ctx2d.stroke();
      ctx2d.setLineDash([]);

      const tipText = snapped
        ? tr('✂️ Nhấn kéo xuống tại khe trắng để chừa ô giải', '✂️ Drag down at whitespace to expand space')
        : tr('✂️ Nhấn kéo xuống để tách & chừa ô giải', '✂️ Drag down to split & add answer space');
      ctx2d.font = `600 ${Math.round(11.5 * invZ)}px system-ui, -apple-system, sans-serif`;
      const tw = ctx2d.measureText(tipText).width + 22 * invZ;
      const th = 24 * invZ;
      const tx = x + width / 2 - tw / 2;
      const ty = cutWorldY - th - 6 * invZ;
      ctx2d.fillStyle = snapped ? 'rgba(5, 150, 105, 0.94)' : 'rgba(37, 99, 235, 0.94)';
      ctx2d.beginPath();
      ctx2d.roundRect(tx, ty, tw, th, 10 * invZ);
      ctx2d.fill();

      ctx2d.fillStyle = '#ffffff';
      ctx2d.textAlign = 'center';
      ctx2d.textBaseline = 'middle';
      ctx2d.fillText(tipText, x + width / 2, ty + th / 2);
    }

    ctx2d.restore();
  },
};
