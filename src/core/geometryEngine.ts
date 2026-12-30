import { BOARD_WIDTH, BOARD_HEIGHT, PX_PER_CM } from './types';
import type { GeometryObjectItem } from './types';
import { renderSolid3DObject } from './solid3dEngine';
import {
  renderInequalitySystem,
  renderMultiFunctionGraph,
  renderNumberLine,
} from './algebraEngine';
import { renderVariationTable } from './variationEngine';

// -----------------------------------------------------------------------------
// Resolved geometry types
// -----------------------------------------------------------------------------

export type ResolvedPoint = {
  id: string;
  x: number;
  y: number;
  label: string;
  color: string;
  free: boolean;
  traceEnabled?: boolean;
  traceColor?: string;
};

export type ResolvedLine = {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  infinite: boolean;
  ray?: boolean;
  arrowEnd?: boolean;
  color: string;
  dashed?: boolean;
  rightAngleAt?: {
    x: number;
    y: number;
    ux: number;
    uy: number;
    vx: number;
    vy: number;
  };
};

export type ResolvedCircle = {
  id: string;
  cx: number;
  cy: number;
  r: number;
  color: string;
  dashed?: boolean;
};

export type ResolvedPolygon = {
  id: string;
  vertices: Array<{ x: number; y: number }>;
  color: string;
  fillOpacity: number;
};

export type ResolvedAngleMeasure = {
  id: string;
  vertex: { x: number; y: number };
  a: { x: number; y: number };
  c: { x: number; y: number };
  degrees: number;
  color: string;
};

export type ResolvedLengthMeasure = {
  id: string;
  a: { x: number; y: number };
  b: { x: number; y: number };
  lengthCm: number;
  color: string;
};

export type ResolvedGeometryScene = {
  points: Map<string, ResolvedPoint>;
  lines: Map<string, ResolvedLine>;
  circles: Map<string, ResolvedCircle>;
  polygons: Map<string, ResolvedPolygon>;
  midpoints: Array<{
    id?: string;
    a: { x: number; y: number };
    b: { x: number; y: number };
    m: { x: number; y: number };
    color: string;
    showTicks: boolean;
  }>;
  angleMeasures: ResolvedAngleMeasure[];
  lengthMeasures: ResolvedLengthMeasure[];
};

type Vec2 = { x: number; y: number };

type RightAngle = NonNullable<ResolvedLine['rightAngleAt']>;

type PointItem = Extract<GeometryObjectItem, { label: string }>;

type AxesGraphItem = Extract<GeometryObjectItem, { kind: 'axes-graph' }>;

type LinearKind = Extract<
  GeometryObjectItem,
  { kind: 'segment' | 'line' }
>;

type Intersectable = ResolvedLine | ResolvedCircle;

type MathExpression = (x: number) => number;

const EPSILON = 1e-7;
const ANGULAR_EPSILON = 1e-12;
const TAU = Math.PI * 2;
const MAX_RESOLUTION_PASSES = 4;

const DEFAULT_POINT_HIT_RADIUS = 14;
const DEFAULT_LINEAR_HIT_RADIUS = 10;
const DEFAULT_CIRCLE_HIT_RADIUS = 10;

const RIGHT_ANGLE_SIZE = 16;

// -----------------------------------------------------------------------------
// Vector mathematics
// -----------------------------------------------------------------------------

function add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

function subtract(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

function scale(v: Vec2, factor: number): Vec2 {
  return { x: v.x * factor, y: v.y * factor };
}

function dot(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.y * b.y;
}

function cross(a: Vec2, b: Vec2): number {
  return a.x * b.y - a.y * b.x;
}

function magnitude(v: Vec2): number {
  return Math.hypot(v.x, v.y);
}

function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function normalize(v: Vec2): Vec2 | null {
  const length = magnitude(v);

  if (!Number.isFinite(length) || length <= EPSILON) {
    return null;
  }

  return {
    x: v.x / length,
    y: v.y / length,
  };
}

function perpendicular(v: Vec2): Vec2 {
  return { x: -v.y, y: v.x };
}

function midpoint(a: Vec2, b: Vec2): Vec2 {
  return {
    x: a.x / 2 + b.x / 2,
    y: a.y / 2 + b.y / 2,
  };
}

function isFinitePoint(p: Vec2): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function lineStart(line: ResolvedLine): Vec2 {
  return { x: line.x1, y: line.y1 };
}

function lineEnd(line: ResolvedLine): Vec2 {
  return { x: line.x2, y: line.y2 };
}

function lineDirection(line: ResolvedLine): Vec2 | null {
  return normalize(subtract(lineEnd(line), lineStart(line)));
}

function circleCenter(circle: ResolvedCircle): Vec2 {
  return { x: circle.cx, y: circle.cy };
}

function rotate(v: Vec2, angle: number): Vec2 {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  return {
    x: v.x * cos - v.y * sin,
    y: v.x * sin + v.y * cos,
  };
}

function isResolvedLine(
  object: Intersectable
): object is ResolvedLine {
  return 'x1' in object;
}

/**
 * Projects a point onto the supporting straight line.
 * Segments use their supporting line for geometric constructions.
 */
function projectOntoLine(
  point: Vec2,
  line: ResolvedLine
): Vec2 | null {
  const direction = lineDirection(line);

  if (!direction) {
    return null;
  }

  const start = lineStart(line);
  const t = dot(subtract(point, start), direction);

  return add(start, scale(direction, t));
}

function makeRightAngle(
  origin: Vec2,
  u: Vec2,
  v: Vec2
): RightAngle {
  return {
    x: origin.x,
    y: origin.y,
    ux: u.x,
    uy: u.y,
    vx: v.x,
    vy: v.y,
  };
}

// -----------------------------------------------------------------------------
// Intersections
// -----------------------------------------------------------------------------

function isWithinLinearBounds(
  line: ResolvedLine,
  parameter: number
): boolean {
  if (line.infinite) {
    return true;
  }

  const length = distance(lineStart(line), lineEnd(line));

  return (
    parameter >= -EPSILON &&
    parameter <= length + EPSILON
  );
}

function intersectLineLine(
  a: ResolvedLine,
  b: ResolvedLine
): Vec2[] {
  const p = lineStart(a);
  const q = lineStart(b);

  const u = lineDirection(a);
  const v = lineDirection(b);

  if (!u || !v) {
    return [];
  }

  const denominator = cross(u, v);

  // Parallel and coincident lines have no unique intersection.
  if (Math.abs(denominator) <= ANGULAR_EPSILON) {
    return [];
  }

  const offset = subtract(q, p);

  const t = cross(offset, v) / denominator;
  const s = cross(offset, u) / denominator;

  if (
    !isWithinLinearBounds(a, t) ||
    !isWithinLinearBounds(b, s)
  ) {
    return [];
  }

  const intersection = add(p, scale(u, t));

  return isFinitePoint(intersection) ? [intersection] : [];
}

function intersectLineCircle(
  line: ResolvedLine,
  circle: ResolvedCircle
): Vec2[] {
  const start = lineStart(line);
  const direction = lineDirection(line);

  if (!direction) {
    return [];
  }

  const centerOffset = subtract(circleCenter(circle), start);

  const projection = dot(centerOffset, direction);
  const perpendicularDistance = Math.abs(
    cross(centerOffset, direction)
  );

  if (perpendicularDistance > circle.r + EPSILON) {
    return [];
  }

  // Tangency produces a single intersection.
  if (
    Math.abs(perpendicularDistance - circle.r) <= EPSILON
  ) {
    if (!isWithinLinearBounds(line, projection)) {
      return [];
    }

    const tangent = add(start, scale(direction, projection));

    return isFinitePoint(tangent) ? [tangent] : [];
  }

  const offset = Math.sqrt(
    Math.max(
      0,
      (circle.r - perpendicularDistance) *
        (circle.r + perpendicularDistance)
    )
  );

  const parameters = [
    projection - offset,
    projection + offset,
  ];

  const intersections: Vec2[] = [];

  for (const parameter of parameters) {
    if (!isWithinLinearBounds(line, parameter)) {
      continue;
    }

    const point = add(start, scale(direction, parameter));

    if (isFinitePoint(point)) {
      intersections.push(point);
    }
  }

  return intersections;
}

function intersectCircleCircle(
  a: ResolvedCircle,
  b: ResolvedCircle
): Vec2[] {
  const centerA = circleCenter(a);
  const centerB = circleCenter(b);

  const offset = subtract(centerB, centerA);
  const d = magnitude(offset);

  if (!Number.isFinite(d) || d <= EPSILON) {
    return [];
  }

  if (d > a.r + b.r + EPSILON) {
    return [];
  }

  if (d < Math.abs(a.r - b.r) - EPSILON) {
    return [];
  }

  const direction = scale(offset, 1 / d);

  const along =
    ((a.r - b.r) * (a.r + b.r) + d * d) /
    (2 * d);

  const base = add(centerA, scale(direction, along));

  if (!isFinitePoint(base)) {
    return [];
  }

  const tangent =
    Math.abs(d - (a.r + b.r)) <= EPSILON ||
    Math.abs(d - Math.abs(a.r - b.r)) <= EPSILON;

  if (tangent) {
    return [base];
  }

  const height = Math.sqrt(
    Math.max(0, (a.r - along) * (a.r + along))
  );

  if (height <= EPSILON) {
    return [base];
  }

  const normal = perpendicular(direction);

  return [
    add(base, scale(normal, height)),
    add(base, scale(normal, -height)),
  ].filter(isFinitePoint);
}

/**
 * Intersections use a deterministic screen-coordinate ordering.
 * Index 0 is the leftmost point, then the uppermost for equal X.
 */
function findIntersections(
  a: Intersectable,
  b: Intersectable
): Vec2[] {
  let points: Vec2[];

  if (isResolvedLine(a)) {
    points = isResolvedLine(b)
      ? intersectLineLine(a, b)
      : intersectLineCircle(a, b);
  } else {
    points = isResolvedLine(b)
      ? intersectLineCircle(b, a)
      : intersectCircleCircle(a, b);
  }

  points.sort(
    (p, q) =>
      (Math.abs(p.x - q.x) > EPSILON ? p.x - q.x : p.y - q.y)
  );

  return points;
}

// -----------------------------------------------------------------------------
// Geometry resolution
// -----------------------------------------------------------------------------

export function resolveGeometry(
  items: GeometryObjectItem[]
): ResolvedGeometryScene {
  const scene: ResolvedGeometryScene = {
    points: new Map<string, ResolvedPoint>(),
    lines: new Map<string, ResolvedLine>(),
    circles: new Map<string, ResolvedCircle>(),
    polygons: new Map<string, ResolvedPolygon>(),
    midpoints: [],
    angleMeasures: [],
    lengthMeasures: [],
  };

  const itemsById = new Map<string, GeometryObjectItem>();

  for (const item of items) {
    itemsById.set(item.id, item);
  }

  const resolvedIds = new Set<string>();
  const attemptedThisPass = new Set<string>();

  function getPoint(id: string): ResolvedPoint | undefined {
    resolveById(id);
    return scene.points.get(id);
  }

  function getLine(id: string): ResolvedLine | undefined {
    resolveById(id);
    return scene.lines.get(id);
  }

  function getIntersectable(
    id: string
  ): Intersectable | undefined {
    resolveById(id);

    return scene.lines.get(id) ?? scene.circles.get(id);
  }

  function storePoint(
    item: PointItem,
    position: Vec2,
    free = false
  ): boolean {
    if (!isFinitePoint(position)) {
      return false;
    }

    scene.points.set(item.id, {
      id: item.id,
      x: position.x,
      y: position.y,
      label: item.label,
      color: item.color,
      free,
      traceEnabled: item.traceEnabled,
      traceColor: item.traceColor,
    });

    return true;
  }

  function storeLine(
    id: string,
    color: string,
    a: Vec2,
    b: Vec2,
    infinite: boolean,
    dashed?: boolean,
    rightAngleAt?: RightAngle
  ): boolean {
    if (
      !isFinitePoint(a) ||
      !isFinitePoint(b) ||
      (infinite && !normalize(subtract(b, a)))
    ) {
      return false;
    }

    const line: ResolvedLine = {
      id,
      x1: a.x,
      y1: a.y,
      x2: b.x,
      y2: b.y,
      infinite,
      color,
    };

    if (dashed !== undefined) {
      line.dashed = dashed;
    }

    if (rightAngleAt !== undefined) {
      line.rightAngleAt = rightAngleAt;
    }

    scene.lines.set(id, line);

    return true;
  }

  function resolveBasicLine(item: LinearKind): boolean {
    const a = getPoint(item.aId);
    const b = getPoint(item.bId);

    if (!a || !b) {
      return false;
    }

    return storeLine(
      item.id,
      item.color,
      a,
      b,
      item.kind === 'line',
      item.dashed
    );
  }

  function resolveItem(item: GeometryObjectItem): boolean {
    switch (item.kind) {
      case 'point-free': {
        return storePoint(
          item,
          { x: item.x, y: item.y },
          true
        );
      }

      case 'point-on-object': {
        const poly = scene.polygons.get(item.hostId);
        if (poly && poly.vertices.length >= 3) {
          const n = poly.vertices.length;
          const wrapped = ((item.param % n) + n) % n;
          const edgeIdx = Math.floor(wrapped) % n;
          const t = wrapped - Math.floor(wrapped);
          const va = poly.vertices[edgeIdx]!;
          const vb = poly.vertices[(edgeIdx + 1) % n]!;
          return storePoint(
            item,
            { x: va.x + (vb.x - va.x) * t, y: va.y + (vb.y - va.y) * t },
            true
          );
        }
        const host = getIntersectable(item.hostId);
        if (!host) {
          return false;
        }
        if ('r' in host) {
          const pos = {
            x: host.cx + host.r * Math.cos(item.param),
            y: host.cy + host.r * Math.sin(item.param),
          };
          return storePoint(item, pos, true);
        }
        const a = { x: host.x1, y: host.y1 };
        const b = { x: host.x2, y: host.y2 };
        if (host.infinite) {
          const dir = normalize(subtract(b, a));
          if (!dir) return false;
          return storePoint(item, add(a, scale(dir, item.param)), true);
        }
        const t = clamp(item.param, 0, 1);
        return storePoint(
          item,
          { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
          true
        );
      }

      case 'point-midpoint': {
        const a = getPoint(item.aId);
        const b = getPoint(item.bId);

        if (!a || !b) {
          return false;
        }

        const m = midpoint(a, b);

        if (!storePoint(item, m)) {
          return false;
        }

        scene.midpoints.push({
          id: item.id,
          a: { x: a.x, y: a.y },
          b: { x: b.x, y: b.y },
          m,
          color: item.color,
          showTicks: item.showTicks ?? true,
        });

        return true;
      }

      case 'point-sym-point': {
        const source = getPoint(item.sourceId);
        const center = getPoint(item.centerId);

        if (!source || !center) {
          return false;
        }

        return storePoint(item, {
          x: 2 * center.x - source.x,
          y: 2 * center.y - source.y,
        });
      }

      case 'point-sym-line': {
        const source = getPoint(item.sourceId);
        const axis = getLine(item.axisId);

        if (!source || !axis) {
          return false;
        }

        const foot = projectOntoLine(source, axis);

        if (!foot) {
          return false;
        }

        return storePoint(item, {
          x: 2 * foot.x - source.x,
          y: 2 * foot.y - source.y,
        });
      }

      case 'point-intersection': {
        const a = getIntersectable(item.objAId);
        const b = getIntersectable(item.objBId);

        if (!a || !b || a.id === b.id) {
          return false;
        }

        const intersections = findIntersections(a, b);
        const intersection = intersections[item.index];

        return intersection !== undefined
          ? storePoint(item, intersection)
          : false;
      }

      case 'segment':
      case 'line': {
        return resolveBasicLine(item);
      }

      case 'perpendicular': {
        const through = getPoint(item.throughId);
        const reference = getLine(item.refLineId);

        if (!through || !reference) {
          return false;
        }

        const u = lineDirection(reference);
        const foot = projectOntoLine(through, reference);

        if (!u || !foot) {
          return false;
        }

        const v = perpendicular(u);

        // Place the marker in the quadrant facing the through-point.
        const markerDirection =
          dot(subtract(through, foot), v) < 0
            ? scale(v, -1)
            : v;

        const rightAngleAt =
          item.showRightAngle !== false
            ? makeRightAngle(foot, u, markerDirection)
            : undefined;

        return storeLine(
          item.id,
          item.color,
          through,
          add(through, scale(v, 100)),
          true,
          undefined,
          rightAngleAt
        );
      }

      case 'parallel': {
        const through = getPoint(item.throughId);
        const reference = getLine(item.refLineId);

        if (!through || !reference) {
          return false;
        }

        const direction = lineDirection(reference);

        if (!direction) {
          return false;
        }

        return storeLine(
          item.id,
          item.color,
          through,
          add(through, scale(direction, 100)),
          true
        );
      }

      case 'perp-bisector': {
        const a = getPoint(item.aId);
        const b = getPoint(item.bId);

        if (!a || !b) {
          return false;
        }

        const u = normalize(subtract(b, a));

        if (!u) {
          return false;
        }

        const m = midpoint(a, b);
        const v = perpendicular(u);

        const rightAngleAt =
          item.showRightAngle !== false
            ? makeRightAngle(m, u, v)
            : undefined;

        return storeLine(
          item.id,
          item.color,
          m,
          add(m, scale(v, 100)),
          true,
          undefined,
          rightAngleAt
        );
      }

      case 'circle': {
        const center = getPoint(item.centerId);
        const through = getPoint(item.throughId);

        if (!center || !through) {
          return false;
        }

        const radius = distance(center, through);

        if (!Number.isFinite(radius)) {
          return false;
        }

        scene.circles.set(item.id, {
          id: item.id,
          cx: center.x,
          cy: center.y,
          r: radius,
          color: item.color,
          dashed: item.dashed,
        });

        return true;
      }

      case 'circumcircle': {
        const a = getPoint(item.aId);
        const b = getPoint(item.bId);
        const c = getPoint(item.cId);
        if (!a || !b || !c) return false;
        const d =
          2 *
          (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
        if (Math.abs(d) < EPSILON) return false;
        const a2 = a.x * a.x + a.y * a.y;
        const b2 = b.x * b.x + b.y * b.y;
        const c2 = c.x * c.x + c.y * c.y;
        const cx =
          (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
        const cy =
          (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
        const r = Math.hypot(a.x - cx, a.y - cy);
        if (!Number.isFinite(r)) return false;
        scene.circles.set(item.id, {
          id: item.id,
          cx,
          cy,
          r,
          color: item.color,
          dashed: item.dashed,
        });
        return true;
      }

      case 'point-rotated': {
        const src = getPoint(item.sourceId);
        const center = getPoint(item.centerId);
        if (!src || !center) return false;
        const deg = Number.isFinite(item.angleDeg) ? item.angleDeg : 60;
        // Screen Y points down: CCW math angle is negative radians, CW is positive radians
        const rad = ((item.clockwise ? deg : -deg) * Math.PI) / 180;
        const rotated = add(center, rotate(subtract(src, center), rad));
        if (!isFinitePoint(rotated)) return false;
        return storePoint(item, rotated, false);
      }

      case 'ray': {
        const origin = getPoint(item.originId);
        const through = getPoint(item.throughId);
        if (!origin || !through) return false;
        const dir = normalize(subtract(through, origin));
        if (!dir) return false;
        scene.lines.set(item.id, {
          id: item.id,
          x1: origin.x,
          y1: origin.y,
          x2: through.x,
          y2: through.y,
          infinite: false,
          ray: true,
          color: item.color,
          dashed: item.dashed,
        });
        return true;
      }

      case 'vector': {
        const a = getPoint(item.aId);
        const b = getPoint(item.bId);
        if (!a || !b) return false;
        if (distance(a, b) < EPSILON) return false;
        scene.lines.set(item.id, {
          id: item.id,
          x1: a.x,
          y1: a.y,
          x2: b.x,
          y2: b.y,
          infinite: false,
          arrowEnd: true,
          color: item.color,
          dashed: item.dashed,
        });
        return true;
      }

      case 'circle-radius': {
        const center = getPoint(item.centerId);
        if (!center) return false;
        const r = Math.max(4, (Number.isFinite(item.radiusCm) ? item.radiusCm : 3) * PX_PER_CM);
        scene.circles.set(item.id, {
          id: item.id,
          cx: center.x,
          cy: center.y,
          r,
          color: item.color,
          dashed: item.dashed,
        });
        return true;
      }

      case 'incircle': {
        const a = getPoint(item.aId);
        const b = getPoint(item.bId);
        const c = getPoint(item.cId);
        if (!a || !b || !c) return false;
        const lenA = distance(b, c);
        const lenB = distance(a, c);
        const lenC = distance(a, b);
        const perim = lenA + lenB + lenC;
        if (perim < EPSILON) return false;
        const area2 = Math.abs(
          (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x),
        );
        if (area2 < EPSILON) return false;
        const cx = (lenA * a.x + lenB * b.x + lenC * c.x) / perim;
        const cy = (lenA * a.y + lenB * b.y + lenC * c.y) / perim;
        const r = area2 / perim;
        if (!Number.isFinite(r) || r < 1) return false;
        scene.circles.set(item.id, {
          id: item.id,
          cx,
          cy,
          r,
          color: item.color,
          dashed: item.dashed,
        });
        return true;
      }

      case 'tangent': {
        const pt = getPoint(item.pointId);
        const circ = scene.circles.get(item.circleId);
        if (!pt || !circ) return false;
        const center: Vec2 = { x: circ.cx, y: circ.cy };
        const diff = subtract(pt, center);
        const d = magnitude(diff);
        if (d < circ.r - 3) return false; // point is strictly inside circle
        const u = normalize(diff);
        if (!u) return false;
        // Point lies on circle -> single tangent perpendicular to radius OM (branch 0 only)
        if (Math.abs(d - circ.r) <= 3) {
          if (item.branch !== 0) return false;
          const perp = { x: -u.y, y: u.x };
          return storeLine(
            item.id,
            item.color,
            pt,
            add(pt, scale(perp, 120)),
            true,
            item.dashed,
          );
        }
        // External point -> 2 exact tangent points T1, T2
        const cosA = circ.r / d;
        const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
        const perp = { x: -u.y, y: u.x };
        const sign = item.branch === 0 ? 1 : -1;
        const touch = add(
          center,
          add(scale(u, circ.r * cosA), scale(perp, sign * circ.r * sinA)),
        );
        return storeLine(item.id, item.color, pt, touch, true, item.dashed);
      }

      case 'polygon': {
        if (!Array.isArray(item.vertexIds) || item.vertexIds.length < 3) {
          return false;
        }
        const vertices: Vec2[] = [];
        for (const vid of item.vertexIds) {
          const p = getPoint(vid);
          if (!p) return false;
          vertices.push({ x: p.x, y: p.y });
        }
        const requestedOpacity = item.fillOpacity ?? 0.16;
        scene.polygons.set(item.id, {
          id: item.id,
          vertices,
          color: item.color,
          fillOpacity: Number.isFinite(requestedOpacity)
            ? clamp(requestedOpacity, 0, 1)
            : 0.16,
        });
        return true;
      }

      case 'angle-bisector': {
        const a = getPoint(item.aId);
        const v = getPoint(item.vertexId);
        const c = getPoint(item.cId);
        if (!a || !v || !c) return false;
        const ua = normalize(subtract(a, v));
        const uc = normalize(subtract(c, v));
        if (!ua || !uc) return false;
        const sum = add(ua, uc);
        const dir =
          magnitude(sum) > EPSILON
            ? normalize(sum)
            : { x: -ua.y, y: ua.x };
        if (!dir) return false;
        return storeLine(
          item.id,
          item.color,
          v,
          add(v, scale(dir, 120)),
          true,
          item.dashed
        );
      }

      case 'angle-measure': {
        const a = getPoint(item.aId);
        const v = getPoint(item.vertexId);
        const c = getPoint(item.cId);
        if (!a || !v || !c) return false;
        const ua = normalize(subtract(a, v));
        const uc = normalize(subtract(c, v));
        if (!ua || !uc) return false;
        const cosVal = clamp(dot(ua, uc), -1, 1);
        const degrees = (Math.acos(cosVal) * 180) / Math.PI;
        scene.angleMeasures.push({
          id: item.id,
          vertex: { x: v.x, y: v.y },
          a: { x: a.x, y: a.y },
          c: { x: c.x, y: c.y },
          degrees,
          color: item.color,
        });
        return true;
      }

      case 'measure-length': {
        const a = getPoint(item.aId);
        const b = getPoint(item.bId);
        if (!a || !b) return false;
        const lengthCm = distance(a, b) / PX_PER_CM;
        scene.lengthMeasures.push({
          id: item.id,
          a: { x: a.x, y: a.y },
          b: { x: b.x, y: b.y },
          lengthCm,
          color: item.color,
        });
        return true;
      }

      case 'regular-polygon': {
        const a = getPoint(item.aId);
        const b = getPoint(item.bId);
        const sides = item.sides;

        if (
          !a ||
          !b ||
          !Number.isSafeInteger(sides) ||
          sides < 3
        ) {
          return false;
        }

        const edge = subtract(b, a);
        const edgeLength = magnitude(edge);
        const direction = normalize(edge);

        if (!direction) {
          return false;
        }

        // The screen Y-axis points down. A negative screen rotation
        // therefore produces a counter-clockwise mathematical polygon.
        const angle = -TAU / sides;

        const apothem =
          edgeLength / (2 * Math.tan(Math.PI / sides));

        const inwardNormal = {
          x: direction.y,
          y: -direction.x,
        };

        const center = add(
          midpoint(a, b),
          scale(inwardNormal, apothem)
        );

        const radialVector = subtract(a, center);

        const vertices: Vec2[] = [
          { x: a.x, y: a.y },
          { x: b.x, y: b.y },
        ];

        for (let i = 2; i < sides; i++) {
          const vertex = add(
            center,
            rotate(radialVector, angle * i)
          );

          if (!isFinitePoint(vertex)) {
            return false;
          }

          vertices.push(vertex);
        }

        const requestedOpacity = item.fillOpacity ?? 0.12;

        const fillOpacity = Number.isFinite(requestedOpacity)
          ? clamp(requestedOpacity, 0, 1)
          : 0.12;

        scene.polygons.set(item.id, {
          id: item.id,
          vertices,
          color: item.color,
          fillOpacity,
        });

        return true;
      }

      case 'axes-graph':
      case 'inequality-system':
      case 'number-line':
      case 'variation-table':
      case 'solid-3d': {
        // Graphs, algebra visuals, and 3D solids have their own rendering passes.
        return true;
      }
    }
  }

  /**
   * Resolve dependencies on demand within each pass. Recording attempts
   * before recursion prevents cyclic references from recursing forever.
   */
  function resolveById(id: string): boolean {
    if (resolvedIds.has(id)) {
      return true;
    }

    if (attemptedThisPass.has(id)) {
      return false;
    }

    const item = itemsById.get(id);

    if (!item) {
      return false;
    }

    attemptedThisPass.add(id);

    if (!resolveItem(item)) {
      return false;
    }

    resolvedIds.add(id);

    return true;
  }

  for (let pass = 0; pass < MAX_RESOLUTION_PASSES; pass++) {
    attemptedThisPass.clear();

    const previousCount = resolvedIds.size;

    for (const item of items) {
      resolveById(item.id);
    }

    if (
      resolvedIds.size === itemsById.size ||
      resolvedIds.size === previousCount
    ) {
      break;
    }
  }

  return scene;
}

// -----------------------------------------------------------------------------
// Safe recursive-descent mathematics parser
//
// expression ::= product (("+" | "-") product)*
// product    ::= unary (("*" | "/") unary | implicit unary)*
// unary      ::= ("+" | "-") unary | power
// power      ::= primary ("^" unary)?
// primary    ::= number | "x" | constant | function "(" expression ")"
//                | "(" expression ")"
//
// Exponentiation is right-associative and binds more tightly than unary signs.
// -----------------------------------------------------------------------------

const MATH_FUNCTIONS: ReadonlyMap<
  string,
  (value: number) => number
> = new Map([
  ['sin', Math.sin],
  ['cos', Math.cos],
  ['tan', Math.tan],
  ['asin', Math.asin],
  ['acos', Math.acos],
  ['atan', Math.atan],
  ['sqrt', Math.sqrt],
  ['abs', Math.abs],
  ['ln', Math.log],
  ['log', Math.log10],
  ['exp', Math.exp],
  ['floor', Math.floor],
  ['ceil', Math.ceil],
]);

function tokenizeMathExpression(expr: string): string[] | null {
  const source = expr.toLowerCase();
  const tokens: string[] = [];

  let position = 0;

  while (position < source.length) {
    const rest = source.slice(position);

    const whitespace = /^\s+/.exec(rest);

    if (whitespace) {
      position += whitespace[0].length;
      continue;
    }

    const number =
      /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/.exec(rest);

    if (number) {
      tokens.push(number[0]);
      position += number[0].length;
      continue;
    }

    const identifier =
      /^(?:asin|acos|atan|sqrt|floor|ceil|sin|cos|tan|abs|exp|log|ln|pi|π|x|e)/.exec(
        rest
      );

    if (identifier) {
      tokens.push(identifier[0]);
      position += identifier[0].length;
      continue;
    }

    const character = rest.charAt(0);

    if ('+-*/^()'.includes(character)) {
      tokens.push(character);
      position++;
      continue;
    }

    return null;
  }

  return tokens;
}

export function compileMathExpr(
  expr: string
): MathExpression | null {
  const tokens = tokenizeMathExpression(expr);

  if (!tokens || tokens.length === 0) {
    return null;
  }

  const tokenList = tokens;
  let cursor = 0;

  function peek(): string {
    return tokenList[cursor] ?? '';
  }

  function consume(token: string): boolean {
    if (peek() !== token) {
      return false;
    }

    cursor++;

    return true;
  }

  function expect(token: string): void {
    if (!consume(token)) {
      throw new Error(`Expected '${token}'`);
    }
  }

  function startsPrimary(token: string): boolean {
    return (
      token === '(' ||
      token === 'x' ||
      token === 'pi' ||
      token === 'π' ||
      token === 'e' ||
      MATH_FUNCTIONS.has(token) ||
      /^[\d.]/.test(token)
    );
  }

  function parseExpression(): MathExpression {
    let expression = parseProduct();

    while (peek() === '+' || peek() === '-') {
      const operator = peek();
      cursor++;

      const left = expression;
      const right = parseProduct();

      expression =
        operator === '+'
          ? (x) => left(x) + right(x)
          : (x) => left(x) - right(x);
    }

    return expression;
  }

  function parseProduct(): MathExpression {
    let expression = parseUnary();

    while (true) {
      const token = peek();

      if (token === '*' || token === '/') {
        cursor++;

        const left = expression;
        const right = parseUnary();

        expression =
          token === '*'
            ? (x) => left(x) * right(x)
            : (x) => left(x) / right(x);

        continue;
      }

      // Adjacent factors imply multiplication, as in 2x,
      // 3(x+1), 2sin(x), and (x-1)(x+1).
      if (startsPrimary(token)) {
        const previousToken = tokenList[cursor - 1] ?? '';

        // Reject adjacent numeric literals and malformed decimals.
        if (
          /^[\d.]/.test(previousToken) &&
          /^[\d.]/.test(token)
        ) {
          throw new Error('Missing operator between numbers');
        }

        const left = expression;
        const right = parseUnary();

        expression = (x) => left(x) * right(x);

        continue;
      }

      break;
    }

    return expression;
  }

  function parseUnary(): MathExpression {
    if (consume('+')) {
      return parseUnary();
    }

    if (consume('-')) {
      const operand = parseUnary();

      return (x) => -operand(x);
    }

    return parsePower();
  }

  function parsePower(): MathExpression {
    const base = parsePrimary();

    if (consume('^')) {
      const exponent = parseUnary();

      return (x) => Math.pow(base(x), exponent(x));
    }

    return base;
  }

  function parsePrimary(): MathExpression {
    if (consume('(')) {
      const expression = parseExpression();

      expect(')');

      return expression;
    }

    const token = peek();

    if (token === '') {
      throw new Error('Unexpected end of expression');
    }

    cursor++;

    if (token === 'x') {
      return (x) => x;
    }

    if (token === 'pi' || token === 'π') {
      return () => Math.PI;
    }

    if (token === 'e') {
      return () => Math.E;
    }

    const mathFunction = MATH_FUNCTIONS.get(token);

    if (mathFunction) {
      expect('(');

      const argument = parseExpression();

      expect(')');

      return (x) => mathFunction(argument(x));
    }

    if (/^[\d.]/.test(token)) {
      const value = Number(token);

      if (!Number.isFinite(value)) {
        throw new Error('Invalid numeric literal');
      }

      return () => value;
    }

    throw new Error(`Unexpected token '${token}'`);
  }

  try {
    const compiled = parseExpression();

    if (cursor !== tokens.length) {
      return null;
    }

    return compiled;
  } catch {
    return null;
  }
}

// -----------------------------------------------------------------------------
// Point labels
// -----------------------------------------------------------------------------

export function nextPointLabel(
  items: GeometryObjectItem[]
): string {
  const usedLabels = new Set<string>();

  for (const item of items) {
    if ('label' in item) {
      usedLabels.add(item.label.toUpperCase());
    }
  }

  for (let index = 0; ; index++) {
    const letter = String.fromCharCode(
      65 + (index % 26)
    );

    const suffix = Math.floor(index / 26);

    const label =
      suffix === 0 ? letter : `${letter}${suffix}`;

    if (!usedLabels.has(label)) {
      return label;
    }
  }
}

// -----------------------------------------------------------------------------
// Geometry hit testing
// -----------------------------------------------------------------------------

function distanceToLinear(
  point: Vec2,
  line: ResolvedLine
): number {
  const start = lineStart(line);
  const end = lineEnd(line);

  const delta = subtract(end, start);
  const direction = normalize(delta);

  if (!direction) {
    return line.infinite
      ? Infinity
      : distance(point, start);
  }

  let parameter = dot(
    subtract(point, start),
    direction
  );

  if (line.ray) {
    parameter = Math.max(0, parameter);
  } else if (!line.infinite) {
    parameter = clamp(parameter, 0, magnitude(delta));
  }

  const closest = add(
    start,
    scale(direction, parameter)
  );

  return distance(point, closest);
}

function distanceToCircle(
  point: Vec2,
  circle: ResolvedCircle
): number {
  return Math.abs(
    distance(point, circleCenter(circle)) - circle.r
  );
}

export function hitTestGeometryPoint(
  scene: ResolvedGeometryScene,
  x: number,
  y: number,
  radius = DEFAULT_POINT_HIT_RADIUS
): ResolvedPoint | null {
  const position = { x, y };

  let best: ResolvedPoint | null = null;
  let bestDistance = radius;

  for (const point of scene.points.values()) {
    const d = distance(position, point);

    if (
      d <= radius &&
      (best === null || d < bestDistance)
    ) {
      best = point;
      bestDistance = d;
    }
  }

  return best;
}

export function hitTestGeometryLinear(
  scene: ResolvedGeometryScene,
  x: number,
  y: number,
  radius = DEFAULT_LINEAR_HIT_RADIUS
): ResolvedLine | null {
  const position = { x, y };

  let best: ResolvedLine | null = null;
  let bestDistance = radius;

  for (const line of scene.lines.values()) {
    const d = distanceToLinear(position, line);

    if (
      d <= radius &&
      (best === null || d < bestDistance)
    ) {
      best = line;
      bestDistance = d;
    }
  }

  return best;
}

export function hitTestGeometryCircle(
  scene: ResolvedGeometryScene,
  x: number,
  y: number,
  radius = DEFAULT_CIRCLE_HIT_RADIUS
): ResolvedCircle | null {
  const position = { x, y };

  let best: ResolvedCircle | null = null;
  let bestDistance = radius;

  for (const circle of scene.circles.values()) {
    const d = distanceToCircle(position, circle);

    if (
      d <= radius &&
      (best === null || d < bestDistance)
    ) {
      best = circle;
      bestDistance = d;
    }
  }

  return best;
}

export function hitTestGeometryLinearOrCircle(
  scene: ResolvedGeometryScene,
  x: number,
  y: number,
  radius = DEFAULT_LINEAR_HIT_RADIUS
): { id: string; kind: 'line' | 'circle' } | null {
  const line = hitTestGeometryLinear(scene, x, y, radius);
  const circle = hitTestGeometryCircle(scene, x, y, radius);

  if (line && circle) {
    const position = { x, y };

    if (
      distanceToLinear(position, line) <=
      distanceToCircle(position, circle)
    ) {
      return { id: line.id, kind: 'line' };
    }

    return { id: circle.id, kind: 'circle' };
  }

  if (line) {
    return { id: line.id, kind: 'line' };
  }

  if (circle) {
    return { id: circle.id, kind: 'circle' };
  }

  return null;
}

// -----------------------------------------------------------------------------
// Infinite line clipping
// -----------------------------------------------------------------------------

function clipInfiniteLineToBoard(
  line: ResolvedLine
): [Vec2, Vec2] | null {
  const start = lineStart(line);
  const direction = lineDirection(line);

  if (!direction) {
    return null;
  }

  let tMin = -Infinity;
  let tMax = Infinity;

  function clipAxis(
    coordinate: number,
    delta: number,
    lower: number,
    upper: number
  ): boolean {
    if (delta === 0) {
      return coordinate >= lower && coordinate <= upper;
    }

    const t1 = (lower - coordinate) / delta;
    const t2 = (upper - coordinate) / delta;

    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));

    return tMin <= tMax;
  }

  if (
    !clipAxis(start.x, direction.x, 0, BOARD_WIDTH) ||
    !clipAxis(start.y, direction.y, 0, BOARD_HEIGHT)
  ) {
    return null;
  }

  const a = add(start, scale(direction, tMin));
  const b = add(start, scale(direction, tMax));

  if (!isFinitePoint(a) || !isFinitePoint(b)) {
    return null;
  }

  return [
    {
      x: clamp(a.x, 0, BOARD_WIDTH),
      y: clamp(a.y, 0, BOARD_HEIGHT),
    },
    {
      x: clamp(b.x, 0, BOARD_WIDTH),
      y: clamp(b.y, 0, BOARD_HEIGHT),
    },
  ];
}

// -----------------------------------------------------------------------------
// Canvas rendering primitives
// -----------------------------------------------------------------------------

function applyHighlight(
  ctx: CanvasRenderingContext2D,
  color: string,
  highlighted: boolean
): void {
  ctx.shadowColor = highlighted ? color : 'transparent';
  ctx.shadowBlur = highlighted ? 14 : 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

function strokeSegment(
  ctx: CanvasRenderingContext2D,
  a: Vec2,
  b: Vec2
): void {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

function fillDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number
): void {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fill();
}

function renderArrowhead(
  ctx: CanvasRenderingContext2D,
  tip: Vec2,
  direction: Vec2,
  size = 11
): void {
  const base = subtract(tip, scale(direction, size));
  const normal = perpendicular(direction);

  const left = add(base, scale(normal, size * 0.46));
  const right = add(base, scale(normal, -size * 0.46));

  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(left.x, left.y);
  ctx.lineTo(right.x, right.y);
  ctx.closePath();
  ctx.fill();
}

// -----------------------------------------------------------------------------
// Coordinate axes and function graphing
// -----------------------------------------------------------------------------

function formatAxisNumber(value: number): string {
  if (Math.abs(value) <= EPSILON) {
    return '0';
  }

  if (Math.abs(value) >= 1e7) {
    return value.toExponential(1);
  }

  return String(
    Math.round(value * 1e8) / 1e8
  );
}

function renderGraphFunction(
  ctx: CanvasRenderingContext2D,
  expression: MathExpression,
  color: string,
  highlighted: boolean,
  originX: number,
  originY: number,
  unitPx: number,
  left: number,
  right: number,
  top: number,
  bottom: number
): void {
  ctx.save();

  try {
    ctx.strokeStyle = color;
    ctx.lineWidth = highlighted ? 3.5 : 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([]);

    applyHighlight(ctx, color, highlighted);

    const sampleCount = Math.max(
      1,
      Math.ceil((right - left) / 1.5)
    );

    const maxJump = 3 * unitPx;

    const drawingMargin = Math.max(
      32,
      Math.min(unitPx * 3, BOARD_HEIGHT * 3)
    );

    let previousY: number | null = null;

    ctx.beginPath();

    for (let i = 0; i <= sampleCount; i++) {
      const screenX =
        left + ((right - left) * i) / sampleCount;

      const mathX = (screenX - originX) / unitPx;
      const mathY = expression(mathX);

      if (!Number.isFinite(mathY)) {
        previousY = null;
        continue;
      }

      const screenY = originY - mathY * unitPx;

      if (!Number.isFinite(screenY)) {
        previousY = null;
        continue;
      }

      // Keep Canvas coordinates bounded while preserving clipping
      // outside the graph's visible rectangle.
      const drawingY = clamp(
        screenY,
        top - drawingMargin,
        bottom + drawingMargin
      );

      if (
        previousY === null ||
        Math.abs(screenY - previousY) > maxJump
      ) {
        ctx.moveTo(screenX, drawingY);
      } else {
        ctx.lineTo(screenX, drawingY);
      }

      previousY = screenY;
    }

    ctx.stroke();
  } finally {
    ctx.restore();
  }
}

function renderAxesGraph(
  ctx: CanvasRenderingContext2D,
  item: AxesGraphItem,
  isDarkBg: boolean,
  highlightIds?: ReadonlySet<string>
): void {
  const {
    originX,
    originY,
    unitPx,
    xMin,
    xMax,
    yMin,
    yMax,
  } = item;

  if (
    ![
      originX,
      originY,
      unitPx,
      xMin,
      xMax,
      yMin,
      yMax,
    ].every(Number.isFinite) ||
    unitPx <= 0 ||
    xMin >= xMax ||
    yMin >= yMax
  ) {
    return;
  }

  const graphLeft = originX + xMin * unitPx;
  const graphRight = originX + xMax * unitPx;

  const graphTop = originY - yMax * unitPx;
  const graphBottom = originY - yMin * unitPx;

  const left = Math.max(0, graphLeft);
  const right = Math.min(BOARD_WIDTH, graphRight);

  const top = Math.max(0, graphTop);
  const bottom = Math.min(BOARD_HEIGHT, graphBottom);

  if (
    ![left, right, top, bottom].every(Number.isFinite) ||
    left >= right ||
    top >= bottom
  ) {
    return;
  }

  const highlighted = highlightIds?.has(item.id) ?? false;

  const axisColor = item.color;

  const gridColor = isDarkBg
    ? 'rgba(255, 255, 255, 0.14)'
    : 'rgba(15, 23, 42, 0.12)';

  const borderColor = isDarkBg
    ? 'rgba(255, 255, 255, 0.26)'
    : 'rgba(15, 23, 42, 0.22)';

  const labelColor = isDarkBg ? '#f8fafc' : '#1e293b';

  ctx.save();

  try {
    ctx.beginPath();
    ctx.rect(left, top, right - left, bottom - top);
    ctx.clip();

    ctx.setLineDash([]);
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';

    const hasXAxis =
      originY >= top && originY <= bottom;

    const hasYAxis =
      originX >= left && originX <= right;

    // Keep the grid legible at very small coordinate scales.
    const gridStep = Math.max(
      1,
      Math.ceil(12 / unitPx)
    );

    const gridSpacing = gridStep * unitPx;

    const labelStep = Math.max(
      gridStep,
      Math.ceil(36 / gridSpacing) * gridStep
    );

    const xTicks: Array<{ value: number; pixel: number }> = [];
    const yTicks: Array<{ value: number; pixel: number }> = [];

    if (
      Number.isFinite(gridStep) &&
      Number.isFinite(gridSpacing) &&
      gridSpacing > 0
    ) {
      const firstX =
        Math.ceil(
          (left - originX) / gridSpacing - EPSILON
        ) * gridStep;

      const firstY =
        Math.floor(
          (originY - top) / gridSpacing + EPSILON
        ) * gridStep;

      const maxXCount =
        Math.ceil((right - left) / gridSpacing) + 2;

      const maxYCount =
        Math.ceil((bottom - top) / gridSpacing) + 2;

      for (let i = 0; i < maxXCount; i++) {
        const value = firstX + i * gridStep;
        const pixel = originX + value * unitPx;

        if (
          Number.isFinite(pixel) &&
          pixel >= left - EPSILON &&
          pixel <= right + EPSILON
        ) {
          xTicks.push({ value, pixel });
        }
      }

      for (let i = 0; i < maxYCount; i++) {
        const value = firstY - i * gridStep;
        const pixel = originY - value * unitPx;

        if (
          Number.isFinite(pixel) &&
          pixel >= top - EPSILON &&
          pixel <= bottom + EPSILON
        ) {
          yTicks.push({ value, pixel });
        }
      }
    }

    // Grid lines.
    applyHighlight(ctx, item.color, false);

    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    ctx.beginPath();

    for (const tick of xTicks) {
      if (Math.abs(tick.value) <= EPSILON) {
        continue;
      }

      ctx.moveTo(tick.pixel, top);
      ctx.lineTo(tick.pixel, bottom);
    }

    for (const tick of yTicks) {
      if (Math.abs(tick.value) <= EPSILON) {
        continue;
      }

      ctx.moveTo(left, tick.pixel);
      ctx.lineTo(right, tick.pixel);
    }

    ctx.stroke();

    // Graph boundary.
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;

    ctx.strokeRect(
      left,
      top,
      right - left,
      bottom - top
    );

    // Coordinate axes.
    ctx.strokeStyle = axisColor;
    ctx.fillStyle = axisColor;
    ctx.lineWidth = highlighted ? 2.8 : 1.8;
    ctx.lineCap = 'round';

    applyHighlight(ctx, axisColor, highlighted);

    if (hasXAxis) {
      strokeSegment(
        ctx,
        { x: left, y: originY },
        { x: right - 2, y: originY }
      );

      renderArrowhead(
        ctx,
        { x: right - 2, y: originY },
        { x: 1, y: 0 }
      );
    }

    if (hasYAxis) {
      strokeSegment(
        ctx,
        { x: originX, y: bottom },
        { x: originX, y: top + 2 }
      );

      renderArrowhead(
        ctx,
        { x: originX, y: top + 2 },
        { x: 0, y: -1 }
      );
    }

    applyHighlight(ctx, axisColor, false);

    // Unit tick marks.
    const tickLength = 4;

    ctx.strokeStyle = axisColor;
    ctx.lineWidth = 1.4;
    ctx.beginPath();

    if (hasXAxis) {
      for (const tick of xTicks) {
        if (
          Math.abs(tick.value) <= EPSILON ||
          tick.pixel > right - 14
        ) {
          continue;
        }

        ctx.moveTo(tick.pixel, originY - tickLength);
        ctx.lineTo(tick.pixel, originY + tickLength);
      }
    }

    if (hasYAxis) {
      for (const tick of yTicks) {
        if (
          Math.abs(tick.value) <= EPSILON ||
          tick.pixel < top + 14
        ) {
          continue;
        }

        ctx.moveTo(originX - tickLength, tick.pixel);
        ctx.lineTo(originX + tickLength, tick.pixel);
      }
    }

    ctx.stroke();

    // Axis numbers.
    ctx.font = '13px Arial, sans-serif';
    ctx.fillStyle = labelColor;

    if (hasXAxis) {
      const belowAxis = bottom - originY >= 22;

      ctx.textAlign = 'center';
      ctx.textBaseline = belowAxis ? 'top' : 'bottom';

      const labelY = belowAxis
        ? originY + 7
        : originY - 7;

      for (const tick of xTicks) {
        const isLabelTick =
          Math.abs(
            tick.value / labelStep -
              Math.round(tick.value / labelStep)
          ) <= EPSILON;

        if (
          !isLabelTick ||
          Math.abs(tick.value) <= EPSILON ||
          tick.pixel < left + 10 ||
          tick.pixel > right - 18
        ) {
          continue;
        }

        ctx.fillText(
          formatAxisNumber(tick.value),
          tick.pixel,
          labelY
        );
      }
    }

    if (hasYAxis) {
      const leftOfAxis = originX - left >= 34;

      ctx.textAlign = leftOfAxis ? 'right' : 'left';
      ctx.textBaseline = 'middle';

      const labelX = leftOfAxis
        ? originX - 8
        : originX + 8;

      for (const tick of yTicks) {
        const isLabelTick =
          Math.abs(
            tick.value / labelStep -
              Math.round(tick.value / labelStep)
          ) <= EPSILON;

        if (
          !isLabelTick ||
          Math.abs(tick.value) <= EPSILON ||
          tick.pixel < top + 18 ||
          tick.pixel > bottom - 9
        ) {
          continue;
        }

        ctx.fillText(
          formatAxisNumber(tick.value),
          labelX,
          tick.pixel
        );
      }
    }

    // Mathematical axis labels.
    ctx.font = 'italic 18px Georgia, serif';
    ctx.fillStyle = axisColor;

    if (hasXAxis) {
      ctx.textAlign = 'right';
      ctx.textBaseline =
        originY - top >= 22 ? 'bottom' : 'top';

      const labelY =
        originY - top >= 22 ? originY - 7 : originY + 7;

      ctx.fillText('x', right - 8, labelY);
    }

    if (hasYAxis) {
      ctx.textAlign =
        right - originX >= 22 ? 'left' : 'right';

      ctx.textBaseline = 'top';

      const labelX =
        right - originX >= 22 ? originX + 9 : originX - 9;

      ctx.fillText('y', labelX, top + 5);
    }

    if (hasXAxis && hasYAxis) {
      ctx.textAlign =
        originX - left >= 22 ? 'right' : 'left';

      ctx.textBaseline =
        bottom - originY >= 22 ? 'top' : 'bottom';

      const labelX =
        originX - left >= 22 ? originX - 7 : originX + 7;

      const labelY =
        bottom - originY >= 22 ? originY + 5 : originY - 5;

      ctx.fillText('O', labelX, labelY);
    }

    // Function curves, clipped to the coordinate graph rectangle.
    for (const graphFunction of item.functions) {
      const compiled = compileMathExpr(graphFunction.expr);

      if (!compiled) {
        continue;
      }

      renderGraphFunction(
        ctx,
        compiled,
        graphFunction.color,
        highlighted ||
          (highlightIds?.has(graphFunction.id) ?? false),
        originX,
        originY,
        unitPx,
        left,
        right,
        top,
        bottom
      );
    }
  } finally {
    ctx.restore();
  }
}

// -----------------------------------------------------------------------------
// Geometry rendering
// -----------------------------------------------------------------------------

function renderPolygon(
  ctx: CanvasRenderingContext2D,
  polygon: ResolvedPolygon,
  highlighted: boolean
): void {
  const first = polygon.vertices[0];

  if (!first || polygon.vertices.length < 3) {
    return;
  }

  ctx.save();

  try {
    ctx.beginPath();
    ctx.moveTo(first.x, first.y);

    for (const vertex of polygon.vertices.slice(1)) {
      ctx.lineTo(vertex.x, vertex.y);
    }

    ctx.closePath();

    ctx.fillStyle = polygon.color;
    ctx.globalAlpha *= polygon.fillOpacity;
    ctx.fill();

    ctx.restore();
    ctx.save();

    applyHighlight(ctx, polygon.color, highlighted);

    ctx.strokeStyle = polygon.color;
    ctx.lineWidth = highlighted ? 3.5 : 2.2;
    ctx.lineJoin = 'round';
    ctx.setLineDash([]);
    ctx.stroke();

    applyHighlight(ctx, polygon.color, false);

    ctx.fillStyle = polygon.color;
    ctx.globalAlpha *= 0.7;

    for (const vertex of polygon.vertices) {
      fillDot(ctx, vertex.x, vertex.y, 2.5);
    }
  } finally {
    ctx.restore();
  }
}

function renderCircle(
  ctx: CanvasRenderingContext2D,
  circle: ResolvedCircle,
  highlighted: boolean,
  customLineWidth?: number
): void {
  if (!Number.isFinite(circle.r) || circle.r < 0) {
    return;
  }

  ctx.save();

  try {
    ctx.strokeStyle = circle.color;
    ctx.lineWidth = highlighted ? Math.max(3.5, (customLineWidth ?? 2.2) + 1) : (customLineWidth ?? 2.2);
    ctx.setLineDash(circle.dashed ? [10, 7] : []);

    applyHighlight(ctx, circle.color, highlighted);

    ctx.beginPath();
    ctx.arc(
      circle.cx,
      circle.cy,
      circle.r,
      0,
      TAU
    );
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}

function renderLinear(
  ctx: CanvasRenderingContext2D,
  line: ResolvedLine,
  highlighted: boolean,
  customLineWidth?: number
): void {
  let endpoints: [Vec2, Vec2] | null = null;
  if (line.infinite) {
    endpoints = clipInfiniteLineToBoard(line);
  } else if (line.ray) {
    const start = lineStart(line);
    const dir = normalize(subtract(lineEnd(line), start));
    endpoints = dir ? [start, add(start, scale(dir, 4000))] : null;
  } else {
    endpoints = [lineStart(line), lineEnd(line)];
  }

  if (!endpoints) {
    return;
  }

  ctx.save();

  try {
    const lw = highlighted ? Math.max(3.5, (customLineWidth ?? 2.2) + 1) : (customLineWidth ?? 2.2);
    ctx.strokeStyle = line.color;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.setLineDash(line.dashed ? [10, 7] : []);

    applyHighlight(ctx, line.color, highlighted);

    strokeSegment(ctx, endpoints[0], endpoints[1]);

    if (line.arrowEnd) {
      const dir = normalize(subtract(endpoints[1], endpoints[0]));
      if (dir) {
        const tip = endpoints[1];
        const headLen = Math.max(13, lw * 5.2);
        const headHalfW = Math.max(5.5, lw * 2.2);
        const perp = { x: -dir.y, y: dir.x };
        const base = subtract(tip, scale(dir, headLen));
        const left = add(base, scale(perp, headHalfW));
        const right = subtract(base, scale(perp, headHalfW));
        ctx.setLineDash([]);
        ctx.fillStyle = line.color;
        ctx.beginPath();
        ctx.moveTo(tip.x, tip.y);
        ctx.lineTo(left.x, left.y);
        ctx.lineTo(right.x, right.y);
        ctx.closePath();
        ctx.fill();
      }
    }
  } finally {
    ctx.restore();
  }
}

function renderRightAngle(
  ctx: CanvasRenderingContext2D,
  line: ResolvedLine,
  highlighted: boolean
): void {
  const marker = line.rightAngleAt;

  if (!marker) {
    return;
  }

  const origin = { x: marker.x, y: marker.y };

  const u = scale(
    { x: marker.ux, y: marker.uy },
    RIGHT_ANGLE_SIZE
  );

  const v = scale(
    { x: marker.vx, y: marker.vy },
    RIGHT_ANGLE_SIZE
  );

  const a = add(origin, u);
  const b = add(a, v);
  const c = add(origin, v);

  ctx.save();

  try {
    ctx.strokeStyle = line.color;
    ctx.lineWidth = highlighted ? 2.8 : 1.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'miter';
    ctx.setLineDash([]);

    applyHighlight(ctx, line.color, highlighted);

    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}

function renderMidpointTicks(
  ctx: CanvasRenderingContext2D,
  marker: ResolvedGeometryScene['midpoints'][number]
): void {
  if (!marker.showTicks) {
    return;
  }

  const direction = normalize(
    subtract(marker.b, marker.a)
  );

  if (!direction) {
    return;
  }

  const halfLength = distance(marker.a, marker.m);

  if (halfLength < 5) {
    return;
  }

  const normal = perpendicular(direction);

  const tickOffset = scale(
    normal,
    Math.min(6, halfLength * 0.25)
  );

  const firstTick = midpoint(marker.a, marker.m);
  const secondTick = midpoint(marker.m, marker.b);

  ctx.save();

  try {
    ctx.strokeStyle = marker.color;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.setLineDash([]);

    applyHighlight(ctx, marker.color, false);

    ctx.beginPath();

    for (const center of [firstTick, secondTick]) {
      const a = subtract(center, tickOffset);
      const b = add(center, tickOffset);

      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }

    ctx.stroke();
  } finally {
    ctx.restore();
  }
}

function renderPoint(
  ctx: CanvasRenderingContext2D,
  point: ResolvedPoint,
  isDarkBg: boolean,
  highlighted: boolean
): void {
  const radius = point.free ? 5.5 : 4.5;

  ctx.save();

  try {
    ctx.setLineDash([]);

    if (point.traceEnabled) {
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = point.traceColor ?? '#e11d48';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius + 7, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    if (highlighted) {
      applyHighlight(ctx, point.color, true);

      ctx.strokeStyle = point.color;
      ctx.lineWidth = 2.5;

      ctx.beginPath();
      ctx.arc(
        point.x,
        point.y,
        radius + 5,
        0,
        TAU
      );
      ctx.stroke();
    }

    applyHighlight(ctx, point.color, false);

    // White halo keeps the point visible over all geometry.
    ctx.fillStyle = '#ffffff';

    fillDot(
      ctx,
      point.x,
      point.y,
      radius + 1.8
    );

    ctx.fillStyle = point.color;

    fillDot(ctx, point.x, point.y, radius);

    if (!point.label) {
      return;
    }

    ctx.font = 'italic 600 21px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.lineJoin = 'round';

    const labelWidth = ctx.measureText(point.label).width;

    let labelX = point.x + radius + 6;
    let labelY = point.y - radius - 4;

    // Keep point labels within the board when near an edge.
    if (labelX + labelWidth > BOARD_WIDTH - 4) {
      labelX = point.x - radius - 6 - labelWidth;
    }

    if (labelY < 22) {
      labelY = point.y + radius + 25;
    }

    labelX = clamp(
      labelX,
      4,
      Math.max(4, BOARD_WIDTH - labelWidth - 4)
    );

    labelY = clamp(labelY, 22, BOARD_HEIGHT - 4);

    ctx.strokeStyle = isDarkBg ? '#18251f' : '#ffffff';
    ctx.fillStyle = isDarkBg ? '#f8fafc' : '#172033';

    ctx.lineWidth = 3.5;

    ctx.strokeText(point.label, labelX, labelY);
    ctx.fillText(point.label, labelX, labelY);
  } finally {
    ctx.restore();
  }
}

// -----------------------------------------------------------------------------
// Public geometry layer renderer
// -----------------------------------------------------------------------------

/**
 * Returns a shallow-filtered scene omitting hidden geometry items for normal
 * hit-testing / snapping, while keeping full DAG resolution intact!
 */
export function filterHiddenFromScene(
  scene: ResolvedGeometryScene,
  items: readonly GeometryObjectItem[],
): ResolvedGeometryScene {
  let hasHidden = false;
  const hiddenIds = new Set<string>();
  for (const item of items) {
    if (item.hidden) {
      hasHidden = true;
      hiddenIds.add(item.id);
    }
  }
  if (!hasHidden) return scene;

  const points = new Map<string, ResolvedPoint>();
  for (const [id, pt] of scene.points) {
    if (!hiddenIds.has(id)) points.set(id, pt);
  }
  const lines = new Map<string, ResolvedLine>();
  for (const [id, ln] of scene.lines) {
    if (!hiddenIds.has(id)) lines.set(id, ln);
  }
  const circles = new Map<string, ResolvedCircle>();
  for (const [id, c] of scene.circles) {
    if (!hiddenIds.has(id)) circles.set(id, c);
  }
  const polygons = new Map<string, ResolvedPolygon>();
  for (const [id, p] of scene.polygons) {
    if (!hiddenIds.has(id)) polygons.set(id, p);
  }
  return {
    points,
    lines,
    circles,
    polygons,
    midpoints: scene.midpoints.filter((m) => !m.id || !hiddenIds.has(m.id)),
    angleMeasures: scene.angleMeasures.filter((am) => !hiddenIds.has(am.id)),
    lengthMeasures: scene.lengthMeasures.filter((lm) => !hiddenIds.has(lm.id)),
  };
}

export function renderGeometryLayer(
  ctx: CanvasRenderingContext2D,
  items: GeometryObjectItem[],
  isDarkBg: boolean,
  highlightIds?: ReadonlySet<string>,
  showHiddenGhost = false,
): ResolvedGeometryScene {
  const scene = resolveGeometry(items);
  const hiddenIds = new Set<string>();
  for (const item of items) {
    if (item.hidden) hiddenIds.add(item.id);
  }

  ctx.save();

  try {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([]);

    applyHighlight(ctx, '#000000', false);

    // Coordinate graphs, algebra visuals, variation tables & 3D solid geometry form the base geometry layer.
    for (const item of items) {
      const isHidden = hiddenIds.has(item.id);
      if (isHidden && !showHiddenGhost) continue;
      ctx.save();
      if (isHidden) ctx.globalAlpha *= 0.24;
      if (item.kind === 'axes-graph') {
        renderMultiFunctionGraph(ctx, item, isDarkBg);
      } else if (item.kind === 'inequality-system') {
        renderInequalitySystem(ctx, item, isDarkBg);
      } else if (item.kind === 'number-line') {
        renderNumberLine(ctx, item, isDarkBg);
      } else if (item.kind === 'variation-table') {
        renderVariationTable(ctx, item, isDarkBg);
      } else if (item.kind === 'solid-3d') {
        renderSolid3DObject(ctx, item, isDarkBg);
      }
      ctx.restore();
    }

    // Build quick style lookup for optional per-item opacity / lineWidth overrides
    const styleMap = new Map<string, { opacity?: number; lineWidth?: number }>();
    for (const item of items) {
      const rec = item as { opacity?: number; lineWidth?: number };
      if (rec.opacity !== undefined || rec.lineWidth !== undefined) {
        styleMap.set(item.id, { opacity: rec.opacity, lineWidth: rec.lineWidth });
      }
    }

    // Filled polygons sit behind linear constructions.
    for (const polygon of scene.polygons.values()) {
      const isHidden = hiddenIds.has(polygon.id);
      if (isHidden && !showHiddenGhost) continue;
      const st = styleMap.get(polygon.id);
      ctx.save();
      if (st?.opacity !== undefined) {
        ctx.globalAlpha *= Math.max(0.1, Math.min(1, st.opacity));
      }
      if (isHidden) ctx.globalAlpha *= 0.24;
      renderPolygon(
        ctx,
        polygon,
        highlightIds?.has(polygon.id) ?? false
      );
      ctx.restore();
    }

    for (const circle of scene.circles.values()) {
      const isHidden = hiddenIds.has(circle.id);
      if (isHidden && !showHiddenGhost) continue;
      const st = styleMap.get(circle.id);
      ctx.save();
      if (st?.opacity !== undefined) {
        ctx.globalAlpha *= Math.max(0.1, Math.min(1, st.opacity));
      }
      if (isHidden) ctx.globalAlpha *= 0.26;
      renderCircle(
        ctx,
        isHidden ? { ...circle, dashed: true } : circle,
        highlightIds?.has(circle.id) ?? false,
        st?.lineWidth,
      );
      ctx.restore();
    }

    // Infinite construction lines are rendered before finite segments.
    for (const line of scene.lines.values()) {
      if (line.infinite) {
        const isHidden = hiddenIds.has(line.id);
        if (isHidden && !showHiddenGhost) continue;
        const st = styleMap.get(line.id);
        ctx.save();
        if (st?.opacity !== undefined) {
          ctx.globalAlpha *= Math.max(0.1, Math.min(1, st.opacity));
        }
        if (isHidden) ctx.globalAlpha *= 0.26;
        renderLinear(
          ctx,
          isHidden ? { ...line, dashed: true } : line,
          highlightIds?.has(line.id) ?? false,
          st?.lineWidth,
        );
        ctx.restore();
      }
    }

    for (const line of scene.lines.values()) {
      if (!line.infinite) {
        const isHidden = hiddenIds.has(line.id);
        if (isHidden && !showHiddenGhost) continue;
        const st = styleMap.get(line.id);
        ctx.save();
        if (st?.opacity !== undefined) {
          ctx.globalAlpha *= Math.max(0.1, Math.min(1, st.opacity));
        }
        if (isHidden) ctx.globalAlpha *= 0.26;
        renderLinear(
          ctx,
          isHidden ? { ...line, dashed: true } : line,
          highlightIds?.has(line.id) ?? false,
          st?.lineWidth,
        );
        ctx.restore();
      }
    }

    // Geometric annotations remain visible above their constructions.
    for (const line of scene.lines.values()) {
      if (line.rightAngleAt) {
        const isHidden = hiddenIds.has(line.id);
        if (isHidden && !showHiddenGhost) continue;
        ctx.save();
        if (isHidden) ctx.globalAlpha *= 0.26;
        renderRightAngle(
          ctx,
          line,
          highlightIds?.has(line.id) ?? false
        );
        ctx.restore();
      }
    }

    for (const marker of scene.midpoints) {
      const isHidden = Boolean(marker.id && hiddenIds.has(marker.id));
      if (isHidden && !showHiddenGhost) continue;
      ctx.save();
      if (isHidden) ctx.globalAlpha *= 0.26;
      renderMidpointTicks(ctx, marker);
      ctx.restore();
    }

    // Angle measures (sector arc + degree label)
    for (const am of scene.angleMeasures) {
      const isHidden = hiddenIds.has(am.id);
      if (isHidden && !showHiddenGhost) continue;
      const angA = Math.atan2(am.a.y - am.vertex.y, am.a.x - am.vertex.x);
      const angC = Math.atan2(am.c.y - am.vertex.y, am.c.x - am.vertex.x);
      let delta = angC - angA;
      while (delta <= -Math.PI) delta += TAU;
      while (delta > Math.PI) delta -= TAU;
      const rArc = 38;
      ctx.save();
      if (isHidden) ctx.globalAlpha *= 0.28;
      ctx.beginPath();
      ctx.moveTo(am.vertex.x, am.vertex.y);
      ctx.arc(am.vertex.x, am.vertex.y, rArc, angA, angA + delta, delta < 0);
      ctx.closePath();
      ctx.fillStyle = am.color;
      ctx.globalAlpha *= 0.2;
      ctx.fill();
      ctx.globalAlpha = isHidden ? 0.28 : 0.95;
      ctx.strokeStyle = am.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(am.vertex.x, am.vertex.y, rArc, angA, angA + delta, delta < 0);
      ctx.stroke();
      const midAng = angA + delta / 2;
      const lx = am.vertex.x + (rArc + 24) * Math.cos(midAng);
      const ly = am.vertex.y + (rArc + 24) * Math.sin(midAng);
      ctx.font = '600 16px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = isDarkBg ? '#18251f' : '#ffffff';
      ctx.lineWidth = 4;
      const degText = `${am.degrees.toFixed(1)}°`;
      ctx.strokeText(degText, lx, ly);
      ctx.fillStyle = am.color;
      ctx.fillText(degText, lx, ly);
      ctx.restore();
    }

    // Length measures (cm badge at segment midpoint)
    for (const lm of scene.lengthMeasures) {
      const isHidden = hiddenIds.has(lm.id);
      if (isHidden && !showHiddenGhost) continue;
      const mx = (lm.a.x + lm.b.x) / 2;
      const my = (lm.a.y + lm.b.y) / 2;
      const text = `${lm.lengthCm.toFixed(1)} cm`;
      ctx.save();
      if (isHidden) ctx.globalAlpha *= 0.28;
      ctx.font = '600 15px "Segoe UI", system-ui, sans-serif';
      const w = ctx.measureText(text).width + 14;
      const h = 24;
      ctx.fillStyle = isDarkBg ? 'rgba(15,23,42,0.88)' : 'rgba(255,255,255,0.92)';
      ctx.strokeStyle = lm.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(mx - w / 2, my - h / 2 - 14, w, h, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = lm.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, mx, my - 14);
      ctx.restore();
    }

    // Points and labels are always the topmost geometry layer.
    for (const point of scene.points.values()) {
      const isHidden = hiddenIds.has(point.id);
      if (isHidden && !showHiddenGhost) continue;
      ctx.save();
      if (isHidden) ctx.globalAlpha *= 0.28;
      renderPoint(
        ctx,
        point,
        isDarkBg,
        highlightIds?.has(point.id) ?? false
      );
      ctx.restore();
    }
  } finally {
    ctx.restore();
  }

  return scene;
}


export function projectPointOntoHost(
  scene: ResolvedGeometryScene,
  hostId: string,
  x: number,
  y: number
): number | null {
  const poly = scene.polygons.get(hostId);
  if (poly && poly.vertices.length >= 3) {
    const n = poly.vertices.length;
    let bestDist = Infinity;
    let bestParam = 0;
    for (let i = 0; i < n; i += 1) {
      const a = poly.vertices[i]!;
      const b = poly.vertices[(i + 1) % n]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < EPSILON) continue;
      const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / lenSq, 0, 1);
      const px = a.x + dx * t;
      const py = a.y + dy * t;
      const d = Math.hypot(x - px, y - py);
      if (d < bestDist) {
        bestDist = d;
        bestParam = i + t;
      }
    }
    return Number.isFinite(bestDist) ? bestParam : null;
  }
  const circle = scene.circles.get(hostId);
  if (circle) {
    return Math.atan2(y - circle.cy, x - circle.cx);
  }
  const line = scene.lines.get(hostId);
  if (line) {
    const dx = line.x2 - line.x1;
    const dy = line.y2 - line.y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < EPSILON) return null;
    if (line.infinite) {
      const len = Math.sqrt(lenSq);
      return ((x - line.x1) * dx + (y - line.y1) * dy) / len;
    }
    return clamp(((x - line.x1) * dx + (y - line.y1) * dy) / lenSq, 0, 1);
  }
  return null;
}

export function evaluatePointOnHost(
  scene: ResolvedGeometryScene,
  hostId: string,
  param: number
): { x: number; y: number } | null {
  const poly = scene.polygons.get(hostId);
  if (poly && poly.vertices.length >= 3) {
    const n = poly.vertices.length;
    const wrapped = ((param % n) + n) % n;
    const edgeIdx = Math.floor(wrapped) % n;
    const t = wrapped - Math.floor(wrapped);
    const a = poly.vertices[edgeIdx]!;
    const b = poly.vertices[(edgeIdx + 1) % n]!;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }
  const circle = scene.circles.get(hostId);
  if (circle) {
    return {
      x: circle.cx + circle.r * Math.cos(param),
      y: circle.cy + circle.r * Math.sin(param),
    };
  }
  const line = scene.lines.get(hostId);
  if (line) {
    if (line.infinite) {
      const dir = normalize({ x: line.x2 - line.x1, y: line.y2 - line.y1 });
      if (!dir) return null;
      return { x: line.x1 + dir.x * param, y: line.y1 + dir.y * param };
    }
    const t = clamp(param, 0, 1);
    return {
      x: line.x1 + (line.x2 - line.x1) * t,
      y: line.y1 + (line.y2 - line.y1) * t,
    };
  }
  return null;
}

export interface HostSnapHit {
  hostId: string;
  hostKind: 'segment' | 'line' | 'circle' | 'polygon';
  param: number;
  x: number;
  y: number;
  distance: number;
}

/**
 * Finds the nearest 2D host boundary (segment, line, circle, or polygon edge)
 * within `radius` px and returns the exact projected position & parameter.
 */
export function hitTestGeometryHost(
  scene: ResolvedGeometryScene,
  x: number,
  y: number,
  radius = 18
): HostSnapHit | null {
  let best: HostSnapHit | null = null;
  const pt = { x, y };

  for (const line of scene.lines.values()) {
    const d = distanceToLinear(pt, line);
    if (d <= radius && (!best || d < best.distance)) {
      const param = projectPointOntoHost(scene, line.id, x, y);
      if (param === null) continue;
      const pos = evaluatePointOnHost(scene, line.id, param);
      if (!pos) continue;
      best = {
        hostId: line.id,
        hostKind: line.infinite ? 'line' : 'segment',
        param,
        x: pos.x,
        y: pos.y,
        distance: d,
      };
    }
  }

  for (const circle of scene.circles.values()) {
    const d = distanceToCircle(pt, circle);
    if (d <= radius && (!best || d < best.distance)) {
      const param = projectPointOntoHost(scene, circle.id, x, y);
      if (param === null) continue;
      const pos = evaluatePointOnHost(scene, circle.id, param);
      if (!pos) continue;
      best = {
        hostId: circle.id,
        hostKind: 'circle',
        param,
        x: pos.x,
        y: pos.y,
        distance: d,
      };
    }
  }

  for (const poly of scene.polygons.values()) {
    const n = poly.vertices.length;
    if (n < 3) continue;
    let minD = Infinity;
    let bestParam = 0;
    let bestPos: Vec2 | null = null;
    for (let i = 0; i < n; i += 1) {
      const a = poly.vertices[i]!;
      const b = poly.vertices[(i + 1) % n]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < EPSILON) continue;
      const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / lenSq, 0, 1);
      const px = a.x + dx * t;
      const py = a.y + dy * t;
      const d = Math.hypot(x - px, y - py);
      if (d < minD) {
        minD = d;
        bestParam = i + t;
        bestPos = { x: px, y: py };
      }
    }
    if (bestPos && minD <= radius && (!best || minD < best.distance)) {
      best = {
        hostId: poly.id,
        hostKind: 'polygon',
        param: bestParam,
        x: bestPos.x,
        y: bestPos.y,
        distance: minD,
      };
    }
  }

  return best;
}

export interface IntersectionSnapHit {
  objAId: string;
  objBId: string;
  index: 0 | 1;
  x: number;
  y: number;
  distance: number;
}

/**
 * Finds the nearest true geometric intersection between any two lines/circles
 * within `radius` px so point & segment tools can auto-snap onto crossings!
 */
export function findNearestIntersection(
  scene: ResolvedGeometryScene,
  x: number,
  y: number,
  radius = 16
): IntersectionSnapHit | null {
  const objects: Intersectable[] = [
    ...scene.lines.values(),
    ...scene.circles.values(),
  ];
  let best: IntersectionSnapHit | null = null;
  for (let i = 0; i < objects.length; i += 1) {
    for (let j = i + 1; j < objects.length; j += 1) {
      const a = objects[i]!;
      const b = objects[j]!;
      const hits = findIntersections(a, b);
      for (let idx = 0; idx < hits.length && idx < 2; idx += 1) {
        const h = hits[idx]!;
        const d = Math.hypot(x - h.x, y - h.y);
        if (d <= radius && (!best || d < best.distance)) {
          best = {
            objAId: a.id,
            objBId: b.id,
            index: idx as 0 | 1,
            x: h.x,
            y: h.y,
            distance: d,
          };
        }
      }
    }
  }
  return best;
}
