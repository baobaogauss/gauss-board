import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as pdfjsWorker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { computePageExportRect, renderBoardPageOffscreen } from './pageRenderer';
import { tr } from './i18n';
import {
  DEFAULT_AUTO_GAP_HEIGHT,
  DEFAULT_GAP_LINE_SPACING,
  DEFAULT_GAP_PATTERN,
  withUpdatedPdfGaps,
} from './pdfGapEngine';
import { detectPdfQuestionCuts } from './pdfQuestionDetector';
import {
  BOARD_WIDTH,
  BOARD_HEIGHT,
  type BoardDocument,
  type BoardImageItem,
  type BoardPage,
  type PageBackground,
  type PdfAnswerGap,
  type PdfGapPattern,
  type PdfImportPlacement,
} from './types';

// Bind pdf.js worker handler directly for 100% offline Electron file:// & ASAR compatibility.
(globalThis as unknown as { pdfjsWorker?: unknown }).pdfjsWorker = pdfjsWorker;

const MAX_PDF_RASTER_PIXELS = 8_500_000;

export function parsePageRange(
  spec: string,
  totalPages: number,
): number[] {
  if (!Number.isSafeInteger(totalPages) || totalPages <= 0) {
    return [];
  }

  if (spec.trim() === '') {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const pages = new Set<number>();

  for (const part of spec.split(',')) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part.trim());

    if (!match) {
      continue;
    }

    const start = Number(match[1]);
    const end = match[2] === undefined ? start : Number(match[2]);

    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start > end
    ) {
      continue;
    }

    const clampedStart = Math.max(1, start);
    const clampedEnd = Math.min(totalPages, end);

    for (let page = clampedStart; page <= clampedEnd; page++) {
      pages.add(page);
    }
  }

  return Array.from(pages);
}

export async function inspectPdfBytes(
  data: Uint8Array,
): Promise<{ numPages: number; firstPageAspect: number }> {
  const copy = new Uint8Array(data);
  const loadingTask = pdfjsLib.getDocument({
    data: copy,
    verbosity: pdfjsLib.VerbosityLevel.ERRORS,
  });
  const pdf = await loadingTask.promise;

  try {
    const firstPage = await pdf.getPage(1);
    const viewport = firstPage.getViewport({ scale: 1 });

    return {
      numPages: pdf.numPages,
      firstPageAspect: viewport.width / Math.max(1, viewport.height),
    };
  } finally {
    await loadingTask.destroy();
  }
}

export function computePdfPlacementRect(
  vpWidth: number,
  vpHeight: number,
  placement: PdfImportPlacement,
): { x: number; y: number; width: number; height: number } {
  const safeW = Math.max(1, vpWidth);
  const safeH = Math.max(1, vpHeight);
  const aspect = safeH / safeW;

  if (placement === 'full-width') {
    const width = BOARD_WIDTH - 32; // 1888px full screen width
    const height = width * aspect;
    return { x: 16, y: 76, width, height };
  }

  if (placement === 'split-left') {
    const width = BOARD_WIDTH / 2 - 24; // 936px left half
    const height = width * aspect;
    return { x: 16, y: 76, width, height };
  }

  if (placement === 'split-right') {
    const width = BOARD_WIDTH / 2 - 24; // 936px right half
    const height = width * aspect;
    return { x: BOARD_WIDTH / 2 + 8, y: 76, width, height };
  }

  if (placement === 'left-exam') {
    const maxW = 1040;
    const maxH = BOARD_HEIGHT - 40;
    const scale = Math.min(maxW / safeW, maxH / safeH);
    const width = safeW * scale;
    const height = safeH * scale;
    return {
      x: 24,
      y: Math.round((BOARD_HEIGHT - height) / 2),
      width,
      height,
    };
  }

  // 'center-fit'
  const maxW = BOARD_WIDTH - 48;
  const maxH = BOARD_HEIGHT - 40;
  const scale = Math.min(maxW / safeW, maxH / safeH);
  const width = safeW * scale;
  const height = safeH * scale;
  return {
    x: Math.round((BOARD_WIDTH - width) / 2),
    y: Math.round((BOARD_HEIGHT - height) / 2),
    width,
    height,
  };
}

export async function importPdfToBoardPages(options: {
  data: Uint8Array;
  pageNumbers: number[];
  placement: PdfImportPlacement;
  background?: PageBackground;
  gapPattern?: PdfGapPattern;
  autoExpandQuestions?: boolean;
  autoGapHeight?: number;
  onProgress?: (current: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<BoardPage[]> {
  const copy = new Uint8Array(options.data);
  const loadingTask = pdfjsLib.getDocument({
    data: copy,
    verbosity: pdfjsLib.VerbosityLevel.ERRORS,
  });
  const pdf = await loadingTask.promise;

  const pages: BoardPage[] = [];
  const total = options.pageNumbers.length;
  const defaultPattern: PdfGapPattern = options.gapPattern ?? DEFAULT_GAP_PATTERN;
  const autoGapHeight = Math.max(
    80,
    Math.min(1200, options.autoGapHeight ?? DEFAULT_AUTO_GAP_HEIGHT),
  );

  try {
    for (const [i, pageNumber] of options.pageNumbers.entries()) {
      if (options.signal?.aborted) {
        throw new DOMException(tr('Đã hủy nhập PDF.', 'PDF import canceled.'), 'AbortError');
      }

      const pdfPage = await pdf.getPage(pageNumber);
      const vp1 = pdfPage.getViewport({ scale: 1 });
      const rect = computePdfPlacementRect(vp1.width, vp1.height, options.placement);

      // Sharp DPI budget proportional to display width, safely capped by pixel area
      let renderScale = Math.min(
        3.6,
        Math.max(1.6, (rect.width * 1.25) / Math.max(1, vp1.width)),
      );
      const estPixels = vp1.width * renderScale * vp1.height * renderScale;
      if (estPixels > MAX_PDF_RASTER_PIXELS) {
        renderScale *= Math.sqrt(MAX_PDF_RASTER_PIXELS / estPixels);
      }

      const viewport = pdfPage.getViewport({ scale: renderScale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);

      const canvasContext = canvas.getContext('2d');

      if (!canvasContext) {
        throw new Error(
          tr(
            'Không thể khởi tạo canvas để nhập PDF.',
            'Unable to initialize canvas for PDF import.',
          ),
        );
      }

      canvasContext.fillStyle = '#ffffff';
      canvasContext.fillRect(0, 0, canvas.width, canvas.height);

      const renderContext = {
        canvas,
        viewport,
        background: '#ffffff',
        intent: 'print',
      };

      await pdfPage.render(renderContext).promise;

      if (options.signal?.aborted) {
        canvas.width = 1;
        canvas.height = 1;
        throw new DOMException(tr('Đã hủy nhập PDF.', 'PDF import canceled.'), 'AbortError');
      }

      // Detect whitespace bands & exam question cuts offline before releasing canvas
      const { whitespaceBands, detectedCuts } = await detectPdfQuestionCuts(
        pdfPage,
        vp1,
        canvas,
      );

      const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
      // Release scratch bitmap memory immediately
      canvas.width = 1;
      canvas.height = 1;

      let image: BoardImageItem = {
        id: `pdf-image-${crypto.randomUUID()}`,
        src: dataUrl,
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        pdfMeta: {
          isPdfPage: true,
          baseHeight: rect.height,
          placement: options.placement,
          whitespaceBands,
          detectedCuts,
          defaultGapPattern: defaultPattern,
        },
        gaps: [],
      };

      if (options.autoExpandQuestions && detectedCuts.length > 0) {
        const autoGaps: PdfAnswerGap[] = detectedCuts.map((cut) => ({
          id: `pdf-gap-${crypto.randomUUID()}`,
          cutRatio: cut.cutRatio,
          height: autoGapHeight,
          pattern: defaultPattern,
          lineSpacing: DEFAULT_GAP_LINE_SPACING,
          label: cut.label,
        }));
        image = withUpdatedPdfGaps(image, autoGaps);
      }

      pages.push({
        id: `pdf-page-${crypto.randomUUID()}`,
        background: options.background ?? 'white',
        images: [image],
        strokes: [],
        geometryObjects: [],
        latexNodes: [],
      });

      options.onProgress?.(i + 1, total);
    }

    return pages;
  } finally {
    await loadingTask.destroy();
  }
}

async function canvasToJpegBytes(
  canvas: HTMLCanvasElement,
): Promise<Uint8Array> {
  if (typeof canvas.toBlob === 'function') {
    try {
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, 'image/jpeg', 0.92);
      });

      if (blob) {
        return new Uint8Array(await blob.arrayBuffer());
      }
    } catch {
      // Fall back to data URL encoding.
    }
  }

  const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const binary = atob(base64);

  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function toPdfSearchableAscii(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, (m) => (m === 'đ' ? 'd' : 'D'))
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function exportDocumentToPdfBytes(
  document: BoardDocument,
  onProgress?: (current: number, total: number) => void,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const total = document.pages.length;

  for (const [i, page] of document.pages.entries()) {
    const exportRect = computePageExportRect(page, true);
    const contentW = Math.max(1, exportRect.maxX - exportRect.minX);
    const contentH = Math.max(1, exportRect.maxY - exportRect.minY);
    const aspectHOverW = contentH / contentW;

    // Keep standard 16:9 (960x540pt) for normal slides; use continuous tall page for expanded exam PDFs
    const isTallExam = aspectHOverW > 0.72;
    const pdfW = 960;
    const pdfH = isTallExam
      ? Math.max(540, Math.min(4800, Math.round(pdfW * aspectHOverW)))
      : 540;

    const renderW = BOARD_WIDTH;
    const renderH = isTallExam
      ? Math.max(BOARD_HEIGHT, Math.min(6400, Math.round(renderW * (pdfH / pdfW))))
      : BOARD_HEIGHT;

    const canvas = await renderBoardPageOffscreen(page, {
      width: renderW,
      height: renderH,
      fitToContent: true,
    });

    const jpgBytes = await canvasToJpegBytes(canvas);
    canvas.width = 1;
    canvas.height = 1;

    const jpgImage = await pdfDoc.embedJpg(jpgBytes);
    const pdfPage = pdfDoc.addPage([pdfW, pdfH]);

    pdfPage.drawImage(jpgImage, {
      x: 0,
      y: 0,
      width: pdfW,
      height: pdfH,
    });

    // Embed invisible searchable text layer for LaTeX & Algebra/BBT equations (Ctrl+F in PDF viewers!)
    const scale = Math.min(pdfW / contentW, pdfH / contentH);
    const offX = (pdfW - contentW * scale) / 2 - exportRect.minX * scale;
    const offY = (pdfH - contentH * scale) / 2 - exportRect.minY * scale;

    const drawSearchText = (raw: string, worldX: number, worldY: number) => {
      const text = toPdfSearchableAscii(raw).slice(0, 180);
      if (!text) return;
      const px = Math.max(4, Math.min(pdfW - 20, worldX * scale + offX));
      const py = Math.max(6, Math.min(pdfH - 12, pdfH - (worldY * scale + offY)));
      try {
        pdfPage.drawText(text, {
          x: px,
          y: py,
          size: 9,
          font: helvetica,
          color: rgb(0, 0, 0),
          opacity: 0,
        });
      } catch {
        // ignore unsupported glyph edge cases
      }
    };

    for (const node of page.latexNodes) {
      drawSearchText(node.rawSourceText || node.tex, node.x, node.y + 18);
    }
    for (const geo of page.geometryObjects) {
      if (geo.kind === 'variation-table') {
        drawSearchText(`y = ${geo.expr}`, geo.x + 12, geo.y + 20);
      } else if (geo.kind === 'axes-graph') {
        const exprs = geo.functions.map((f) => f.expr).join('; ');
        if (exprs) drawSearchText(exprs, geo.originX - 80, geo.originY - 80);
      } else if (geo.kind === 'inequality-system') {
        const exprs = geo.inequalities.map((inq) => inq.raw).join('; ');
        if (exprs) drawSearchText(exprs, geo.originX - 80, geo.originY - 80);
      }
    }

    onProgress?.(i + 1, total);
  }

  return await pdfDoc.save();
}
