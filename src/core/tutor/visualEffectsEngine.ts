import { resolveGeometry } from '../geometryEngine';
import type { GeometryObjectItem } from '../types';
import type { PendingGeoDraw, VisualCue } from './types';

// =============================================================================
// Synchronized 60fps Geometric Visual-Proof Effects & Handwriting Pen Tip
// Drawn identically on Teacher Canvas, Student TV, 1080p Recorder & Gauss Live!
// =============================================================================

interface Vec2 {
  x: number;
  y: number;
}

function buildLabelMap(items: GeometryObjectItem[]): Map<string, Vec2> {
  const map = new Map<string, Vec2>();
  const scene = resolveGeometry(items);
  for (const pt of scene.points.values()) {
    if (pt.label) {
      map.set(pt.label.trim(), { x: pt.x, y: pt.y });
    }
  }
  return map;
}

function drawTickMarks(
  ctx: CanvasRenderingContext2D,
  a: Vec2,
  b: Vec2,
  tickCount: 1 | 2 | 3,
  color: string,
): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 12) return;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const spacing = 8;
  const halfTick = 11;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  const startOffset = -((tickCount - 1) * spacing) / 2;
  for (let i = 0; i < tickCount; i += 1) {
    const off = startOffset + i * spacing;
    const cx = mx + ux * off;
    const cy = my + uy * off;
    ctx.beginPath();
    ctx.moveTo(cx - nx * halfTick, cy - ny * halfTick);
    ctx.lineTo(cx + nx * halfTick, cy + ny * halfTick);
    ctx.stroke();
  }
  ctx.restore();
}

export function renderTutorVisualCues(
  ctx: CanvasRenderingContext2D,
  items: GeometryObjectItem[],
  cues: readonly VisualCue[],
  nowMs: number,
): void {
  if (!cues.length) return;
  const pts = buildLabelMap(items);
  if (pts.size === 0) return;

  const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.006); // smooth 0..1 wave
  const rayPhase = (nowMs % 1400) / 1400; // 0..1 travelling flash

  ctx.save();
  try {
    for (const cue of cues) {
      switch (cue.kind) {
        case 'highlight-polygon': {
          const verts = cue.pointLabels
            .map((lbl) => pts.get(lbl.trim()))
            .filter((v): v is Vec2 => Boolean(v));
          if (verts.length < 3) break;

          ctx.save();
          ctx.beginPath();
          ctx.moveTo(verts[0]!.x, verts[0]!.y);
          for (let i = 1; i < verts.length; i += 1) {
            ctx.lineTo(verts[i]!.x, verts[i]!.y);
          }
          ctx.closePath();
          ctx.fillStyle = cue.color;
          ctx.globalAlpha = 0.16 + 0.12 * pulse;
          ctx.fill();

          ctx.globalAlpha = 0.78 + 0.22 * pulse;
          ctx.strokeStyle = cue.color;
          ctx.lineWidth = 4.2;
          ctx.shadowColor = cue.color;
          ctx.shadowBlur = 12;
          ctx.stroke();

          if (cue.label) {
            const cx = verts.reduce((s, v) => s + v.x, 0) / verts.length;
            const cy = verts.reduce((s, v) => s + v.y, 0) / verts.length;
            ctx.shadowBlur = 0;
            ctx.globalAlpha = 0.96;
            ctx.font = '700 18px "Segoe UI", system-ui, sans-serif';
            const tw = ctx.measureText(cue.label).width;
            ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
            ctx.beginPath();
            ctx.roundRect(cx - tw / 2 - 9, cy - 13, tw + 18, 26, 7);
            ctx.fill();
            ctx.fillStyle = cue.color;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(cue.label, cx, cy);
          }
          ctx.restore();
          break;
        }

        case 'mark-equal-segments': {
          for (const [la, lb] of cue.pairs) {
            const a = pts.get(la.trim());
            const b = pts.get(lb.trim());
            if (!a || !b) continue;
            ctx.save();
            ctx.strokeStyle = cue.color;
            ctx.lineWidth = 5 + 2 * pulse;
            ctx.lineCap = 'round';
            ctx.shadowColor = cue.color;
            ctx.shadowBlur = 12 + 6 * pulse;
            ctx.globalAlpha = 0.85 + 0.15 * pulse;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
            ctx.restore();

            drawTickMarks(ctx, a, b, cue.tickCount, cue.color);
          }
          break;
        }

        case 'flash-angle': {
          for (const [la, lv, lc] of cue.angles) {
            const a = pts.get(la.trim());
            const v = pts.get(lv.trim());
            const c = pts.get(lc.trim());
            if (!a || !v || !c) continue;

            const u1x = a.x - v.x;
            const u1y = a.y - v.y;
            const u2x = c.x - v.x;
            const u2y = c.y - v.y;
            const l1 = Math.hypot(u1x, u1y);
            const l2 = Math.hypot(u2x, u2y);
            if (l1 < 1 || l2 < 1) continue;

            ctx.save();
            ctx.strokeStyle = cue.color;
            ctx.fillStyle = cue.color;
            ctx.shadowColor = cue.color;
            ctx.shadowBlur = 10 + 6 * pulse;

            if (cue.isRightAngle) {
              const sz = 24;
              const p1 = { x: v.x + (u1x / l1) * sz, y: v.y + (u1y / l1) * sz };
              const p2 = { x: v.x + (u2x / l2) * sz, y: v.y + (u2y / l2) * sz };
              const corner = { x: p1.x + (u2x / l2) * sz, y: p1.y + (u2y / l2) * sz };
              ctx.globalAlpha = 0.25 + 0.25 * pulse;
              ctx.beginPath();
              ctx.moveTo(v.x, v.y);
              ctx.lineTo(p1.x, p1.y);
              ctx.lineTo(corner.x, corner.y);
              ctx.lineTo(p2.x, p2.y);
              ctx.closePath();
              ctx.fill();
              ctx.globalAlpha = 0.95;
              ctx.lineWidth = 3.2;
              ctx.beginPath();
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(corner.x, corner.y);
              ctx.lineTo(p2.x, p2.y);
              ctx.stroke();
            } else {
              const angA = Math.atan2(u1y, u1x);
              const angC = Math.atan2(u2y, u2x);
              let delta = angC - angA;
              while (delta <= -Math.PI) delta += Math.PI * 2;
              while (delta > Math.PI) delta -= Math.PI * 2;
              const r = 38;
              ctx.globalAlpha = 0.22 + 0.25 * pulse;
              ctx.beginPath();
              ctx.moveTo(v.x, v.y);
              ctx.arc(v.x, v.y, r, angA, angA + delta, delta < 0);
              ctx.closePath();
              ctx.fill();
              ctx.globalAlpha = 0.95;
              ctx.lineWidth = 3.4;
              ctx.beginPath();
              ctx.arc(v.x, v.y, r, angA, angA + delta, delta < 0);
              ctx.stroke();
            }
            ctx.restore();
          }
          break;
        }

        case 'pulse-parallel': {
          for (const [la, lb] of cue.lines) {
            const a = pts.get(la.trim());
            const b = pts.get(lb.trim());
            if (!a || !b) continue;
            const px = a.x + (b.x - a.x) * rayPhase;
            const py = a.y + (b.y - a.y) * rayPhase;
            const qx = a.x + (b.x - a.x) * Math.min(1, rayPhase + 0.22);
            const qy = a.y + (b.y - a.y) * Math.min(1, rayPhase + 0.22);

            ctx.save();
            ctx.strokeStyle = cue.color;
            ctx.lineWidth = 3.5;
            ctx.globalAlpha = 0.45;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();

            ctx.lineWidth = 7;
            ctx.globalAlpha = 0.96;
            ctx.lineCap = 'round';
            ctx.shadowColor = cue.color;
            ctx.shadowBlur = 14;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(qx, qy);
            ctx.stroke();
            ctx.restore();
          }
          break;
        }

        case 'highlight-circle': {
          const center = pts.get(cue.centerLabel.trim());
          const through = pts.get(cue.throughLabel.trim());
          if (!center || !through) break;
          const r = Math.hypot(through.x - center.x, through.y - center.y);
          if (r < 4) break;
          ctx.save();
          ctx.strokeStyle = cue.color;
          ctx.lineWidth = 3.6 + 1.4 * pulse;
          ctx.shadowColor = cue.color;
          ctx.shadowBlur = 14;
          ctx.globalAlpha = 0.82 + 0.18 * pulse;
          ctx.setLineDash([12, 6]);
          ctx.beginPath();
          ctx.arc(center.x, center.y, r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          break;
        }

        case 'reveal-aux-line': {
          const a = pts.get(cue.fromLabel.trim());
          const b = pts.get(cue.toLabel.trim());
          if (!a || !b) break;
          ctx.save();
          ctx.strokeStyle = cue.color;
          ctx.lineWidth = 4.4;
          ctx.lineCap = 'round';
          ctx.shadowColor = cue.color;
          ctx.shadowBlur = 12;
          if (cue.dashed) ctx.setLineDash([10, 6]);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
          ctx.restore();
          break;
        }
      }
    }
  } finally {
    ctx.restore();
  }
}

/**
 * Progressively draws the figure being constructed (points pop in, segments / lines
 * are drawn from A to B by a writing hand, circles sweep around) BEFORE the real
 * objects are committed to the board — so students see HOW the figure is drawn!
 */
export function renderTutorPendingGeo(
  ctx: CanvasRenderingContext2D,
  pageItems: GeometryObjectItem[],
  pending: PendingGeoDraw,
  nowMs: number,
): void {
  const items = pending.items;
  if (items.length === 0) return;
  const scene = resolveGeometry([...pageItems, ...items]);
  const weights = items.map((o) => (o.kind === 'point-free' ? 0.5 : 1));
  const totalW = weights.reduce((s, w) => s + w, 0) || 1;
  const t = Math.max(0, Math.min(1, (nowMs - pending.startedAt) / Math.max(200, pending.durationMs)));

  let acc = 0;
  ctx.save();
  try {
    items.forEach((obj, i) => {
      const w = weights[i]! / totalW;
      const local = Math.max(0, Math.min(1, (t - acc) / w));
      acc += w;
      if (local <= 0) return;
      const ease = 1 - Math.pow(1 - local, 3);
      const color = obj.color || '#f8fafc';

      if (obj.kind === 'point-free') {
        const pt = scene.points.get(obj.id);
        if (!pt) return;
        ctx.save();
        ctx.globalAlpha = Math.min(1, local * 1.6);
        ctx.fillStyle = color;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4 + 3 * ease, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (local < 1) {
          ctx.globalAlpha = 1 - local;
          ctx.strokeStyle = color;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 8 + 16 * ease, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (obj.label) {
          ctx.globalAlpha = Math.min(1, local * 1.4);
          ctx.fillStyle = color;
          ctx.font = 'italic 700 24px "Times New Roman", serif';
          ctx.fillText(obj.label, pt.x + 10, pt.y - 10);
        }
        ctx.restore();
      } else if (obj.kind === 'segment' || obj.kind === 'line') {
        const a = scene.points.get(obj.aId);
        const b = scene.points.get(obj.bId);
        if (!a || !b) return;
        const tipX = a.x + (b.x - a.x) * ease;
        const tipY = a.y + (b.y - a.y) * ease;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 3.4;
        ctx.lineCap = 'round';
        if (obj.dashed) ctx.setLineDash([10, 7]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(tipX, tipY);
        ctx.stroke();
        ctx.restore();
        if (local < 1) drawHandwritingPenTip(ctx, tipX, tipY, color);
      } else if (obj.kind === 'circle') {
        const c = scene.points.get(obj.centerId);
        const th = scene.points.get(obj.throughId);
        if (!c || !th) return;
        const r = Math.hypot(th.x - c.x, th.y - c.y);
        const startAng = Math.atan2(th.y - c.y, th.x - c.x);
        const curAng = startAng + Math.PI * 2 * ease;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.arc(c.x, c.y, r, startAng, curAng);
        ctx.stroke();
        ctx.restore();
        if (local < 1) {
          drawHandwritingPenTip(ctx, c.x + Math.cos(curAng) * r, c.y + Math.sin(curAng) * r, color);
        }
      }
    });
  } finally {
    ctx.restore();
  }
}

/**
 * Draws a sleek precision stylus/fountain pen nib smoothly gliding along
 * the active writing edge as text or geometry reveals from left to right (no hand).
 */
export function drawHandwritingPenTip(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  color: string,
): void {
  const safeColor = color || '#38bdf8';
  // Subtle organic pen glide oscillation
  const bob = Math.sin(tipX * 0.14) * 1.8;

  ctx.save();
  ctx.translate(tipX, tipY + bob);

  // Soft ink spark right at the exact contact point (0, 0)
  ctx.beginPath();
  ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
  ctx.fillStyle = safeColor;
  ctx.shadowColor = safeColor;
  ctx.shadowBlur = 10;
  ctx.fill();
  ctx.shadowBlur = 0;

  // Rotate sleek pen at natural 42° writing angle (tip at 0,0, barrel up-right)
  ctx.rotate(-0.74);

  // Sharp platinum metallic nib cone (0 -> 13px)
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(12, -3.6);
  ctx.lineTo(12, 3.6);
  ctx.closePath();
  ctx.fillStyle = '#e2e8f0';
  ctx.fill();
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Nib ink slit + tiny breathing hole
  ctx.beginPath();
  ctx.moveTo(1.2, 0);
  ctx.lineTo(8.5, 0);
  ctx.strokeStyle = safeColor;
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Gold collar ring (12 -> 15px)
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(11.5, -3.9, 3.2, 7.8);

  // Sleek tapered anodized barrel (15 -> 44px)
  const barrelGrad = ctx.createLinearGradient(0, -4.4, 0, 4.4);
  barrelGrad.addColorStop(0, '#334155');
  barrelGrad.addColorStop(0.32, '#64748b');
  barrelGrad.addColorStop(0.55, '#1e293b');
  barrelGrad.addColorStop(1, '#0f172a');

  ctx.beginPath();
  ctx.roundRect(14.5, -4.3, 29, 8.6, [1.5, 4.3, 4.3, 1.5]);
  ctx.fillStyle = barrelGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Color accent band near cap matching active ink color
  ctx.fillStyle = safeColor;
  ctx.fillRect(34.5, -4.1, 3.4, 8.2);

  // Crisp specular highlight along upper edge of barrel
  ctx.beginPath();
  ctx.moveTo(16, -2.2);
  ctx.lineTo(40, -2.2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  ctx.restore();
}
