import Decimal from 'decimal.js';
import type {
  MathContext,
  Scalar,
  Stat1VarSummary,
  Stat2VarSummary,
} from '../types';
import {
  CalcError,
  decToScalar,
  makeRational,
  rAdd,
  rCmp,
  rDiv,
  rMul,
  rSub,
  requireScalar,
  scalarOne,
  scalarToDec,
  scalarZero,
  valAdd,
  valDiv,
  valMul,
  valSqrt,
  valSub,
} from '../mathKernel';
import { solveLinearSystem } from './linearSystem';

const Dec = Decimal.clone({
  precision: 48,
  rounding: Decimal.ROUND_HALF_UP,
});

const PI = Dec.acos(-1);
const SQRT_TWO = new Dec(2).sqrt();
const SQRT_TWO_PI = PI.mul(2).sqrt();
const TWO = integer(2n);

interface WeightedValue {
  x: Scalar;
  frequency: number;
}

function integer(n: bigint): Scalar {
  return {
    kind: 'rational',
    value: makeRational(n),
  };
}

function add(a: Scalar, b: Scalar, ctx: MathContext): Scalar {
  if (a.kind === 'rational' && b.kind === 'rational') {
    return { kind: 'rational', value: rAdd(a.value, b.value) };
  }

  return requireScalar(valAdd(a, b, ctx));
}

function sub(a: Scalar, b: Scalar, ctx: MathContext): Scalar {
  if (a.kind === 'rational' && b.kind === 'rational') {
    return { kind: 'rational', value: rSub(a.value, b.value) };
  }

  return requireScalar(valSub(a, b, ctx));
}

function mul(a: Scalar, b: Scalar, ctx: MathContext): Scalar {
  if (a.kind === 'rational' && b.kind === 'rational') {
    return { kind: 'rational', value: rMul(a.value, b.value) };
  }

  return requireScalar(valMul(a, b, ctx));
}

function div(a: Scalar, b: Scalar, ctx: MathContext): Scalar {
  if (a.kind === 'rational' && b.kind === 'rational') {
    return { kind: 'rational', value: rDiv(a.value, b.value) };
  }

  return requireScalar(valDiv(a, b, ctx));
}

function square(value: Scalar, ctx: MathContext): Scalar {
  return mul(value, value, ctx);
}

function sqrt(value: Scalar, ctx: MathContext): Scalar {
  return requireScalar(valSqrt(value, ctx));
}

function compare(a: Scalar, b: Scalar): number {
  if (a.kind === 'rational' && b.kind === 'rational') {
    return rCmp(a.value, b.value);
  }

  return scalarToDec(a).cmp(scalarToDec(b));
}

function checkedDecimal(value: Scalar): Decimal {
  const result = new Dec(scalarToDec(value));

  if (!result.isFinite()) {
    throw new CalcError('Math ERROR');
  }

  return result;
}

function frequencyOf(value: Scalar | undefined): number {
  if (value === undefined) {
    return 1;
  }

  const frequency = checkedDecimal(value);

  if (!frequency.isInteger() || frequency.lt(0)) {
    throw new CalcError('Math ERROR', 'Invalid frequency');
  }

  if (frequency.gt(Number.MAX_SAFE_INTEGER)) {
    throw new CalcError('Range ERROR');
  }

  return frequency.toNumber();
}

function addFrequency(total: number, frequency: number): number {
  const result = total + frequency;

  if (!Number.isSafeInteger(result)) {
    throw new CalcError('Range ERROR');
  }

  return result;
}

/**
 * Retrieve an order statistic without expanding frequency-weighted rows.
 * The index is zero-based.
 */
function weightedOrderStatistic(
  sorted: readonly WeightedValue[],
  index: number,
): Scalar {
  if (index < 0 || !Number.isSafeInteger(index)) {
    throw new CalcError('Math ERROR');
  }

  let cumulative = 0;

  for (const row of sorted) {
    cumulative += row.frequency;

    if (index < cumulative) {
      return row.x;
    }
  }

  throw new CalcError('Math ERROR');
}

function medianOfRange(
  sorted: readonly WeightedValue[],
  start: number,
  length: number,
  ctx: MathContext,
): Scalar {
  if (length < 1) {
    throw new CalcError('Math ERROR');
  }

  const middle = start + Math.floor(length / 2);

  if (length % 2 === 1) {
    return weightedOrderStatistic(sorted, middle);
  }

  return div(
    add(
      weightedOrderStatistic(sorted, middle - 1),
      weightedOrderStatistic(sorted, middle),
      ctx,
    ),
    TWO,
    ctx,
  );
}

export function computeStat1Var(
  rows: readonly { x: Scalar; freq?: Scalar }[],
  useFreq: boolean,
  ctx: MathContext,
): Stat1VarSummary {
  let n = 0;
  let sumX = scalarZero;
  let sumX2 = scalarZero;

  const weighted: WeightedValue[] = [];

  for (const row of rows) {
    const frequency = useFreq ? frequencyOf(row.freq) : 1;

    if (frequency === 0) {
      continue;
    }

    checkedDecimal(row.x);

    n = addFrequency(n, frequency);

    const weight = integer(BigInt(frequency));

    sumX = add(sumX, mul(weight, row.x, ctx), ctx);

    sumX2 = add(
      sumX2,
      mul(weight, square(row.x, ctx), ctx),
      ctx,
    );

    weighted.push({ x: row.x, frequency });
  }

  // Sample variance requires at least two observations.
  if (n < 2) {
    throw new CalcError('Math ERROR', 'Insufficient statistical data');
  }

  const count = integer(BigInt(n));
  const mean = div(sumX, count, ctx);

  // A centered second pass avoids catastrophic subtraction when
  // observations have a large common offset.
  let squaredDeviations = scalarZero;

  for (const row of weighted) {
    const difference = sub(row.x, mean, ctx);

    squaredDeviations = add(
      squaredDeviations,
      mul(
        integer(BigInt(row.frequency)),
        square(difference, ctx),
        ctx,
      ),
      ctx,
    );
  }

  const popVar = div(squaredDeviations, count, ctx);
  const sampleVar = div(
    squaredDeviations,
    integer(BigInt(n - 1)),
    ctx,
  );

  weighted.sort((a, b) => compare(a.x, b.x));

  const half = Math.floor(n / 2);

  return {
    n,
    mean,
    sumX,
    sumX2,
    popVar,
    popStd: sqrt(popVar, ctx),
    sampleVar,
    sampleStd: sqrt(sampleVar, ctx),
    minX: weighted[0].x,
    q1: medianOfRange(weighted, 0, half, ctx),
    med: medianOfRange(weighted, 0, n, ctx),
    q3: medianOfRange(weighted, n - half, half, ctx),
    maxX: weighted[weighted.length - 1].x,
  };
}

export function computeStat2Var(
  rows: readonly { x: Scalar; y: Scalar; freq?: Scalar }[],
  kind: 'linear' | 'quad',
  ctx: MathContext,
): Stat2VarSummary {
  let totalFrequency = 0;

  const weighted: Array<{
    x: Scalar;
    y: Scalar;
    weight: Scalar;
  }> = [];

  let sumX = scalarZero;
  let sumY = scalarZero;

  for (const row of rows) {
    const frequency = ctx.statFrequency
      ? frequencyOf(row.freq)
      : 1;

    if (frequency === 0) {
      continue;
    }

    checkedDecimal(row.x);
    checkedDecimal(row.y);

    totalFrequency = addFrequency(totalFrequency, frequency);

    const weight = integer(BigInt(frequency));

    weighted.push({
      x: row.x,
      y: row.y,
      weight,
    });

    sumX = add(sumX, mul(weight, row.x, ctx), ctx);
    sumY = add(sumY, mul(weight, row.y, ctx), ctx);
  }

  if (totalFrequency < (kind === 'quad' ? 3 : 2)) {
    throw new CalcError('Math ERROR', 'Insufficient regression data');
  }

  const count = integer(BigInt(totalFrequency));
  const meanX = div(sumX, count, ctx);
  const meanY = div(sumY, count, ctx);

  if (kind === 'linear') {
    let sxx = scalarZero;
    let syy = scalarZero;
    let sxy = scalarZero;

    for (const row of weighted) {
      const dx = sub(row.x, meanX, ctx);
      const dy = sub(row.y, meanY, ctx);

      sxx = add(
        sxx,
        mul(row.weight, square(dx, ctx), ctx),
        ctx,
      );

      syy = add(
        syy,
        mul(row.weight, square(dy, ctx), ctx),
        ctx,
      );

      sxy = add(
        sxy,
        mul(row.weight, mul(dx, dy, ctx), ctx),
        ctx,
      );
    }

    if (scalarToDec(sxx).lte(0) || scalarToDec(syy).lte(0)) {
      throw new CalcError('Math ERROR', 'Undefined regression');
    }

    const b = div(sxy, sxx, ctx);
    const a = sub(meanY, mul(b, meanX, ctx), ctx);

    const denominator = mul(sxx, syy, ctx);
    let r2 = div(square(sxy, ctx), denominator, ctx);

    // Correct a possible tiny overshoot caused by decimal arithmetic.
    if (scalarToDec(r2).gt(1)) {
      r2 = scalarOne;
    }

    let r = sqrt(r2, ctx);

    if (scalarToDec(sxy).lt(0)) {
      r = sub(scalarZero, r, ctx);
    }

    return { kind: 'linear', a, b, r, r2 };
  }

  /*
   * Fit y = A + B(x - meanX) + C(x - meanX)^2 using centered
   * normal equations, then transform back to y = a + bx + cx^2.
   * Centering improves numerical conditioning and retains exact
   * rational arithmetic for rational observations.
   */
  let sumZ = scalarZero;
  let sumZ2 = scalarZero;
  let sumZ3 = scalarZero;
  let sumZ4 = scalarZero;
  let sumZY = scalarZero;
  let sumZ2Y = scalarZero;

  for (const row of weighted) {
    const z = sub(row.x, meanX, ctx);
    const z2 = square(z, ctx);
    const z3 = mul(z2, z, ctx);
    const z4 = square(z2, ctx);

    sumZ = add(sumZ, mul(row.weight, z, ctx), ctx);
    sumZ2 = add(sumZ2, mul(row.weight, z2, ctx), ctx);
    sumZ3 = add(sumZ3, mul(row.weight, z3, ctx), ctx);
    sumZ4 = add(sumZ4, mul(row.weight, z4, ctx), ctx);

    sumZY = add(
      sumZY,
      mul(row.weight, mul(z, row.y, ctx), ctx),
      ctx,
    );

    sumZ2Y = add(
      sumZ2Y,
      mul(row.weight, mul(z2, row.y, ctx), ctx),
      ctx,
    );
  }

  const system = solveLinearSystem(
    [
      [count, sumZ, sumZ2],
      [sumZ, sumZ2, sumZ3],
      [sumZ2, sumZ3, sumZ4],
    ],
    [sumY, sumZY, sumZ2Y],
    ctx,
  );

  if (system.kind !== 'unique') {
    throw new CalcError('Math ERROR', 'Undefined quadratic regression');
  }

  const centeredA = system.values[0].value;
  const centeredB = system.values[1].value;
  const c = system.values[2].value;

  const b = sub(
    centeredB,
    mul(TWO, mul(c, meanX, ctx), ctx),
    ctx,
  );

  const a = add(
    sub(centeredA, mul(centeredB, meanX, ctx), ctx),
    mul(c, square(meanX, ctx), ctx),
    ctx,
  );

  return { kind: 'quad', a, b, c };
}

export function solveRatio(
  cells: readonly (Scalar | null)[],
  ctx: MathContext,
): Scalar {
  if (
    cells.length !== 4 ||
    cells.filter(value => value === null).length !== 1
  ) {
    throw new CalcError('Argument ERROR');
  }

  const missing = cells.findIndex(value => value === null);

  const get = (index: number): Scalar => {
    const value = cells[index];

    if (value === null) {
      throw new CalcError('Argument ERROR');
    }

    return value;
  };

  let result: Scalar;

  // A:B = C:D implies A*D = B*C.
  switch (missing) {
    case 0:
      result = div(mul(get(1), get(2), ctx), get(3), ctx);
      break;

    case 1:
      result = div(mul(get(0), get(3), ctx), get(2), ctx);
      break;

    case 2:
      result = div(mul(get(0), get(3), ctx), get(1), ctx);
      break;

    case 3:
      result = div(mul(get(1), get(2), ctx), get(0), ctx);
      break;

    default:
      throw new CalcError('Argument ERROR');
  }

  const b = missing === 1 ? result : get(1);
  const d = missing === 3 ? result : get(3);

  if (scalarToDec(b).isZero() || scalarToDec(d).isZero()) {
    throw new CalcError('Math ERROR');
  }

  return result;
}

function positiveSigma(sigma: Scalar): Decimal {
  const value = checkedDecimal(sigma);

  if (value.lte(0)) {
    throw new CalcError('Math ERROR');
  }

  return value;
}

/**
 * Calculate the complementary error function for x >= 0.
 *
 * Uses a convergent lower incomplete-gamma series for x² < 1.5,
 * and a modified Lentz continued fraction for larger arguments.
 */
function erfcPositive(x: Decimal): Decimal {
  if (x.isZero()) {
    return new Dec(1);
  }

  const z = x.mul(x);
  const half = new Dec('0.5');
  const logGammaHalf = PI.ln().div(2);
  const tolerance = new Dec('1e-43');

  const prefactor = z.ln()
    .mul(half)
    .minus(z)
    .minus(logGammaHalf)
    .exp();

  if (z.lt('1.5')) {
    let term = new Dec(1).div(half);
    let total = term;
    let ap = half;

    for (let i = 1; i <= 10000; i++) {
      ap = ap.plus(1);
      term = term.mul(z).div(ap);
      total = total.plus(term);

      if (term.abs().lte(total.abs().mul(tolerance))) {
        return Dec.max(0, new Dec(1).minus(prefactor.mul(total)));
      }
    }

    throw new CalcError('Math ERROR', 'Normal CDF did not converge');
  }

  const tiny = new Dec('1e-10000');

  let b = z.plus(1).minus(half);
  let c = new Dec(1).div(tiny);
  let d = new Dec(1).div(b);
  let h = d;

  for (let i = 1; i <= 10000; i++) {
    const index = new Dec(i);
    const an = index.neg().mul(index.minus(half));

    b = b.plus(2);

    d = an.mul(d).plus(b);

    if (d.abs().lt(tiny)) {
      d = d.isNegative() ? tiny.neg() : tiny;
    }

    c = b.plus(an.div(c));

    if (c.abs().lt(tiny)) {
      c = c.isNegative() ? tiny.neg() : tiny;
    }

    d = new Dec(1).div(d);

    const delta = d.mul(c);
    h = h.mul(delta);

    if (delta.minus(1).abs().lte(tolerance)) {
      return Dec.max(0, prefactor.mul(h));
    }
  }

  throw new CalcError('Math ERROR', 'Normal CDF did not converge');
}

function normalUpperTail(z: Decimal): Decimal {
  return erfcPositive(z.div(SQRT_TWO)).div(2);
}

function probabilityScalar(
  probability: Decimal,
  ctx: MathContext,
): Scalar {
  if (!probability.isFinite()) {
    throw new CalcError('Math ERROR');
  }

  const bounded = Dec.max(0, Dec.min(1, probability));

  // Preserve representable small probabilities that would otherwise
  // be removed by the kernel's general-purpose zero threshold.
  if (!bounded.isZero() && bounded.lt('1e-30')) {
    return {
      kind: 'decimal',
      value: bounded.toSignificantDigits(ctx.internalDigits).toString(),
    };
  }

  return decToScalar(bounded, ctx);
}

export function normalPdf(
  x: Scalar,
  mean: Scalar,
  sigma: Scalar,
  ctx: MathContext,
): Scalar {
  const standardDeviation = positiveSigma(sigma);

  const z = checkedDecimal(x)
    .minus(checkedDecimal(mean))
    .div(standardDeviation);

  const density = z.mul(z)
    .div(-2)
    .exp()
    .div(standardDeviation.mul(SQRT_TWO_PI));

  if (!density.isFinite()) {
    throw new CalcError('Math ERROR');
  }

  if (!density.isZero() && density.lt('1e-30')) {
    return {
      kind: 'decimal',
      value: density.toSignificantDigits(ctx.internalDigits).toString(),
    };
  }

  return decToScalar(density, ctx);
}

export function normalCdf(
  lower: Scalar,
  upper: Scalar,
  mean: Scalar,
  sigma: Scalar,
  ctx: MathContext,
): Scalar {
  const standardDeviation = positiveSigma(sigma);
  const center = checkedDecimal(mean);

  const a = checkedDecimal(lower)
    .minus(center)
    .div(standardDeviation);

  const b = checkedDecimal(upper)
    .minus(center)
    .div(standardDeviation);

  if (a.gt(b)) {
    throw new CalcError('Math ERROR');
  }

  if (a.eq(b)) {
    return scalarZero;
  }

  let probability: Decimal;

  if (a.gte(0)) {
    probability = normalUpperTail(a).minus(normalUpperTail(b));
  } else if (b.lte(0)) {
    probability = normalUpperTail(b.neg()).minus(normalUpperTail(a.neg()));
  } else {
    probability = new Dec(1)
      .minus(normalUpperTail(a.neg()))
      .minus(normalUpperTail(b));
  }

  return probabilityScalar(probability, ctx);
}

function integerDecimal(value: Scalar | number): Decimal {
  const decimal = typeof value === 'number'
    ? new Dec(value)
    : checkedDecimal(value);

  if (!decimal.isFinite() || !decimal.isInteger()) {
    throw new CalcError('Math ERROR');
  }

  return decimal;
}

/**
 * ln(n!) using direct summation for small n and the Stirling
 * expansion with Bernoulli corrections for larger n.
 */
function logFactorial(n: Decimal): Decimal {
  if (n.lt(0) || !n.isInteger()) {
    throw new CalcError('Math ERROR');
  }

  if (n.lt(2)) {
    return new Dec(0);
  }

  if (n.lt(64)) {
    let result = new Dec(0);

    for (let i = 2; i <= n.toNumber(); i++) {
      result = result.plus(new Dec(i).ln());
    }

    return result;
  }

  const inverse = new Dec(1).div(n);
  const inverseSquared = inverse.mul(inverse);

  // B_(2k) / (2k(2k-1)), k = 1..10.
  const coefficients: ReadonlyArray<readonly [number, number]> = [
    [1, 12],
    [-1, 360],
    [1, 1260],
    [-1, 1680],
    [1, 1188],
    [-691, 360360],
    [1, 156],
    [-3617, 122400],
    [43867, 244188],
    [-174611, 125400],
  ];

  let power = inverse;
  let correction = new Dec(0);

  for (const [numerator, denominator] of coefficients) {
    correction = correction.plus(
      power.mul(numerator).div(denominator),
    );

    power = power.mul(inverseSquared);
  }

  return n.plus('0.5')
    .mul(n.ln())
    .minus(n)
    .plus(PI.mul(2).ln().div(2))
    .plus(correction);
}

function logBinomialCoefficient(
  n: Decimal,
  k: Decimal,
): Decimal {
  const smaller = Dec.min(k, n.minus(k));

  if (smaller.isZero()) {
    return new Dec(0);
  }

  if (smaller.lte(1000)) {
    let result = new Dec(0);
    const count = smaller.toNumber();

    for (let i = 1; i <= count; i++) {
      result = result.plus(
        n.minus(smaller).plus(i).div(i).ln(),
      );
    }

    return result;
  }

  return logFactorial(n)
    .minus(logFactorial(k))
    .minus(logFactorial(n.minus(k)));
}

export function binomialPmf(
  k: Scalar | number,
  n: Scalar | number,
  p: Scalar,
  ctx: MathContext,
): Scalar {
  const successes = integerDecimal(k);
  const trials = integerDecimal(n);
  const probability = checkedDecimal(p);

  if (trials.lt(0) || probability.lt(0) || probability.gt(1)) {
    throw new CalcError('Math ERROR');
  }

  if (successes.lt(0) || successes.gt(trials)) {
    return scalarZero;
  }

  if (probability.isZero()) {
    return successes.isZero() ? scalarOne : scalarZero;
  }

  if (probability.eq(1)) {
    return successes.eq(trials) ? scalarOne : scalarZero;
  }

  // Keep ordinary rational binomial probabilities exact.
  if (
    p.kind === 'rational' &&
    trials.lte(1000)
  ) {
    const nValue = BigInt(trials.toFixed(0));
    const kValue = BigInt(successes.toFixed(0));

    const smaller = kValue < nValue - kValue
      ? kValue
      : nValue - kValue;

    let combination = 1n;

    for (let i = 1n; i <= smaller; i++) {
      combination = combination * (nValue - smaller + i) / i;
    }

    const numerator =
      combination *
      p.value.p ** kValue *
      (p.value.q - p.value.p) ** (nValue - kValue);

    const denominator = p.value.q ** nValue;

    return {
      kind: 'rational',
      value: makeRational(numerator, denominator),
    };
  }

  const logProbability = logBinomialCoefficient(trials, successes)
    .plus(successes.mul(probability.ln()))
    .plus(
      trials.minus(successes)
        .mul(new Dec(1).minus(probability).ln()),
    );

  return probabilityScalar(logProbability.exp(), ctx);
}

export function poissonPmf(
  k: Scalar | number,
  lambda: Scalar,
  ctx: MathContext,
): Scalar {
  const count = integerDecimal(k);
  const rate = checkedDecimal(lambda);

  if (rate.lt(0)) {
    throw new CalcError('Math ERROR');
  }

  if (count.lt(0)) {
    return scalarZero;
  }

  if (rate.isZero()) {
    return count.isZero() ? scalarOne : scalarZero;
  }

  const logProbability = count.mul(rate.ln())
    .minus(rate)
    .minus(logFactorial(count));

  return probabilityScalar(logProbability.exp(), ctx);
}

