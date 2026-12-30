import Decimal from 'decimal.js';
import type {
  CalculatorMemory,
  MathContext,
  Scalar,
  Slot,
  SolveNumericalResult,
  TableRow,
  VariableName,
} from '../types';
import {
  CalcError,
  decToScalar,
  decimalStringToRational,
  makeRational,
  rAdd,
  rCmp,
  rMul,
  requireScalar,
  scalarOne,
  scalarToDec,
  scalarZero,
  valAdd,
  valMul,
} from '../mathKernel';
import {
  compileSlot,
  type CalculusHooks,
} from '../expressionCompiler';

const Dec = Decimal.clone({
  precision: 48,
  rounding: Decimal.ROUND_HALF_UP,
});

type ScalarFunction = (x: Scalar) => Scalar;
type DecimalFunction = (x: Decimal) => Decimal;

interface QuadratureInterval {
  lower: Decimal;
  upper: Decimal;
  value: Decimal;
  error: Decimal;
}

const KRONROD_NODES = [
  '0.991455371120812639206854697526329',
  '0.949107912342758524526189684047851',
  '0.864864423359769072789712788640926',
  '0.741531185599394439863864773280788',
  '0.586087235467691130294144838258730',
  '0.405845151377397166906606412076961',
  '0.207784955007898467600689403773245',
  '0',
].map(value => new Dec(value));

const KRONROD_WEIGHTS = [
  '0.022935322010529224963732008058970',
  '0.063092092629978553290700663189204',
  '0.104790010322250183839876322541518',
  '0.140653259715525918745189590510238',
  '0.169004726639267902826583426598550',
  '0.190350578064785409913256402421014',
  '0.204432940075298892414161999234649',
  '0.209482141084727828012999174891714',
].map(value => new Dec(value));

const GAUSS_WEIGHTS = [
  '0.129484966168869693270611432679082',
  '0.279705391489276667901467771423780',
  '0.381830050505118944950369775488975',
  '0.417959183673469387755102040816327',
].map(value => new Dec(value));

function checkedDecimal(value: Scalar): Decimal {
  const result = new Dec(scalarToDec(value));

  if (!result.isFinite()) {
    throw new CalcError('Math ERROR');
  }

  return result;
}

function evaluationScalar(value: Decimal): Scalar {
  if (!value.isFinite()) {
    throw new CalcError('Math ERROR');
  }

  if (value.isZero()) {
    return scalarZero;
  }

  return {
    kind: 'decimal',
    value: value.toString(),
  };
}

function decimalFunction(fn: ScalarFunction): DecimalFunction {
  return x => checkedDecimal(fn(evaluationScalar(x)));
}

function gaussKronrod15(
  fn: DecimalFunction,
  lower: Decimal,
  upper: Decimal,
): QuadratureInterval {
  const midpoint = lower.plus(upper).div(2);
  const halfWidth = upper.minus(lower).div(2);
  const center = fn(midpoint);

  let kronrod = center.mul(KRONROD_WEIGHTS[7]);
  let gauss = center.mul(GAUSS_WEIGHTS[3]);
  let absoluteIntegral = center.abs().mul(KRONROD_WEIGHTS[7]);

  const samples: Array<[Decimal, Decimal]> = [];

  for (let i = 0; i < 7; i++) {
    const offset = halfWidth.mul(KRONROD_NODES[i]);
    const left = fn(midpoint.minus(offset));
    const right = fn(midpoint.plus(offset));
    const pair = left.plus(right);

    samples.push([left, right]);

    kronrod = kronrod.plus(pair.mul(KRONROD_WEIGHTS[i]));

    absoluteIntegral = absoluteIntegral.plus(
      left.abs().plus(right.abs()).mul(KRONROD_WEIGHTS[i]),
    );

    if (i % 2 === 1) {
      gauss = gauss.plus(
        pair.mul(GAUSS_WEIGHTS[(i - 1) / 2]),
      );
    }
  }

  const mean = kronrod.div(2);
  let variation = center.minus(mean).abs().mul(KRONROD_WEIGHTS[7]);

  for (let i = 0; i < samples.length; i++) {
    const [left, right] = samples[i];

    variation = variation.plus(
      left.minus(mean).abs()
        .plus(right.minus(mean).abs())
        .mul(KRONROD_WEIGHTS[i]),
    );
  }

  const value = kronrod.mul(halfWidth);

  let error = kronrod.minus(gauss).abs().mul(halfWidth);

  variation = variation.mul(halfWidth);
  absoluteIntegral = absoluteIntegral.mul(halfWidth);

  // Rescale the embedded-rule error using the sampled variation.
  if (!variation.isZero() && !error.isZero()) {
    error = variation.mul(
      Dec.min(
        1,
        error.mul(200).div(variation).pow('1.5'),
      ),
    );
  }

  error = Dec.max(error, absoluteIntegral.mul('1e-31'));

  return { lower, upper, value, error };
}

function integrate(
  fn: ScalarFunction,
  lower: Scalar,
  upper: Scalar,
  ctx: MathContext,
): Scalar {
  let a = checkedDecimal(lower);
  let b = checkedDecimal(upper);

  if (a.eq(b)) {
    return scalarZero;
  }

  let sign = 1;

  if (a.gt(b)) {
    [a, b] = [b, a];
    sign = -1;
  }

  const tolerance = new Dec(
    ctx.model === 'fx880btg' ? '1e-10' : '1e-6',
  );

  const evaluate = decimalFunction(fn);
  const intervals = [gaussKronrod15(evaluate, a, b)];

  let total = intervals[0].value;
  let error = intervals[0].error;

  while (
    error.gt(tolerance.mul(Dec.max(1, total.abs()))) &&
    intervals.length < 128
  ) {
    let worstIndex = 0;

    for (let i = 1; i < intervals.length; i++) {
      if (intervals[i].error.gt(intervals[worstIndex].error)) {
        worstIndex = i;
      }
    }

    const current = intervals[worstIndex];
    const midpoint = current.lower.plus(current.upper).div(2);

    if (midpoint.eq(current.lower) || midpoint.eq(current.upper)) {
      break;
    }

    const left = gaussKronrod15(evaluate, current.lower, midpoint);
    const right = gaussKronrod15(evaluate, midpoint, current.upper);

    total = total
      .minus(current.value)
      .plus(left.value)
      .plus(right.value);

    error = Dec.max(
      0,
      error.minus(current.error).plus(left.error).plus(right.error),
    );

    intervals[worstIndex] = left;
    intervals.push(right);
  }

  if (error.gt(tolerance.mul(Dec.max(1, total.abs())))) {
    throw new CalcError('Math ERROR', 'Integral did not converge');
  }

  return decToScalar(total.mul(sign), ctx);
}

function centralDifference(
  fn: DecimalFunction,
  point: Decimal,
  h: Decimal,
): Decimal {
  const left = point.minus(h);
  const right = point.plus(h);

  if (left.eq(point) || right.eq(point)) {
    throw new CalcError('Math ERROR');
  }

  return fn(right).minus(fn(left)).div(right.minus(left));
}

function differentiate(
  fn: ScalarFunction,
  point: Scalar,
  ctx: MathContext,
): Scalar {
  const x = checkedDecimal(point);
  const evaluate = decimalFunction(fn);

  const tolerance = new Dec(
    ctx.model === 'fx880btg' ? '1e-13' : '1e-8',
  );

  let h = Dec.max(1, x.abs()).mul('0.01');

  let previousDifference: Decimal | null = null;
  let previousRichardson: Decimal | null = null;
  let bestEstimate: Decimal | null = null;
  let bestError: Decimal | null = null;
  let worsening = 0;

  for (let i = 0; i < 36; i++) {
    let difference: Decimal;

    try {
      difference = centralDifference(evaluate, x, h);
    } catch {
      previousDifference = null;
      previousRichardson = null;
      h = h.div(2);
      continue;
    }

    if (previousDifference !== null) {
      const richardson = difference
        .mul(4)
        .minus(previousDifference)
        .div(3);

      if (previousRichardson !== null) {
        const error = richardson
          .minus(previousRichardson)
          .abs()
          .div(15);

        if (bestError === null || error.lt(bestError)) {
          bestEstimate = richardson;
          bestError = error;
          worsening = 0;
        } else {
          worsening++;
        }

        if (error.lte(tolerance.mul(Dec.max(1, richardson.abs())))) {
          return decToScalar(richardson, ctx);
        }

        if (worsening >= 4 && bestEstimate !== null) {
          break;
        }
      } else {
        bestEstimate = richardson;
      }

      previousRichardson = richardson;
    }

    previousDifference = difference;
    h = h.div(2);
  }

  if (
    bestEstimate === null ||
    bestError === null ||
    bestError.gt(
      tolerance.mul(Dec.max(1, bestEstimate.abs())).mul(100),
    )
  ) {
    throw new CalcError('Math ERROR', 'Derivative did not converge');
  }

  return decToScalar(bestEstimate, ctx);
}

function integerBound(value: Scalar): bigint {
  if (value.kind === 'rational') {
    if (value.value.q !== 1n) {
      throw new CalcError('Math ERROR');
    }

    return value.value.p;
  }

  const decimal = checkedDecimal(value);

  if (!decimal.isInteger()) {
    throw new CalcError('Math ERROR');
  }

  return BigInt(decimal.toFixed(0));
}

function accumulate(
  fn: ScalarFunction,
  lower: Scalar,
  upper: Scalar,
  ctx: MathContext,
  product: boolean,
): Scalar {
  const first = integerBound(lower);
  const last = integerBound(upper);

  if (last < first) {
    throw new CalcError('Math ERROR');
  }

  if (last - first + 1n > 10_000n) {
    throw new CalcError('Range ERROR');
  }

  let result = product ? scalarOne : scalarZero;

  for (let i = first; i <= last; i++) {
    const value = fn({
      kind: 'rational',
      value: makeRational(i),
    });

    result = requireScalar(
      product
        ? valMul(result, value, ctx)
        : valAdd(result, value, ctx),
    );
  }

  return result;
}

export const casioCalculusHooks: CalculusHooks = {
  integral: integrate,
  derivative: differentiate,

  sum: (fn, lower, upper, ctx) =>
    accumulate(fn, lower, upper, ctx, false),

  product: (fn, lower, upper, ctx) =>
    accumulate(fn, lower, upper, ctx, true),
};

interface Sample {
  x: Decimal;
  f: Decimal;
}

function oppositeSigns(a: Decimal, b: Decimal): boolean {
  return (
    !a.isZero() &&
    !b.isZero() &&
    a.isNegative() !== b.isNegative()
  );
}

function trySample(
  evaluate: DecimalFunction,
  x: Decimal,
): Sample | null {
  try {
    const f = evaluate(x);

    return f.isFinite() ? { x, f } : null;
  } catch {
    return null;
  }
}

function newtonDerivative(
  evaluate: DecimalFunction,
  x: Decimal,
): Decimal {
  const h = Dec.max(1, x.abs()).mul('1e-5');

  const coarse = centralDifference(evaluate, x, h);
  const fine = centralDifference(evaluate, x, h.div(2));

  return fine.mul(4).minus(coarse).div(3);
}

function brentDekker(
  evaluate: DecimalFunction,
  first: Sample,
  second: Sample,
  tolerance: Decimal,
): Sample | null {
  if (first.f.isZero()) {
    return first;
  }

  if (second.f.isZero()) {
    return second;
  }

  if (!oppositeSigns(first.f, second.f)) {
    return null;
  }

  let a = first;
  let b = second;

  if (a.f.abs().lt(b.f.abs())) {
    [a, b] = [b, a];
  }

  let c = a;
  let d = c;
  let bisected = true;

  const initialResidual = Dec.max(a.f.abs(), b.f.abs());

  for (let iteration = 0; iteration < 160; iteration++) {
    const xTolerance = tolerance.mul(Dec.max(1, b.x.abs()));

    if (b.f.isZero()) {
      return b;
    }

    if (b.x.minus(a.x).abs().lte(xTolerance)) {
      const residualTolerance = initialResidual.mul(tolerance.sqrt());

      return b.f.abs().lte(residualTolerance) ? b : null;
    }

    let candidate: Decimal;

    if (!a.f.eq(c.f) && !b.f.eq(c.f)) {
      // Inverse quadratic interpolation.
      candidate = a.x.mul(b.f).mul(c.f)
        .div(a.f.minus(b.f).mul(a.f.minus(c.f)))
        .plus(
          b.x.mul(a.f).mul(c.f)
            .div(b.f.minus(a.f).mul(b.f.minus(c.f))),
        )
        .plus(
          c.x.mul(a.f).mul(b.f)
            .div(c.f.minus(a.f).mul(c.f.minus(b.f))),
        );
    } else {
      // Secant interpolation.
      candidate = b.x.minus(
        b.f.mul(b.x.minus(a.x)).div(b.f.minus(a.f)),
      );
    }

    const boundary = a.x.mul(3).plus(b.x).div(4);
    const lower = Dec.min(boundary, b.x);
    const upper = Dec.max(boundary, b.x);

    const outside = candidate.lte(lower) || candidate.gte(upper);

    const insufficientProgress = bisected
      ? candidate.minus(b.x).abs().gte(b.x.minus(c.x).abs().div(2))
      : candidate.minus(b.x).abs().gte(c.x.minus(d.x).abs().div(2));

    const previousStepSmall = bisected
      ? b.x.minus(c.x).abs().lt(xTolerance)
      : c.x.minus(d.x).abs().lt(xTolerance);

    if (
      !candidate.isFinite() ||
      outside ||
      insufficientProgress ||
      previousStepSmall
    ) {
      candidate = a.x.plus(b.x).div(2);
      bisected = true;
    } else {
      bisected = false;
    }

    let sample = trySample(evaluate, candidate);

    if (!sample) {
      candidate = a.x.plus(b.x).div(2);
      sample = trySample(evaluate, candidate);
      bisected = true;
    }

    if (!sample) {
      return null;
    }

    if (sample.f.isZero()) {
      return sample;
    }

    d = c;
    c = b;

    if (oppositeSigns(a.f, sample.f)) {
      b = sample;
    } else {
      a = sample;
    }

    if (a.f.abs().lt(b.f.abs())) {
      [a, b] = [b, a];
    }
  }

  return null;
}

function findLocalBracket(
  evaluate: DecimalFunction,
  origin: Decimal,
): [Sample, Sample] | Sample | null {
  const center = trySample(evaluate, origin);

  if (center?.f.isZero()) {
    return center;
  }

  let previousLeft = center;
  let previousRight = center;
  let radius = Dec.max(1, origin.abs()).mul('1e-3');

  for (let i = 0; i < 48; i++) {
    const left = trySample(evaluate, origin.minus(radius));
    const right = trySample(evaluate, origin.plus(radius));

    if (left?.f.isZero()) {
      return left;
    }

    if (right?.f.isZero()) {
      return right;
    }

    if (left && previousLeft && oppositeSigns(left.f, previousLeft.f)) {
      return [left, previousLeft];
    }

    if (right && previousRight && oppositeSigns(right.f, previousRight.f)) {
      return [previousRight, right];
    }

    if (left && right && oppositeSigns(left.f, right.f)) {
      return [left, right];
    }

    previousLeft = left;
    previousRight = right;
    radius = radius.mul('1.7');
  }

  return null;
}

function solveNewton(
  evaluate: DecimalFunction,
  initial: Decimal,
  tolerance: Decimal,
): Sample | null {
  let current = trySample(evaluate, initial);

  if (!current) {
    return null;
  }

  for (let iteration = 0; iteration < 100; iteration++) {
    if (current.f.isZero()) {
      return current;
    }

    let derivative: Decimal;

    try {
      derivative = newtonDerivative(evaluate, current.x);
    } catch {
      break;
    }

    if (!derivative.isFinite() || derivative.isZero()) {
      break;
    }

    let correction = current.f.div(derivative);

    const xTolerance = tolerance.mul(
      Dec.max(1, current.x.abs()),
    );

    if (correction.abs().lte(xTolerance)) {
      const refined = trySample(
        evaluate,
        current.x.minus(correction),
      );

      if (refined && refined.f.abs().lte(current.f.abs())) {
        return refined;
      }

      return current;
    }

    const maxStep = Dec.max(1, current.x.abs()).mul(8);

    if (correction.abs().gt(maxStep)) {
      correction = correction.isNegative()
        ? maxStep.neg()
        : maxStep;
    }

    let accepted: Sample | null = null;

    // Backtrack when a Newton step increases the residual or
    // leaves the expression's real-valued domain.
    for (let damping = 0; damping < 24; damping++) {
      const next = trySample(
        evaluate,
        current.x.minus(correction),
      );

      if (next) {
        if (next.f.isZero()) {
          return next;
        }

        if (oppositeSigns(current.f, next.f)) {
          const bracketed = brentDekker(
            evaluate,
            current,
            next,
            tolerance,
          );

          if (bracketed) {
            return bracketed;
          }
        }

        if (next.f.abs().lt(current.f.abs())) {
          accepted = next;
          break;
        }
      }

      correction = correction.div(2);
    }

    if (!accepted) {
      break;
    }

    current = accepted;
  }

  return null;
}

export function solveEquationNumerical(
  slot: Slot,
  variable: VariableName,
  initialGuess: Scalar,
  ctx: MathContext,
  mem: CalculatorMemory,
): SolveNumericalResult {
  const fail = (): SolveNumericalResult => ({
    ok: false,
    variable,
    error: "Can't Solve",
  });

  try {
    const compiled = compileSlot(slot);
    const initial = checkedDecimal(initialGuess);

    const evaluate: DecimalFunction = x =>
      checkedDecimal(
        requireScalar(
          compiled.evaluateResidual(
            ctx,
            mem,
            { [variable]: evaluationScalar(x) },
            casioCalculusHooks,
          ),
        ),
      );

    const tolerance = new Dec(
      ctx.model === 'fx880btg' ? '1e-19' : '1e-13',
    );

    let result = solveNewton(evaluate, initial, tolerance);

    if (!result) {
      const bracket = findLocalBracket(evaluate, initial);

      if (bracket) {
        result = Array.isArray(bracket)
          ? brentDekker(evaluate, bracket[0], bracket[1], tolerance)
          : bracket;
      }
    }

    if (!result) {
      return fail();
    }

    const root = decToScalar(result.x, ctx);
    const residualValue = evaluate(checkedDecimal(root));

    const residual = residualValue.abs().lt('1e-14')
      ? scalarZero
      : decToScalar(residualValue, ctx);

    return {
      ok: true,
      variable,
      root,
      residual,
    };
  } catch {
    return fail();
  }
}

function tableRational(value: Scalar) {
  if (value.kind === 'rational') {
    return value.value;
  }

  if (value.kind === 'decimal') {
    return decimalStringToRational(value.value);
  }

  return null;
}

export function buildFunctionTable(
  fxSlot: Slot,
  gxSlot: Slot | null,
  start: Scalar,
  end: Scalar,
  step: Scalar,
  ctx: MathContext,
  mem: CalculatorMemory,
): TableRow[] {
  const a = checkedDecimal(start);
  const b = checkedDecimal(end);
  const h = checkedDecimal(step);

  if (h.lte(0) || a.gt(b)) {
    throw new CalcError('Range ERROR');
  }

  const maxRows = gxSlot ? 30 : 45;

  const exactStart = tableRational(start);
  const exactEnd = tableRational(end);
  const exactStep = tableRational(step);

  const points: Scalar[] = [];

  for (let k = 0; k <= maxRows; k++) {
    let x: Scalar;

    if (exactStart && exactEnd && exactStep) {
      const value = rAdd(
        exactStart,
        rMul(exactStep, makeRational(BigInt(k))),
      );

      if (rCmp(value, exactEnd) > 0) {
        break;
      }

      x = { kind: 'rational', value };
    } else {
      const value = a.plus(h.mul(k));

      if (value.gt(b)) {
        break;
      }

      x = requireScalar(
        valAdd(
          start,
          valMul(
            step,
            { kind: 'rational', value: makeRational(BigInt(k)) },
            ctx,
          ),
          ctx,
        ),
      );
    }

    if (k === maxRows) {
      throw new CalcError('Insufficient MEM');
    }

    points.push(x);
  }

  const fx = compileSlot(fxSlot);
  const gx = gxSlot ? compileSlot(gxSlot) : null;

  const evaluate = (
    expression: ReturnType<typeof compileSlot>,
    x: Scalar,
  ): TableRow['fx'] => {
    try {
      const value = requireScalar(
        expression.evaluate(
          ctx,
          mem,
          { x },
          casioCalculusHooks,
        ),
      );

      checkedDecimal(value);

      return { ok: true, value };
    } catch {
      return { ok: false, error: 'ERROR' };
    }
  };

  return points.map((x, index) => {
    const row: TableRow = {
      index: index + 1,
      x,
      fx: evaluate(fx, x),
    };

    if (gx) {
      row.gx = evaluate(gx, x);
    }

    return row;
  });
}

