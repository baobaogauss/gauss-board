import type { CasioMirrorState } from './types';
import { FX580_MANIFEST } from './models/fx580vnx.keymap';
import { FX880_MANIFEST } from './models/fx880btg.keymap';
import { blitLcdToCanvas, unpackLcdBase64 } from './lcdRenderer';

// =============================================================================
// Authoritative Canvas Calculator Mirror Renderer
// Used identically by Student TV (BoardCanvas) & 1080p Recorder (recorderService)
// =============================================================================

let cachedKey = '';
let cachedPixels: Uint8Array | null = null;

function getMirrorPixels(mirror: CasioMirrorState): Uint8Array {
  const key = `${mirror.model}:${mirror.revision}:${mirror.lcdBase64.length}:${mirror.lcdBase64.slice(0, 24)}`;
  if (cachedKey === key && cachedPixels) {
    return cachedPixels;
  }
  cachedPixels = unpackLcdBase64(mirror.lcdBase64, mirror.bitsPerPixel);
  cachedKey = key;
  return cachedPixels;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Renders the synced GAUSS fx-580VN X / fx-880BTG body, 192×63 LCD framebuffer,
 * glowing active key highlight, and optional keystroke trail directly to Canvas.
 * Operates in logical 1920×1080 world/screen coordinates.
 */
export function renderCalculatorMirrorOverlay(
  ctx: CanvasRenderingContext2D,
  mirror: CasioMirrorState,
  nowMs: number = Date.now(),
): void {
  if (!mirror.visible || !mirror.showOnTv) return;

  const manifest =
    mirror.model === 'fx880btg' ? FX880_MANIFEST : FX580_MANIFEST;
  const theme = manifest.bodyTheme;

  const scale = Math.max(0.65, Math.min(1.6, mirror.scale || 1));
  const bodyW = 340 * scale;
  const bodyH = 600 * scale;
  const x = mirror.x;
  const y = mirror.y;

  ctx.save();

  // Drop shadow & outer shell
  ctx.shadowColor = 'rgba(0, 0, 0, 0.36)';
  ctx.shadowBlur = 24 * scale;
  ctx.shadowOffsetY = 10 * scale;
  drawRoundedRect(ctx, x, y, bodyW, bodyH, 20 * scale);
  ctx.fillStyle = mirror.model === 'fx880btg' ? '#1f242e' : '#151b27';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.lineWidth = 2 * scale;
  ctx.strokeStyle = theme.shellBorder;
  ctx.stroke();

  // Top brand header ("GAUSS" + "fx-580VN X" / "fx-880BTG")
  const pad = 16 * scale;
  ctx.fillStyle = '#f8fafc';
  ctx.font = `800 ${Math.round(13 * scale)}px "Segoe UI", system-ui, sans-serif`;
  ctx.textBaseline = 'top';
  ctx.fillText(manifest.brandBadge, x + pad, y + 12 * scale);

  ctx.fillStyle = '#93c5fd';
  ctx.font = `700 ${Math.round(12 * scale)}px "Segoe UI", system-ui, sans-serif`;
  const modelW = ctx.measureText(manifest.modelBadge).width;
  ctx.fillText(manifest.modelBadge, x + bodyW - pad - modelW, y + 12 * scale);

  ctx.fillStyle = '#94a3b8';
  ctx.font = `600 ${Math.round(8.5 * scale)}px "Segoe UI", system-ui, sans-serif`;
  ctx.fillText(manifest.subtitleBadge, x + pad, y + 28 * scale);

  // LCD bezel & crisp 192×63 dot-matrix framebuffer
  const lcdBoxX = x + pad;
  const lcdBoxY = y + 42 * scale;
  const lcdBoxW = bodyW - pad * 2;
  const lcdBoxH = Math.round((lcdBoxW * 63) / 192) + 12 * scale;

  drawRoundedRect(ctx, lcdBoxX, lcdBoxY, lcdBoxW, lcdBoxH, 8 * scale);
  ctx.fillStyle = theme.bezelBg;
  ctx.fill();
  ctx.lineWidth = 1.5 * scale;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.stroke();

  const innerPad = 6 * scale;
  const pixels = getMirrorPixels(mirror);
  blitLcdToCanvas(
    ctx,
    pixels,
    mirror.model,
    lcdBoxX + innerPad,
    lcdBoxY + innerPad,
    lcdBoxW - innerPad * 2,
    lcdBoxH - innerPad * 2,
  );

  // Keypad area (rows 1..9)
  const keyAreaY = lcdBoxY + lcdBoxH + 14 * scale;
  const keyAreaH = bodyH - (keyAreaY - y) - 14 * scale;
  const rowCount = 9;
  const rowH = keyAreaH / rowCount;
  const isGlowing =
    mirror.pressedKeyId !== null && nowMs - mirror.pressedAt < 700;

  for (const key of manifest.keys) {
    const colsInRow = key.row <= 5 ? 6 : 5;
    const gap = 5 * scale;
    const cellW = (lcdBoxW - gap * (colsInRow - 1)) / colsInRow;
    const kx = lcdBoxX + (key.col - 1) * (cellW + gap);
    const ky = keyAreaY + (key.row - 1) * rowH + 6 * scale;
    const kh = Math.max(18 * scale, rowH - 10 * scale);
    const activeGlow = isGlowing && mirror.pressedKeyId === key.id;

    drawRoundedRect(ctx, kx, ky, cellW, kh, 5 * scale);
    if (activeGlow) {
      ctx.fillStyle = '#38bdf8';
    } else if (key.variant === 'del-ac') {
      ctx.fillStyle = '#2563eb';
    } else if (key.variant === 'num' || key.variant === 'op' || key.variant === 'exe') {
      ctx.fillStyle = key.variant === 'exe' ? '#334155' : '#e2e8f0';
    } else if (key.variant === 'shift') {
      ctx.fillStyle = '#854d0e';
    } else if (key.variant === 'alpha') {
      ctx.fillStyle = '#831843';
    } else if (key.variant === 'ok' || key.variant === 'home') {
      ctx.fillStyle = '#1e40af';
    } else {
      ctx.fillStyle = '#1e293b';
    }
    ctx.fill();

    if (activeGlow) {
      ctx.lineWidth = 2.5 * scale;
      ctx.strokeStyle = '#facc15';
      ctx.stroke();
    } else {
      ctx.lineWidth = 1 * scale;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.stroke();
    }

    // Shift legend above key
    if (key.shift) {
      ctx.fillStyle = theme.shiftColor;
      ctx.font = `700 ${Math.round(7.5 * scale)}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText(key.shift, kx + 1 * scale, ky - 8.5 * scale);
    }

    // Primary face label
    const isLightKey =
      !activeGlow &&
      (key.variant === 'num' || key.variant === 'op');
    ctx.fillStyle = activeGlow ? '#0f172a' : isLightKey ? '#0f172a' : '#f8fafc';
    ctx.font = `700 ${Math.round((key.row >= 6 ? 11.5 : 9.5) * scale)}px "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(key.primary, kx + cellW / 2, ky + kh / 2 + 0.5 * scale);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
  }

  // Optional Keystroke Trail Pill directly underneath calculator body (for students to copy key sequences!)
  if (mirror.showTrail && mirror.trail.length > 0) {
    const recent = mirror.trail.slice(-8);
    const stripY = y + bodyH + 10 * scale;
    const stripH = 34 * scale;
    drawRoundedRect(ctx, x, stripY, bodyW, stripH, 10 * scale);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.fill();
    ctx.lineWidth = 1.5 * scale;
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.5)';
    ctx.stroke();

    let tx = x + 10 * scale;
    const midY = stripY + stripH / 2;
    ctx.font = `700 ${Math.round(11 * scale)}px "Segoe UI", system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    for (let i = 0; i < recent.length; i += 1) {
      const entry = recent[i];
      const lbl = entry.label;
      const bw = ctx.measureText(lbl).width + 10 * scale;
      if (tx + bw > x + bodyW - 8 * scale) break;
      drawRoundedRect(ctx, tx, midY - 10 * scale, bw, 20 * scale, 5 * scale);
      ctx.fillStyle =
        entry.modifier === 'shift'
          ? 'rgba(250, 204, 21, 0.22)'
          : entry.modifier === 'alpha'
            ? 'rgba(244, 114, 182, 0.22)'
            : 'rgba(59, 130, 246, 0.22)';
      ctx.fill();
      ctx.fillStyle =
        entry.modifier === 'shift'
          ? '#fde047'
          : entry.modifier === 'alpha'
            ? '#f9a8d4'
            : '#e0f2fe';
      ctx.fillText(lbl, tx + 5 * scale, midY + 0.5 * scale);
      tx += bw + 4 * scale;
      if (i < recent.length - 1 && tx + 10 * scale < x + bodyW - 8 * scale) {
        ctx.fillStyle = '#64748b';
        ctx.fillText('→', tx - 1 * scale, midY);
        tx += 11 * scale;
      }
    }
  }

  ctx.restore();
}
