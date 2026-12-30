import { PX_PER_CM } from '../core/types';

import type {
  BoardPointerEvent,
  BoardPluginContext,
  CompassInstrument,
  InkPoint,
  MathInstrumentsState,
  ProtractorInstrument,
  RulerInstrument,
  SetSquareInstrument,
  StrokeItem,
} from '../core/types';

export interface InstrumentHit {
  instrument: 'ruler' | 'setSquare' | 'protractor' | 'compass';
  part: 'body' | 'rotate' | 'resize' | 'draw-arc';
}

export interface InstrumentSnapResult {
  x: number;
  y: number;
  snapped: boolean;
  edgeId?: string;
  distanceCm?: number;
}

export interface InstrumentArcPreview {
  cx: number;
  cy: number;
  r: number;
  startAngle: number;
  endAngle: number;
  color: string;
  size: number;
}

interface Point {
  x: number;
  y: number;
}

interface MeasuringEdge {
  id: string;
  start: Point;
  end: Point;
}

type PlanarInstrument = 'ruler' | 'setSquare' | 'protractor';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const RULER_HEIGHT = 76;
const ROTATE_HANDLE_RADIUS = 18;
const COMPASS_MOVE_RADIUS = 24;
const COMPASS_RESIZE_RADIUS = 20;
const COMPASS_DRAW_RADIUS = 26;
const MIN_COMPASS_RADIUS = 40;
const MAX_COMPASS_RADIUS = 520;
const EDGE_EXTENSION = 12;
const DEFAULT_SNAP_THRESHOLD = 24;
const EPSILON = 1e-8;

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

let strokeSequence = 0;

// -----------------------------------------------------------------------------
// Mathematical utilities
// -----------------------------------------------------------------------------

function clamp(
  value: number,
  minimum: number,
  maximum: number,
): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function normalizeAngle(angle: number): number {
  return ((angle % TAU) + TAU) % TAU;
}

function signedAngleDelta(from: number, to: number): number {
  return Math.atan2(
    Math.sin(to - from),
    Math.cos(to - from),
  );
}

function snapRotation(angle: number, shiftKey: boolean): number {
  const increment = (shiftKey ? 15 : 90) * DEG;
  const nearest = Math.round(angle / increment) * increment;

  if (shiftKey || Math.abs(angle - nearest) <= 1.5 * DEG) {
    return normalizeAngle(nearest);
  }

  return normalizeAngle(angle);
}

function toLocal(
  x: number,
  y: number,
  originX: number,
  originY: number,
  angle: number,
): Point {
  const dx = x - originX;
  const dy = y - originY;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  return {
    x: dx * cos + dy * sin,
    y: -dx * sin + dy * cos,
  };
}

function toWorld(
  x: number,
  y: number,
  originX: number,
  originY: number,
  angle: number,
): Point {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  return {
    x: originX + x * cos - y * sin,
    y: originY + x * sin + y * cos,
  };
}

function circlePoint(
  cx: number,
  cy: number,
  radius: number,
  angle: number,
): Point {
  return {
    x: cx + Math.cos(angle) * radius,
    y: cy + Math.sin(angle) * radius,
  };
}

function insideCircle(
  x: number,
  y: number,
  cx: number,
  cy: number,
  radius: number,
): boolean {
  const dx = x - cx;
  const dy = y - cy;

  return dx * dx + dy * dy <= radius * radius;
}

function isActive(
  hit: InstrumentHit | null | undefined,
  instrument: InstrumentHit['instrument'],
  part: InstrumentHit['part'],
): boolean {
  return hit?.instrument === instrument && hit.part === part;
}

function formatAngle(angle: number): string {
  const degrees = Math.round(normalizeAngle(angle) / DEG * 10) / 10;

  return `${(degrees % 360).toFixed(1)}°`;
}

function createStrokeId(role: BoardPluginContext['role']): string {
  if (typeof crypto !== 'undefined' &&
      typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  strokeSequence += 1;

  return [
    'compass',
    role,
    Date.now().toString(36),
    strokeSequence.toString(36),
    Math.random().toString(36).slice(2),
  ].join('-');
}

// -----------------------------------------------------------------------------
// Instrument hit testing
// -----------------------------------------------------------------------------

export function hitTestInstruments(
  x: number,
  y: number,
  instruments: MathInstrumentsState,
): InstrumentHit | null {
  const { compass, protractor, setSquare, ruler } = instruments;

  // Compass handles can overlap when the radius is small.
  // Select the closest eligible handle to keep all three accessible.
  if (compass.visible) {
    const resize = circlePoint(
      compass.cx,
      compass.cy,
      compass.radius * 0.65,
      compass.angle,
    );

    const pencil = circlePoint(
      compass.cx,
      compass.cy,
      compass.radius,
      compass.angle,
    );

    const handles: Array<{
      part: InstrumentHit['part'];
      center: Point;
      radius: number;
    }> = [
      {
        part: 'draw-arc',
        center: pencil,
        radius: COMPASS_DRAW_RADIUS,
      },
      {
        part: 'resize',
        center: resize,
        radius: COMPASS_RESIZE_RADIUS,
      },
      {
        part: 'body',
        center: { x: compass.cx, y: compass.cy },
        radius: COMPASS_MOVE_RADIUS,
      },
    ];

    let closestPart: InstrumentHit['part'] | null = null;
    let closestDistance = Infinity;

    for (const handle of handles) {
      const distance = Math.hypot(
        x - handle.center.x,
        y - handle.center.y,
      );

      if (distance <= handle.radius && distance < closestDistance) {
        closestDistance = distance;
        closestPart = handle.part;
      }
    }

    if (closestPart !== null) {
      return {
        instrument: 'compass',
        part: closestPart,
      };
    }
  }

  if (protractor.visible) {
    const p = toLocal(
      x,
      y,
      protractor.x,
      protractor.y,
      protractor.angle,
    );

    if (
      insideCircle(
        p.x,
        p.y,
        protractor.radius - 28,
        -28,
        ROTATE_HANDLE_RADIUS,
      )
    ) {
      return { instrument: 'protractor', part: 'rotate' };
    }

    if (
      p.y <= 0 &&
      p.x * p.x + p.y * p.y <=
        protractor.radius * protractor.radius
    ) {
      return { instrument: 'protractor', part: 'body' };
    }
  }

  if (setSquare.visible) {
    const p = toLocal(
      x,
      y,
      setSquare.x,
      setSquare.y,
      setSquare.angle,
    );

    if (
      insideCircle(
        p.x,
        p.y,
        setSquare.legA - 42,
        -24,
        ROTATE_HANDLE_RADIUS,
      )
    ) {
      return { instrument: 'setSquare', part: 'rotate' };
    }

    if (
      setSquare.legA > 0 &&
      setSquare.legB > 0 &&
      p.x >= 0 &&
      p.y <= 0 &&
      p.x / setSquare.legA - p.y / setSquare.legB <= 1
    ) {
      return { instrument: 'setSquare', part: 'body' };
    }
  }

  if (ruler.visible) {
    const p = toLocal(
      x,
      y,
      ruler.x,
      ruler.y,
      ruler.angle,
    );

    if (
      insideCircle(
        p.x,
        p.y,
        ruler.length - 28,
        38,
        ROTATE_HANDLE_RADIUS,
      )
    ) {
      return { instrument: 'ruler', part: 'rotate' };
    }

    if (
      p.x >= 0 &&
      p.x <= ruler.length &&
      p.y >= 0 &&
      p.y <= RULER_HEIGHT
    ) {
      return { instrument: 'ruler', part: 'body' };
    }
  }

  return null;
}

// -----------------------------------------------------------------------------
// Exact orthogonal pen snapping
// -----------------------------------------------------------------------------

function getMeasuringEdges(
  instruments: MathInstrumentsState,
): MeasuringEdge[] {
  const edges: MeasuringEdge[] = [];
  const { ruler, setSquare } = instruments;

  if (ruler.visible && ruler.length > EPSILON) {
    edges.push({
      id: 'ruler-top',
      start: { x: ruler.x, y: ruler.y },
      end: toWorld(
        ruler.length,
        0,
        ruler.x,
        ruler.y,
        ruler.angle,
      ),
    });
  }

  if (
    setSquare.visible &&
    setSquare.legA > EPSILON &&
    setSquare.legB > EPSILON
  ) {
    const origin = {
      x: setSquare.x,
      y: setSquare.y,
    };

    const horizontal = toWorld(
      setSquare.legA,
      0,
      setSquare.x,
      setSquare.y,
      setSquare.angle,
    );

    const vertical = toWorld(
      0,
      -setSquare.legB,
      setSquare.x,
      setSquare.y,
      setSquare.angle,
    );

    edges.push(
      {
        id: 'setSquare-horizontal',
        start: origin,
        end: horizontal,
      },
      {
        id: 'setSquare-vertical',
        start: origin,
        end: vertical,
      },
      {
        id: 'setSquare-hypotenuse',
        start: horizontal,
        end: vertical,
      },
    );
  }

  return edges;
}

export function snapPointToInstruments(
  x: number,
  y: number,
  instruments: MathInstrumentsState,
  threshold = DEFAULT_SNAP_THRESHOLD,
): InstrumentSnapResult {
  let result: InstrumentSnapResult = {
    x,
    y,
    snapped: false,
  };

  let bestDistance = Infinity;

  for (const edge of getMeasuringEdges(instruments)) {
    const dx = edge.end.x - edge.start.x;
    const dy = edge.end.y - edge.start.y;
    const length = Math.hypot(dx, dy);

    if (length <= EPSILON) {
      continue;
    }

    const ux = dx / length;
    const uy = dy / length;

    const offsetX = x - edge.start.x;
    const offsetY = y - edge.start.y;

    const projection = offsetX * ux + offsetY * uy;

    if (
      projection < -EDGE_EXTENSION ||
      projection > length + EDGE_EXTENSION
    ) {
      continue;
    }

    const projectedDistance = clamp(projection, 0, length);

    const px = edge.start.x + ux * projectedDistance;
    const py = edge.start.y + uy * projectedDistance;

    const distance = Math.hypot(x - px, y - py);

    if (distance <= threshold && distance < bestDistance) {
      bestDistance = distance;

      result = {
        x: px,
        y: py,
        snapped: true,
        edgeId: edge.id,
        distanceCm: projectedDistance / PX_PER_CM,
      };
    }
  }

  return result;
}

// -----------------------------------------------------------------------------
// Canvas drawing primitives
// -----------------------------------------------------------------------------

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = clamp(radius, 0, Math.min(width, height) / 2);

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

function drawLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function drawCircle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  fill: string,
  stroke: string,
  width = 1.5,
): void {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();

  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.stroke();
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  options: {
    fill: string;
    border: string;
    textColor: string;
    fontSize?: number;
  },
): void {
  ctx.save();

  const fontSize = options.fontSize ?? 13;
  const height = fontSize + 12;

  ctx.font = `600 ${fontSize}px ${FONT}`;

  const width = ctx.measureText(text).width + 22;

  roundedRectPath(
    ctx,
    x - width / 2,
    y - height / 2,
    width,
    height,
    height / 2,
  );

  ctx.fillStyle = options.fill;
  ctx.fill();

  ctx.strokeStyle = options.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = options.textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);

  ctx.restore();
}

function drawRotateIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(x, y);

  const end = Math.PI * 1.65;
  const tipX = Math.cos(end) * radius;
  const tipY = Math.sin(end) * radius;
  const tangent = end + Math.PI / 2;
  const arrowSize = radius * 0.6;

  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.arc(0, 0, radius, Math.PI * 0.15, end);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(
    tipX - Math.cos(tangent - Math.PI / 5) * arrowSize,
    tipY - Math.sin(tangent - Math.PI / 5) * arrowSize,
  );
  ctx.lineTo(tipX, tipY);
  ctx.lineTo(
    tipX - Math.cos(tangent + Math.PI / 5) * arrowSize,
    tipY - Math.sin(tangent + Math.PI / 5) * arrowSize,
  );
  ctx.stroke();

  ctx.restore();
}

function drawRotateHandle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  active: boolean,
  accent: string,
): void {
  ctx.save();

  if (active) {
    drawCircle(
      ctx,
      x,
      y,
      ROTATE_HANDLE_RADIUS + 5,
      'rgba(37, 99, 235, 0.18)',
      'rgba(37, 99, 235, 0.45)',
      1.5,
    );
  }

  drawCircle(
    ctx,
    x,
    y,
    ROTATE_HANDLE_RADIUS - 3,
    active ? accent : 'rgba(255, 255, 255, 0.94)',
    accent,
    active ? 2 : 1.5,
  );

  drawRotateIcon(
    ctx,
    x,
    y,
    8,
    active ? '#ffffff' : accent,
  );

  ctx.restore();
}

function appendTriangle(
  ctx: CanvasRenderingContext2D,
  a: Point,
  b: Point,
  c: Point,
): void {
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(c.x, c.y);
  ctx.closePath();
}

// -----------------------------------------------------------------------------
// Ruler
// -----------------------------------------------------------------------------

function renderRuler(
  ctx: CanvasRenderingContext2D,
  ruler: RulerInstrument,
  activeHit: InstrumentHit | null | undefined,
): void {
  if (!ruler.visible || ruler.length <= 0) {
    return;
  }

  const { x, y, angle, length } = ruler;
  const moving = isActive(activeHit, 'ruler', 'body');

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  const fill = ctx.createLinearGradient(0, 0, 0, RULER_HEIGHT);
  fill.addColorStop(0, 'rgba(254, 243, 199, 0.78)');
  fill.addColorStop(0.5, 'rgba(253, 230, 138, 0.58)');
  fill.addColorStop(1, 'rgba(219, 234, 254, 0.68)');

  ctx.shadowColor = 'rgba(15, 23, 42, 0.18)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 3;

  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, length, RULER_HEIGHT);

  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // The top border is the exact mathematical measuring edge.
  ctx.strokeStyle = moving ? '#2563eb' : '#78350f';
  ctx.lineWidth = moving ? 2.5 : 1.5;
  ctx.strokeRect(0, 0, length, RULER_HEIGHT);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, length, RULER_HEIGHT);
  ctx.clip();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.lineWidth = 1;
  drawLine(ctx, 3, 3, Math.max(3, length - 3), 3);

  ctx.strokeStyle = 'rgba(146, 64, 14, 0.3)';
  drawLine(
    ctx,
    0,
    RULER_HEIGHT - 8,
    length,
    RULER_HEIGHT - 8,
  );

  const millimeter = PX_PER_CM / 10;
  const tickCount = Math.floor(length / millimeter + EPSILON);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `600 11px ${FONT}`;

  for (let i = 0; i <= tickCount; i += 1) {
    const tickX = i * millimeter;
    const fullCm = i % 10 === 0;
    const halfCm = i % 5 === 0;

    const tickHeight = fullCm ? 25 : halfCm ? 17 : 9;

    ctx.strokeStyle = fullCm ? '#422006' : '#78350f';
    ctx.lineWidth = fullCm ? 1.45 : halfCm ? 1.15 : 0.8;

    drawLine(ctx, tickX, 0, tickX, tickHeight);

    if (fullCm) {
      ctx.fillStyle = '#422006';
      ctx.fillText(
        String(i / 10),
        clamp(tickX, 7, Math.max(7, length - 10)),
        29,
      );
    }
  }

  ctx.restore();

  if (length >= 125) {
    drawPill(ctx, length / 2, 57, formatAngle(angle), {
      fill: 'rgba(255, 255, 255, 0.82)',
      border: 'rgba(120, 53, 15, 0.34)',
      textColor: '#78350f',
    });
  }

  drawRotateHandle(
    ctx,
    length - 28,
    38,
    isActive(activeHit, 'ruler', 'rotate'),
    '#b45309',
  );

  ctx.restore();
}

// -----------------------------------------------------------------------------
// 30-60-90 set square
// -----------------------------------------------------------------------------

function renderSetSquare(
  ctx: CanvasRenderingContext2D,
  square: SetSquareInstrument,
  activeHit: InstrumentHit | null | undefined,
): void {
  if (
    !square.visible ||
    square.legA <= 0 ||
    square.legB <= 0
  ) {
    return;
  }

  const { x, y, angle, legA, legB } = square;
  const moving = isActive(activeHit, 'setSquare', 'body');

  const outerA: Point = { x: 0, y: 0 };
  const outerB: Point = { x: legA, y: 0 };
  const outerC: Point = { x: 0, y: -legB };

  const hypotenuse = Math.hypot(legA, legB);
  const inradius = (legA + legB - hypotenuse) / 2;

  const inset = Math.min(42, inradius * 0.58);

  const innerA: Point = {
    x: inset,
    y: -inset,
  };

  const innerB: Point = {
    x: legA - inset * (legA + hypotenuse) / legB,
    y: -inset,
  };

  const innerC: Point = {
    x: inset,
    y: -legB + inset * (legB + hypotenuse) / legA,
  };

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  const fill = ctx.createLinearGradient(0, -legB, legA, 0);
  fill.addColorStop(0, 'rgba(224, 242, 254, 0.72)');
  fill.addColorStop(0.55, 'rgba(186, 230, 253, 0.66)');
  fill.addColorStop(1, 'rgba(125, 211, 252, 0.55)');

  ctx.beginPath();
  appendTriangle(ctx, outerA, outerB, outerC);
  appendTriangle(ctx, innerA, innerB, innerC);

  ctx.fillStyle = fill;
  ctx.fill('evenodd');

  ctx.strokeStyle = moving ? '#2563eb' : '#075985';
  ctx.lineWidth = moving ? 2.5 : 1.6;
  ctx.lineJoin = 'miter';
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  appendTriangle(ctx, outerA, outerB, outerC);
  ctx.clip();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 1.5;

  drawLine(ctx, 3, -3, Math.max(3, legA - 6), -3);
  drawLine(ctx, 3, -3, 3, Math.min(-3, -legB + 6));

  const millimeter = PX_PER_CM / 10;
  const horizontalTicks = Math.floor(legA / millimeter + EPSILON);
  const verticalTicks = Math.floor(legB / millimeter + EPSILON);

  ctx.font = `600 10px ${FONT}`;
  ctx.fillStyle = '#0c4a6e';

  // Horizontal leg measurements.
  for (let i = 0; i <= horizontalTicks; i += 1) {
    const position = i * millimeter;
    const fullCm = i % 10 === 0;
    const halfCm = i % 5 === 0;
    const available = legB * (1 - position / legA);

    const tickLength = Math.min(
      fullCm ? 17 : halfCm ? 12 : 6,
      available,
    );

    ctx.strokeStyle = '#075985';
    ctx.lineWidth = fullCm ? 1.3 : 0.8;

    drawLine(ctx, position, 0, position, -tickLength);

    if (
      fullCm &&
      i > 0 &&
      available >= 30 &&
      position < legA - 10
    ) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i / 10), position, -24);
    }
  }

  // Vertical leg measurements.
  for (let i = 0; i <= verticalTicks; i += 1) {
    const position = i * millimeter;
    const fullCm = i % 10 === 0;
    const halfCm = i % 5 === 0;
    const available = legA * (1 - position / legB);

    const tickLength = Math.min(
      fullCm ? 17 : halfCm ? 12 : 6,
      available,
    );

    ctx.strokeStyle = '#075985';
    ctx.lineWidth = fullCm ? 1.3 : 0.8;

    drawLine(ctx, 0, -position, tickLength, -position);

    if (
      fullCm &&
      i > 0 &&
      available >= 30 &&
      position < legB - 10
    ) {
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i / 10), 21, -position);
    }
  }

  // Right-angle marker.
  const marker = Math.min(23, inradius * 0.7);

  ctx.strokeStyle = '#0369a1';
  ctx.lineWidth = 1.8;

  ctx.beginPath();
  ctx.moveTo(0, -marker);
  ctx.lineTo(marker, -marker);
  ctx.lineTo(marker, 0);
  ctx.stroke();

  ctx.restore();

  drawRotateHandle(
    ctx,
    legA - 42,
    -24,
    isActive(activeHit, 'setSquare', 'rotate'),
    '#0369a1',
  );

  ctx.restore();
}

// -----------------------------------------------------------------------------
// Protractor
// -----------------------------------------------------------------------------

function renderProtractor(
  ctx: CanvasRenderingContext2D,
  protractor: ProtractorInstrument,
  activeHit: InstrumentHit | null | undefined,
): void {
  if (!protractor.visible || protractor.radius <= 0) {
    return;
  }

  const { x, y, angle, radius } = protractor;
  const moving = isActive(activeHit, 'protractor', 'body');

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  const fill = ctx.createLinearGradient(0, -radius, 0, 0);
  fill.addColorStop(0, 'rgba(236, 253, 245, 0.74)');
  fill.addColorStop(0.55, 'rgba(209, 250, 229, 0.66)');
  fill.addColorStop(1, 'rgba(226, 232, 240, 0.72)');

  ctx.beginPath();
  ctx.arc(0, 0, radius, Math.PI, TAU);
  ctx.closePath();

  ctx.fillStyle = fill;
  ctx.fill();

  ctx.strokeStyle = moving ? '#2563eb' : '#065f46';
  ctx.lineWidth = moving ? 2.5 : 1.6;
  ctx.stroke();

  const scale = Math.min(1, radius / 160);
  const ringRadius = radius - 34 * scale;

  if (ringRadius > 0) {
    ctx.beginPath();
    ctx.arc(0, 0, ringRadius, Math.PI, TAU);
    ctx.strokeStyle = 'rgba(6, 95, 70, 0.28)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }

  // Radial ticks at one-degree intervals.
  for (let degree = 0; degree <= 180; degree += 1) {
    const theta = degree * DEG;
    const major = degree % 10 === 0;
    const medium = degree % 5 === 0;

    const tickLength =
      (major ? 26 : medium ? 18 : 9) * scale;

    const innerRadius = radius - tickLength;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);

    ctx.strokeStyle = major ? '#064e3b' : '#047857';
    ctx.lineWidth = major ? 1.5 : medium ? 1.1 : 0.65;

    drawLine(
      ctx,
      radius * cos,
      -radius * sin,
      innerRadius * cos,
      -innerRadius * sin,
    );
  }

  const labels = [0, 30, 45, 60, 90, 120, 135, 150, 180];
  const labelRadius = radius - 47 * scale;
  const labelFontSize = clamp(radius * 0.075, 8, 13);

  ctx.fillStyle = '#064e3b';
  ctx.font = `600 ${labelFontSize}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const degree of labels) {
    const theta = degree * DEG;

    const labelX = Math.cos(theta) * labelRadius;
    const labelY = Math.min(
      -labelFontSize * 0.7,
      -Math.sin(theta) * labelRadius,
    );

    ctx.fillText(`${degree}°`, labelX, labelY);
  }

  // Reference lines for the commonly used angles.
  ctx.save();
  ctx.setLineDash([3, 5]);
  ctx.strokeStyle = 'rgba(4, 120, 87, 0.2)';
  ctx.lineWidth = 0.85;

  for (const degree of [30, 45, 60, 90, 120, 135, 150]) {
    const theta = degree * DEG;
    const guideLength = Math.max(0, labelRadius - 13);

    drawLine(
      ctx,
      0,
      0,
      Math.cos(theta) * guideLength,
      -Math.sin(theta) * guideLength,
    );
  }

  ctx.restore();

  // Exact baseline and center crosshair.
  ctx.strokeStyle = '#065f46';
  ctx.lineWidth = 1.7;
  drawLine(ctx, -radius, 0, radius, 0);

  ctx.strokeStyle = '#0f766e';
  ctx.lineWidth = 1.4;

  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, TAU);
  ctx.stroke();

  drawLine(ctx, -13, 0, 13, 0);
  drawLine(ctx, 0, -13, 0, 13);

  drawRotateHandle(
    ctx,
    radius - 28,
    -28,
    isActive(activeHit, 'protractor', 'rotate'),
    '#047857',
  );

  ctx.restore();
}

// -----------------------------------------------------------------------------
// Drafting compass
// -----------------------------------------------------------------------------

function drawCompassLeg(
  ctx: CanvasRenderingContext2D,
  hinge: Point,
  tip: Point,
  pencil: boolean,
): void {
  const dx = tip.x - hinge.x;
  const dy = tip.y - hinge.y;
  const length = Math.hypot(dx, dy);

  if (length <= EPSILON) {
    return;
  }

  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;

  const shoulder = 9;
  const tipWidth = pencil ? 5.5 : 3;
  const taperLength = pencil ? 26 : 24;

  const endX = tip.x - ux * taperLength;
  const endY = tip.y - uy * taperLength;

  const metal = ctx.createLinearGradient(
    hinge.x - nx * shoulder,
    hinge.y - ny * shoulder,
    hinge.x + nx * shoulder,
    hinge.y + ny * shoulder,
  );

  metal.addColorStop(0, pencil ? '#1e3a8a' : '#334155');
  metal.addColorStop(0.28, pencil ? '#60a5fa' : '#e2e8f0');
  metal.addColorStop(0.56, pencil ? '#bfdbfe' : '#f8fafc');
  metal.addColorStop(1, pencil ? '#1d4ed8' : '#64748b');

  ctx.beginPath();

  ctx.moveTo(
    hinge.x + nx * shoulder,
    hinge.y + ny * shoulder,
  );

  ctx.lineTo(
    endX + nx * tipWidth,
    endY + ny * tipWidth,
  );

  ctx.lineTo(
    endX - nx * tipWidth,
    endY - ny * tipWidth,
  );

  ctx.lineTo(
    hinge.x - nx * shoulder,
    hinge.y - ny * shoulder,
  );

  ctx.closePath();

  ctx.fillStyle = metal;
  ctx.fill();

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Polished edge highlight.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.lineWidth = 1.5;

  drawLine(
    ctx,
    hinge.x - nx * 3,
    hinge.y - ny * 3,
    endX - nx,
    endY - ny,
  );

  // Needle or pencil nib converges at the exact contact point.
  ctx.beginPath();

  ctx.moveTo(
    endX + nx * tipWidth,
    endY + ny * tipWidth,
  );

  ctx.lineTo(tip.x, tip.y);

  ctx.lineTo(
    endX - nx * tipWidth,
    endY - ny * tipWidth,
  );

  ctx.closePath();

  ctx.fillStyle = pencil ? '#d6b88a' : '#cbd5e1';
  ctx.fill();

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  if (pencil) {
    ctx.beginPath();
    ctx.moveTo(
      tip.x - ux * 7 + nx * 1.5,
      tip.y - uy * 7 + ny * 1.5,
    );
    ctx.lineTo(tip.x, tip.y);
    ctx.lineTo(
      tip.x - ux * 7 - nx * 1.5,
      tip.y - uy * 7 - ny * 1.5,
    );
    ctx.closePath();

    ctx.fillStyle = '#1e293b';
    ctx.fill();
  }
}

function drawCompassMoveHandle(
  ctx: CanvasRenderingContext2D,
  active: boolean,
): void {
  drawCircle(
    ctx,
    0,
    0,
    COMPASS_MOVE_RADIUS,
    active
      ? 'rgba(245, 158, 11, 0.32)'
      : 'rgba(254, 243, 199, 0.26)',
    '#f59e0b',
    active ? 2.8 : 1.7,
  );

  ctx.strokeStyle = '#b45309';
  ctx.lineWidth = 1.7;
  ctx.lineCap = 'round';

  drawLine(ctx, -10, 0, 10, 0);
  drawLine(ctx, 0, -10, 0, 10);

  drawCircle(
    ctx,
    0,
    0,
    3.2,
    '#334155',
    '#ffffff',
    1,
  );
}

function drawCompassResizeHandle(
  ctx: CanvasRenderingContext2D,
  x: number,
  active: boolean,
): void {
  drawCircle(
    ctx,
    x,
    0,
    COMPASS_RESIZE_RADIUS,
    active
      ? 'rgba(37, 99, 235, 0.95)'
      : 'rgba(219, 234, 254, 0.96)',
    '#2563eb',
    active ? 2.6 : 1.8,
  );

  ctx.strokeStyle = active ? '#ffffff' : '#1d4ed8';
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(x - 11, 0);
  ctx.lineTo(x + 11, 0);

  ctx.moveTo(x - 6, -5);
  ctx.lineTo(x - 11, 0);
  ctx.lineTo(x - 6, 5);

  ctx.moveTo(x + 6, -5);
  ctx.lineTo(x + 11, 0);
  ctx.lineTo(x + 6, 5);

  ctx.stroke();
}

function drawCompassPencilHandle(
  ctx: CanvasRenderingContext2D,
  x: number,
  active: boolean,
): void {
  drawCircle(
    ctx,
    x,
    0,
    COMPASS_DRAW_RADIUS,
    active
      ? 'rgba(16, 185, 129, 0.30)'
      : 'rgba(209, 250, 229, 0.32)',
    '#059669',
    active ? 3 : 2,
  );

  drawRotateIcon(ctx, x, 0, 15, '#047857');

  drawCircle(
    ctx,
    x,
    0,
    4,
    '#059669',
    '#ffffff',
    1.5,
  );

  // Secondary indicator for the pencil-spin interaction.
  drawCircle(
    ctx,
    x + 19,
    -19,
    5.5,
    '#2563eb',
    '#ffffff',
    1.5,
  );
}

function renderCompass(
  ctx: CanvasRenderingContext2D,
  compass: CompassInstrument,
  isDarkBg: boolean,
  activeHit: InstrumentHit | null | undefined,
): void {
  if (!compass.visible || compass.radius <= 0) {
    return;
  }

  const { cx, cy, angle, radius } = compass;

  const hingeHeight = clamp(radius * 0.52 + 54, 84, 220);

  const hinge: Point = {
    x: radius / 2,
    y: -hingeHeight,
  };

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  // Dashed radius guide from needle center to pencil tip.
  ctx.save();
  ctx.setLineDash([5, 5]);

  ctx.strokeStyle = isDarkBg
    ? 'rgba(226, 232, 240, 0.68)'
    : 'rgba(51, 65, 85, 0.42)';

  ctx.lineWidth = 1.2;
  drawLine(ctx, 0, 0, radius, 0);
  ctx.restore();

  ctx.shadowColor = 'rgba(15, 23, 42, 0.24)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;

  drawCompassLeg(ctx, hinge, { x: 0, y: 0 }, false);

  drawCompassLeg(
    ctx,
    hinge,
    { x: radius, y: 0 },
    true,
  );

  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // Knurled adjustment knob.
  roundedRectPath(
    ctx,
    hinge.x - 8,
    hinge.y - 31,
    16,
    25,
    4,
  );

  const knob = ctx.createLinearGradient(
    hinge.x - 8,
    0,
    hinge.x + 8,
    0,
  );

  knob.addColorStop(0, '#475569');
  knob.addColorStop(0.45, '#e2e8f0');
  knob.addColorStop(1, '#64748b');

  ctx.fillStyle = knob;
  ctx.fill();

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  for (let i = 0; i < 5; i += 1) {
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.45)';
    ctx.lineWidth = 0.8;

    drawLine(
      ctx,
      hinge.x - 6,
      hinge.y - 27 + i * 3,
      hinge.x + 6,
      hinge.y - 27 + i * 3,
    );
  }

  // Metallic pivot hinge.
  const pivot = ctx.createRadialGradient(
    hinge.x - 4,
    hinge.y - 5,
    1,
    hinge.x,
    hinge.y,
    17,
  );

  pivot.addColorStop(0, '#ffffff');
  pivot.addColorStop(0.4, '#cbd5e1');
  pivot.addColorStop(1, '#64748b');

  ctx.beginPath();
  ctx.arc(hinge.x, hinge.y, 17, 0, TAU);
  ctx.fillStyle = pivot;
  ctx.fill();

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  drawCircle(
    ctx,
    hinge.x,
    hinge.y,
    6.5,
    '#cbd5e1',
    '#64748b',
    1.3,
  );

  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.5;

  drawLine(
    ctx,
    hinge.x - 3.5,
    hinge.y + 3.5,
    hinge.x + 3.5,
    hinge.y - 3.5,
  );

  drawCompassMoveHandle(
    ctx,
    isActive(activeHit, 'compass', 'body'),
  );

  drawCompassResizeHandle(
    ctx,
    radius * 0.65,
    isActive(activeHit, 'compass', 'resize'),
  );

  drawCompassPencilHandle(
    ctx,
    radius,
    isActive(activeHit, 'compass', 'draw-arc'),
  );

  ctx.restore();

  // Keep the live radius readout upright at every compass angle.
  const labelPosition = toWorld(
    radius / 2,
    -hingeHeight * 0.43,
    cx,
    cy,
    angle,
  );

  drawPill(
    ctx,
    labelPosition.x,
    labelPosition.y,
    `R = ${(radius / PX_PER_CM).toFixed(1)} cm`,
    {
      fill: isDarkBg
        ? 'rgba(15, 23, 42, 0.94)'
        : 'rgba(255, 255, 255, 0.94)',
      border: isDarkBg ? '#94a3b8' : '#64748b',
      textColor: isDarkBg ? '#f8fafc' : '#1e293b',
      fontSize: 14,
    },
  );
}

// -----------------------------------------------------------------------------
// Arc preview
// -----------------------------------------------------------------------------

function renderArcPreview(
  ctx: CanvasRenderingContext2D,
  preview: InstrumentArcPreview,
  isDarkBg: boolean,
): void {
  if (preview.r <= 0) {
    return;
  }

  const {
    cx,
    cy,
    r,
    startAngle,
    endAngle,
    color,
    size,
  } = preview;

  ctx.save();

  // Subtle construction guide for the complete circle.
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);

  ctx.setLineDash([4, 7]);
  ctx.lineWidth = 1;

  ctx.strokeStyle = isDarkBg
    ? 'rgba(226, 232, 240, 0.25)'
    : 'rgba(51, 65, 85, 0.22)';

  ctx.stroke();
  ctx.setLineDash([]);

  const sweep = endAngle - startAngle;

  if (Math.abs(sweep) > EPSILON) {
    const limitedSweep = clamp(sweep, -TAU, TAU);

    ctx.beginPath();
    ctx.arc(
      cx,
      cy,
      r,
      startAngle,
      startAngle + limitedSweep,
      limitedSweep < 0,
    );

    ctx.strokeStyle = color;
    ctx.globalAlpha *= 0.9;
    ctx.lineWidth = Math.max(0.5, size);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  ctx.restore();
}

// -----------------------------------------------------------------------------
// Public renderer
// -----------------------------------------------------------------------------

export function renderMathInstruments(
  ctx: CanvasRenderingContext2D,
  instruments: MathInstrumentsState,
  isDarkBg: boolean,
  activeHit?: InstrumentHit | null,
  activeArcPreview?: InstrumentArcPreview | null,
): void {
  ctx.save();

  try {
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    ctx.setLineDash([]);

    if (activeArcPreview) {
      renderArcPreview(ctx, activeArcPreview, isDarkBg);
    }

    renderRuler(ctx, instruments.ruler, activeHit);
    renderSetSquare(ctx, instruments.setSquare, activeHit);
    renderProtractor(ctx, instruments.protractor, activeHit);
    renderCompass(ctx, instruments.compass, isDarkBg, activeHit);
  } finally {
    ctx.restore();
  }
}

// -----------------------------------------------------------------------------
// Pointer interaction state
// -----------------------------------------------------------------------------

interface MoveDrag {
  kind: 'body';
  hit: InstrumentHit;
  pointerStart: Point;
  origin: Point;
}

interface RotateDrag {
  kind: 'rotate';
  hit: InstrumentHit;
  instrument: PlanarInstrument;
  origin: Point;
  rawAngle: number;
  lastPointerAngle: number;
}

interface ResizeDrag {
  kind: 'resize';
  hit: InstrumentHit;
  center: Point;
  initialRadius: number;
  initialPointerProjection: number;
  angle: number;
}

interface ArcDrag {
  kind: 'draw-arc';
  hit: InstrumentHit;
  center: Point;
  radius: number;
  startAngle: number;
  currentAngle: number;
  minimumAngle: number;
  maximumAngle: number;
  lastPointerAngle: number;
  lastTimestamp: number;
  stroke: StrokeItem;
}

type InstrumentDrag =
  | MoveDrag
  | RotateDrag
  | ResizeDrag
  | ArcDrag;

interface PendingFrame {
  instruments: Partial<MathInstrumentsState>;
  liveStroke?: StrokeItem;
}

function updatePlanarInstrument(
  instruments: MathInstrumentsState,
  instrument: PlanarInstrument,
  patch: {
    x?: number;
    y?: number;
    angle?: number;
  },
): Partial<MathInstrumentsState> {
  switch (instrument) {
    case 'ruler':
      return {
        ruler: {
          ...instruments.ruler,
          ...patch,
        },
      };

    case 'setSquare':
      return {
        setSquare: {
          ...instruments.setSquare,
          ...patch,
        },
      };

    case 'protractor':
      return {
        protractor: {
          ...instruments.protractor,
          ...patch,
        },
      };
  }
}

function makeArcPoint(
  center: Point,
  radius: number,
  angle: number,
  timestamp: number,
): InkPoint {
  const point = circlePoint(
    center.x,
    center.y,
    radius,
    angle,
  );

  return {
    x: point.x,
    y: point.y,
    pressure: 0.5,
    t: timestamp,
  };
}

// -----------------------------------------------------------------------------
// Instrument interaction controller
// -----------------------------------------------------------------------------

export class InstrumentInteractionController {
  private drag: InstrumentDrag | null = null;

  private pendingFrame: PendingFrame | null = null;
  private frameId: number | null = null;

  public isDragging(): boolean {
    return this.drag !== null;
  }

  public getActiveHit(): InstrumentHit | null {
    return this.drag ? { ...this.drag.hit } : null;
  }

  public getArcPreview(): InstrumentArcPreview | null {
    const drag = this.drag;

    if (!drag || drag.kind !== 'draw-arc') {
      return null;
    }

    return {
      cx: drag.center.x,
      cy: drag.center.y,
      r: drag.radius,
      startAngle: drag.startAngle,
      endAngle: drag.currentAngle,
      color: drag.stroke.color,
      size: drag.stroke.size,
    };
  }

  public tryPointerDown(
    e: BoardPointerEvent,
    ctx: BoardPluginContext,
  ): boolean {
    if (this.drag) {
      return true;
    }

    if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
      return false;
    }

    const instruments = ctx.getInstruments();
    const hit = hitTestInstruments(e.x, e.y, instruments);

    if (!hit) {
      return false;
    }

    const compass = instruments.compass;

    switch (hit.part) {
      case 'body': {
        const origin: Point =
          hit.instrument === 'compass'
            ? { x: compass.cx, y: compass.cy }
            : {
                x: instruments[hit.instrument].x,
                y: instruments[hit.instrument].y,
              };

        this.drag = {
          kind: 'body',
          hit,
          origin,
          pointerStart: { x: e.x, y: e.y },
        };

        break;
      }

      case 'rotate': {
        if (hit.instrument === 'compass') {
          return false;
        }

        const instrument = instruments[hit.instrument];

        this.drag = {
          kind: 'rotate',
          hit,
          instrument: hit.instrument,
          origin: {
            x: instrument.x,
            y: instrument.y,
          },
          rawAngle: instrument.angle,
          lastPointerAngle: Math.atan2(
            e.y - instrument.y,
            e.x - instrument.x,
          ),
        };

        break;
      }

      case 'resize': {
        if (hit.instrument !== 'compass') {
          return false;
        }

        const projection =
          (e.x - compass.cx) * Math.cos(compass.angle) +
          (e.y - compass.cy) * Math.sin(compass.angle);

        this.drag = {
          kind: 'resize',
          hit,
          center: { x: compass.cx, y: compass.cy },
          initialRadius: compass.radius,
          initialPointerProjection: projection,
          angle: compass.angle,
        };

        break;
      }

      case 'draw-arc': {
        if (
          hit.instrument !== 'compass' ||
          compass.radius <= 0
        ) {
          return false;
        }

        const settings = ctx.getToolSettings();

        const center: Point = {
          x: compass.cx,
          y: compass.cy,
        };

        const stroke: StrokeItem = {
          id: createStrokeId(ctx.role),
          kind: 'calligraphy',
          color: settings.penColor,
          size: settings.penSize,
          opacity: 1,
          smoothing: 0,
          points: [
            makeArcPoint(
              center,
              compass.radius,
              compass.angle,
              e.t,
            ),
          ],
        };

        this.drag = {
          kind: 'draw-arc',
          hit,
          center,
          radius: compass.radius,
          startAngle: compass.angle,
          currentAngle: compass.angle,
          minimumAngle: compass.angle,
          maximumAngle: compass.angle,
          lastPointerAngle: Math.atan2(
            e.y - compass.cy,
            e.x - compass.cx,
          ),
          lastTimestamp: e.t,
          stroke,
        };

        ctx.setLiveStroke({
          ...stroke,
          points: stroke.points.slice(),
        });

        break;
      }
    }

    ctx.requestRender();

    return true;
  }

  public onPointerMove(
    e: BoardPointerEvent,
    ctx: BoardPluginContext,
  ): boolean {
    if (!this.drag) {
      return false;
    }

    this.updateDrag(e, ctx);
    return true;
  }

  public onPointerUp(
    e: BoardPointerEvent,
    ctx: BoardPluginContext,
  ): boolean {
    const drag = this.drag;

    if (!drag) {
      return false;
    }

    // Capture the final pointer position and synchronously flush pending state.
    this.updateDrag(e, ctx);
    this.flushFrame(ctx);

    try {
      if (drag.kind === 'draw-arc') {
        this.commitArc(drag, ctx);
      }
    } finally {
      this.drag = null;
      ctx.requestRender();
    }

    return true;
  }

  public cancel(ctx: BoardPluginContext): void {
    const drag = this.drag;

    this.flushFrame(ctx);
    this.drag = null;

    if (drag?.kind === 'draw-arc') {
      ctx.setLiveStroke(null);
    }

    ctx.requestRender();
  }

  private updateDrag(
    e: BoardPointerEvent,
    ctx: BoardPluginContext,
  ): void {
    const drag = this.drag;

    if (!drag) {
      return;
    }

    const instruments = ctx.getInstruments();

    switch (drag.kind) {
      case 'body': {
        const x = drag.origin.x + e.x - drag.pointerStart.x;
        const y = drag.origin.y + e.y - drag.pointerStart.y;

        if (drag.hit.instrument === 'compass') {
          this.queueFrame(ctx, {
            compass: {
              ...instruments.compass,
              cx: x,
              cy: y,
            },
          });
        } else {
          this.queueFrame(
            ctx,
            updatePlanarInstrument(
              instruments,
              drag.hit.instrument,
              { x, y },
            ),
          );
        }

        break;
      }

      case 'rotate': {
        const dx = e.x - drag.origin.x;
        const dy = e.y - drag.origin.y;

        if (Math.hypot(dx, dy) <= EPSILON) {
          break;
        }

        const pointerAngle = Math.atan2(dy, dx);

        drag.rawAngle += signedAngleDelta(
          drag.lastPointerAngle,
          pointerAngle,
        );

        drag.lastPointerAngle = pointerAngle;

        const angle = snapRotation(
          drag.rawAngle,
          e.shiftKey,
        );

        this.queueFrame(
          ctx,
          updatePlanarInstrument(
            instruments,
            drag.instrument,
            { angle },
          ),
        );

        break;
      }

      case 'resize': {
        // Project the pointer onto the compass arm so resizing preserves angle.
        const projection =
          (e.x - drag.center.x) * Math.cos(drag.angle) +
          (e.y - drag.center.y) * Math.sin(drag.angle);

        const radiusDelta =
          (projection - drag.initialPointerProjection) / 0.65;

        const radius = clamp(
          drag.initialRadius + radiusDelta,
          MIN_COMPASS_RADIUS,
          MAX_COMPASS_RADIUS,
        );

        this.queueFrame(ctx, {
          compass: {
            ...instruments.compass,
            radius,
          },
        });

        break;
      }

      case 'draw-arc': {
        this.updateArc(e, drag, instruments, ctx);
        break;
      }
    }
  }

  private updateArc(
    e: BoardPointerEvent,
    drag: ArcDrag,
    instruments: MathInstrumentsState,
    ctx: BoardPluginContext,
  ): void {
    const dx = e.x - drag.center.x;
    const dy = e.y - drag.center.y;

    // Avoid an undefined direction when the pointer crosses the needle.
    if (Math.hypot(dx, dy) <= EPSILON) {
      return;
    }

    const pointerAngle = Math.atan2(dy, dx);

    const delta = signedAngleDelta(
      drag.lastPointerAngle,
      pointerAngle,
    );

    drag.lastPointerAngle = pointerAngle;

    if (Math.abs(delta) <= EPSILON) {
      return;
    }

    const previousAngle = drag.currentAngle;
    const nextAngle = previousAngle + delta;

    const timestamp = Math.max(e.t, drag.lastTimestamp);

    // Sample every two logical pixels at most, with a two-degree upper
    // bound on angular spacing. Every sample lies on the exact circle.
    const maximumStep = Math.min(
      2 * DEG,
      2 / drag.radius,
    );

    const steps = Math.max(
      1,
      Math.ceil(Math.abs(delta) / maximumStep),
    );

    for (let i = 1; i <= steps; i += 1) {
      const fraction = i / steps;
      const angle = previousAngle + delta * fraction;

      const t =
        drag.lastTimestamp +
        (timestamp - drag.lastTimestamp) * fraction;

      drag.stroke.points.push(
        makeArcPoint(
          drag.center,
          drag.radius,
          angle,
          t,
        ),
      );
    }

    drag.currentAngle = nextAngle;
    drag.minimumAngle = Math.min(drag.minimumAngle, nextAngle);
    drag.maximumAngle = Math.max(drag.maximumAngle, nextAngle);
    drag.lastTimestamp = timestamp;

    this.queueFrame(
      ctx,
      {
        compass: {
          ...instruments.compass,
          cx: drag.center.x,
          cy: drag.center.y,
          radius: drag.radius,
          angle: normalizeAngle(nextAngle),
        },
      },
      drag.stroke,
    );
  }

  private commitArc(
    drag: ArcDrag,
    ctx: BoardPluginContext,
  ): void {
    const sweep = drag.maximumAngle - drag.minimumAngle;

    try {
      if (
        drag.stroke.points.length < 2 ||
        sweep <= EPSILON
      ) {
        return;
      }

      const points = drag.stroke.points.slice();

      if (sweep >= 345 * DEG) {
        const circle: StrokeItem = {
          ...drag.stroke,
          points,
          kind: 'shape-circle',
          shape: {
            type: 'circle',
            cx: drag.center.x,
            cy: drag.center.y,
            r: drag.radius,
          },
        };

        ctx.addStroke(circle);
      } else {
        const arc: StrokeItem = {
          ...drag.stroke,
          points,
          kind: 'calligraphy',
          smoothing: 0,
        };

        ctx.addStroke(arc);
      }
    } finally {
      ctx.setLiveStroke(null);
    }
  }

  // ---------------------------------------------------------------------------
  // Frame-coalesced rendering and dual-screen synchronization
  // ---------------------------------------------------------------------------

  private queueFrame(
    ctx: BoardPluginContext,
    instruments: Partial<MathInstrumentsState>,
    liveStroke?: StrokeItem,
  ): void {
    const previous = this.pendingFrame;

    this.pendingFrame = {
      instruments: {
        ...previous?.instruments,
        ...instruments,
      },
      liveStroke:
        liveStroke ?? previous?.liveStroke,
    };

    // Keep pointer sampling independent of display refresh rate.
    // Instrument state and live ink are published together through the
    // board's existing synchronization contract once per animation frame.
    if (typeof requestAnimationFrame === 'function') {
      if (this.frameId === null) {
        this.frameId = requestAnimationFrame(() => {
          this.frameId = null;
          this.publishFrame(ctx);
        });
      }
    } else {
      this.publishFrame(ctx);
    }
  }

  private publishFrame(ctx: BoardPluginContext): void {
    const pending = this.pendingFrame;

    if (!pending) {
      return;
    }

    this.pendingFrame = null;

    ctx.updateInstruments(pending.instruments);

    if (pending.liveStroke) {
      // Publish immutable point-array snapshots for IPC and rendering.
      ctx.setLiveStroke({
        ...pending.liveStroke,
        points: pending.liveStroke.points.slice(),
      });
    }

    ctx.requestRender();
  }

  private flushFrame(ctx: BoardPluginContext): void {
    if (this.frameId !== null) {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this.frameId);
      }

      this.frameId = null;
    }

    this.publishFrame(ctx);
  }
}