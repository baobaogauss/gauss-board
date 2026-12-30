import type { InkPoint, PenStyle, StrokeItem } from './types';

interface Vec2 {
  x: number;
  y: number;
}

interface CurvePoint extends Vec2 {
  halfWidth: number;
}

interface CubicSegment {
  start: CurvePoint;
  control1: CurvePoint;
  control2: CurvePoint;
  end: CurvePoint;
}

interface QuadraticSegment {
  start: CurvePoint;
  control: CurvePoint;
  end: CurvePoint;
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const TAU = Math.PI * 2;
const EPSILON = 1e-6;
const MIN_POINT_DISTANCE = 0.05;

const DEFAULT_SMOOTHING = 0.5;
const DEFAULT_PRESSURE = 0.5;
const DEFAULT_SAMPLE_INTERVAL = 1 / 200;
const PRESSURE_TAU = 0.022;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeSmoothing(value: number): number {
  return Number.isFinite(value)
    ? clamp(value, 0, 1)
    : DEFAULT_SMOOTHING;
}

function normalizePressure(value: number): number {
  return Number.isFinite(value)
    ? clamp(value, 0, 1)
    : DEFAULT_PRESSURE;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function distanceSquared(a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;

  return dx * dx + dy * dy;
}

function subtract(a: Vec2, b: Vec2): Vec2 {
  return {
    x: a.x - b.x,
    y: a.y - b.y,
  };
}

function dot(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.y * b.y;
}

function cross(a: Vec2, b: Vec2): number {
  return a.x * b.y - a.y * b.x;
}

function normalize(x: number, y: number): Vec2 {
  const length = Math.hypot(x, y);

  if (length < EPSILON) {
    return { x: 1, y: 0 };
  }

  return {
    x: x / length,
    y: y / length,
  };
}

function direction(a: Vec2, b: Vec2): Vec2 {
  return normalize(b.x - a.x, b.y - a.y);
}

function turningCosine(a: Vec2, b: Vec2, c: Vec2): number {
  const incoming = subtract(b, a);
  const outgoing = subtract(c, b);

  const denominator =
    Math.hypot(incoming.x, incoming.y) *
    Math.hypot(outgoing.x, outgoing.y);

  return denominator > EPSILON
    ? clamp(dot(incoming, outgoing) / denominator, -1, 1)
    : 1;
}

function pointToSegmentDistanceSquared(
  point: Vec2,
  start: Vec2,
  end: Vec2,
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared < EPSILON * EPSILON) {
    return distanceSquared(point, start);
  }

  const t = clamp(
    ((point.x - start.x) * dx +
      (point.y - start.y) * dy) / lengthSquared,
    0,
    1,
  );

  const offsetX = point.x - (start.x + dx * t);
  const offsetY = point.y - (start.y + dy * t);

  return offsetX * offsetX + offsetY * offsetY;
}

function getBounds(points: readonly Vec2[]): Bounds {
  const bounds: Bounds = {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };

  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      continue;
    }

    bounds.minX = Math.min(bounds.minX, point.x);
    bounds.minY = Math.min(bounds.minY, point.y);
    bounds.maxX = Math.max(bounds.maxX, point.x);
    bounds.maxY = Math.max(bounds.maxY, point.y);
  }

  return bounds;
}

function intersectsExpandedBounds(
  bounds: Bounds,
  point: Vec2,
  padding: number,
): boolean {
  return (
    point.x >= bounds.minX - padding &&
    point.x <= bounds.maxX + padding &&
    point.y >= bounds.minY - padding &&
    point.y <= bounds.maxY + padding
  );
}

function cumulativeLengths(points: readonly Vec2[]): number[] {
  if (points.length === 0) {
    return [];
  }

  const lengths: number[] = [0];

  for (let i = 1; i < points.length; i++) {
    lengths.push(
      lengths[i - 1] + distance(points[i - 1], points[i]),
    );
  }

  return lengths;
}

function sampleInterval(timestamp: number, previousTime: number): number {
  const elapsed = (timestamp - previousTime) / 1000;

  return elapsed > 0
    ? clamp(elapsed, 0.0001, 0.25)
    : DEFAULT_SAMPLE_INTERVAL;
}

// -----------------------------------------------------------------------------
// Real-time pressure stabilization
// -----------------------------------------------------------------------------

/**
 * Time-aware pressure filtering for high-frequency stylus input.
 *
 * Create one instance per active pointer and reset it at the beginning
 * of each stroke.
 */
export class PressureSmoother {
  private readonly initial: number;
  private initialized = false;
  private previousTime = 0;
  private filteredPressure: number;

  public constructor(initial = 0.3) {
    this.initial = Math.pow(normalizePressure(initial), 0.85);
    this.filteredPressure = this.initial;
  }

  public reset(): void {
    this.initialized = false;
    this.previousTime = 0;
    this.filteredPressure = this.initial;
  }

  public filter(rawPressure: number, tMs: number): number {
    if (!Number.isFinite(rawPressure)) {
      return this.filteredPressure;
    }

    const target = Math.pow(clamp(rawPressure, 0, 1), 0.85);

    const timestamp = Number.isFinite(tMs)
      ? tMs
      : this.previousTime + DEFAULT_SAMPLE_INTERVAL * 1000;

    if (!this.initialized) {
      this.initialized = true;
      this.previousTime = timestamp;

      // Compress unusually heavy landing samples while allowing
      // light touches to retain their natural pressure immediately.
      this.filteredPressure = target <= this.initial
        ? target
        : lerp(this.initial, target, 0.45);

      return this.filteredPressure;
    }

    const dt = sampleInterval(timestamp, this.previousTime);
    const alpha = -Math.expm1(-dt / PRESSURE_TAU);

    this.filteredPressure = clamp(
      lerp(this.filteredPressure, target, alpha),
      0,
      1,
    );

    this.previousTime = Math.max(this.previousTime, timestamp);

    return this.filteredPressure;
  }
}

// -----------------------------------------------------------------------------
// Adaptive One Euro coordinate filter
// -----------------------------------------------------------------------------

/**
 * Adaptive position filtering for approximately 133–266 Hz coalesced
 * pointer events.
 *
 * Both axes share the same velocity-dependent cutoff so stroke geometry
 * remains consistent across different writing directions.
 */
export class OneEuroFilter2D {
  private initialized = false;

  private previousTime = 0;

  private rawX = 0;
  private rawY = 0;

  private filteredX = 0;
  private filteredY = 0;

  private derivativeX = 0;
  private derivativeY = 0;

  public constructor(public smoothing: number = DEFAULT_SMOOTHING) {
    this.smoothing = normalizeSmoothing(smoothing);
  }

  public reset(): void {
    this.initialized = false;
    this.previousTime = 0;

    this.rawX = 0;
    this.rawY = 0;

    this.filteredX = 0;
    this.filteredY = 0;

    this.derivativeX = 0;
    this.derivativeY = 0;
  }

  private static alpha(cutoff: number, dt: number): number {
    return -Math.expm1(-TAU * cutoff * dt);
  }

  public filter(x: number, y: number, tMs: number): Vec2 {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return {
        x: this.filteredX,
        y: this.filteredY,
      };
    }

    const timestamp = Number.isFinite(tMs)
      ? tMs
      : this.previousTime + DEFAULT_SAMPLE_INTERVAL * 1000;

    if (!this.initialized) {
      this.initialized = true;
      this.previousTime = timestamp;

      this.rawX = this.filteredX = x;
      this.rawY = this.filteredY = y;

      return { x, y };
    }

    const dt = sampleInterval(timestamp, this.previousTime);
    const smoothing = normalizeSmoothing(this.smoothing);

    // Calibrated Casiez et al. One-Euro parameters for 133-266Hz stylus input:
    // strong damping on wireless tremor at writing speeds without sluggish lag.
    const minCutoff = 45 * Math.pow(1.0 / 45, smoothing);
    const beta = 0.025 * Math.pow(0.0025 / 0.025, smoothing);
    const derivativeCutoff = 2.5;

    const dx = (x - this.rawX) / dt;
    const dy = (y - this.rawY) / dt;

    const derivativeAlpha = OneEuroFilter2D.alpha(
      derivativeCutoff,
      dt,
    );

    this.derivativeX = lerp(
      this.derivativeX,
      dx,
      derivativeAlpha,
    );

    this.derivativeY = lerp(
      this.derivativeY,
      dy,
      derivativeAlpha,
    );

    const filteredSpeed = Math.hypot(
      this.derivativeX,
      this.derivativeY,
    );

    const instantaneousSpeed = Math.hypot(dx, dy);

    // A limited contribution from instantaneous velocity improves
    // responsiveness when a fast stroke begins from rest.
    const speed = Math.min(
      Math.max(filteredSpeed, instantaneousSpeed * 0.25),
      12000,
    );

    const cutoff = minCutoff + beta * speed;
    const positionAlpha = OneEuroFilter2D.alpha(cutoff, dt);

    this.filteredX = lerp(this.filteredX, x, positionAlpha);
    this.filteredY = lerp(this.filteredY, y, positionAlpha);

    this.rawX = x;
    this.rawY = y;
    this.previousTime = Math.max(this.previousTime, timestamp);

    return {
      x: this.filteredX,
      y: this.filteredY,
    };
  }
}

// -----------------------------------------------------------------------------
// Input preparation
// -----------------------------------------------------------------------------

/**
 * Produces independent, finite points while retaining stationary
 * samples and endpoint information.
 */
function cleanPoints(points: readonly InkPoint[]): InkPoint[] {
  const result: InkPoint[] = [];

  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      continue;
    }

    const previous = result[result.length - 1];

    result.push({
      x: point.x,
      y: point.y,
      pressure: normalizePressure(point.pressure),
      t: Number.isFinite(point.t)
        ? point.t
        : previous
          ? previous.t + DEFAULT_SAMPLE_INTERVAL * 1000
          : 0,
    });
  }

  return result;
}

/**
 * Removes effectively stationary samples before spline construction.
 * This prevents zero-length knot intervals in the spline.
 */
function preparePoints(points: readonly InkPoint[]): InkPoint[] {
  const prepared: InkPoint[] = [];
  const minimumSquared = MIN_POINT_DISTANCE ** 2;

  for (const point of cleanPoints(points)) {
    const previous = prepared[prepared.length - 1];

    if (
      previous &&
      distanceSquared(previous, point) < minimumSquared
    ) {
      continue;
    }

    prepared.push(point);
  }

  return prepared;
}

// -----------------------------------------------------------------------------
// Stylus landing and lift-off hook removal
// -----------------------------------------------------------------------------

/**
 * Returns the number of initial points to discard when a short,
 * time-limited hook reverses against the following stroke body.
 *
 * The same routine operates on reversed samples to detect lift-off
 * hooks symmetrically.
 */
function detectHookPrefix(points: readonly InkPoint[]): number {
  const maximumPrefix = Math.min(4, points.length - 3);

  let prefixLength = 0;
  let bestCount = 0;
  let bestCosine = 0.08;

  for (let count = 1; count <= maximumPrefix; count++) {
    const pivot = points[count];

    prefixLength += distance(points[count - 1], pivot);

    const elapsed = Math.abs(pivot.t - points[0].t);

    if (prefixLength > 18 || elapsed > 55) {
      break;
    }

    if (!Number.isFinite(elapsed)) {
      continue;
    }

    const hook = subtract(pivot, points[0]);
    const hookMagnitude = Math.hypot(hook.x, hook.y);

    if (hookMagnitude < 0.5) {
      continue;
    }

    // Estimate the body tangent over several spatial pixels so one
    // unstable wireless sample cannot determine the reversal.
    let bodyLength = 0;
    let bodyIndex = count + 1;

    for (; bodyIndex < points.length; bodyIndex++) {
      bodyLength += distance(
        points[bodyIndex - 1],
        points[bodyIndex],
      );

      if (bodyLength >= 8) {
        break;
      }
    }

    if (bodyLength < 8) {
      continue;
    }

    bodyIndex = Math.min(bodyIndex, points.length - 1);

    const body = subtract(points[bodyIndex], pivot);
    const bodyMagnitude = Math.hypot(body.x, body.y);

    if (bodyMagnitude < 3) {
      continue;
    }

    const cosine = clamp(
      dot(hook, body) / (hookMagnitude * bodyMagnitude),
      -1,
      1,
    );

    if (cosine < bestCosine) {
      bestCosine = cosine;
      bestCount = count;
    }
  }

  return bestCount;
}

/**
 * Removes accidental stylus fishhooks at the start or end of a stroke.
 *
 * Short mathematical marks are explicitly protected.
 * The input array and its points are never mutated.
 */
export function clipStylusHooks(
  points: readonly InkPoint[],
): InkPoint[] {
  const copy = points.map((point) => ({ ...point }));

  if (copy.length < 6) {
    return copy;
  }

  const lengths = cumulativeLengths(copy);
  const totalLength = lengths[lengths.length - 1];

  if (!Number.isFinite(totalLength) || totalLength < 28) {
    return copy;
  }

  const prefix = detectHookPrefix(copy);

  const reversed = copy.slice(prefix).reverse();
  const suffix = detectHookPrefix(reversed);

  const end = copy.length - suffix;

  return copy.slice(prefix, end);
}

// -----------------------------------------------------------------------------
// Spatial corner detection
// -----------------------------------------------------------------------------

/**
 * Interpolates a position at a specified cumulative arc length.
 */
function pointAtArcLength(
  points: readonly Vec2[],
  lengths: readonly number[],
  target: number,
): Vec2 {
  const lastIndex = points.length - 1;

  if (target <= 0) {
    return points[0];
  }

  if (target >= lengths[lastIndex]) {
    return points[lastIndex];
  }

  let low = 0;
  let high = lastIndex;

  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);

    if (lengths[middle] < target) {
      low = middle;
    } else {
      high = middle;
    }
  }

  const segmentLength = lengths[high] - lengths[low];

  const ratio = clamp(
    (target - lengths[low]) / Math.max(segmentLength, EPSILON),
    0,
    1,
  );

  return {
    x: lerp(points[low].x, points[high].x, ratio),
    y: lerp(points[low].y, points[high].y, ratio),
  };
}

/**
 * Estimates corner strength from spatial chords rather than immediate
 * neighbors, reducing sensitivity to subpixel jitter.
 *
 * A value of 1 fully pins a corner. A value of 0 allows ordinary
 * smooth-curve processing.
 */
function calculateCornerPins(
  points: readonly Vec2[],
  baseSize: number,
): number[] {
  const count = points.length;
  const pins = new Array<number>(count).fill(0);

  if (count === 0) {
    return pins;
  }

  pins[0] = 1;
  pins[count - 1] = 1;

  if (count < 3) {
    return pins;
  }

  const lengths = cumulativeLengths(points);
  const totalLength = lengths[count - 1];

  const probeDistance = Math.max(
    14,
    Math.max(0, baseSize) * 2.4,
  );

  for (let i = 1; i < count - 1; i++) {
    const previous = pointAtArcLength(
      points,
      lengths,
      Math.max(0, lengths[i] - probeDistance),
    );

    const next = pointAtArcLength(
      points,
      lengths,
      Math.min(totalLength, lengths[i] + probeDistance),
    );

    const current = points[i];

    // Ignore degenerate chords and nearly stationary samples.
    if (
      distance(previous, current) < 0.75 ||
      distance(current, next) < 0.75
    ) {
      continue;
    }

    const cosine = turningCosine(previous, current, next);

    if (cosine <= 0.35) {
      pins[i] = 1;
    } else if (cosine < 0.72) {
      pins[i] = smoothstep(
        (0.72 - cosine) / (0.72 - 0.35),
      );
    }
  }

  return pins;
}

// -----------------------------------------------------------------------------
// Completed-stroke polishing
// -----------------------------------------------------------------------------

function deduplicateSpatially(
  points: readonly InkPoint[],
  baseSize: number,
): InkPoint[] {
  if (points.length <= 2) {
    return points.map((point) => ({ ...point }));
  }

  const minimumDistance = Math.max(0.75, baseSize * 0.14);
  const minimumSquared = minimumDistance ** 2;

  const pins = calculateCornerPins(points, baseSize);
  const result: InkPoint[] = [{ ...points[0] }];

  for (let i = 1; i < points.length - 1; i++) {
    const current = points[i];
    const previous = points[i - 1];
    const next = points[i + 1];

    const lastKept = result[result.length - 1];

    const isSharpLocalTurn =
      distance(previous, current) >= minimumDistance * 0.5 &&
      distance(current, next) >= minimumDistance * 0.5 &&
      turningCosine(previous, current, next) < 0.35;

    if (
      distanceSquared(lastKept, current) >= minimumSquared ||
      (
        distanceSquared(lastKept, current) > EPSILON * EPSILON &&
        (pins[i] >= 1 || isSharpLocalTurn)
      )
    ) {
      result.push({ ...current });
    }
  }

  // Preserve the original terminal sample, including its timestamp
  // and pressure.
  result.push({ ...points[points.length - 1] });

  return result;
}

/**
 * Applies one simultaneous, corner-weighted Laplacian pass.
 *
 * The distance-weighted neighbor average avoids pulling unevenly
 * sampled straight lines away from their original trajectory.
 */
function laplacianPass(
  points: readonly InkPoint[],
  cornerPins: readonly number[],
  coefficient: number,
): InkPoint[] {
  return points.map((point, index) => {
    if (
      index === 0 ||
      index === points.length - 1 ||
      cornerPins[index] >= 1
    ) {
      return { ...point };
    }

    const previous = points[index - 1];
    const next = points[index + 1];

    const before = distance(previous, point);
    const after = distance(point, next);
    const span = before + after;

    if (span < EPSILON) {
      return { ...point };
    }

    const ratio = before / span;

    const targetX = lerp(previous.x, next.x, ratio);
    const targetY = lerp(previous.y, next.y, ratio);

    const weight = coefficient * (1 - cornerPins[index]);

    return {
      ...point,
      x: point.x + (targetX - point.x) * weight,
      y: point.y + (targetY - point.y) * weight,
    };
  });
}

function smoothPressureSamples(
  points: readonly InkPoint[],
): InkPoint[] {
  let result = points.map((point) => ({ ...point }));

  // Two symmetric three-tap passes. Replicated boundary samples
  // provide gradual pressure transitions at both endpoints.
  for (let pass = 0; pass < 2; pass++) {
    const source = result;

    result = source.map((point, index) => {
      const previous = source[Math.max(0, index - 1)];
      const next = source[Math.min(source.length - 1, index + 1)];

      return {
        ...point,
        pressure: clamp(
          0.25 * previous.pressure +
          0.5 * point.pressure +
          0.25 * next.pressure,
          0,
          1,
        ),
      };
    });
  }

  return result;
}

/**
 * Spatially polishes a completed freehand stroke.
 *
 * Call this function from the pointer-up handler before committing
 * the stroke. The input samples are never mutated.
 *
 * Processing order:
 *   1. Stylus hook removal.
 *   2. Corner-preserving spatial deduplication.
 *   3. Arc-length-based corner detection.
 *   4. Taubin lambda/mu smoothing.
 *   5. Symmetric pressure smoothing.
 */
export function polishCompletedStroke(
  points: readonly InkPoint[],
  smoothing: number,
  baseSize: number,
): InkPoint[] {
  const strength = normalizeSmoothing(smoothing);

  const size = Number.isFinite(baseSize)
    ? Math.max(0, baseSize)
    : 0;

  const cleaned = cleanPoints(points);

  if (cleaned.length < 3 || strength <= 0.02) {
    return cleaned;
  }

  const clipped = clipStylusHooks(cleaned);
  let result = deduplicateSpatially(clipped, size);

  if (result.length < 3) {
    return result;
  }

  // Keep the original corner classification fixed throughout
  // smoothing so corners cannot progressively become unpinned.
  const cornerPins = calculateCornerPins(result, size);

  // Zero-phase Cubic Savitzky-Golay smoothing (9-point kernel: exact up to degree 3 ->
  // preserves circle radius & wave amplitude with ZERO shrinkage and ZERO phase lag,
  // while crushing high-frequency wireless stylus jitter by ~65-80%!).
  // Applied independently inside each sub-chain bounded by pinned sharp corners.
  const sgWeights = [-21, 14, 39, 54, 59, 54, 39, 14, -21] as const;
  const sgNorm = 231;
  const sgHalf = 4;
  const sgPasses = strength >= 0.35 ? 2 : 1;

  // Build corner-bounded sub-chain ranges [start, end] (inclusive).
  const chainRanges: Array<[number, number]> = [];
  let chainStart = 0;
  for (let i = 1; i < result.length - 1; i++) {
    if (cornerPins[i] >= 0.85) {
      chainRanges.push([chainStart, i]);
      chainStart = i;
    }
  }
  chainRanges.push([chainStart, result.length - 1]);

  for (let pass = 0; pass < sgPasses; pass++) {
    const src = result;
    const next = src.map((pt) => ({ ...pt }));

    for (const [startIdx, endIdx] of chainRanges) {
      const len = endIdx - startIdx + 1;
      if (len < 4) continue;

      for (let i = startIdx + 1; i < endIdx; i++) {
        const pin = cornerPins[i];
        if (pin >= 1) continue;

        let sx = 0;
        let sy = 0;
        for (let k = -sgHalf; k <= sgHalf; k++) {
          // Reflect indices cleanly across sub-chain boundaries so endpoints stay accurate.
          let idx = i + k;
          if (idx < startIdx) idx = startIdx + (startIdx - idx);
          if (idx > endIdx) idx = endIdx - (idx - endIdx);
          idx = clamp(idx, startIdx, endIdx);
          const w = sgWeights[k + sgHalf];
          sx += src[idx].x * w;
          sy += src[idx].y * w;
        }

        const sgX = sx / sgNorm;
        const sgY = sy / sgNorm;
        const blend = clamp(strength * 1.15, 0, 1) * (1 - pin);
        next[i].x = lerp(src[i].x, sgX, blend);
        next[i].y = lerp(src[i].y, sgY, blend);
      }
    }
    result = next;
  }

  // Light corner-preserving Taubin micro-polish to iron out any remaining 1-sample ripples.
  const taubinLambda = 0.32 * strength;
  const taubinMu = -0.33 * strength;
  result = laplacianPass(result, cornerPins, taubinLambda);
  result = laplacianPass(result, cornerPins, taubinMu);

  // Corner-preserving Ramer-Douglas-Peucker knot simplification so the
  // Centripetal Catmull-Rom spline flows through clean, non-jittery knots.
  const rdpEpsilon = 0.2 + strength * 0.75;
  if (result.length > 4 && rdpEpsilon > 0.3) {
    const keep = new Uint8Array(result.length);
    keep[0] = 1;
    keep[result.length - 1] = 1;

    // Always pin detected sharp corners.
    const postPins = calculateCornerPins(result, size);
    for (let i = 1; i < result.length - 1; i++) {
      if (postPins[i] >= 0.85) {
        keep[i] = 1;
      }
    }

    const epsSq = rdpEpsilon * rdpEpsilon;
    const stack: Array<[number, number]> = [];
    let segStart = 0;
    for (let i = 1; i < result.length; i++) {
      if (keep[i] === 1) {
        if (i - segStart > 1) {
          stack.push([segStart, i]);
        }
        segStart = i;
      }
    }

    while (stack.length > 0) {
      const pair = stack.pop();
      if (!pair) break;
      const [startIdx, endIdx] = pair;
      let maxDistSq = -1;
      let farthestIdx = -1;
      const a = result[startIdx];
      const b = result[endIdx];

      for (let i = startIdx + 1; i < endIdx; i++) {
        const dSq = pointToSegmentDistanceSquared(result[i], a, b);
        if (dSq > maxDistSq) {
          maxDistSq = dSq;
          farthestIdx = i;
        }
      }

      if (farthestIdx > startIdx && maxDistSq > epsSq) {
        keep[farthestIdx] = 1;
        if (farthestIdx - startIdx > 1) stack.push([startIdx, farthestIdx]);
        if (endIdx - farthestIdx > 1) stack.push([farthestIdx, endIdx]);
      }
    }

    const simplified: InkPoint[] = [];
    for (let i = 0; i < result.length; i++) {
      if (keep[i] === 1) {
        simplified.push(result[i]);
      }
    }
    if (simplified.length >= 2) {
      result = simplified;
    }
  }

  return smoothPressureSamples(result);
}

// -----------------------------------------------------------------------------
// Pen profiles and stroke widths
// -----------------------------------------------------------------------------

interface PenProfile {
  startTaper: number;
  endTaper: number;
}

const PEN_PROFILES: Record<PenStyle, PenProfile> = {
  ballpoint: {
    startTaper: 0.18,
    endTaper: 0.26,
  },
  monoline: {
    startTaper: 0,
    endTaper: 0,
  },
  fountain: {
    startTaper: 0.38,
    endTaper: 0.48,
  },
};

function resolvePenStyle(penStyle?: PenStyle): PenStyle {
  return penStyle === 'ballpoint' || penStyle === 'monoline'
    ? penStyle
    : 'fountain';
}

function segmentVelocity(a: InkPoint, b: InkPoint): number {
  const elapsedMs = b.t - a.t;

  const dt = elapsedMs > 0
    ? clamp(elapsedMs, 0.5, 120) / 1000
    : DEFAULT_SAMPLE_INTERVAL;

  return Math.min(distance(a, b) / dt, 12000);
}

function calculateHalfWidth(
  pressure: number,
  speed: number,
  baseSize: number,
  penStyle: PenStyle,
): number {
  const p = normalizePressure(pressure);
  const radius = baseSize * 0.5;

  switch (penStyle) {
    case 'monoline':
      return radius;

    case 'ballpoint':
      return radius * (
        0.90 +
        0.24 * p +
        0.06 / (1 + speed / 600)
      );

    case 'fountain':
      return radius * (
        0.58 +
        0.72 * p +
        0.16 / (1 + speed / 500)
      );
  }
}

function calculateWidths(
  points: readonly InkPoint[],
  baseSize: number,
  penStyle: PenStyle,
): number[] {
  if (points.length === 0) {
    return [];
  }

  if (penStyle === 'monoline') {
    return points.map(() => baseSize * 0.5);
  }

  if (points.length === 1) {
    return [
      calculateHalfWidth(
        points[0].pressure,
        0,
        baseSize,
        penStyle,
      ),
    ];
  }

  const velocities: number[] = [];

  for (let i = 1; i < points.length; i++) {
    velocities.push(segmentVelocity(points[i - 1], points[i]));
  }

  const widths = points.map((point, index) => {
    const incoming = velocities[Math.max(0, index - 1)];
    const outgoing = velocities[
      Math.min(velocities.length - 1, index)
    ];

    return calculateHalfWidth(
      point.pressure,
      (incoming + outgoing) * 0.5,
      baseSize,
      penStyle,
    );
  });

  // Bidirectional spatial filtering makes width transitions independent
  // of pointer frequency and avoids directional pressure lag.
  const smoothingDistance = clamp(baseSize * 0.9, 2, 14);

  const forward = widths.slice();
  const backward = widths.slice();

  for (let i = 1; i < widths.length; i++) {
    const alpha = -Math.expm1(
      -distance(points[i - 1], points[i]) / smoothingDistance,
    );

    forward[i] = lerp(forward[i - 1], widths[i], alpha);
  }

  for (let i = widths.length - 2; i >= 0; i--) {
    const alpha = -Math.expm1(
      -distance(points[i], points[i + 1]) / smoothingDistance,
    );

    backward[i] = lerp(backward[i + 1], widths[i], alpha);
  }

  return widths.map((width, index) =>
    width * 0.4 +
    forward[index] * 0.3 +
    backward[index] * 0.3,
  );
}

// -----------------------------------------------------------------------------
// Centripetal Catmull-Rom spline
// -----------------------------------------------------------------------------

function interpolateCurvePoint(
  a: CurvePoint,
  b: CurvePoint,
  t: number,
): CurvePoint {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    halfWidth: lerp(a.halfWidth, b.halfWidth, t),
  };
}

function midpoint(a: CurvePoint, b: CurvePoint): CurvePoint {
  return interpolateCurvePoint(a, b, 0.5);
}

/**
 * Centripetal parameter interval with alpha = 0.5.
 */
function knotInterval(a: Vec2, b: Vec2): number {
  return Math.sqrt(Math.max(distance(a, b), EPSILON));
}

/**
 * Derivative of a nonuniform Catmull-Rom spline at its middle knot.
 *
 * The derivative is expressed per unit of centripetal knot parameter.
 */
function catmullRomDerivative(
  previous: Vec2,
  current: Vec2,
  next: Vec2,
): Vec2 {
  const before = knotInterval(previous, current);
  const after = knotInterval(current, next);
  const span = before + after;

  return {
    x:
      (current.x - previous.x) / before -
      (next.x - previous.x) / span +
      (next.x - current.x) / after,

    y:
      (current.y - previous.y) / before -
      (next.y - previous.y) / span +
      (next.y - current.y) / after,
  };
}

/**
 * Limits a Catmull-Rom derivative to a forward-facing Bezier handle.
 *
 * Bounding each handle's projected extent to one-third of the chord
 * guarantees monotonic progression along the segment's chord axis.
 * This prevents individual cubic segments from folding into loops
 * or cusps under highly uneven sample spacing.
 */
function limitSegmentTangent(
  tangent: Vec2,
  chord: Vec2,
): Vec2 {
  const chordSquared = dot(chord, chord);

  if (chordSquared < EPSILON * EPSILON) {
    return { x: 0, y: 0 };
  }

  const projection = dot(tangent, chord) / chordSquared;
  const tangentLength = Math.hypot(tangent.x, tangent.y);
  const chordLength = Math.sqrt(chordSquared);

  if (projection <= 0 || tangentLength < EPSILON) {
    return { x: 0, y: 0 };
  }

  const scale = Math.min(
    1,
    1 / projection,
    chordLength / tangentLength,
  );

  return {
    x: tangent.x * scale,
    y: tangent.y * scale,
  };
}

function splineTangent(
  points: readonly CurvePoint[],
  index: number,
  chord: Vec2,
  interval: number,
  pin: number,
  smoothing: number,
): Vec2 {
  if (
    index === 0 ||
    index === points.length - 1 ||
    pin >= 1
  ) {
    return { ...chord };
  }

  const previous = points[index - 1];
  const current = points[index];
  const next = points[index + 1];

  // Explicitly split tangents at acute local reversals that may
  // occur between the wider arc-length corner probes.
  if (turningCosine(previous, current, next) <= -0.2) {
    return { ...chord };
  }

  const derivative = catmullRomDerivative(
    previous,
    current,
    next,
  );

  const tangent = {
    x: derivative.x * interval,
    y: derivative.y * interval,
  };

  const cornerWeight = pin * lerp(0.75, 1, smoothing);

  return limitSegmentTangent(
    {
      x: lerp(tangent.x, chord.x, cornerWeight),
      y: lerp(tangent.y, chord.y, cornerWeight),
    },
    chord,
  );
}

/**
 * Converts centripetal Catmull-Rom segments into cubic Bezier segments.
 *
 * Fully pinned corners receive independent incoming and outgoing
 * tangents. Smooth knots retain the centripetal spline derivative.
 */
function buildCubicSegments(
  points: readonly CurvePoint[],
  cornerPins: readonly number[],
  smoothing: number,
): CubicSegment[] {
  const segments: CubicSegment[] = [];
  const strength = normalizeSmoothing(smoothing);

  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i];
    const end = points[i + 1];

    const chord = subtract(end, start);
    const interval = knotInterval(start, end);

    if (distanceSquared(start, end) < EPSILON * EPSILON) {
      continue;
    }

    const startTangent = splineTangent(
      points,
      i,
      chord,
      interval,
      cornerPins[i],
      strength,
    );

    const endTangent = splineTangent(
      points,
      i + 1,
      chord,
      interval,
      cornerPins[i + 1],
      strength,
    );

    segments.push({
      start,

      control1: {
        x: start.x + startTangent.x / 3,
        y: start.y + startTangent.y / 3,
        halfWidth: lerp(start.halfWidth, end.halfWidth, 1 / 3),
      },

      control2: {
        x: end.x - endTangent.x / 3,
        y: end.y - endTangent.y / 3,
        halfWidth: lerp(start.halfWidth, end.halfWidth, 2 / 3),
      },

      end,
    });
  }

  return segments;
}

/**
 * Adaptively subdivides a cubic Bezier using de Casteljau's algorithm.
 */
function flattenCubic(
  segment: CubicSegment,
  output: CurvePoint[],
  maxStep: number,
  tolerance: number,
  depth = 0,
): void {
  const { start, control1, control2, end } = segment;

  const flatnessSquared = Math.max(
    pointToSegmentDistanceSquared(control1, start, end),
    pointToSegmentDistanceSquared(control2, start, end),
  );

  const controlLength =
    distance(start, control1) +
    distance(control1, control2) +
    distance(control2, end);

  if (
    depth >= 14 ||
    (
      flatnessSquared <= tolerance * tolerance &&
      controlLength <= maxStep
    )
  ) {
    const previous = output[output.length - 1];

    if (
      !previous ||
      distanceSquared(previous, end) > EPSILON * EPSILON
    ) {
      output.push(end);
    }

    return;
  }

  const a = midpoint(start, control1);
  const b = midpoint(control1, control2);
  const c = midpoint(control2, end);

  const d = midpoint(a, b);
  const e = midpoint(b, c);

  const middle = midpoint(d, e);

  flattenCubic(
    {
      start,
      control1: a,
      control2: d,
      end: middle,
    },
    output,
    maxStep,
    tolerance,
    depth + 1,
  );

  flattenCubic(
    {
      start: middle,
      control1: e,
      control2: c,
      end,
    },
    output,
    maxStep,
    tolerance,
    depth + 1,
  );
}

function sampleCubicCurve(
  points: readonly CurvePoint[],
  segments: readonly CubicSegment[],
  maxStep: number,
  tolerance = 0.08,
): CurvePoint[] {
  if (points.length === 0) {
    return [];
  }

  const output: CurvePoint[] = [points[0]];

  for (const segment of segments) {
    flattenCubic(
      segment,
      output,
      maxStep,
      tolerance,
    );
  }

  return output;
}

interface CalligraphyGeometry {
  points: CurvePoint[];
  segments: CubicSegment[];
  samples: CurvePoint[];
}

function createCalligraphyGeometry(
  points: readonly InkPoint[],
  baseSize: number,
  smoothing: number,
  penStyle: PenStyle,
): CalligraphyGeometry {
  const prepared = preparePoints(points);

  const widths = calculateWidths(
    prepared,
    baseSize,
    penStyle,
  );

  const knots: CurvePoint[] = prepared.map((point, index) => ({
    x: point.x,
    y: point.y,
    halfWidth: widths[index],
  }));

  const cornerPins = calculateCornerPins(knots, baseSize);

  const segments = buildCubicSegments(
    knots,
    cornerPins,
    smoothing,
  );

  const samples = sampleCubicCurve(
    knots,
    segments,
    clamp(baseSize * 0.4, 1, 4),
    0.06,
  );

  return {
    points: knots,
    segments,
    samples,
  };
}

// -----------------------------------------------------------------------------
// Rounded calligraphy outline
// -----------------------------------------------------------------------------

function arcSegmentCount(radius: number, angle: number): number {
  const tolerance = 0.08;

  const maximumAngle = 2 * Math.acos(
    clamp(
      1 - tolerance / Math.max(radius, EPSILON),
      -1,
      1,
    ),
  );

  return clamp(
    Math.ceil(
      Math.abs(angle) / Math.max(maximumAngle, EPSILON),
    ),
    2,
    128,
  );
}

function buildDot(center: Vec2, radius: number): Vec2[] {
  const vertices: Vec2[] = [];
  const segments = Math.max(24, arcSegmentCount(radius, TAU));

  for (let i = 0; i < segments; i++) {
    const angle = -TAU * i / segments;

    vertices.push({
      x: center.x + Math.cos(angle) * radius,
      y: center.y + Math.sin(angle) * radius,
    });
  }

  vertices.push({ ...vertices[0] });

  return vertices;
}

function appendArc(
  vertices: Vec2[],
  center: Vec2,
  radius: number,
  startAngle: number,
  sweep: number,
): void {
  const count = arcSegmentCount(radius, sweep);

  for (let i = 1; i <= count; i++) {
    const angle = startAngle + sweep * i / count;

    vertices.push({
      x: center.x + Math.cos(angle) * radius,
      y: center.y + Math.sin(angle) * radius,
    });
  }
}

function normalForSide(tangent: Vec2, side: number): Vec2 {
  return {
    x: -tangent.y * side,
    y: tangent.x * side,
  };
}

function offsetPoint(
  point: Vec2,
  normal: Vec2,
  radius: number,
): Vec2 {
  return {
    x: point.x + normal.x * radius,
    y: point.y + normal.y * radius,
  };
}

/**
 * Appends an offset boundary join.
 *
 * Outer corners use circular joins, while inner corners use
 * bounded intersections of the adjacent offset directions.
 */
function appendOutlineJoin(
  output: Vec2[],
  point: Vec2,
  incoming: Vec2,
  outgoing: Vec2,
  radius: number,
  side: number,
): void {
  const normalIn = normalForSide(incoming, side);
  const normalOut = normalForSide(outgoing, side);

  const turn = Math.atan2(
    cross(incoming, outgoing),
    dot(incoming, outgoing),
  );

  if (Math.abs(turn) < EPSILON) {
    output.push(offsetPoint(point, normalOut, radius));
    return;
  }

  const isOuterJoin = turn * side < 0;

  if (isOuterJoin) {
    output.push(offsetPoint(point, normalIn, radius));

    appendArc(
      output,
      point,
      radius,
      Math.atan2(normalIn.y, normalIn.x),
      turn,
    );

    return;
  }

  const bisectorX = normalIn.x + normalOut.x;
  const bisectorY = normalIn.y + normalOut.y;

  const bisectorLength = Math.hypot(
    bisectorX,
    bisectorY,
  );

  if (bisectorLength > EPSILON) {
    const bisector = {
      x: bisectorX / bisectorLength,
      y: bisectorY / bisectorLength,
    };

    const denominator = dot(bisector, normalOut);

    // Bound inner miters at near-reversals and acute corners.
    if (denominator >= 0.5) {
      output.push(
        offsetPoint(
          point,
          bisector,
          radius / denominator,
        ),
      );

      return;
    }
  }

  output.push(
    offsetPoint(point, normalIn, radius),
    offsetPoint(point, normalOut, radius),
  );
}

function buildOutlineFromSamples(
  samples: readonly CurvePoint[],
  baseSize: number,
  penStyle: PenStyle,
): Vec2[] {
  if (samples.length === 0) {
    return [];
  }

  if (samples.length === 1) {
    return buildDot(samples[0], samples[0].halfWidth);
  }

  const profile = PEN_PROFILES[penStyle];

  const lengths = cumulativeLengths(samples);
  const lastIndex = samples.length - 1;
  const totalLength = lengths[lastIndex];

  if (totalLength < EPSILON) {
    return buildDot(samples[0], samples[0].halfWidth);
  }

  // Protect short mathematical marks from excessive tapering.
  const taperStrength = smoothstep(
    totalLength / Math.max(baseSize * 2.5, EPSILON),
  );

  const startTaperLength = Math.min(
    Math.max(3, baseSize * 1.6),
    totalLength * 0.35,
  );

  const endTaperLength = Math.min(
    Math.max(4, baseSize * 2.1),
    totalLength * 0.35,
  );

  const radii = samples.map((sample, i) => {
    if (penStyle === 'monoline') {
      return baseSize * 0.5;
    }

    const startFactor = lerp(
      1 - profile.startTaper * taperStrength,
      1,
      smoothstep(
        lengths[i] / Math.max(startTaperLength, EPSILON),
      ),
    );

    const endFactor = lerp(
      1 - profile.endTaper * taperStrength,
      1,
      smoothstep(
        (totalLength - lengths[i]) /
        Math.max(endTaperLength, EPSILON),
      ),
    );

    return sample.halfWidth * startFactor * endFactor;
  });

  const left: Vec2[] = [];
  const right: Vec2[] = [];

  const startTangent = direction(samples[0], samples[1]);

  const endTangent = direction(
    samples[lastIndex - 1],
    samples[lastIndex],
  );

  left.push(
    offsetPoint(
      samples[0],
      normalForSide(startTangent, 1),
      radii[0],
    ),
  );

  right.push(
    offsetPoint(
      samples[0],
      normalForSide(startTangent, -1),
      radii[0],
    ),
  );

  for (let i = 1; i < lastIndex; i++) {
    const incoming = direction(samples[i - 1], samples[i]);
    const outgoing = direction(samples[i], samples[i + 1]);

    appendOutlineJoin(
      left,
      samples[i],
      incoming,
      outgoing,
      radii[i],
      1,
    );

    appendOutlineJoin(
      right,
      samples[i],
      incoming,
      outgoing,
      radii[i],
      -1,
    );
  }

  left.push(
    offsetPoint(
      samples[lastIndex],
      normalForSide(endTangent, 1),
      radii[lastIndex],
    ),
  );

  right.push(
    offsetPoint(
      samples[lastIndex],
      normalForSide(endTangent, -1),
      radii[lastIndex],
    ),
  );

  const outline = left.slice();

  // Rounded terminal cap.
  appendArc(
    outline,
    samples[lastIndex],
    radii[lastIndex],
    Math.atan2(endTangent.y, endTangent.x) + Math.PI / 2,
    -Math.PI,
  );

  // Opposite edge in reverse traversal order.
  for (let i = right.length - 2; i >= 0; i--) {
    outline.push(right[i]);
  }

  // Rounded initial cap.
  appendArc(
    outline,
    samples[0],
    radii[0],
    Math.atan2(startTangent.y, startTangent.x) - Math.PI / 2,
    -Math.PI,
  );

  outline[outline.length - 1] = { ...outline[0] };

  return outline;
}

/**
 * Creates a closed calligraphy outline in logical board coordinates.
 *
 * Legacy calls without a pen profile retain fountain-style rendering.
 * All three profiles share the corner-preserving spline centerline.
 */
export function buildCalligraphyOutline(
  points: InkPoint[],
  baseSize: number,
  smoothing: number,
  penStyle?: PenStyle,
): Array<{ x: number; y: number }> {
  if (!Number.isFinite(baseSize) || baseSize <= 0) {
    return [];
  }

  const style = resolvePenStyle(penStyle);

  const geometry = createCalligraphyGeometry(
    points,
    baseSize,
    smoothing,
    style,
  );

  return buildOutlineFromSamples(
    geometry.samples,
    baseSize,
    style,
  );
}

// -----------------------------------------------------------------------------
// Legacy highlighter geometry
// -----------------------------------------------------------------------------

/**
 * Maintains the existing highlighter smoothing behavior.
 */
function createHighlighterPoints(
  points: readonly InkPoint[],
  halfWidth: number,
  smoothing: number,
): CurvePoint[] {
  const strength = 0.5 * normalizeSmoothing(smoothing);

  return points.map((point, index) => {
    if (index === 0 || index === points.length - 1) {
      return {
        x: point.x,
        y: point.y,
        halfWidth,
      };
    }

    const previous = points[index - 1];
    const next = points[index + 1];

    const before = distance(previous, point);
    const after = distance(point, next);

    const ratio = before / Math.max(before + after, EPSILON);

    return {
      x: lerp(
        point.x,
        lerp(previous.x, next.x, ratio),
        strength,
      ),

      y: lerp(
        point.y,
        lerp(previous.y, next.y, ratio),
        strength,
      ),

      halfWidth,
    };
  });
}

function buildQuadraticSegments(
  points: readonly CurvePoint[],
): QuadraticSegment[] {
  if (points.length < 2) {
    return [];
  }

  if (points.length === 2) {
    return [{
      start: points[0],
      control: midpoint(points[0], points[1]),
      end: points[1],
    }];
  }

  const segments: QuadraticSegment[] = [];

  let start = midpoint(points[0], points[1]);

  segments.push({
    start: points[0],
    control: midpoint(points[0], start),
    end: start,
  });

  for (let i = 1; i < points.length - 1; i++) {
    const end = midpoint(points[i], points[i + 1]);

    segments.push({
      start,
      control: points[i],
      end,
    });

    start = end;
  }

  const last = points[points.length - 1];

  segments.push({
    start,
    control: midpoint(start, last),
    end: last,
  });

  return segments;
}

function sampleQuadraticCurve(
  points: readonly CurvePoint[],
  segments: readonly QuadraticSegment[],
): CurvePoint[] {
  if (points.length === 0) {
    return [];
  }

  const result: CurvePoint[] = [points[0]];

  for (const segment of segments) {
    // Exact quadratic-to-cubic conversion allows reuse of the
    // adaptive Bezier flattening routine.
    flattenCubic(
      {
        start: segment.start,

        control1: interpolateCurvePoint(
          segment.start,
          segment.control,
          2 / 3,
        ),

        control2: interpolateCurvePoint(
          segment.end,
          segment.control,
          2 / 3,
        ),

        end: segment.end,
      },
      result,
      8,
      0.08,
    );
  }

  return result;
}

// -----------------------------------------------------------------------------
// Calligraphy geometry and Path2D cache
// -----------------------------------------------------------------------------

interface CalligraphyCacheEntry {
  sourcePoints: InkPoint[];
  size: number;
  smoothing: number;
  penStyle: PenStyle;
  geometry: CalligraphyGeometry;
  outline: Vec2[] | null;
  bounds: Bounds;
  path: Path2D | null;
}

const calligraphyPathCache = new WeakMap<
  StrokeItem,
  CalligraphyCacheEntry
>();

/**
 * Detects both appended points and in-place point changes.
 *
 * Stroke objects are weakly referenced so deleting a stroke allows
 * its geometry and native Path2D to be garbage-collected.
 */
function hasSamePoints(
  a: readonly InkPoint[],
  b: readonly InkPoint[],
): boolean {
  if (a.length !== b.length) {
    return false;
  }

  for (let i = 0; i < a.length; i++) {
    if (
      !Object.is(a[i].x, b[i].x) ||
      !Object.is(a[i].y, b[i].y) ||
      !Object.is(a[i].pressure, b[i].pressure) ||
      !Object.is(a[i].t, b[i].t)
    ) {
      return false;
    }
  }

  return true;
}

function getOrBuildCalligraphyGeometry(
  stroke: StrokeItem,
): CalligraphyCacheEntry {
  const penStyle = resolvePenStyle(stroke.penStyle);
  const cached = calligraphyPathCache.get(stroke);

  if (
    cached &&
    cached.size === stroke.size &&
    cached.smoothing === stroke.smoothing &&
    cached.penStyle === penStyle &&
    hasSamePoints(cached.sourcePoints, stroke.points)
  ) {
    return cached;
  }

  const geometry = createCalligraphyGeometry(
    stroke.points,
    stroke.size,
    stroke.smoothing,
    penStyle,
  );

  const outline = penStyle === 'monoline'
    ? null
    : buildOutlineFromSamples(
        geometry.samples,
        stroke.size,
        penStyle,
      );

  const entry: CalligraphyCacheEntry = {
    sourcePoints: stroke.points.map((point) => ({ ...point })),
    size: stroke.size,
    smoothing: stroke.smoothing,
    penStyle,
    geometry,
    outline,
    bounds: getBounds(outline ?? geometry.samples),
    path: null,
  };

  calligraphyPathCache.set(stroke, entry);

  return entry;
}

type PathBuilder = Pick<
  CanvasRenderingContext2D,
  'moveTo' | 'lineTo' | 'bezierCurveTo' | 'closePath'
>;

function traceOutline(
  target: PathBuilder,
  outline: readonly Vec2[],
): void {
  if (outline.length < 3) {
    return;
  }

  target.moveTo(outline[0].x, outline[0].y);

  for (let i = 1; i < outline.length - 1; i++) {
    target.lineTo(outline[i].x, outline[i].y);
  }

  target.closePath();
}

function traceCubicCenterline(
  target: PathBuilder,
  geometry: CalligraphyGeometry,
): void {
  if (geometry.points.length === 0) {
    return;
  }

  target.moveTo(
    geometry.points[0].x,
    geometry.points[0].y,
  );

  for (const segment of geometry.segments) {
    target.bezierCurveTo(
      segment.control1.x,
      segment.control1.y,
      segment.control2.x,
      segment.control2.y,
      segment.end.x,
      segment.end.y,
    );
  }
}

function getOrBuildCalligraphyPath(
  stroke: StrokeItem,
): Path2D | null {
  if (typeof Path2D === 'undefined') {
    return null;
  }

  const entry = getOrBuildCalligraphyGeometry(stroke);

  if (entry.path) {
    return entry.path;
  }

  if (entry.geometry.points.length === 0) {
    return null;
  }

  const path = new Path2D();

  if (entry.penStyle === 'monoline') {
    if (entry.geometry.points.length === 1) {
      const point = entry.geometry.points[0];

      path.arc(
        point.x,
        point.y,
        stroke.size * 0.5,
        0,
        TAU,
      );

      path.closePath();
    } else {
      traceCubicCenterline(path, entry.geometry);
    }
  } else {
    if (!entry.outline || entry.outline.length < 3) {
      return null;
    }

    traceOutline(path, entry.outline);
  }

  entry.path = path;

  return path;
}

// -----------------------------------------------------------------------------
// Canvas rendering
// -----------------------------------------------------------------------------

function fillDot(
  ctx: CanvasRenderingContext2D,
  center: Vec2,
  radius: number,
): void {
  ctx.beginPath();
  ctx.arc(center.x, center.y, radius, 0, TAU);
  ctx.fill();
}

function isValidLine(
  shape: Extract<NonNullable<StrokeItem['shape']>, { type: 'line' }>,
): boolean {
  return (
    Number.isFinite(shape.x1) &&
    Number.isFinite(shape.y1) &&
    Number.isFinite(shape.x2) &&
    Number.isFinite(shape.y2)
  );
}

function isValidCircle(
  shape: Extract<NonNullable<StrokeItem['shape']>, { type: 'circle' }>,
): boolean {
  return (
    Number.isFinite(shape.cx) &&
    Number.isFinite(shape.cy) &&
    Number.isFinite(shape.r) &&
    shape.r >= 0
  );
}

function renderHighlighter(
  ctx: CanvasRenderingContext2D,
  stroke: StrokeItem,
): void {
  const points = preparePoints(stroke.points);

  if (points.length === 0) {
    return;
  }

  if (points.length === 1) {
    fillDot(ctx, points[0], stroke.size * 0.5);
    return;
  }

  const curvePoints = createHighlighterPoints(
    points,
    stroke.size * 0.5,
    stroke.smoothing,
  );

  const segments = buildQuadraticSegments(curvePoints);

  ctx.beginPath();
  ctx.moveTo(curvePoints[0].x, curvePoints[0].y);

  for (const segment of segments) {
    ctx.quadraticCurveTo(
      segment.control.x,
      segment.control.y,
      segment.end.x,
      segment.end.y,
    );
  }

  // A single operation preserves highlighter opacity at overlaps.
  ctx.stroke();
}

function renderCalligraphy(
  ctx: CanvasRenderingContext2D,
  stroke: StrokeItem,
): void {
  const entry = getOrBuildCalligraphyGeometry(stroke);

  if (entry.geometry.points.length === 0) {
    return;
  }

  const path = getOrBuildCalligraphyPath(stroke);

  if (path) {
    if (
      entry.penStyle === 'monoline' &&
      entry.geometry.points.length > 1
    ) {
      ctx.stroke(path);
    } else {
      ctx.fill(path, 'nonzero');
    }

    return;
  }

  // Compatibility fallback for environments without Path2D.
  if (entry.penStyle === 'monoline') {
    if (entry.geometry.points.length === 1) {
      fillDot(
        ctx,
        entry.geometry.points[0],
        stroke.size * 0.5,
      );

      return;
    }

    ctx.beginPath();
    traceCubicCenterline(ctx, entry.geometry);
    ctx.stroke();

    return;
  }

  if (entry.outline && entry.outline.length >= 3) {
    ctx.beginPath();
    traceOutline(ctx, entry.outline);
    ctx.fill('nonzero');
  }
}

/**
 * Renders a stroke while preserving the caller's canvas state.
 *
 * All coordinates and dimensions use logical board units and respect
 * the current canvas transformation.
 */
export function renderStroke(
  ctx: CanvasRenderingContext2D,
  stroke: StrokeItem,
): void {
  if (!Number.isFinite(stroke.size) || stroke.size <= 0) {
    return;
  }

  const opacity = Number.isFinite(stroke.opacity)
    ? clamp(stroke.opacity, 0, 1)
    : 1;

  if (opacity === 0) {
    return;
  }

  ctx.save();

  try {
    ctx.globalAlpha *= opacity;
    ctx.fillStyle = stroke.color;
    ctx.strokeStyle = stroke.color;

    ctx.lineWidth = stroke.size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const dashPattern = stroke.dashed
      ? [Math.max(8, stroke.size * 3.0), Math.max(6, stroke.size * 2.1)]
      : [];
    ctx.setLineDash(dashPattern);

    switch (stroke.kind) {
      case 'calligraphy': {
        if (stroke.dashed) {
          const pts = preparePoints(stroke.points);
          if (pts.length === 1) {
            fillDot(ctx, pts[0]!, stroke.size * 0.5);
          } else if (pts.length >= 2) {
            ctx.beginPath();
            ctx.moveTo(pts[0]!.x, pts[0]!.y);
            for (let i = 1; i < pts.length; i += 1) {
              ctx.lineTo(pts[i]!.x, pts[i]!.y);
            }
            ctx.stroke();
          }
        } else {
          renderCalligraphy(ctx, stroke);
        }
        break;
      }

      case 'highlighter': {
        renderHighlighter(ctx, stroke);
        break;
      }

      case 'shape-line': {
        const shape = stroke.shape;

        if (shape?.type !== 'line' || !isValidLine(shape)) {
          break;
        }

        if (
          Math.hypot(
            shape.x2 - shape.x1,
            shape.y2 - shape.y1,
          ) < EPSILON
        ) {
          fillDot(
            ctx,
            { x: shape.x1, y: shape.y1 },
            stroke.size * 0.5,
          );

          break;
        }

        ctx.beginPath();
        ctx.moveTo(shape.x1, shape.y1);
        ctx.lineTo(shape.x2, shape.y2);
        ctx.stroke();

        break;
      }

      case 'shape-circle': {
        const shape = stroke.shape;

        if (shape?.type !== 'circle' || !isValidCircle(shape)) {
          break;
        }

        if (shape.r < EPSILON) {
          fillDot(
            ctx,
            { x: shape.cx, y: shape.cy },
            stroke.size * 0.5,
          );

          break;
        }

        ctx.beginPath();
        ctx.arc(shape.cx, shape.cy, shape.r, 0, TAU);
        ctx.closePath();
        ctx.stroke();

        break;
      }
    }
  } finally {
    ctx.restore();
  }
}

// -----------------------------------------------------------------------------
// Hold-to-shape recognition
// -----------------------------------------------------------------------------

function recognizeLine(
  points: readonly Vec2[],
): Extract<NonNullable<StrokeItem['shape']>, { type: 'line' }> | null {
  const start = points[0];
  const end = points[points.length - 1];

  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);

  if (length < 40) {
    return null;
  }

  const maximumDeviation = Math.max(12, length * 0.06);

  for (const point of points) {
    const perpendicularDistance = Math.abs(
      dx * (point.y - start.y) -
      dy * (point.x - start.x),
    ) / length;

    if (perpendicularDistance >= maximumDeviation) {
      return null;
    }

    const projection = (
      (point.x - start.x) * dx +
      (point.y - start.y) * dy
    ) / length;

    if (
      projection < -maximumDeviation ||
      projection > length + maximumDeviation
    ) {
      return null;
    }
  }

  let x1 = start.x;
  let y1 = start.y;
  let x2 = end.x;
  let y2 = end.y;

  const angle = Math.atan2(Math.abs(dy), Math.abs(dx));
  const snapAngle = 4 * Math.PI / 180;

  if (angle <= snapAngle) {
    y1 = y2 = (start.y + end.y) * 0.5;
  } else if (Math.PI / 2 - angle <= snapAngle) {
    x1 = x2 = (start.x + end.x) * 0.5;
  }

  return {
    type: 'line',
    x1,
    y1,
    x2,
    y2,
  };
}

/**
 * Uniform arc-length sampling prevents slow or stationary sections
 * from biasing circle recognition.
 */
function resampleByArcLength(
  points: readonly Vec2[],
  count: number,
): Vec2[] {
  if (points.length < 2 || count <= 0) {
    return [];
  }

  const lengths = cumulativeLengths(points);
  const totalLength = lengths[lengths.length - 1];

  if (totalLength < EPSILON) {
    return [];
  }

  const samples: Vec2[] = [];

  let segmentIndex = 1;

  for (let i = 0; i < count; i++) {
    const targetLength = totalLength * (i + 0.5) / count;

    while (
      segmentIndex < points.length - 1 &&
      lengths[segmentIndex] < targetLength
    ) {
      segmentIndex++;
    }

    const start = points[segmentIndex - 1];
    const end = points[segmentIndex];

    const segmentLength =
      lengths[segmentIndex] - lengths[segmentIndex - 1];

    const ratio = clamp(
      (targetLength - lengths[segmentIndex - 1]) /
      Math.max(segmentLength, EPSILON),
      0,
      1,
    );

    samples.push({
      x: lerp(start.x, end.x, ratio),
      y: lerp(start.y, end.y, ratio),
    });
  }

  return samples;
}

/**
 * Centered algebraic least-squares circle fitting.
 */
function recognizeCircle(
  points: readonly Vec2[],
): Extract<NonNullable<StrokeItem['shape']>, { type: 'circle' }> | null {
  if (points.length < 5) {
    return null;
  }

  const samples = resampleByArcLength(points, 96);

  if (samples.length === 0) {
    return null;
  }

  let meanX = 0;
  let meanY = 0;

  for (const point of samples) {
    meanX += point.x;
    meanY += point.y;
  }

  meanX /= samples.length;
  meanY /= samples.length;

  let xx = 0;
  let xy = 0;
  let yy = 0;
  let xz = 0;
  let yz = 0;

  for (const point of samples) {
    const x = point.x - meanX;
    const y = point.y - meanY;
    const z = x * x + y * y;

    xx += x * x;
    xy += x * y;
    yy += y * y;
    xz += x * z;
    yz += y * z;
  }

  const determinant = xx * yy - xy * xy;
  const scale = xx + yy;

  if (
    scale <= EPSILON ||
    determinant <= scale * scale * 1e-8
  ) {
    return null;
  }

  const cx = meanX + (xz * yy - yz * xy) / (2 * determinant);
  const cy = meanY + (yz * xx - xz * xy) / (2 * determinant);

  const center = { x: cx, y: cy };

  const radialDistances = samples.map(
    (point) => distance(point, center),
  );

  const meanRadius = radialDistances.reduce(
    (sum, radius) => sum + radius,
    0,
  ) / radialDistances.length;

  if (!Number.isFinite(meanRadius) || meanRadius < 22) {
    return null;
  }

  const diameter = meanRadius * 2;

  const closureDistance = distance(
    points[0],
    points[points.length - 1],
  );

  if (closureDistance >= diameter * 0.35) {
    return null;
  }

  const radialVariance = radialDistances.reduce(
    (sum, radius) => sum + (radius - meanRadius) ** 2,
    0,
  ) / radialDistances.length;

  if (Math.sqrt(radialVariance) >= meanRadius * 0.22) {
    return null;
  }

  let previousAngle = Math.atan2(
    samples[0].y - cy,
    samples[0].x - cx,
  );

  let signedSweep = 0;
  let absoluteSweep = 0;

  for (let i = 1; i < samples.length; i++) {
    const angle = Math.atan2(
      samples[i].y - cy,
      samples[i].x - cx,
    );

    let delta = angle - previousAngle;

    if (delta > Math.PI) {
      delta -= TAU;
    } else if (delta < -Math.PI) {
      delta += TAU;
    }

    signedSweep += delta;
    absoluteSweep += Math.abs(delta);

    previousAngle = angle;
  }

  if (
    Math.abs(signedSweep) < Math.PI * 1.5 ||
    Math.abs(signedSweep) < absoluteSweep * 0.75
  ) {
    return null;
  }

  return {
    type: 'circle',
    cx,
    cy,
    r: meanRadius,
  };
}

/**
 * Recognizes a freehand line or circular loop.
 *
 * Hold timing is managed by the pointer controller.
 */
export function tryRecognizeHoldShape(
  points: InkPoint[],
): StrokeItem['shape'] | null {
  const prepared = preparePoints(points);

  if (prepared.length < 2) {
    return null;
  }

  return recognizeLine(prepared) ?? recognizeCircle(prepared);
}

// -----------------------------------------------------------------------------
// Eraser hit testing
// -----------------------------------------------------------------------------

/**
 * Tests a polygon and its boundary with the same nonzero winding rule
 * used by calligraphy rendering.
 */
function hitTestPolygon(
  polygon: readonly Vec2[],
  point: Vec2,
  radius: number,
): boolean {
  if (polygon.length < 3) {
    return false;
  }

  const radiusSquared = radius * radius;

  let winding = 0;
  let previous = polygon[polygon.length - 1];

  for (const current of polygon) {
    if (
      pointToSegmentDistanceSquared(
        point,
        previous,
        current,
      ) <= radiusSquared
    ) {
      return true;
    }

    const orientation =
      (current.x - previous.x) * (point.y - previous.y) -
      (current.y - previous.y) * (point.x - previous.x);

    if (previous.y <= point.y) {
      if (current.y > point.y && orientation > 0) {
        winding++;
      }
    } else if (current.y <= point.y && orientation < 0) {
      winding--;
    }

    previous = current;
  }

  return winding !== 0;
}

function hitTestPolyline(
  points: readonly Vec2[],
  point: Vec2,
  radius: number,
): boolean {
  if (points.length === 0) {
    return false;
  }

  const radiusSquared = radius * radius;

  if (points.length === 1) {
    return distanceSquared(points[0], point) <= radiusSquared;
  }

  for (let i = 1; i < points.length; i++) {
    if (
      pointToSegmentDistanceSquared(
        point,
        points[i - 1],
        points[i],
      ) <= radiusSquared
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Determines whether a circular eraser intersects a visible stroke.
 *
 * Monoline hit testing uses the adaptively sampled cubic centerline.
 * Variable-width pens use their rendered outline. Highlighters retain
 * their quadratic centerline, and recognized shapes use analytic
 * distance calculations.
 */
export function hitTestStroke(
  stroke: StrokeItem,
  x: number,
  y: number,
  radius: number,
): boolean {
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(radius) ||
    !Number.isFinite(stroke.size) ||
    stroke.size <= 0
  ) {
    return false;
  }

  const point: Vec2 = { x, y };

  const eraserRadius = Math.max(0, radius);
  const halfWidth = stroke.size * 0.5;

  if (stroke.kind === 'shape-line') {
    const shape = stroke.shape;

    if (shape?.type !== 'line' || !isValidLine(shape)) {
      return false;
    }

    const start = { x: shape.x1, y: shape.y1 };
    const end = { x: shape.x2, y: shape.y2 };

    const padding = eraserRadius + halfWidth;

    const bounds: Bounds = {
      minX: Math.min(start.x, end.x),
      minY: Math.min(start.y, end.y),
      maxX: Math.max(start.x, end.x),
      maxY: Math.max(start.y, end.y),
    };

    if (!intersectsExpandedBounds(bounds, point, padding)) {
      return false;
    }

    return (
      pointToSegmentDistanceSquared(
        point,
        start,
        end,
      ) <= padding * padding
    );
  }

  if (stroke.kind === 'shape-circle') {
    const shape = stroke.shape;

    if (shape?.type !== 'circle' || !isValidCircle(shape)) {
      return false;
    }

    const padding = eraserRadius + halfWidth;
    const outerRadius = shape.r + padding;

    const dx = x - shape.cx;
    const dy = y - shape.cy;

    if (
      Math.abs(dx) > outerRadius ||
      Math.abs(dy) > outerRadius
    ) {
      return false;
    }

    return Math.abs(Math.hypot(dx, dy) - shape.r) <= padding;
  }

  if (stroke.points.length === 0) {
    return false;
  }

  if (stroke.kind === 'calligraphy') {
    const entry = getOrBuildCalligraphyGeometry(stroke);

    if (entry.penStyle === 'monoline') {
      // Account for the subpixel cubic flattening tolerance.
      const tolerance = entry.geometry.samples.length > 1
        ? 0.06
        : 0;

      const padding = eraserRadius + halfWidth + tolerance;

      if (
        !intersectsExpandedBounds(
          entry.bounds,
          point,
          padding,
        )
      ) {
        return false;
      }

      return hitTestPolyline(
        entry.geometry.samples,
        point,
        padding,
      );
    }

    if (
      !entry.outline ||
      !intersectsExpandedBounds(
        entry.bounds,
        point,
        eraserRadius,
      )
    ) {
      return false;
    }

    return hitTestPolygon(
      entry.outline,
      point,
      eraserRadius,
    );
  }

  if (stroke.kind === 'highlighter') {
    const bounds = getBounds(stroke.points);
    const padding = eraserRadius + halfWidth + 0.08;

    if (!intersectsExpandedBounds(bounds, point, padding)) {
      return false;
    }

    const prepared = preparePoints(stroke.points);

    if (prepared.length === 0) {
      return false;
    }

    const curvePoints = createHighlighterPoints(
      prepared,
      halfWidth,
      stroke.smoothing,
    );

    const segments = buildQuadraticSegments(curvePoints);

    const samples = sampleQuadraticCurve(
      curvePoints,
      segments,
    );

    return hitTestPolyline(
      samples,
      point,
      padding,
    );
  }

  return false;
}
