import type { PdfDetectedCut } from './types';
import { MAX_CUT_RATIO, MIN_CUT_RATIO } from './pdfGapEngine';

interface TextLineItem {
  text: string;
  minX: number;
  maxX: number;
  topY: number;
  bottomY: number;
  fontSize: number;
}

/**
 * Scans a rendered PDF page canvas for clean horizontal whitespace bands.
 * Fast (~2-4 ms per page): samples every 4th pixel horizontally to find rows
 * that are > 99.3% white/near-white, then returns the vertical center ratio [0..1]
 * of each contiguous blank band.
 */
export function detectWhitespaceBandsFromCanvas(
  canvas: HTMLCanvasElement,
): { bands: number[]; bandHeightsRatio: number[] } {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width < 16 || canvas.height < 32) {
    return { bands: [], bandHeightsRatio: [] };
  }

  const w = canvas.width;
  const h = canvas.height;
  const imgData = ctx.getImageData(0, 0, w, h).data;

  // Ignore outer 3% horizontal page borders (subtle scan borders/rules)
  const startX = Math.floor(w * 0.03);
  const endX = Math.ceil(w * 0.97);
  const stepX = Math.max(2, Math.floor((endX - startX) / 240));
  const samplesPerRow = Math.max(1, Math.floor((endX - startX) / stepX));
  const maxInkSamples = Math.max(1, Math.floor(samplesPerRow * 0.006));

  const isBlankRow = new Uint8Array(h);
  for (let y = 0; y < h; y++) {
    let inkCount = 0;
    const rowOffset = y * w * 4;
    for (let x = startX; x < endX; x += stepX) {
      const idx = rowOffset + x * 4;
      const r = imgData[idx];
      const g = imgData[idx + 1];
      const b = imgData[idx + 2];
      // Treat pixels darker than light gray (240) as ink
      if (r < 240 || g < 240 || b < 240) {
        inkCount++;
        if (inkCount > maxInkSamples) break;
      }
    }
    if (inkCount <= maxInkSamples) {
      isBlankRow[y] = 1;
    }
  }

  const minBandPx = Math.max(3, Math.floor(h * 0.0035));
  const bands: number[] = [];
  const bandHeightsRatio: number[] = [];

  let runStart = -1;
  for (let y = 0; y <= h; y++) {
    const blank = y < h && isBlankRow[y] === 1;
    if (blank && runStart === -1) {
      runStart = y;
    } else if (!blank && runStart !== -1) {
      const runLen = y - runStart;
      // Skip top & bottom page margins
      if (runStart > h * 0.025 && y < h * 0.975 && runLen >= minBandPx) {
        const centerRatio = (runStart + y) / 2 / h;
        if (centerRatio >= MIN_CUT_RATIO && centerRatio <= MAX_CUT_RATIO) {
          bands.push(centerRatio);
          bandHeightsRatio.push(runLen / h);
        }
      }
      runStart = -1;
    }
  }

  return { bands, bandHeightsRatio };
}

// Vietnamese & English exam question header patterns at line start
const QUESTION_HEADER_RE =
  /^(?:(?:Câu|Cau|Bài|Bai|Question|Problem|Ex(?:ercise)?)\s*\d+\s*(?:[.:)\-–]|$)|(?:Phần|PHẦN|Part)\s*(?:[IVXLCDM]+|\d+)\b)/i;

// Reject false positives (multiple-choice options, page numbers, inline references)
const FALSE_POSITIVE_RE =
  /^(?:[A-D]\s*[.)]|Trang\s+\d+|Page\s+\d+|Đáp\s+án|Hướng\s+dẫn|Lời\s+giải)/i;

function snapAboveToBand(
  targetRatio: number,
  bands: number[],
  maxSearchUp = 0.035,
  maxSearchDown = 0.008,
): number {
  let best = targetRatio;
  let bestScore = Infinity;

  for (const band of bands) {
    const diff = targetRatio - band; // positive means band is ABOVE target
    if (diff >= -maxSearchDown && diff <= maxSearchUp) {
      // Strongly prefer bands slightly above the question header
      const score = diff >= 0 ? diff : Math.abs(diff) * 2.5;
      if (score < bestScore) {
        bestScore = score;
        best = band;
      }
    }
  }
  return Math.max(MIN_CUT_RATIO, Math.min(MAX_CUT_RATIO, best));
}

interface PdfJsTextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
}

interface PdfJsPageLike {
  getTextContent: () => Promise<{ items: unknown[] }>;
}

interface PdfJsViewportLike {
  width: number;
  height: number;
  convertToViewportPoint: (x: number, y: number) => number[];
}

/**
 * Hybrid Question Boundary Detector (100% offline):
 * 1. Scans rendered canvas pixels for clean horizontal whitespace bands (magnetic snap targets).
 * 2. Extracts pdf.js text lines (Unicode NFC normalized, viewport-transformed) to locate
 *    exam question headers (Câu 1, Bài 2, Question 3, ...) and snaps cuts to whitespace bands
 *    just ABOVE each question (creating answer space UNDER the preceding question).
 * 3. For scanned PDFs with no text layer, falls back to major whitespace gaps.
 */
export async function detectPdfQuestionCuts(
  pdfPage: PdfJsPageLike,
  viewport1: PdfJsViewportLike,
  renderedCanvas: HTMLCanvasElement,
): Promise<{
  whitespaceBands: number[];
  detectedCuts: PdfDetectedCut[];
}> {
  const { bands, bandHeightsRatio } = detectWhitespaceBandsFromCanvas(renderedCanvas);
  const pageW = Math.max(1, viewport1.width);
  const pageH = Math.max(1, viewport1.height);

  let rawItems: PdfJsTextItemLike[] = [];
  try {
    const textContent = await pdfPage.getTextContent();
    rawItems = (textContent.items ?? []) as PdfJsTextItemLike[];
  } catch {
    rawItems = [];
  }

  // Group text items into visual lines
  const positioned: Array<{
    str: string;
    x: number;
    y: number;
    width: number;
    fontSize: number;
  }> = [];

  for (const item of rawItems) {
    const rawStr = typeof item.str === 'string' ? item.str.normalize('NFC') : '';
    if (!rawStr.trim() || !Array.isArray(item.transform) || item.transform.length < 6) {
      continue;
    }
    const tx = item.transform[4];
    const ty = item.transform[5];
    const fontSize = Math.max(
      6,
      Math.hypot(item.transform[0], item.transform[1]) || item.height || 10,
    );
    const [vx, vy] = viewport1.convertToViewportPoint(tx, ty);
    positioned.push({
      str: rawStr,
      x: vx,
      y: vy,
      width: typeof item.width === 'number' ? item.width : rawStr.length * fontSize * 0.5,
      fontSize,
    });
  }

  // Sort top-to-bottom, then left-to-right
  positioned.sort((a, b) => a.y - b.y || a.x - b.x);

  const lines: TextLineItem[] = [];
  for (const p of positioned) {
    const prev = lines[lines.length - 1];
    if (prev && Math.abs(p.y - prev.bottomY) <= Math.max(prev.fontSize, p.fontSize) * 0.55) {
      const gapX = p.x - prev.maxX;
      prev.text += (gapX > p.fontSize * 0.25 ? ' ' : '') + p.str;
      prev.minX = Math.min(prev.minX, p.x);
      prev.maxX = Math.max(prev.maxX, p.x + p.width);
      prev.topY = Math.min(prev.topY, p.y - p.fontSize);
      prev.bottomY = Math.max(prev.bottomY, p.y);
    } else {
      lines.push({
        text: p.str,
        minX: p.x,
        maxX: p.x + p.width,
        topY: p.y - p.fontSize,
        bottomY: p.y,
        fontSize: p.fontSize,
      });
    }
  }

  // Match question headers starting near the left margin (rejecting mid-line/right-column noise)
  const questionStarts: Array<{ ratio: number; label: string }> = [];
  for (const line of lines) {
    const trimmed = line.text.trim();
    if (!trimmed || FALSE_POSITIVE_RE.test(trimmed)) continue;
    const topRatio = line.topY / pageH;
    if (topRatio < 0.035 || topRatio > 0.95) continue;
    // Must begin in the left 45% of the page (filters out right-column or centered citations)
    if (line.minX > pageW * 0.45) continue;

    const m = QUESTION_HEADER_RE.exec(trimmed);
    if (m) {
      questionStarts.push({
        ratio: topRatio,
        label: m[0].replace(/[.:)\-–]+$/, '').trim(),
      });
    }
  }

  const detectedCuts: PdfDetectedCut[] = [];

  if (questionStarts.length >= 2) {
    // Insert cuts right ABOVE Question 2, Question 3, ... so each preceding question gets answer space below it
    for (let i = 1; i < questionStarts.length; i++) {
      const prevLabel = questionStarts[i - 1].label;
      const cutRatio = snapAboveToBand(questionStarts[i].ratio, bands);
      const lastCut = detectedCuts[detectedCuts.length - 1];
      if (!lastCut || cutRatio - lastCut.cutRatio >= 0.045) {
        detectedCuts.push({
          cutRatio,
          label: prevLabel,
          confidence: 'high',
        });
      }
    }

    // Also add a cut near the bottom of the last question if there's clean whitespace below it
    const lastContentBottom = lines.reduce((m, l) => Math.max(m, l.bottomY / pageH), 0);
    if (lastContentBottom > 0.2 && lastContentBottom < 0.94) {
      const tailCut = snapAboveToBand(
        Math.min(0.96, lastContentBottom + 0.015),
        bands,
        0.012,
        0.025,
      );
      const lastCut = detectedCuts[detectedCuts.length - 1];
      if (!lastCut || tailCut - lastCut.cutRatio >= 0.05) {
        detectedCuts.push({
          cutRatio: tailCut,
          label: questionStarts[questionStarts.length - 1].label,
          confidence: 'high',
        });
      }
    }
  } else if (positioned.length < 8 && bands.length >= 2) {
    // Scanned PDF fallback: pick major whitespace gaps taller than 1.75x median band height
    const sortedH = [...bandHeightsRatio].sort((a, b) => a - b);
    const medianH = sortedH[Math.floor(sortedH.length / 2)] || 0.008;
    const majorThreshold = Math.max(0.014, medianH * 1.75);

    for (let i = 0; i < bands.length; i++) {
      if (bandHeightsRatio[i] < majorThreshold) continue;
      const ratio = bands[i];
      if (ratio < 0.1 || ratio > 0.92) continue;
      const lastCut = detectedCuts[detectedCuts.length - 1];
      if (!lastCut || ratio - lastCut.cutRatio >= 0.085) {
        detectedCuts.push({
          cutRatio: ratio,
          confidence: 'medium',
        });
      }
    }
  }

  return {
    whitespaceBands: bands,
    detectedCuts,
  };
}
