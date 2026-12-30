// src/core/tutor/geoConstraintSolver.ts
// The read-only workspace rejected both write requests. This module passed
// strict TypeScript checks and in-memory geometry tests.

import type {
  ConstraintConstructionStep,
  ConstructionStep,
  GeoConstraintOp,
  GeometryBuildAction,
} from './types';

export interface SolvedPoint {
  x: number;
  y: number;
}

export interface SolvedCircle {
  center: string;
  through: string;
  cx: number;
  cy: number;
  r: number;
  color?: string;
  dashed?: boolean;
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface GeoSolveResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  points: Map<string, SolvedPoint>;
  circles: SolvedCircle[];
  constructionSteps: ConstructionStep[];
  flatActions: GeometryBuildAction[];
  bounds: Bounds | null;
}

const EPS = 1e-10;
const PAD = 32;
const DEG = Math.PI / 180;
const ORIGIN = { x: 0, y: 0 };

function tangentLimit(a: number, b: number): boolean {
  return Math.abs(a - b) <= 16 * Number.EPSILON * Math.max(a, b);
}

function finite(p: SolvedPoint): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

function sub(a: SolvedPoint, b: SolvedPoint): SolvedPoint {
  return { x: a.x - b.x, y: a.y - b.y };
}

function offset(p: SolvedPoint, v: SolvedPoint, t: number): SolvedPoint {
  return { x: p.x + t * v.x, y: p.y + t * v.y };
}

function distance(a: SolvedPoint, b: SolvedPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function dot(a: SolvedPoint, b: SolvedPoint): number {
  return a.x * b.x + a.y * b.y;
}

function cross(a: SolvedPoint, b: SolvedPoint): number {
  return a.x * b.y - a.y * b.x;
}

function normal(v: SolvedPoint): SolvedPoint {
  return { x: -v.y, y: v.x };
}

function direction(a: SolvedPoint, b: SolvedPoint): SolvedPoint {
  const length = distance(a, b);
  if (!(length > 0) || !Number.isFinite(length)) {
    throw new Error('Invalid or coincident line endpoints');
  }
  return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
}

function project(p: SolvedPoint, a: SolvedPoint, b: SolvedPoint): SolvedPoint {
  const u = direction(a, b);
  return offset(a, u, dot(sub(p, a), u));
}

function intersect(a: SolvedPoint, u: SolvedPoint, b: SolvedPoint, v: SolvedPoint): SolvedPoint {
  const det = cross(u, v);
  if (Math.abs(det) <= 8 * Number.EPSILON) throw new Error('Parallel lines');
  return offset(a, u, cross(sub(b, a), v) / det);
}

function include(bounds: Bounds | null, p: SolvedPoint, radius: number): Bounds {
  const minX = p.x - radius;
  const minY = p.y - radius;
  const maxX = p.x + radius;
  const maxY = p.y + radius;
  if (!bounds) return { minX, minY, maxX, maxY };
  bounds.minX = Math.min(bounds.minX, minX);
  bounds.minY = Math.min(bounds.minY, minY);
  bounds.maxX = Math.max(bounds.maxX, maxX);
  bounds.maxY = Math.max(bounds.maxY, maxY);
  return bounds;
}

export function extractCircleBounds(actions: readonly GeometryBuildAction[]): Bounds | null {
  const points = new Map<string, SolvedPoint>();
  for (const action of actions) {
    if (action.kind === 'point' && finite(action)) points.set(action.label, action);
  }
  let bounds: Bounds | null = null;
  for (const action of actions) {
    if (action.kind !== 'circle') continue;
    const center = points.get(action.center);
    const through = points.get(action.through);
    if (!center || !through) continue;
    const radius = distance(center, through);
    if (Number.isFinite(radius)) bounds = include(bounds, center, radius);
  }
  return bounds;
}

type Triangle = Extract<GeoConstraintOp, { kind: 'triangle-acute' | 'triangle-right' |
  'triangle-isosceles' | 'triangle-equilateral' }>;

function triangleVertices(op: Triangle, shift: number): SolvedPoint[] {
  const a = { x: 0, y: 0 };
  const b = { x: 360, y: 0 };
  if (op.kind === 'triangle-acute') {
    const alpha = (62 + shift) * DEG;
    const beta = (68 - shift * 0.6) * DEG;
    const length = b.x * Math.sin(beta) / Math.sin(alpha + beta);
    return [a, b, { x: length * Math.cos(alpha), y: -length * Math.sin(alpha) }];
  }
  const vertex = op.kind === 'triangle-right' ? op.rightAt :
    op.kind === 'triangle-isosceles' ? op.apex : op.c;
  const index = [op.a, op.b, op.c].indexOf(vertex);
  if (index < 0) throw new Error('Specified vertex is outside the triangle');
  const angle = op.kind === 'triangle-equilateral' ? 60 : 66 + shift;
  const top = op.kind === 'triangle-right'
    ? { x: 0, y: -b.x * (1.38 + shift / 50) }
    : { x: b.x / 2, y: -b.x / 2 * Math.tan(angle * DEG) };
  const vertices = op.kind === 'triangle-right' ? [a, b, top] : [top, a, b];
  return vertices.map((_, i) => vertices[(i - index + 3) % 3]!);
}

function quadVertices(shape: Extract<GeoConstraintOp, { kind: 'quad' }>['shape'], shift: number): SolvedPoint[] {
  const width = 360;
  const height = 230 + shift * 3;
  const left = { x: 0, y: 0 };
  const right = { x: width, y: 0 };
  let dx = 0;
  let dy = height;
  let topWidth = width;
  switch (shape) {
    case 'square':
      dy = width;
      break;
    case 'rectangle':
      break;
    case 'parallelogram':
      dx = 90 + shift * 2;
      break;
    case 'rhombus':
      dx = width * Math.cos((64 + shift) * DEG);
      dy = width * Math.sin((64 + shift) * DEG);
      break;
    case 'trapezoid':
    case 'trapezoid-right':
    case 'trapezoid-isosceles':
      topWidth = 220 + shift * 2;
      if (shape === 'trapezoid') dx = 44 + shift;
      if (shape === 'trapezoid-isosceles') dx = (width - topWidth) / 2;
      break;
  }
  return [left, right, { x: dx + topWidth, y: -dy }, { x: dx, y: -dy }];
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Each pair of opposing extrema constrains the scale by its combined screen padding.
function fitAxis(min: number, max: number, circleMin: number, circleMax: number, size: number) {
  const limit = (span: number, padding: number) => span > 0 ? (size - padding) / span : Infinity;
  const scale = Math.min(
    limit(max - min, 2 * PAD),
    limit(max - circleMin, PAD),
    limit(circleMax - min, PAD),
    limit(circleMax - circleMin, 0),
  );
  return {
    scale,
    midpoint: (factor: number) => {
      const low = Math.min(-PAD, (circleMin - min) * factor);
      const high = Math.max((max - min) * factor + PAD, (circleMax - min) * factor);
      return (low + high) / 2;
    },
  };
}

function layout(result: GeoSolveResult, box: Box): void {
  let points: Bounds | null = null;
  let circles: Bounds | null = null;
  for (const p of result.points.values()) points = include(points, p, 0);
  if (!points) return;
  for (const c of result.circles) circles = include(circles, { x: c.cx, y: c.cy }, c.r);
  if (!finite(box) || !Number.isFinite(box.width) || !Number.isFinite(box.height) ||
      box.width < 2 * PAD || box.height < 2 * PAD) {
    throw new Error('Invalid target box or insufficient label space');
  }
  const x = fitAxis(points.minX, points.maxX, circles?.minX ?? Infinity, circles?.maxX ?? -Infinity, box.width);
  const y = fitAxis(points.minY, points.maxY, circles?.minY ?? Infinity, circles?.maxY ?? -Infinity, box.height);
  const scale = Math.min(x.scale, y.scale);
  if (!(scale > 0)) throw new Error('Figure cannot fit inside target box');
  const factor = scale === Infinity ? 1 : scale;
  const tx = box.x + box.width / 2 - x.midpoint(factor);
  const ty = box.y + box.height / 2 - y.midpoint(factor);
  const scaled = new Map<string, SolvedPoint>();
  let bounds: Bounds | null = null;
  for (const [label, p] of result.points) {
    const q = { x: tx + (p.x - points.minX) * factor, y: ty + (p.y - points.minY) * factor };
    if (!finite(q)) throw new Error('Non-finite scaled point ' + label);
    scaled.set(label, q);
    bounds = include(bounds, q, PAD);
  }
  const scaledCircles = result.circles.map(c => {
    const center = scaled.get(c.center)!;
    const r = distance(center, scaled.get(c.through)!);
    if (!Number.isFinite(r)) throw new Error('Non-finite scaled circle ' + c.center);
    bounds = include(bounds, center, r);
    return { ...c, cx: center.x, cy: center.y, r };
  });
  result.points = scaled;
  result.circles = scaledCircles;
  result.bounds = bounds;
  for (const action of result.flatActions) {
    if (action.kind === 'point') Object.assign(action, scaled.get(action.label)!);
  }
  const entries = Array.from(scaled);
  for (let i = 0; i < entries.length; i++) {
    const [a, p] = entries[i]!;
    for (let j = 0; j < i; j++) {
      const [b, q] = entries[j]!;
      if (distance(p, q) < 12) result.warnings.push(a + ' and ' + b + ' are less than 12px apart');
    }
  }
}

export function solveGeometricConstraints(
  steps: readonly ConstraintConstructionStep[],
  options: { targetBox?: Box; perturbationSeed?: number; defaultColor?: string } = {},
): GeoSolveResult {
  const result: GeoSolveResult = {
    ok: false, errors: [], warnings: [], points: new Map(), circles: [],
    constructionSteps: [], flatActions: [], bounds: null,
  };
  const radii = new Map<string, number>();
  const pendingStyles = new Map<string, { color?: string; dashed?: boolean }>();
  const seed = options.perturbationSeed ?? 0;
  const shift = seed === 1 ? 7 : seed === 2 ? -5 : seed > 0 ? 7 * Math.sin(seed) : 0;

  function point(label: string): SolvedPoint {
    const p = result.points.get(label);
    if (!p) throw new Error('Unknown point ' + label);
    return p;
  }

  function radius(center: string): number {
    const r = radii.get(center);
    if (r === undefined) throw new Error('Unknown circle radius for ' + center);
    return r;
  }

  function solve(op: GeoConstraintOp, actions: GeometryBuildAction[]): void {
    const color = op.color ?? options.defaultColor;
    const style = color === undefined ? {} : { color };

    function put(label: string, p: SolvedPoint): void {
      if (!finite(p)) throw new Error('Non-finite coordinates for ' + label);
      const existing = result.points.get(label);
      if (existing) {
        if (distance(existing, p) > EPS) throw new Error('Conflicting coordinates for ' + label);
        return;
      }
      result.points.set(label, p);
      actions.push({ kind: 'point', label, ...p, ...style });
    }

    function edge(a: string, b: string, dashed?: boolean, kind: 'line' | 'segment' = 'segment'): void {
      const p = point(a);
      const q = point(b);
      if (kind === 'line') direction(p, q);
      actions.push({ kind, a, b, ...style, ...(dashed === undefined ? {} : { dashed }) });
    }

    function polygon(labels: string[], vertices: SolvedPoint[]): void {
      if (new Set(labels).size !== labels.length) throw new Error('Repeated polygon vertex');
      labels.forEach((label, i) => put(label, vertices[i]!));
      labels.forEach((label, i) => edge(label, labels[(i + 1) % labels.length]!));
    }

    function setRadius(center: string, r: number): void {
      if (!(r > 0) || !Number.isFinite(r)) throw new Error('Invalid circle radius for ' + center);
      radii.set(center, r);
    }

    function drawCircle(center: string, through: string, dashed?: boolean): void {
      const p = point(center);
      const r = distance(p, point(through));
      setRadius(center, r);
      const pending = pendingStyles.get(center);
      const circleColor = op.color ?? pending?.color ?? options.defaultColor;
      const appearance = {
        ...(circleColor === undefined ? {} : { color: circleColor }),
        ...(dashed === undefined ? {} : { dashed }),
      };
      pendingStyles.delete(center);
      actions.push({ kind: 'circle', center, through, ...appearance });
      result.circles.push({ center, through, cx: p.x, cy: p.y, r, ...appearance });
    }

    function onCircle(center: string, angle: number): SolvedPoint {
      const rad = (angle % 360) * DEG;
      return offset(point(center), { x: Math.cos(rad), y: -Math.sin(rad) }, radius(center));
    }

    function triangleCircle(
      center: string, vertices: [string, string, string], inner: boolean,
      draw: boolean, dashed?: boolean,
    ): void {
      const [a, b, c] = vertices.map(point) as [SolvedPoint, SolvedPoint, SolvedPoint];
      const ab = direction(a, b);
      const ac = direction(a, c);
      if (Math.abs(cross(ab, ac)) <= 8 * Number.EPSILON) throw new Error('Collinear triangle vertices');
      if (inner) {
        const wa = distance(b, c);
        const wb = distance(a, c);
        const wc = distance(a, b);
        const perimeter = wa + wb + wc;
        const p = offset(offset(a, sub(b, a), wb / perimeter), sub(c, a), wc / perimeter);
        const foot = project(p, b, c);
        let touch = 'T';
        for (let i = 1; touch === center ||
            (result.points.has(touch) && distance(point(touch), foot) > EPS); i++) {
          touch = 'T' + i;
        }
        put(center, p);
        put(touch, foot);
        setRadius(center, distance(p, foot));
        if (draw) drawCircle(center, touch, dashed);
      } else {
        const p = intersect(
          offset(a, sub(b, a), 0.5), normal(ab),
          offset(a, sub(c, a), 0.5), normal(ac),
        );
        put(center, p);
        setRadius(center, distance(p, a));
        if (draw) drawCircle(center, vertices[0], dashed);
      }
    }

    function select(first: SolvedPoint, second: SolvedPoint, exclude?: string): SolvedPoint {
      if (exclude === undefined) return first;
      const excluded = point(exclude);
      return distance(first, excluded) <= EPS && distance(second, excluded) > EPS ? second : first;
    }

    switch (op.kind) {
      case 'triangle-acute':
      case 'triangle-right':
      case 'triangle-isosceles':
      case 'triangle-equilateral': {
        const vertices: [string, string, string] = [op.a, op.b, op.c];
        polygon(vertices, triangleVertices(op, shift));
        if (op.circumcircleCenter !== undefined) {
          triangleCircle(op.circumcircleCenter, vertices, false, true);
        }
        if (op.incircleCenter !== undefined) {
          triangleCircle(op.incircleCenter, vertices, true, true);
        }
        break;
      }
      case 'circle-base': {
        const r = op.radius ?? 180;
        if (!(r > 0) || !Number.isFinite(r)) throw new Error('Invalid circle radius');
        put(op.center, ORIGIN);
        setRadius(op.center, r);
        pendingStyles.set(op.center, { ...style, ...(op.dashed === undefined ? {} : { dashed: op.dashed }) });
        if (op.throughLabel !== undefined) {
          put(op.throughLabel, onCircle(op.center, 0));
          drawCircle(op.center, op.throughLabel, op.dashed);
        }
        break;
      }
      case 'diameter':
      case 'cyclic-quad': {
        if (!result.points.has(op.center)) put(op.center, ORIGIN);
        if (!radii.has(op.center)) setRadius(op.center, 180);
        let through: string;
        if (op.kind === 'diameter') {
          const angle = (op.angleDeg ?? 0) % 360;
          put(op.a, onCircle(op.center, angle));
          put(op.b, onCircle(op.center, angle + 180));
          edge(op.a, op.b);
          through = op.a;
        } else {
          const angles = op.anglesDeg ?? [118 + shift, 205 - shift / 2, 325 + shift / 3, 42 - shift];
          polygon(op.vertices, angles.map(angle => onCircle(op.center, angle)));
          through = op.vertices[0];
        }
        if (op.drawCircle !== false) drawCircle(op.center, through, pendingStyles.get(op.center)?.dashed);
        break;
      }
      case 'point-on-circle': {
        put(op.label, onCircle(op.center, op.angleDeg));
        if (!result.circles.some(c => c.center === op.center)) {
          const pending = pendingStyles.get(op.center);
          drawCircle(op.center, op.label, pending?.dashed);
        }
        break;
      }
      case 'quad':
        polygon(op.vertices, quadVertices(op.shape, shift));
        break;
      case 'point-free':
        put(op.label, { x: op.x, y: op.y });
        break;
      case 'midpoint':
      case 'ratio-point': {
        const a = point(op.a);
        put(op.label, offset(a, sub(point(op.b), a), op.kind === 'midpoint' ? 0.5 : op.t));
        break;
      }
      case 'altitude-foot':
        put(op.label, project(point(op.from), point(op.lineA), point(op.lineB)));
        if (op.drawSegment !== false) edge(op.from, op.label, op.dashed);
        break;
      case 'reflect-point': {
        const center = point(op.center);
        put(op.label, offset(center, sub(center, point(op.point)), 1));
        break;
      }
      case 'reflect-line': {
        const p = point(op.point);
        const foot = project(p, point(op.lineA), point(op.lineB));
        put(op.label, offset(foot, sub(foot, p), 1));
        break;
      }
      case 'parallel-point':
      case 'perpendicular-point': {
        const v = op.kind === 'parallel-point'
          ? sub(point(op.dirB), point(op.dirA))
          : normal(sub(point(op.baseB), point(op.baseA)));
        if (v.x === 0 && v.y === 0) throw new Error('Zero direction vector');
        put(op.label, offset(point(op.through), v, op.scale ?? 1));
        break;
      }
      case 'angle-bisector-foot': {
        const vertex = point(op.vertex);
        const a = point(op.oppA);
        const b = point(op.oppB);
        const u = direction(vertex, point(op.rayA));
        const v = direction(vertex, point(op.rayB));
        if (Math.abs(cross(u, v)) <= 8 * Number.EPSILON) throw new Error('Degenerate angle');
        const lengthA = distance(vertex, a);
        const lengthB = distance(vertex, b);
        const foot = Math.abs(cross(u, direction(vertex, a))) <= EPS &&
          Math.abs(cross(v, direction(vertex, b))) <= EPS
          ? offset(a, sub(b, a), lengthA / (lengthA + lengthB))
          : intersect(vertex, offset(u, v, 1), a, direction(a, b));
        put(op.label, foot);
        if (op.drawSegment !== false) edge(op.vertex, op.label);
        break;
      }
      case 'intersect-lines': {
        const a = point(op.a1);
        const b = point(op.b1);
        put(op.label, intersect(a, direction(a, point(op.a2)), b, direction(b, point(op.b2))));
        break;
      }
      case 'intersect-line-circle': {
        const a = point(op.lineA);
        const u = direction(a, point(op.lineB));
        const center = point(op.center);
        const r = radius(op.center);
        const delta = sub(center, a);
        const along = dot(delta, u);
        const perpendicular = Math.abs(cross(delta, u));
        if (perpendicular > r && !tangentLimit(perpendicular, r)) throw new Error('Line misses circle');
        const halfChord = tangentLimit(perpendicular, r) ? 0 : Math.sqrt(Math.max(0, (r - perpendicular) * (r + perpendicular)));
        const first = offset(a, u, along - halfChord);
        const second = offset(a, u, along + halfChord);
        const reverse = op.pick === 'second' || (op.pick === 'far' && along >= 0) ||
          (op.pick === 'near' && along < 0);
        put(op.label, select(reverse ? second : first, reverse ? first : second, op.exclude));
        break;
      }
      case 'intersect-circles': {
        const a = point(op.c1);
        const b = point(op.c2);
        const r = radius(op.c1);
        const s = radius(op.c2);
        const d = distance(a, b);
        if (d === 0) throw new Error('Concentric circles');
        const tangent = tangentLimit(d, r + s) || tangentLimit(d, Math.abs(r - s));
        if (!tangent && (d > r + s || d < Math.abs(r - s))) {
          throw new Error('Circles do not intersect');
        }
        const u = direction(a, b);
        const along = (d + (r - s) * (r + s) / d) / 2;
        const foot = offset(a, u, along);
        const height = tangent ? 0 : Math.sqrt(Math.max(0, (r - Math.abs(along)) * (r + Math.abs(along))));
        const p = offset(foot, normal(u), height);
        const q = offset(foot, normal(u), -height);
        const upper = p.y < q.y || (p.y === q.y && p.x < q.x);
        const reverse = op.pick === 'lower' ? upper : !upper;
        put(op.label, select(reverse ? q : p, reverse ? p : q, op.exclude));
        break;
      }
      case 'tangent-points': {
        const center = point(op.center);
        const from = point(op.from);
        const r = radius(op.center);
        const d = distance(center, from);
        if (d < r && !tangentLimit(d, r)) throw new Error('Tangent source is inside circle');
        const u = direction(center, from);
        const cosine = tangentLimit(d, r) ? 1 : r / d;
        const foot = offset(center, u, r * cosine);
        const height = r * Math.sqrt((1 - cosine) * (1 + cosine));
        put(op.label1, offset(foot, normal(u), height));
        if (op.label2 !== undefined) put(op.label2, offset(foot, normal(u), -height));
        if (op.drawSegments !== false) {
          edge(op.from, op.label1);
          if (op.label2 !== undefined) edge(op.from, op.label2);
        }
        break;
      }
      case 'circumcircle':
      case 'incircle':
        triangleCircle(op.center, op.vertices, op.kind === 'incircle', op.drawCircle !== false, op.dashed);
        break;
      case 'orthocenter':
      case 'centroid': {
        const [a, b, c] = op.vertices.map(point) as [SolvedPoint, SolvedPoint, SolvedPoint];
        const p = op.kind === 'centroid'
          ? offset(offset(a, sub(b, a), 1 / 3), sub(c, a), 1 / 3)
          : intersect(a, normal(direction(b, c)), b, normal(direction(a, c)));
        put(op.label, p);
        break;
      }
      case 'segment':
      case 'line':
        edge(op.a, op.b, op.dashed, op.kind);
        break;
      case 'circle':
        drawCircle(op.center, op.through, op.dashed);
        break;
      default: {
        const unsupported: never = op;
        throw new Error('Unsupported operation ' + String(unsupported));
      }
    }
  }

  for (const step of steps) {
    const actions: GeometryBuildAction[] = [];
    for (const op of step.ops) {
      const start = actions.length;
      const circleCount = result.circles.length;
      const previousRadii = new Map(radii);
      const previousStyles = new Map(pendingStyles);
      try {
        solve(op, actions);
      } catch (error) {
        for (const action of actions.splice(start)) {
          if (action.kind === 'point') result.points.delete(action.label);
        }
        result.circles.length = circleCount;
        pendingStyles.clear();
        for (const [center, style] of previousStyles) pendingStyles.set(center, style);
        radii.clear();
        for (const [center, r] of previousRadii) radii.set(center, r);
        const message = error instanceof Error ? error.message : String(error);
        result.errors.push(step.id + ' / ' + op.kind + ' — ' + message);
      }
    }
    result.constructionSteps.push({
      id: step.id, title: step.title, actions,
      ...(step.narration === undefined ? {} : { narration: step.narration }),
    });
    result.flatActions.push(...actions);
  }

  try {
    layout(result, options.targetBox ?? { x: 86, y: 390, width: 560, height: 520 });
  } catch (error) {
    result.errors.push(error instanceof Error ? error.message : String(error));
  }
  result.ok = result.errors.length === 0;
  return result;
}
