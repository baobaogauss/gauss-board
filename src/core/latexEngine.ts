import katex from 'katex';
import katexCssRaw from 'katex/dist/katex.min.css?raw';

import amsRegular from 'katex/dist/fonts/KaTeX_AMS-Regular.woff2?inline';
import caligraphicBold from 'katex/dist/fonts/KaTeX_Caligraphic-Bold.woff2?inline';
import caligraphicRegular from 'katex/dist/fonts/KaTeX_Caligraphic-Regular.woff2?inline';
import frakturBold from 'katex/dist/fonts/KaTeX_Fraktur-Bold.woff2?inline';
import frakturRegular from 'katex/dist/fonts/KaTeX_Fraktur-Regular.woff2?inline';
import mainBold from 'katex/dist/fonts/KaTeX_Main-Bold.woff2?inline';
import mainBoldItalic from 'katex/dist/fonts/KaTeX_Main-BoldItalic.woff2?inline';
import mainItalic from 'katex/dist/fonts/KaTeX_Main-Italic.woff2?inline';
import mainRegular from 'katex/dist/fonts/KaTeX_Main-Regular.woff2?inline';
import mathBoldItalic from 'katex/dist/fonts/KaTeX_Math-BoldItalic.woff2?inline';
import mathItalic from 'katex/dist/fonts/KaTeX_Math-Italic.woff2?inline';
import sansSerifBold from 'katex/dist/fonts/KaTeX_SansSerif-Bold.woff2?inline';
import sansSerifItalic from 'katex/dist/fonts/KaTeX_SansSerif-Italic.woff2?inline';
import sansSerifRegular from 'katex/dist/fonts/KaTeX_SansSerif-Regular.woff2?inline';
import scriptRegular from 'katex/dist/fonts/KaTeX_Script-Regular.woff2?inline';
import size1Regular from 'katex/dist/fonts/KaTeX_Size1-Regular.woff2?inline';
import size2Regular from 'katex/dist/fonts/KaTeX_Size2-Regular.woff2?inline';
import size3Regular from 'katex/dist/fonts/KaTeX_Size3-Regular.woff2?inline';
import size4Regular from 'katex/dist/fonts/KaTeX_Size4-Regular.woff2?inline';
import typewriterRegular from 'katex/dist/fonts/KaTeX_Typewriter-Regular.woff2?inline';
import handwritingVn from '../assets/fonts/patrick-hand-vn.woff2?inline';
import handwritingLatin from '../assets/fonts/patrick-hand-latin.woff2?inline';

import type { LatexItem } from './types';
import { drawHandwritingPenTip } from './tutor/visualEffectsEngine';

export interface InkLine {
  y0: number;
  y1: number;
  x0: number;
  x1: number;
  inkWidth: number;
  baselineY: number;
}

export interface LatexRenderEntry {
  img: HTMLImageElement;
  ready: boolean;
  failed: boolean;
  width: number;
  height: number;
  inkLines: InkLine[];
  prefixWidths: number[];
  totalInkWidth: number;
}

interface LatexRenderState {
  promise: Promise<LatexRenderEntry>;
  callbacks: Set<() => void>;
}

interface LatexPreview {
  ok: boolean;
  html: string;
  error: string | null;
}

interface RowBand {
  y0: number;
  y1: number;
  baselineY: number;
}

interface LatexSize {
  width: number;
  height: number;
  rowBands: RowBand[];
}

const CACHE_LIMIT = 400;
const RASTER_SCALE = 2;
const MIN_WIDTH = 48;
const MIN_HEIGHT = 36;
const STYLE_ID = 'gauss-board-katex-embedded';

export type InlineLatexAlign = 'left' | 'center' | 'right';
export type InlineLatexBaseline = 'top' | 'middle' | 'bottom';

export interface InlineLatexRequest {
  tex: string;
  fontSize: number;
  color: string;
  displayMode?: boolean;
}

const embeddedFonts: Readonly<Record<string, string>> = {
  'KaTeX_AMS-Regular': amsRegular,
  'KaTeX_Caligraphic-Bold': caligraphicBold,
  'KaTeX_Caligraphic-Regular': caligraphicRegular,
  'KaTeX_Fraktur-Bold': frakturBold,
  'KaTeX_Fraktur-Regular': frakturRegular,
  'KaTeX_Main-Bold': mainBold,
  'KaTeX_Main-BoldItalic': mainBoldItalic,
  'KaTeX_Main-Italic': mainItalic,
  'KaTeX_Main-Regular': mainRegular,
  'KaTeX_Math-BoldItalic': mathBoldItalic,
  'KaTeX_Math-Italic': mathItalic,
  'KaTeX_SansSerif-Bold': sansSerifBold,
  'KaTeX_SansSerif-Italic': sansSerifItalic,
  'KaTeX_SansSerif-Regular': sansSerifRegular,
  'KaTeX_Script-Regular': scriptRegular,
  'KaTeX_Size1-Regular': size1Regular,
  'KaTeX_Size2-Regular': size2Regular,
  'KaTeX_Size3-Regular': size3Regular,
  'KaTeX_Size4-Regular': size4Regular,
  'KaTeX_Typewriter-Regular': typewriterRegular,
};

const renderCache = new Map<string, LatexRenderEntry>();
const renderStates = new WeakMap<LatexRenderEntry, LatexRenderState>();

let embeddedKatexCss: string | undefined;
let fontsReadyPromise: Promise<void> | undefined;

function getEmbeddedKatexCss(): string {
  if (embeddedKatexCss !== undefined) {
    return embeddedKatexCss;
  }

  const css = katexCssRaw
    .replace(
      /url\(\s*(['"]?)(?:\.\/)?fonts\/(KaTeX_[\w-]+)\.woff2\1\s*\)/g,
      (_match: string, _quote: string, fontName: string): string => {
        const dataUri = embeddedFonts[fontName];

        if (!dataUri || !dataUri.startsWith('data:')) {
          throw new Error(`Missing embedded KaTeX font: ${fontName}`);
        }

        return `url("${dataUri}")`;
      },
    )
    .replace(
      /,\s*url\(\s*['"]?(?:\.\/)?fonts\/KaTeX_[\w-]+\.(?:woff|ttf)['"]?\s*\)\s*(?:format\([^)]*\))?/gi,
      '',
    )
    .replace(/\/\*#\s*sourceMappingURL=[\s\S]*?\*\//g, '');

  embeddedKatexCss = `${css}

@font-face {
  font-family: 'GaussHandwriting';
  font-style: normal;
  font-weight: 400;
  src: url("${handwritingVn}") format("woff2");
  unicode-range: U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB;
}

@font-face {
  font-family: 'GaussHandwriting';
  font-style: normal;
  font-weight: 400;
  src: url("${handwritingLatin}") format("woff2");
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD;
}

.katex-handwriting .katex,
.katex-handwriting .katex .text,
.katex-handwriting .katex .mord,
.katex-handwriting .katex .mathnormal,
.katex-handwriting .katex .textbf,
.katex-handwriting .katex .mathrm {
  font-family: 'GaussHandwriting', 'Segoe Print', 'Comic Sans MS', cursive !important;
  letter-spacing: 0.02em;
}

.katex-measure-box {
  display: inline-block;
  box-sizing: content-box;
  margin: 0;
  padding: 0;
  border: 0;
  white-space: nowrap;
  vertical-align: top;
}

.katex-measure-box > .katex-display {
  display: inline-block !important;
  margin: 0 !important;
  padding: 0;
}
`;

  return embeddedKatexCss;
}

function ensureKatexFonts(): Promise<void> {
  if (fontsReadyPromise) {
    return fontsReadyPromise;
  }

  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');

    style.id = STYLE_ID;
    style.textContent = getEmbeddedKatexCss();

    (document.head ?? document.documentElement).appendChild(style);
  }

  // Start loading every embedded font so subsequent measurements
  // use the actual KaTeX font metrics.
  const fontLoads = Object.keys(embeddedFonts).map((fontName) => {
    const separator = fontName.lastIndexOf('-');
    const family = fontName.slice(0, separator);
    const variant = fontName.slice(separator + 1);

    const style = variant.includes('Italic') ? 'italic' : 'normal';
    const weight = variant.includes('Bold') ? 700 : 400;

    return document.fonts
      .load(`${style} ${weight} 16px "${family}"`)
      .catch(() => undefined);
  });

  fontsReadyPromise = Promise.all(fontLoads).then(() => undefined);

  return fontsReadyPromise;
}

function normalizeFontSize(fontSize: number): number {
  return Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 24;
}

function getPadding(fontSize: number): { padX: number; padY: number } {
  return {
    padX: Math.max(18, Math.round(fontSize * 0.35)),
    padY: Math.max(14, Math.round(fontSize * 0.28)),
  };
}

function getCacheKey(node: LatexItem): string {
  return `${node.tex}\0${node.fontSize}\0${node.color}\0${node.renderStyle ?? 'latex'}\0${node.boxWidth ?? ''}`;
}

function getCachedEntry(key: string): LatexRenderEntry | undefined {
  const entry = renderCache.get(key);

  if (entry) {
    // Move recently accessed entries to the end of the LRU cache.
    renderCache.delete(key);
    renderCache.set(key, entry);
  }

  return entry;
}

function cacheEntry(key: string, entry: LatexRenderEntry): void {
  renderCache.set(key, entry);

  while (renderCache.size > CACHE_LIMIT) {
    const oldest = renderCache.keys().next();

    if (oldest.done) {
      break;
    }

    renderCache.delete(oldest.value);
  }
}

export function renderLatexPreviewHtml(tex: string): {
  ok: boolean;
  html: string;
  error: string | null;
} {
  try {
    if (typeof document !== 'undefined') {
      void ensureKatexFonts();
    }

    const html = katex.renderToString(tex, {
      displayMode: true,
      output: 'html',
      throwOnError: true,
      trust: false,
      strict: 'ignore',
    });

    return {
      ok: true,
      html,
      error: null,
    };
  } catch (error: unknown) {
    return {
      ok: false,
      html: '',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function createMeasureBox(
  preview: LatexPreview,
  tex: string,
  fontSize: number,
  renderStyle?: 'latex' | 'handwriting',
): HTMLDivElement {
  const box = document.createElement('div');

  box.className =
    renderStyle === 'handwriting'
      ? 'katex-measure-box katex-handwriting'
      : 'katex-measure-box';
  box.style.fontSize = `${fontSize}px`;
  box.style.fontFamily = 'sans-serif';
  box.style.fontWeight = 'normal';
  box.style.fontStyle = 'normal';
  box.style.lineHeight = 'normal';
  box.style.letterSpacing = 'normal';
  box.style.whiteSpace = 'nowrap';

  if (preview.ok) {
    box.innerHTML = preview.html;
  } else {
    box.textContent = tex;
  }

  return box;
}

function extractDomRowBands(
  box: HTMLDivElement,
  boxRect: DOMRect,
  padY: number,
  totalHeight: number,
): RowBand[] {
  // Inspect top-level KaTeX aligned table column (.mtable > .col-align-l) to get
  // exact row boxes even when a row contains a tall \frac{1}{2} fraction!
  const cols = Array.from(box.querySelectorAll('.mtable .col-align-l'));
  let bestRows: HTMLElement[] = [];

  for (const col of cols) {
    // Skip nested tables inside cases/matrices by checking closest .mtable depth
    const parentTable = col.closest('.mtable');
    if (parentTable?.parentElement?.closest('.mtable')) continue;
    const vlist = col.querySelector(':scope > .vlist-t > .vlist-r > .vlist');
    if (!vlist) continue;
    const directSpans = Array.from(vlist.children).filter(
      (el): el is HTMLElement =>
        el instanceof HTMLElement &&
        el.tagName === 'SPAN' &&
        !el.classList.contains('vlist-s'),
    );
    if (directSpans.length > bestRows.length) {
      bestRows = directSpans;
    }
  }

  if (bestRows.length >= 2) {
    const rawBands = bestRows
      .map((rowEl) => {
        // KaTeX positions each aligned row via an outer 0-height span; the visible glyphs sit in its last child (.mord)
        const contentEl =
          (rowEl.lastElementChild instanceof HTMLElement
            ? rowEl.lastElementChild
            : rowEl);
        const r = contentEl.getBoundingClientRect();
        if (r.height < 2) return null;
        const y0 = Math.max(0, r.top - boxRect.top + padY);
        const y1 = Math.min(totalHeight, r.bottom - boxRect.top + padY);
        return {
          y0,
          y1,
          baselineY: y0 + (y1 - y0) * 0.56,
        };
      })
      .filter((b): b is RowBand => Boolean(b))
      .sort((a, b) => a.y0 - b.y0);

    if (rawBands.length >= 2) {
      return rawBands;
    }
  }

  return [
    {
      y0: 0,
      y1: totalHeight,
      baselineY: totalHeight * 0.54,
    },
  ];
}

function measureRenderedSize(
  preview: LatexPreview,
  tex: string,
  fontSize: number,
  renderStyle?: 'latex' | 'handwriting',
  boxWidth?: number,
): LatexSize {
  void ensureKatexFonts();

  const size = normalizeFontSize(fontSize);
  const { padX, padY } = getPadding(size);

  const container = document.createElement('div');

  Object.assign(container.style, {
    position: 'fixed',
    left: '-99999px',
    top: '-99999px',
    visibility: 'hidden',
    pointerEvents: 'none',
    whiteSpace: 'nowrap',
    display: 'inline-block',
    width: 'max-content',
    height: 'auto',
    margin: '0',
    padding: '0',
    border: '0',
    fontSize: `${size}px`,
    fontFamily: 'sans-serif',
    lineHeight: 'normal',
  });

  container.setAttribute('aria-hidden', 'true');

  const box = createMeasureBox(preview, tex, size, renderStyle);

  container.appendChild(box);
  (document.body ?? document.documentElement).appendChild(container);

  try {
    const rect = box.getBoundingClientRect();
    const naturalW = Math.max(MIN_WIDTH, Math.ceil(rect.width + padX * 2));
    const width =
      typeof boxWidth === 'number' && Number.isFinite(boxWidth)
        ? Math.max(naturalW, Math.round(boxWidth))
        : naturalW;
    const height = Math.max(MIN_HEIGHT, Math.ceil(rect.height + padY * 2));
    const rowBands = extractDomRowBands(box, rect, padY, height);

    return {
      width,
      height,
      rowBands,
    };
  } finally {
    container.remove();
  }
}

export function measureLatexSize(
  tex: string,
  fontSize: number,
  renderStyle?: 'latex' | 'handwriting',
  boxWidth?: number,
): { width: number; height: number } {
  const preview = renderLatexPreviewHtml(tex);
  const s = measureRenderedSize(preview, tex, fontSize, renderStyle, boxWidth);
  return { width: s.width, height: s.height };
}

export function getLatexBounds(node: LatexItem): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const entry = getCachedEntry(getCacheKey(node));
  const size =
    entry ?? measureLatexSize(node.tex, node.fontSize, node.renderStyle, node.boxWidth);

  return {
    x: node.x,
    y: node.y,
    width: size.width,
    height: size.height,
  };
}

function escapeXmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildLatexSvg(
  node: LatexItem,
  preview: LatexPreview,
  width: number,
  height: number,
): string {
  const fontSize = normalizeFontSize(node.fontSize);

  const wrapper = document.createElementNS(
    'http://www.w3.org/1999/xhtml',
    'div',
  );
  if (node.renderStyle === 'handwriting') {
    wrapper.setAttribute('class', 'katex-handwriting');
  }

  const { padX } = getPadding(fontSize);
  const leftAligned = Boolean(node.boxWidth || node.tutorTag);

  Object.assign(wrapper.style, {
    width: `${width}px`,
    height: `${height}px`,
    boxSizing: 'border-box',
    display: 'flex',
    alignItems: 'center',
    justifyContent: leftAligned ? 'flex-start' : 'center',
    paddingLeft: leftAligned ? `${padX}px` : '0',
    margin: '0',
    paddingTop: '0',
    paddingRight: '0',
    paddingBottom: '0',
    border: '0',
    background: 'transparent',
    color: node.color,
    fontSize: `${fontSize}px`,
    fontFamily: 'sans-serif',
    fontWeight: 'normal',
    fontStyle: 'normal',
    lineHeight: 'normal',
    whiteSpace: 'nowrap',
    overflow: 'visible',
  });

  const box = createMeasureBox(preview, node.tex, fontSize, node.renderStyle);

  box.style.flexShrink = '0';
  wrapper.appendChild(box);

  // Serialize the XHTML and any nested KaTeX SVG elements as valid XML.
  const xhtml = new XMLSerializer().serializeToString(wrapper);
  const css = escapeXmlText(getEmbeddedKatexCss());

  return `
<svg xmlns="http://www.w3.org/2000/svg"
     width="${width * RASTER_SCALE}"
     height="${height * RASTER_SCALE}"
     viewBox="0 0 ${width} ${height}">
  <style type="text/css">${css}</style>
  <foreignObject x="0" y="0" width="${width}" height="${height}">
    ${xhtml}
  </foreignObject>
</svg>`;
}

function loadRasterImage(
  img: HTMLImageElement,
  svg: string,
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const finish = (success: boolean): void => {
      img.onload = null;
      img.onerror = null;

      resolve(success);
    };

    img.onload = () => finish(img.naturalWidth > 0);
    img.onerror = () => finish(false);

    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

let sharedScanCanvas: HTMLCanvasElement | null = null;

function buildPrefixWidths(lines: InkLine[]): { prefixWidths: number[]; totalInkWidth: number } {
  const prefixWidths: number[] = [0];
  let acc = 0;
  for (const line of lines) {
    acc += Math.max(1, line.inkWidth);
    prefixWidths.push(acc);
  }
  return { prefixWidths, totalInkWidth: acc };
}

/**
 * 1-pass pixel alpha scanner on the 2x rasterized KaTeX image:
 * Combines DOM-measured row bands (so tall fractions like \frac{1}{2} never get split)
 * with exact per-scanline occupied pixel extrema to find [x0, x1, y0, y1, baselineY]
 * of EVERY visual line. The pen stops at the EXACT last ink pixel — zero air-writing!
 */
function scanInkLines(
  img: HTMLImageElement,
  logicalWidth: number,
  logicalHeight: number,
  rowBands: RowBand[],
): { inkLines: InkLine[]; prefixWidths: number[]; totalInkWidth: number } {
  const fallbackLines: InkLine[] = rowBands.map((b) => ({
    y0: b.y0,
    y1: b.y1,
    x0: 0,
    x1: logicalWidth,
    inkWidth: Math.max(1, logicalWidth),
    baselineY: b.baselineY,
  }));

  if (
    typeof document === 'undefined' ||
    img.naturalWidth <= 0 ||
    img.naturalHeight <= 0 ||
    logicalWidth <= 0 ||
    logicalHeight <= 0
  ) {
    return { inkLines: fallbackLines, ...buildPrefixWidths(fallbackLines) };
  }

  try {
    const natW = img.naturalWidth;
    const natH = img.naturalHeight;
    if (!sharedScanCanvas) {
      sharedScanCanvas = document.createElement('canvas');
    }
    if (sharedScanCanvas.width !== natW || sharedScanCanvas.height !== natH) {
      sharedScanCanvas.width = natW;
      sharedScanCanvas.height = natH;
    }
    const sctx = sharedScanCanvas.getContext('2d', { willReadFrequently: true });
    if (!sctx) {
      return { inkLines: fallbackLines, ...buildPrefixWidths(fallbackLines) };
    }

    sctx.clearRect(0, 0, natW, natH);
    sctx.drawImage(img, 0, 0, natW, natH);
    const data = sctx.getImageData(0, 0, natW, natH).data;

    const rowMinX = new Int32Array(natH);
    const rowMaxX = new Int32Array(natH);
    rowMinX.fill(-1);
    rowMaxX.fill(-1);

    for (let y = 0; y < natH; y += 1) {
      const rowOff = y * natW * 4;
      let first = -1;
      let last = -1;
      for (let x = 0; x < natW; x += 1) {
        if (data[rowOff + x * 4 + 3]! > 14) {
          if (first < 0) first = x;
          last = x;
        }
      }
      rowMinX[y] = first;
      rowMaxX[y] = last;
    }

    const scaleX = natW / logicalWidth;
    const scaleY = natH / logicalHeight;

    // Refine boundaries between adjacent DOM bands to the nearest empty scanline gap
    const cutYs: number[] = [0];
    for (let i = 0; i < rowBands.length - 1; i += 1) {
      const midLogical = (rowBands[i]!.y1 + rowBands[i + 1]!.y0) / 2;
      const midPy = Math.max(0, Math.min(natH - 1, Math.round(midLogical * scaleY)));
      let bestPy = midPy;
      const searchR = Math.round(6 * scaleY);
      for (let d = 0; d <= searchR; d += 1) {
        if (midPy - d >= 0 && rowMinX[midPy - d] === -1) {
          bestPy = midPy - d;
          break;
        }
        if (midPy + d < natH && rowMinX[midPy + d] === -1) {
          bestPy = midPy + d;
          break;
        }
      }
      cutYs.push(bestPy);
    }
    cutYs.push(natH);

    const inkLines: InkLine[] = [];
    for (let i = 0; i < rowBands.length; i += 1) {
      const bandTop = Math.max(0, cutYs[i]!);
      const bandBot = Math.min(natH, cutYs[i + 1]!);
      let minX = natW;
      let maxX = -1;
      let firstY = -1;
      let lastY = -1;
      for (let y = bandTop; y < bandBot; y += 1) {
        const rx0 = rowMinX[y]!;
        if (rx0 >= 0) {
          if (firstY < 0) firstY = y;
          lastY = y;
          if (rx0 < minX) minX = rx0;
          if (rowMaxX[y]! > maxX) maxX = rowMaxX[y]!;
        }
      }
      if (maxX >= minX && firstY >= 0) {
        const lx0 = minX / scaleX;
        const lx1 = (maxX + 1) / scaleX;
        const ly0 = firstY / scaleY;
        const ly1 = (lastY + 1) / scaleY;
        inkLines.push({
          y0: ly0,
          y1: ly1,
          x0: lx0,
          x1: lx1,
          inkWidth: Math.max(1, lx1 - lx0),
          baselineY: ly0 + (ly1 - ly0) * 0.56,
        });
      }
    }

    if (inkLines.length === 0) {
      return { inkLines: [], prefixWidths: [0], totalInkWidth: 0 };
    }
    return { inkLines, ...buildPrefixWidths(inkLines) };
  } catch {
    return { inkLines: fallbackLines, ...buildPrefixWidths(fallbackLines) };
  }
}

async function rasterizeLatex(
  node: LatexItem,
  preview: LatexPreview,
  entry: LatexRenderEntry,
): Promise<void> {
  try {
    // Synchronous measurements may occur before fonts finish loading.
    // Measure again with the loaded fonts before creating the final SVG.
    await ensureKatexFonts();

    const size = measureRenderedSize(
      preview,
      node.tex,
      node.fontSize,
      node.renderStyle,
      node.boxWidth,
    );

    entry.width = size.width;
    entry.height = size.height;

    if (!preview.ok) {
      entry.failed = true;
      return;
    }

    const svg = buildLatexSvg(
      node,
      preview,
      entry.width,
      entry.height,
    );

    const loaded = await loadRasterImage(entry.img, svg);

    if (loaded) {
      const scanned = scanInkLines(entry.img, entry.width, entry.height, size.rowBands);
      entry.inkLines = scanned.inkLines;
      entry.prefixWidths = scanned.prefixWidths;
      entry.totalInkWidth = scanned.totalInkWidth;
    }

    entry.ready = loaded;
    entry.failed = !loaded;
  } catch {
    entry.ready = false;
    entry.failed = true;

    entry.img.onload = null;
    entry.img.onerror = null;
  }
}

export function getOrRasterizeLatex(
  node: LatexItem,
  onReady?: () => void,
): LatexRenderEntry {
  const key = getCacheKey(node);
  const cached = getCachedEntry(key);

  if (cached) {
    if (onReady && !cached.ready && !cached.failed) {
      renderStates.get(cached)?.callbacks.add(onReady);
    }

    return cached;
  }

  const preview = renderLatexPreviewHtml(node.tex);
  const size = measureRenderedSize(
    preview,
    node.tex,
    node.fontSize,
    node.renderStyle,
    node.boxWidth,
  );
  const initialLines: InkLine[] = size.rowBands.map((b) => ({
    y0: b.y0,
    y1: b.y1,
    x0: 0,
    x1: size.width,
    inkWidth: Math.max(1, size.width),
    baselineY: b.baselineY,
  }));
  const initPrefix = buildPrefixWidths(initialLines);

  const entry: LatexRenderEntry = {
    img: new Image(),
    ready: false,
    failed: false,
    width: size.width,
    height: size.height,
    inkLines: initialLines,
    prefixWidths: initPrefix.prefixWidths,
    totalInkWidth: initPrefix.totalInkWidth,
  };

  const callbacks = new Set<() => void>();

  if (onReady) {
    callbacks.add(onReady);
  }

  // Capture the render inputs while asynchronous font loading is pending.
  const renderNode = { ...node };

  const promise = rasterizeLatex(renderNode, preview, entry).then(() => {
    for (const callback of callbacks) {
      try {
        callback();
      } catch (error: unknown) {
        console.error('Gauss Board LaTeX render callback failed', error);
      }
    }

    callbacks.clear();

    return entry;
  });

  renderStates.set(entry, {
    promise,
    callbacks,
  });

  cacheEntry(key, entry);

  return entry;
}

export function ensureLatexNodeReady(
  node: LatexItem,
): Promise<LatexRenderEntry> {
  const entry = getOrRasterizeLatex(node);

  return renderStates.get(entry)?.promise ?? Promise.resolve(entry);
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));

  ctx.beginPath();

  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);

  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(
    x + width,
    y + height,
    x + width - r,
    y + height,
  );

  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);

  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);

  ctx.closePath();
}

function drawLatexBackground(
  ctx: CanvasRenderingContext2D,
  node: LatexItem,
  entry: LatexRenderEntry,
  isDarkBg: boolean,
): void {
  roundedRectPath(
    ctx,
    node.x,
    node.y,
    entry.width,
    entry.height,
    12,
  );

  ctx.fillStyle = isDarkBg
    ? 'rgba(15, 23, 42, 0.72)'
    : 'rgba(248, 250, 252, 0.92)';

  ctx.strokeStyle = isDarkBg
    ? 'rgba(148, 163, 184, 0.35)'
    : 'rgba(148, 163, 184, 0.45)';

  ctx.lineWidth = 1;
  ctx.setLineDash([]);

  ctx.fill();
  ctx.stroke();
}

function drawLatexFallback(
  ctx: CanvasRenderingContext2D,
  node: LatexItem,
  entry: LatexRenderEntry,
): void {
  const fontSize = normalizeFontSize(node.fontSize);
  const { padX } = getPadding(fontSize);

  ctx.font = `${fontSize}px sans-serif`;
  ctx.fillStyle = node.color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillText(
    node.tex,
    node.x + entry.width / 2,
    node.y + entry.height / 2,
    Math.max(1, entry.width - padX * 2),
  );
}

export function renderLatexLayer(
  ctx: CanvasRenderingContext2D,
  nodes: readonly LatexItem[],
  isDarkBg: boolean,
  onAssetReady?: () => void,
  skipNodeIds?: ReadonlySet<string>,
): void {
  ctx.save();

  try {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    for (const node of nodes) {
      if (skipNodeIds?.has(node.id)) continue;
      const entry = getOrRasterizeLatex(node, onAssetReady);

      if (node.bgMode === 'soft' || entry.failed) {
        drawLatexBackground(ctx, node, entry, isDarkBg);
      }

      if (entry.ready && !entry.failed && entry.img.naturalWidth > 0) {
        ctx.drawImage(
          entry.img,
          node.x,
          node.y,
          entry.width,
          entry.height,
        );
      } else if (entry.failed) {
        drawLatexFallback(ctx, node, entry);
      }
    }
  } finally {
    ctx.restore();
  }
}

export function getLatexInkMetrics(node: LatexItem): {
  totalInkWidth: number;
  lineCount: number;
  ready: boolean;
  inkLines: InkLine[];
} {
  const entry = getOrRasterizeLatex(node);
  return {
    totalInkWidth: entry.totalInkWidth,
    lineCount: entry.inkLines.length,
    ready: entry.ready,
    inkLines: entry.inkLines,
  };
}

function findActiveLineIndex(prefixWidths: number[], distance: number): number {
  // Binary search upperBound - 1 over prefixWidths ([0, w0, w0+w1, ...])
  let lo = 0;
  let hi = prefixWidths.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (prefixWidths[mid]! <= distance) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return Math.max(0, Math.min(prefixWidths.length - 2, lo));
}

/**
 * Renders a single LaTeX/Handwriting node with pixel-exact per-line left-to-right
 * writing sweep at CONSTANT linear speed (px/s):
 * - Short lines stop at the EXACT last ink pixel (0 px air-writing!).
 * - Tall fractions (\frac{1}{2}) stay intact inside their measured row band.
 */
export function renderSingleLatexNodeClipped(
  ctx: CanvasRenderingContext2D,
  node: LatexItem,
  isDarkBg: boolean,
  progress01: number,
  onAssetReady?: () => void,
): void {
  const p = Math.max(0, Math.min(1, progress01));
  const entry = getOrRasterizeLatex(node, onAssetReady);

  ctx.save();
  try {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (node.bgMode === 'soft' || entry.failed) {
      drawLatexBackground(ctx, node, entry, isDarkBg);
    }

    if (!entry.ready || entry.failed || entry.img.naturalWidth === 0) {
      if (entry.failed) drawLatexFallback(ctx, node, entry);
      return;
    }

    if (p >= 1 || entry.totalInkWidth <= 0 || entry.inkLines.length === 0) {
      ctx.drawImage(entry.img, node.x, node.y, entry.width, entry.height);
      return;
    }

    const distance = p * entry.totalInkWidth;
    const activeIdx = findActiveLineIndex(entry.prefixWidths, distance);
    const activeLine = entry.inkLines[activeIdx]!;
    const localDist = Math.max(0, distance - entry.prefixWidths[activeIdx]!);
    const localP = Math.max(0, Math.min(1, localDist / Math.max(1, activeLine.inkWidth)));

    // Single combined clip path covering all completed lines + active line up to exact tipX
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < activeIdx; i += 1) {
      const ln = entry.inkLines[i]!;
      ctx.rect(
        node.x + Math.max(0, ln.x0 - 3),
        node.y + Math.max(0, ln.y0 - 3),
        ln.inkWidth + 6,
        ln.y1 - ln.y0 + 6,
      );
    }
    const activeW = activeLine.inkWidth * localP;
    if (activeW > 0.2) {
      ctx.rect(
        node.x + Math.max(0, activeLine.x0 - 3),
        node.y + Math.max(0, activeLine.y0 - 3),
        activeW + 4,
        activeLine.y1 - activeLine.y0 + 6,
      );
    }
    ctx.clip();
    ctx.drawImage(entry.img, node.x, node.y, entry.width, entry.height);
    ctx.restore();

    const tipX = node.x + activeLine.x0 + activeW;
    const tipY = node.y + activeLine.baselineY;
    drawHandwritingPenTip(ctx, tipX, tipY, node.color);
  } finally {
    ctx.restore();
  }
}

export function hitTestLatexNode(
  nodes: readonly LatexItem[],
  x: number,
  y: number,
): LatexItem | null {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];

    if (!node) {
      continue;
    }

    const bounds = getLatexBounds(node);

    if (
      x >= bounds.x &&
      y >= bounds.y &&
      x <= bounds.x + bounds.width &&
      y <= bounds.y + bounds.height
    ) {
      return node;
    }
  }

  return null;
}

// -----------------------------------------------------------------------------
// Inline KaTeX Raster Cache (for Graphs, Variation Tables, Inequalities & PDF)
// -----------------------------------------------------------------------------

const INLINE_PAD_X = 4;
const INLINE_PAD_Y = 3;
let inlineNotifyScheduled = false;

function notifyInlineLatexReady(): void {
  if (typeof window === 'undefined' || inlineNotifyScheduled) {
    return;
  }
  inlineNotifyScheduled = true;
  window.requestAnimationFrame(() => {
    inlineNotifyScheduled = false;
    window.dispatchEvent(new CustomEvent('gauss:latex-asset-ready'));
  });
}

function renderInlineLatexHtml(
  tex: string,
  displayMode: boolean,
): LatexPreview {
  try {
    if (typeof document !== 'undefined') {
      void ensureKatexFonts();
    }

    const html = katex.renderToString(tex, {
      displayMode,
      output: 'html',
      throwOnError: true,
      trust: false,
      strict: 'ignore',
      maxExpand: 200,
    });

    return { ok: true, html, error: null };
  } catch (error: unknown) {
    return {
      ok: false,
      html: '',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function measureInlineRenderedSize(
  preview: LatexPreview,
  tex: string,
  fontSize: number,
): LatexSize {
  if (typeof document === 'undefined') {
    const size = normalizeFontSize(fontSize);
    return {
      width: Math.max(12, Math.ceil(tex.length * size * 0.55) + INLINE_PAD_X * 2),
      height: Math.max(16, Math.ceil(size * 1.35) + INLINE_PAD_Y * 2),
    };
  }

  void ensureKatexFonts();
  const size = normalizeFontSize(fontSize);
  const container = document.createElement('div');
  Object.assign(container.style, {
    position: 'fixed',
    left: '-99999px',
    top: '-99999px',
    visibility: 'hidden',
    pointerEvents: 'none',
    whiteSpace: 'nowrap',
    display: 'inline-block',
    width: 'max-content',
    height: 'auto',
    margin: '0',
    padding: '0',
    border: '0',
    fontSize: `${size}px`,
    fontFamily: 'sans-serif',
    lineHeight: 'normal',
  });
  container.setAttribute('aria-hidden', 'true');

  const box = createMeasureBox(preview, tex, size);
  container.appendChild(box);
  (document.body ?? document.documentElement).appendChild(container);

  try {
    const rect = box.getBoundingClientRect();
    return {
      width: Math.max(10, Math.ceil(rect.width + INLINE_PAD_X * 2)),
      height: Math.max(14, Math.ceil(rect.height + INLINE_PAD_Y * 2)),
    };
  } finally {
    container.remove();
  }
}

function getInlineCacheKey(req: InlineLatexRequest): string {
  const size = Math.round(normalizeFontSize(req.fontSize) * 2) / 2;
  const dm = req.displayMode ? '1' : '0';
  return `inline\0${req.tex}\0${size}\0${req.color.toLowerCase()}\0${dm}`;
}

async function rasterizeInlineLatex(
  req: InlineLatexRequest,
  preview: LatexPreview,
  entry: LatexRenderEntry,
): Promise<void> {
  try {
    await ensureKatexFonts();
    const size = measureInlineRenderedSize(preview, req.tex, req.fontSize);
    entry.width = size.width;
    entry.height = size.height;

    if (!preview.ok) {
      entry.failed = true;
      return;
    }

    const fakeNode: LatexItem = {
      id: 'inline',
      tex: req.tex,
      x: 0,
      y: 0,
      fontSize: req.fontSize,
      color: req.color,
    };
    const svg = buildLatexSvg(fakeNode, preview, entry.width, entry.height);
    const loaded = await loadRasterImage(entry.img, svg);
    entry.ready = loaded;
    entry.failed = !loaded;
  } catch {
    entry.ready = false;
    entry.failed = true;
    entry.img.onload = null;
    entry.img.onerror = null;
  }
}

export function getOrRasterizeInlineLatex(
  req: InlineLatexRequest,
  onReady?: () => void,
): LatexRenderEntry {
  const key = getInlineCacheKey(req);
  const cached = getCachedEntry(key);

  if (cached) {
    if (onReady && !cached.ready && !cached.failed) {
      renderStates.get(cached)?.callbacks.add(onReady);
    }
    return cached;
  }

  const displayMode = Boolean(req.displayMode);
  const preview = renderInlineLatexHtml(req.tex, displayMode);
  const size = measureInlineRenderedSize(preview, req.tex, req.fontSize);

  const entry: LatexRenderEntry = {
    img: new Image(),
    ready: false,
    failed: false,
    width: size.width,
    height: size.height,
  };

  const callbacks = new Set<() => void>();
  if (onReady) {
    callbacks.add(onReady);
  }

  const capturedReq: InlineLatexRequest = {
    tex: req.tex,
    fontSize: normalizeFontSize(req.fontSize),
    color: req.color,
    displayMode,
  };

  const promise = rasterizeInlineLatex(capturedReq, preview, entry).then(() => {
    for (const cb of callbacks) {
      try {
        cb();
      } catch {
        // ignore callback error
      }
    }
    callbacks.clear();
    notifyInlineLatexReady();
    return entry;
  });

  renderStates.set(entry, { promise, callbacks });
  cacheEntry(key, entry);
  return entry;
}

export function measureInlineLatex(
  tex: string,
  fontSize: number,
  color = '#0f172a',
  displayMode = false,
): { width: number; height: number } {
  const entry = getOrRasterizeInlineLatex({ tex, fontSize, color, displayMode });
  return { width: entry.width, height: entry.height };
}

export async function ensureInlineLatexReady(
  requests: readonly InlineLatexRequest[],
): Promise<void> {
  if (requests.length === 0) return;
  await ensureKatexFonts();
  const promises: Promise<LatexRenderEntry>[] = [];
  const seen = new Set<string>();
  for (const req of requests) {
    if (!req.tex.trim()) continue;
    const key = getInlineCacheKey(req);
    if (seen.has(key)) continue;
    seen.add(key);
    const entry = getOrRasterizeInlineLatex(req);
    if (!entry.ready && !entry.failed) {
      const state = renderStates.get(entry);
      if (state) {
        promises.push(state.promise);
      }
    }
  }
  if (promises.length > 0) {
    await Promise.all(promises);
  }
}

export function drawInlineLatex(
  ctx: CanvasRenderingContext2D,
  tex: string,
  x: number,
  y: number,
  fontSize: number,
  color: string,
  align: InlineLatexAlign = 'left',
  baseline: InlineLatexBaseline = 'middle',
  displayMode = false,
  onReady?: () => void,
): { width: number; height: number; ready: boolean } {
  const entry = getOrRasterizeInlineLatex(
    { tex, fontSize, color, displayMode },
    onReady,
  );

  let drawX = x;
  if (align === 'center') {
    drawX = x - entry.width / 2;
  } else if (align === 'right') {
    drawX = x - entry.width;
  }

  let drawY = y;
  if (baseline === 'middle') {
    drawY = y - entry.height / 2;
  } else if (baseline === 'bottom') {
    drawY = y - entry.height;
  }

  if (entry.ready && !entry.failed && entry.img.naturalWidth > 0) {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(entry.img, drawX, drawY, entry.width, entry.height);
    ctx.restore();
    return { width: entry.width, height: entry.height, ready: true };
  }

  // Fallback only if KaTeX explicitly failed; while loading, draw subtle clean text so there's zero flash.
  ctx.save();
  ctx.font = `600 ${Math.round(fontSize * 0.88)}px "Segoe UI", system-ui, sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(tex.replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1)/($2)'), x, y);
  ctx.restore();
  return { width: entry.width, height: entry.height, ready: false };
}
