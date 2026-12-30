import Decimal from 'decimal.js';
import type {
  CalculatorMemory,
  CalculatorModel,
  CalcErrorCode,
  MathContext,
  MathValue,
  RadicalTerm,
  Rational,
  Scalar,
} from './types';

const Dec = Decimal.clone({
  precision: 48,
  rounding: Decimal.ROUND_HALF_UP,
});

const EXACT_LIMIT = 100_000_000_000_000n;
const ZERO_THRESHOLD = '1e-30';
const PI = Dec.acos(-1);

export class CalcError extends Error {
  constructor(
    public readonly code: CalcErrorCode,
    public readonly detail?: string,
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'CalcError';
  }
}

function absBig(n: bigint): bigint {
  return n < 0n ? -n : n;
}

export function gcdBig(a: bigint, b: bigint): bigint {
  a = absBig(a);
  b = absBig(b);

  while (b !== 0n) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }

  return a;
}

export function makeRational(p: bigint, q: bigint = 1n): Rational {
  if (q === 0n) {
    throw new CalcError('Math ERROR', 'Division by zero');
  }

  if (p === 0n) {
    return { p: 0n, q: 1n };
  }

  if (q < 0n) {
    p = -p;
    q = -q;
  }

  const gcd = gcdBig(p, q);

  return {
    p: p / gcd,
    q: q / gcd,
  };
}

export function rAdd(a: Rational, b: Rational): Rational {
  const gcd = gcdBig(a.q, b.q);

  return makeRational(
    a.p * (b.q / gcd) + b.p * (a.q / gcd),
    (a.q / gcd) * b.q,
  );
}

export function rSub(a: Rational, b: Rational): Rational {
  return rAdd(a, rNeg(b));
}

export function rMul(a: Rational, b: Rational): Rational {
  const g1 = gcdBig(a.p, b.q);
  const g2 = gcdBig(b.p, a.q);

  return makeRational(
    (a.p / g1) * (b.p / g2),
    (a.q / g2) * (b.q / g1),
  );
}

export function rDiv(a: Rational, b: Rational): Rational {
  return rMul(a, makeRational(b.q, b.p));
}

export function rNeg(a: Rational): Rational {
  return { p: -a.p, q: a.q };
}

export function rAbs(a: Rational): Rational {
  return { p: absBig(a.p), q: a.q };
}

export function rCmp(a: Rational, b: Rational): -1 | 0 | 1 {
  const difference = a.p * b.q - b.p * a.q;

  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

export function rIsZero(a: Rational): boolean {
  return a.p === 0n;
}

export function rIsInt(a: Rational): boolean {
  return a.q === 1n;
}

export function decimalStringToRational(str: string): Rational {
  const match = str.trim().match(
    /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/,
  );

  if (!match) {
    throw new CalcError('Syntax ERROR', 'Invalid decimal literal');
  }

  const sign = match[1] === '-' ? -1n : 1n;
  const whole = match[2] ?? '0';
  const fraction = match[3] ?? match[4] ?? '';
  const exponent = Number(match[5] ?? '0');

  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 10_000) {
    throw new CalcError('Range ERROR');
  }

  const numerator = sign * BigInt(whole + fraction);
  const scale = fraction.length - exponent;

  return scale >= 0
    ? makeRational(numerator, 10n ** BigInt(scale))
    : makeRational(numerator * 10n ** BigInt(-scale));
}

const rational = (p: bigint, q: bigint = 1n): Scalar => ({
  kind: 'rational',
  value: makeRational(p, q),
});

export const scalarZero: Scalar = rational(0n);
export const scalarOne: Scalar = rational(1n);

export function createDefaultContext(model: CalculatorModel): MathContext {
  return {
    model,
    internalDigits: model === 'fx880btg' ? 23 : 15,
    angleUnit: 'DEG',
    inputOutput: 'MathI/MathO',
    numberFormat: { kind: 'norm', variant: 1 },
    complexFormat: 'rect',
    baseRadix: 'DEC',
    statFrequency: false,
  };
}

export function createDefaultMemory(): CalculatorMemory {
  return {
    variables: {
      A: scalarZero,
      B: scalarZero,
      C: scalarZero,
      D: scalarZero,
      E: scalarZero,
      F: scalarZero,
      x: scalarZero,
      y: scalarZero,
      z: scalarZero,
      M: scalarZero,
    },
    ans: scalarZero,
    preAns: scalarZero,
    matrices: {
      MatA: null,
      MatB: null,
      MatC: null,
      MatD: null,
      MatAns: null,
    },
    vectors: {
      VctA: null,
      VctB: null,
      VctC: null,
      VctD: null,
      VctAns: null,
    },
  };
}

const DEFAULT_CONTEXT = createDefaultContext('fx580vnx');

function rationalToDec(value: Rational): Decimal {
  return new Dec(value.p.toString()).div(value.q.toString());
}

export function scalarToDec(s: Scalar): Decimal {
  switch (s.kind) {
    case 'rational':
      return rationalToDec(s.value);

    case 'decimal':
      return new Dec(s.value);

    case 'piMultiple':
      return rationalToDec(s.coefficient).mul(PI);

    case 'radicalSum':
      return s.terms.reduce(
        (sum, term) =>
          sum.plus(
            rationalToDec(term.coefficient).mul(
              new Dec(term.radicand.toString()).sqrt(),
            ),
          ),
        new Dec(0),
      );
  }
}

export function decToScalar(d: Decimal, ctx: MathContext): Scalar {
  const value = new Dec(d);

  if (!value.isFinite()) {
    throw new CalcError('Math ERROR');
  }

  if (value.abs().lt(ZERO_THRESHOLD)) {
    return scalarZero;
  }

  const rounded = value.toSignificantDigits(ctx.internalDigits);

  if (rounded.isInteger() && rounded.abs().lte(EXACT_LIMIT.toString())) {
    return rational(BigInt(rounded.toFixed(0)));
  }

  return {
    kind: 'decimal',
    value: rounded.toString(),
  };
}

export function scalarFromNumber(n: number): Scalar {
  if (!Number.isFinite(n)) {
    throw new CalcError('Math ERROR');
  }

  return {
    kind: 'rational',
    value: decimalStringToRational(n.toString()),
  };
}

function fitsExact(value: Rational): boolean {
  return absBig(value.p) <= EXACT_LIMIT && value.q <= EXACT_LIMIT;
}

function checkedRational(value: Rational, ctx: MathContext): Scalar {
  return fitsExact(value)
    ? { kind: 'rational', value }
    : decToScalar(rationalToDec(value), ctx);
}

function checkedPi(coefficient: Rational, ctx: MathContext): Scalar {
  if (rIsZero(coefficient)) {
    return scalarZero;
  }

  return fitsExact(coefficient)
    ? { kind: 'piMultiple', coefficient }
    : decToScalar(rationalToDec(coefficient).mul(PI), ctx);
}

function modPow(base: bigint, exponent: bigint, modulus: bigint): bigint {
  let result = 1n;
  base %= modulus;

  while (exponent > 0n) {
    if ((exponent & 1n) !== 0n) {
      result = (result * base) % modulus;
    }

    base = (base * base) % modulus;
    exponent >>= 1n;
  }

  return result;
}

function isPrime64(n: bigint): boolean {
  if (n < 2n) {
    return false;
  }

  const smallPrimes = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n];

  for (const p of smallPrimes) {
    if (n === p) {
      return true;
    }

    if (n % p === 0n) {
      return false;
    }
  }

  let d = n - 1n;
  let s = 0;

  while (d % 2n === 0n) {
    d /= 2n;
    s++;
  }

  // Deterministic Miller-Rabin witnesses for n < 2^64.
  const witnesses = [
    2n,
    325n,
    9375n,
    28178n,
    450775n,
    9780504n,
    1795265022n,
  ];

  for (const witness of witnesses) {
    if (witness % n === 0n) {
      continue;
    }

    let x = modPow(witness, d, n);

    if (x === 1n || x === n - 1n) {
      continue;
    }

    let passed = false;

    for (let r = 1; r < s; r++) {
      x = (x * x) % n;

      if (x === n - 1n) {
        passed = true;
        break;
      }
    }

    if (!passed) {
      return false;
    }
  }

  return true;
}

function findTrialFactor(n: bigint, start = 3n): bigint {
  if (n % 2n === 0n) {
    return 2n;
  }

  let candidate = start % 2n === 0n ? start + 1n : start;

  while (candidate * candidate <= n) {
    if (n % candidate === 0n) {
      return candidate;
    }

    candidate += 2n;
  }

  return n;
}

function pollardRho(n: bigint): bigint {
  if (n % 2n === 0n) {
    return 2n;
  }

  if (n % 3n === 0n) {
    return 3n;
  }

  for (let c = 1n; c <= 24n; c++) {
    let x = 2n + c;
    let y = x;
    let divisor = 1n;

    const advance = (v: bigint): bigint => (v * v + c) % n;

    for (let iteration = 0; iteration < 100_000; iteration++) {
      x = advance(x);
      y = advance(advance(y));
      divisor = gcdBig(x - y, n);

      if (divisor > 1n) {
        break;
      }
    }

    if (divisor > 1n && divisor < n) {
      return divisor;
    }
  }

  return findTrialFactor(n);
}

export function primeFactorize(
  n: bigint,
): Array<{ prime: bigint; exp: number }> {
  if (n <= 0n) {
    throw new CalcError('Argument ERROR', 'Expected a positive integer');
  }

  const factors = new Map<bigint, number>();

  const record = (p: bigint): void => {
    factors.set(p, (factors.get(p) ?? 0) + 1);
  };

  for (const p of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n]) {
    while (n % p === 0n) {
      record(p);
      n /= p;
    }
  }

  const factor = (v: bigint): void => {
    if (v === 1n) {
      return;
    }

    if (v < (1n << 64n) && isPrime64(v)) {
      record(v);
      return;
    }

    const divisor =
      v < (1n << 64n) ? pollardRho(v) : findTrialFactor(v, 37n);

    if (divisor === v) {
      record(v);
      return;
    }

    factor(divisor);
    factor(v / divisor);
  };

  factor(n);

  return Array.from(factors, ([prime, exp]) => ({ prime, exp })).sort(
    (a, b) => (a.prime < b.prime ? -1 : a.prime > b.prime ? 1 : 0),
  );
}

function integerRoot(n: bigint, degree: bigint): bigint {
  if (n < 0n || degree <= 0n) {
    throw new CalcError('Argument ERROR');
  }

  if (n < 2n || degree === 1n) {
    return n;
  }

  const bits = BigInt(n.toString(2).length);

  if (degree >= bits) {
    return 1n;
  }

  let low = 1n;
  let high = 1n << ((bits + degree - 1n) / degree);

  while (low < high) {
    const mid = (low + high + 1n) / 2n;

    if (mid ** degree <= n) {
      low = mid;
    } else {
      high = mid - 1n;
    }
  }

  return low;
}

export function extractSquareFactor(
  n: bigint,
): { outside: bigint; inside: bigint } {
  if (n < 0n) {
    throw new CalcError('Math ERROR');
  }

  if (n === 0n) {
    return { outside: 0n, inside: 1n };
  }

  const root = integerRoot(n, 2n);

  if (root * root === n) {
    return { outside: root, inside: 1n };
  }

  let outside = 1n;
  let inside = 1n;

  for (const { prime, exp } of primeFactorize(n)) {
    outside *= prime ** BigInt(Math.floor(exp / 2));

    if (exp % 2 !== 0) {
      inside *= prime;
    }
  }

  return { outside, inside };
}

export function normalizeScalar(
  input: Scalar | readonly RadicalTerm[],
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar {
  let terms: readonly RadicalTerm[];

  if ('kind' in input) {
    switch (input.kind) {
      case 'rational':
        return checkedRational(
          makeRational(input.value.p, input.value.q),
          ctx,
        );

      case 'piMultiple':
        return checkedPi(
          makeRational(input.coefficient.p, input.coefficient.q),
          ctx,
        );

      case 'decimal':
        return decToScalar(new Dec(input.value), ctx);

      case 'radicalSum':
        terms = input.terms;
        break;
    }
  } else {
    terms = input;
  }

  const coefficients = new Map<bigint, Rational>();

  for (const term of terms) {
    if (term.radicand < 0n) {
      throw new CalcError('Math ERROR');
    }

    if (term.radicand === 0n || rIsZero(term.coefficient)) {
      continue;
    }

    const { outside, inside } = extractSquareFactor(term.radicand);
    const coefficient = rMul(
      term.coefficient,
      makeRational(outside),
    );

    coefficients.set(
      inside,
      rAdd(
        coefficients.get(inside) ?? makeRational(0n),
        coefficient,
      ),
    );
  }

  const normalized: RadicalTerm[] = Array.from(
    coefficients,
    ([radicand, coefficient]) => ({ radicand, coefficient }),
  )
    .filter(term => !rIsZero(term.coefficient))
    .sort((a, b) =>
      a.radicand < b.radicand ? -1 : a.radicand > b.radicand ? 1 : 0,
    );

  if (normalized.length === 0) {
    return scalarZero;
  }

  if (normalized.length === 1 && normalized[0].radicand === 1n) {
    return checkedRational(normalized[0].coefficient, ctx);
  }

  const result: Scalar = {
    kind: 'radicalSum',
    terms: normalized,
  };

  if (
    normalized.length > 4 ||
    normalized.some(term => !fitsExact(term.coefficient))
  ) {
    return decToScalar(scalarToDec(result), ctx);
  }

  return result;
}

export function isScalar(value: MathValue): value is Scalar {
  return (
    value.kind === 'rational' ||
    value.kind === 'radicalSum' ||
    value.kind === 'piMultiple' ||
    value.kind === 'decimal'
  );
}

export function requireScalar(value: MathValue): Scalar {
  if (!isScalar(value)) {
    throw new CalcError('Argument ERROR', 'Real scalar required');
  }

  return value;
}

function scalarIsZero(value: Scalar): boolean {
  switch (value.kind) {
    case 'rational':
      return rIsZero(value.value);

    case 'piMultiple':
      return rIsZero(value.coefficient);

    case 'radicalSum':
      return value.terms.every(term => rIsZero(term.coefficient));

    case 'decimal':
      return new Dec(value.value).isZero();
  }
}

function asTerms(value: Scalar): readonly RadicalTerm[] | undefined {
  if (value.kind === 'rational') {
    return [{ coefficient: value.value, radicand: 1n }];
  }

  if (value.kind === 'radicalSum') {
    return value.terms;
  }

  return undefined;
}

function sNeg(value: Scalar): Scalar {
  switch (value.kind) {
    case 'rational':
      return { kind: 'rational', value: rNeg(value.value) };

    case 'piMultiple':
      return {
        kind: 'piMultiple',
        coefficient: rNeg(value.coefficient),
      };

    case 'radicalSum':
      return {
        kind: 'radicalSum',
        terms: value.terms.map(term => ({
          radicand: term.radicand,
          coefficient: rNeg(term.coefficient),
        })),
      };

    case 'decimal':
      return {
        kind: 'decimal',
        value: new Dec(value.value).neg().toString(),
      };
  }
}

function sAdd(a: Scalar, b: Scalar, ctx: MathContext): Scalar {
  if (scalarIsZero(a)) {
    return b;
  }

  if (scalarIsZero(b)) {
    return a;
  }

  if (a.kind === 'rational' && b.kind === 'rational') {
    return checkedRational(rAdd(a.value, b.value), ctx);
  }

  if (a.kind === 'piMultiple' && b.kind === 'piMultiple') {
    return checkedPi(rAdd(a.coefficient, b.coefficient), ctx);
  }

  const at = asTerms(a);
  const bt = asTerms(b);

  if (at && bt) {
    return normalizeScalar([...at, ...bt], ctx);
  }

  return decToScalar(scalarToDec(a).plus(scalarToDec(b)), ctx);
}

function sSub(a: Scalar, b: Scalar, ctx: MathContext): Scalar {
  return sAdd(a, sNeg(b), ctx);
}

function sMul(a: Scalar, b: Scalar, ctx: MathContext): Scalar {
  if (scalarIsZero(a) || scalarIsZero(b)) {
    return scalarZero;
  }

  if (a.kind === 'rational' && b.kind === 'rational') {
    return checkedRational(rMul(a.value, b.value), ctx);
  }

  if (a.kind === 'piMultiple' && b.kind === 'rational') {
    return checkedPi(rMul(a.coefficient, b.value), ctx);
  }

  if (a.kind === 'rational' && b.kind === 'piMultiple') {
    return checkedPi(rMul(a.value, b.coefficient), ctx);
  }

  const at = asTerms(a);
  const bt = asTerms(b);

  if (at && bt) {
    const terms: RadicalTerm[] = [];

    for (const x of at) {
      for (const y of bt) {
        const common = gcdBig(x.radicand, y.radicand);

        terms.push({
          coefficient: rMul(
            rMul(x.coefficient, y.coefficient),
            makeRational(common),
          ),
          radicand:
            (x.radicand / common) * (y.radicand / common),
        });
      }
    }

    return normalizeScalar(terms, ctx);
  }

  return decToScalar(scalarToDec(a).mul(scalarToDec(b)), ctx);
}

function sDiv(a: Scalar, b: Scalar, ctx: MathContext): Scalar {
  if (scalarIsZero(b)) {
    throw new CalcError('Math ERROR', 'Division by zero');
  }

  if (scalarIsZero(a)) {
    return scalarZero;
  }

  if (a.kind === 'rational' && b.kind === 'rational') {
    return checkedRational(rDiv(a.value, b.value), ctx);
  }

  if (a.kind === 'piMultiple' && b.kind === 'piMultiple') {
    return checkedRational(rDiv(a.coefficient, b.coefficient), ctx);
  }

  if (a.kind === 'piMultiple' && b.kind === 'rational') {
    return checkedPi(rDiv(a.coefficient, b.value), ctx);
  }

  const at = asTerms(a);
  const bt = asTerms(b);

  if (at && bt && bt.length === 1) {
    const denominator = bt[0];

    const reciprocal: RadicalTerm = {
      radicand: denominator.radicand,
      coefficient: rDiv(
        makeRational(1n, denominator.radicand),
        denominator.coefficient,
      ),
    };

    return sMul(
      a,
      { kind: 'radicalSum', terms: [reciprocal] },
      ctx,
    );
  }

  if (at && bt && bt.length === 2) {
    const [u, v] = bt;

    const norm = rSub(
      rMul(
        rMul(u.coefficient, u.coefficient),
        makeRational(u.radicand),
      ),
      rMul(
        rMul(v.coefficient, v.coefficient),
        makeRational(v.radicand),
      ),
    );

    if (rIsZero(norm)) {
      throw new CalcError('Math ERROR', 'Division by zero');
    }

    // (u + v)^(-1) = (u - v) / (u² - v²).
    const reciprocal: Scalar = {
      kind: 'radicalSum',
      terms: [
        {
          radicand: u.radicand,
          coefficient: rDiv(u.coefficient, norm),
        },
        {
          radicand: v.radicand,
          coefficient: rDiv(rNeg(v.coefficient), norm),
        },
      ],
    };

    return sMul(a, reciprocal, ctx);
  }

  return decToScalar(scalarToDec(a).div(scalarToDec(b)), ctx);
}

type ComplexValue = Extract<MathValue, { kind: 'complex' }>;
type MatrixValue = Extract<MathValue, { kind: 'matrix' }>;

function asComplex(value: MathValue): ComplexValue {
  if (value.kind === 'complex') {
    return value;
  }

  return {
    kind: 'complex',
    re: requireScalar(value),
    im: scalarZero,
  };
}

function complex(re: Scalar, im: Scalar): MathValue {
  return scalarIsZero(im) ? re : { kind: 'complex', re, im };
}

function matrixDimensions(matrix: MatrixValue): [number, number] {
  const rowCount = matrix.rows.length;
  const columnCount = matrix.rows[0]?.length ?? 0;

  if (
    rowCount === 0 ||
    columnCount === 0 ||
    matrix.rows.some(row => row.length !== columnCount)
  ) {
    throw new CalcError('Dimension ERROR');
  }

  return [rowCount, columnCount];
}

function dot(
  a: readonly Scalar[],
  b: readonly Scalar[],
  ctx: MathContext,
): Scalar {
  if (a.length !== b.length || a.length === 0) {
    throw new CalcError('Dimension ERROR');
  }

  return a.reduce(
    (sum, value, index) => sAdd(sum, sMul(value, b[index], ctx), ctx),
    scalarZero,
  );
}

export function valAdd(
  a: MathValue,
  b: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): MathValue {
  if (isScalar(a) && isScalar(b)) {
    return sAdd(a, b, ctx);
  }

  if (a.kind === 'vector' && b.kind === 'vector') {
    if (a.values.length !== b.values.length) {
      throw new CalcError('Dimension ERROR');
    }

    return {
      kind: 'vector',
      values: a.values.map((value, i) => sAdd(value, b.values[i], ctx)),
    };
  }

  if (a.kind === 'matrix' && b.kind === 'matrix') {
    const [ar, ac] = matrixDimensions(a);
    const [br, bc] = matrixDimensions(b);

    if (ar !== br || ac !== bc) {
      throw new CalcError('Dimension ERROR');
    }

    return {
      kind: 'matrix',
      rows: a.rows.map((row, i) =>
        row.map((value, j) => sAdd(value, b.rows[i][j], ctx)),
      ),
    };
  }

  const x = asComplex(a);
  const y = asComplex(b);

  return complex(
    sAdd(x.re, y.re, ctx),
    sAdd(x.im, y.im, ctx),
  );
}

export function valNeg(value: MathValue): MathValue {
  switch (value.kind) {
    case 'complex':
      return complex(sNeg(value.re), sNeg(value.im));

    case 'vector':
      return {
        kind: 'vector',
        values: value.values.map(sNeg),
      };

    case 'matrix':
      return {
        kind: 'matrix',
        rows: value.rows.map(row => row.map(sNeg)),
      };

    default:
      return sNeg(value);
  }
}

export function valSub(
  a: MathValue,
  b: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): MathValue {
  return valAdd(a, valNeg(b), ctx);
}

export function valMul(
  a: MathValue,
  b: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): MathValue {
  if (isScalar(a) && isScalar(b)) {
    return sMul(a, b, ctx);
  }

  if (isScalar(a)) {
    if (b.kind === 'vector') {
      return {
        kind: 'vector',
        values: b.values.map(value => sMul(a, value, ctx)),
      };
    }

    if (b.kind === 'matrix') {
      return {
        kind: 'matrix',
        rows: b.rows.map(row => row.map(value => sMul(a, value, ctx))),
      };
    }
  }

  if (
    isScalar(b) &&
    (a.kind === 'vector' || a.kind === 'matrix')
  ) {
    return valMul(b, a, ctx);
  }

  if (a.kind === 'matrix' && b.kind === 'matrix') {
    const [, ac] = matrixDimensions(a);
    const [br, bc] = matrixDimensions(b);

    if (ac !== br) {
      throw new CalcError('Dimension ERROR');
    }

    return {
      kind: 'matrix',
      rows: a.rows.map(row =>
        Array.from({ length: bc }, (_, j) =>
          dot(row, b.rows.map(r => r[j]), ctx),
        ),
      ),
    };
  }

  if (a.kind === 'vector' && b.kind === 'vector') {
    if (
      a.values.length !== b.values.length ||
      ![2, 3].includes(a.values.length)
    ) {
      throw new CalcError('Dimension ERROR');
    }

    const [ax, ay, az = scalarZero] = a.values;
    const [bx, by, bz = scalarZero] = b.values;

    return {
      kind: 'vector',
      values: [
        sSub(sMul(ay, bz, ctx), sMul(az, by, ctx), ctx),
        sSub(sMul(az, bx, ctx), sMul(ax, bz, ctx), ctx),
        sSub(sMul(ax, by, ctx), sMul(ay, bx, ctx), ctx),
      ],
    };
  }

  const x = asComplex(a);
  const y = asComplex(b);

  return complex(
    sSub(sMul(x.re, y.re, ctx), sMul(x.im, y.im, ctx), ctx),
    sAdd(sMul(x.re, y.im, ctx), sMul(x.im, y.re, ctx), ctx),
  );
}

export function valDiv(
  a: MathValue,
  b: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): MathValue {
  if (isScalar(a) && isScalar(b)) {
    return sDiv(a, b, ctx);
  }

  if (isScalar(b) && a.kind === 'vector') {
    return {
      kind: 'vector',
      values: a.values.map(value => sDiv(value, b, ctx)),
    };
  }

  if (isScalar(b) && a.kind === 'matrix') {
    return {
      kind: 'matrix',
      rows: a.rows.map(row => row.map(value => sDiv(value, b, ctx))),
    };
  }

  const x = asComplex(a);
  const y = asComplex(b);

  const denominator = sAdd(
    sMul(y.re, y.re, ctx),
    sMul(y.im, y.im, ctx),
    ctx,
  );

  return complex(
    sDiv(
      sAdd(sMul(x.re, y.re, ctx), sMul(x.im, y.im, ctx), ctx),
      denominator,
      ctx,
    ),
    sDiv(
      sSub(sMul(x.im, y.re, ctx), sMul(x.re, y.im, ctx), ctx),
      denominator,
      ctx,
    ),
  );
}

function exactInteger(value: MathValue): bigint {
  const scalar = requireScalar(value);

  if (scalar.kind === 'rational') {
    if (!rIsInt(scalar.value)) {
      throw new CalcError('Math ERROR', 'Integer required');
    }

    return scalar.value.p;
  }

  if (scalar.kind === 'decimal') {
    const d = scalarToDec(scalar);

    if (d.isInteger() && d.abs().lt('1e1000')) {
      return BigInt(d.toFixed(0));
    }
  }

  throw new CalcError('Math ERROR', 'Integer required');
}

function identityMatrix(size: number): MatrixValue {
  return {
    kind: 'matrix',
    rows: Array.from({ length: size }, (_, i) =>
      Array.from(
        { length: size },
        (_, j) => i === j ? scalarOne : scalarZero,
      ),
    ),
  };
}

function invertMatrix(matrix: MatrixValue, ctx: MathContext): MatrixValue {
  const [size, columns] = matrixDimensions(matrix);

  if (size !== columns) {
    throw new CalcError('Dimension ERROR');
  }

  const identity = identityMatrix(size);
  const rows = matrix.rows.map((row, i) => [
    ...row,
    ...identity.rows[i],
  ]);

  for (let column = 0; column < size; column++) {
    let pivot = column;

    for (let row = column + 1; row < size; row++) {
      if (
        scalarToDec(rows[row][column]).abs().gt(
          scalarToDec(rows[pivot][column]).abs(),
        )
      ) {
        pivot = row;
      }
    }

    if (scalarIsZero(rows[pivot][column])) {
      throw new CalcError('Math ERROR', 'Singular matrix');
    }

    [rows[column], rows[pivot]] = [rows[pivot], rows[column]];

    const divisor = rows[column][column];
    rows[column] = rows[column].map(value => sDiv(value, divisor, ctx));

    for (let row = 0; row < size; row++) {
      if (row === column) {
        continue;
      }

      const factor = rows[row][column];

      rows[row] = rows[row].map((value, j) =>
        sSub(value, sMul(factor, rows[column][j], ctx), ctx),
      );
    }
  }

  return {
    kind: 'matrix',
    rows: rows.map(row => row.slice(size)),
  };
}

function integerPower(
  base: MathValue,
  exponent: bigint,
  ctx: MathContext,
): MathValue {
  if (exponent === 0n) {
    if (base.kind === 'matrix') {
      const [rows, columns] = matrixDimensions(base);

      if (rows !== columns) {
        throw new CalcError('Dimension ERROR');
      }

      return identityMatrix(rows);
    }

    if (isScalar(base) && scalarIsZero(base)) {
      throw new CalcError('Math ERROR', '0^0');
    }

    return scalarOne;
  }

  if (base.kind === 'vector') {
    throw new CalcError('Argument ERROR');
  }

  if (base.kind === 'matrix' && exponent < 0n) {
    base = invertMatrix(base, ctx);
    exponent = -exponent;
  } else if (exponent < 0n) {
    return valDiv(scalarOne, integerPower(base, -exponent, ctx), ctx);
  }

  if (base.kind === 'rational' && exponent <= 10_000n) {
    return checkedRational(
      makeRational(base.value.p ** exponent, base.value.q ** exponent),
      ctx,
    );
  }

  if (isScalar(base) && exponent > 128n) {
    return decToScalar(
      scalarToDec(base).pow(exponent.toString()),
      ctx,
    );
  }

  if (exponent > 10_000n) {
    throw new CalcError('Range ERROR');
  }

  let result: MathValue = scalarOne;

  if (base.kind === 'matrix') {
    const [rows, columns] = matrixDimensions(base);

    if (rows !== columns) {
      throw new CalcError('Dimension ERROR');
    }

    result = identityMatrix(rows);
  }

  while (exponent > 0n) {
    if ((exponent & 1n) !== 0n) {
      result = valMul(result, base, ctx);
    }

    exponent >>= 1n;

    if (exponent > 0n) {
      base = valMul(base, base, ctx);
    }
  }

  return result;
}

function sSqrt(s: Scalar, ctx: MathContext): Scalar {
  const d = scalarToDec(s);

  if (d.isNegative()) {
    throw new CalcError('Math ERROR');
  }

  if (s.kind === 'rational' && fitsExact(s.value)) {
    const numerator = extractSquareFactor(s.value.p);
    const denominator = extractSquareFactor(s.value.q);

    return normalizeScalar([
      {
        coefficient: makeRational(
          numerator.outside,
          denominator.outside * denominator.inside,
        ),
        radicand: numerator.inside * denominator.inside,
      },
    ], ctx);
  }

  return decToScalar(d.sqrt(), ctx);
}

export function valSqrt(
  value: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): MathValue {
  if (isScalar(value)) {
    if (scalarToDec(value).isNegative()) {
      return complex(scalarZero, sSqrt(sNeg(value), ctx));
    }

    return sSqrt(value, ctx);
  }

  const z = asComplex(value);
  const magnitude = requireScalar(valAbs(z, ctx));

  const re = sSqrt(
    sDiv(sAdd(magnitude, z.re, ctx), rational(2n), ctx),
    ctx,
  );

  let im = sSqrt(
    sDiv(sSub(magnitude, z.re, ctx), rational(2n), ctx),
    ctx,
  );

  if (scalarToDec(z.im).isNegative()) {
    im = sNeg(im);
  }

  return complex(re, im);
}

// degree is the root index; value is the radicand.
export function valNthRoot(
  degree: MathValue,
  value: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): MathValue {
  const index = requireScalar(degree);
  const indexDecimal = scalarToDec(index);

  if (indexDecimal.isZero()) {
    throw new CalcError('Math ERROR');
  }

  if (indexDecimal.eq(2)) {
    return valSqrt(value, ctx);
  }

  if (!isScalar(value)) {
    return valPow(value, sDiv(scalarOne, index, ctx), ctx);
  }

  const d = scalarToDec(value);

  if (d.isZero()) {
    if (indexDecimal.isNegative()) {
      throw new CalcError('Math ERROR');
    }

    return scalarZero;
  }

  const negative = d.isNegative();

  if (
    negative &&
    (!indexDecimal.isInteger() || !indexDecimal.abs().mod(2).eq(1))
  ) {
    return valPow(
      complex(value, scalarZero),
      sDiv(scalarOne, index, ctx),
      ctx,
    );
  }

  if (
    value.kind === 'rational' &&
    index.kind === 'rational' &&
    index.value.q === 1n &&
    absBig(index.value.p) <= 10_000n
  ) {
    const k = absBig(index.value.p);
    const numerator = integerRoot(absBig(value.value.p), k);
    const denominator = integerRoot(value.value.q, k);

    if (
      numerator ** k === absBig(value.value.p) &&
      denominator ** k === value.value.q
    ) {
      const root = makeRational(
        negative ? -numerator : numerator,
        denominator,
      );

      return checkedRational(
        index.value.p < 0n ? makeRational(root.q, root.p) : root,
        ctx,
      );
    }
  }

  const result = d.abs().pow(new Dec(1).div(indexDecimal));

  return decToScalar(negative ? result.neg() : result, ctx);
}

function complexPower(
  base: MathValue,
  exponent: MathValue,
  ctx: MathContext,
): MathValue {
  const z = asComplex(base);
  const w = asComplex(exponent);

  const x = scalarToDec(z.re);
  const y = scalarToDec(z.im);
  const a = scalarToDec(w.re);
  const b = scalarToDec(w.im);

  const radius = x.mul(x).plus(y.mul(y)).sqrt();

  if (radius.isZero()) {
    if (b.isZero() && a.isPositive()) {
      return scalarZero;
    }

    throw new CalcError('Math ERROR');
  }

  const theta = Dec.atan2(y, x);
  const logRadius = radius.ln();

  const magnitude = a.mul(logRadius).minus(b.mul(theta)).exp();
  const argument = b.mul(logRadius).plus(a.mul(theta));

  return complex(
    decToScalar(magnitude.mul(argument.cos()), ctx),
    decToScalar(magnitude.mul(argument.sin()), ctx),
  );
}

export function valPow(
  base: MathValue,
  exponent: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): MathValue {
  if (isScalar(exponent)) {
    const e = scalarToDec(exponent);

    if (e.isInteger() && e.abs().lte('1e15')) {
      return integerPower(base, BigInt(e.toFixed(0)), ctx);
    }

    if (isScalar(base)) {
      if (exponent.kind === 'rational') {
        const { p, q } = exponent.value;

        if (q === 2n && absBig(p) <= 128n) {
          return integerPower(valSqrt(base, ctx), p, ctx);
        }

        if (
          q <= 128n &&
          absBig(p) <= 128n &&
          (
            scalarToDec(base).gte(0) ||
            q % 2n === 1n
          )
        ) {
          return integerPower(
            valNthRoot(rational(q), base, ctx),
            p,
            ctx,
          );
        }
      }

      const b = scalarToDec(base);

      if (b.isPositive()) {
        return decToScalar(b.pow(e), ctx);
      }

      if (b.isZero() && e.isPositive()) {
        return scalarZero;
      }
    }
  }

  return complexPower(base, exponent, ctx);
}

export function valAbs(
  value: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar {
  if (isScalar(value)) {
    return scalarToDec(value).isNegative() ? sNeg(value) : value;
  }

  if (value.kind === 'vector') {
    return sSqrt(dot(value.values, value.values, ctx), ctx);
  }

  if (value.kind === 'complex') {
    const squared = sAdd(
      sMul(value.re, value.re, ctx),
      sMul(value.im, value.im, ctx),
      ctx,
    );

    return sSqrt(squared, ctx);
  }

  throw new CalcError('Argument ERROR');
}

export function valFact(
  value: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar {
  const n = exactInteger(value);

  if (n < 0n || n > 69n) {
    throw new CalcError('Math ERROR');
  }

  let result = 1n;

  for (let k = 2n; k <= n; k++) {
    result *= k;
  }

  return checkedRational(makeRational(result), ctx);
}

function permutationInputs(a: MathValue, b: MathValue): [bigint, bigint] {
  const n = exactInteger(a);
  const r = exactInteger(b);

  if (n < 0n || r < 0n || r > n) {
    throw new CalcError('Math ERROR');
  }

  return [n, r];
}

export function valNpr(
  a: MathValue,
  b: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar {
  const [n, r] = permutationInputs(a, b);

  if (r > 1_000n) {
    throw new CalcError('Math ERROR', 'Result exceeds calculator range');
  }

  let result = 1n;

  for (let k = 0n; k < r; k++) {
    result *= n - k;
  }

  return checkedRational(makeRational(result), ctx);
}

export function valNcr(
  a: MathValue,
  b: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar {
  const [n, requested] = permutationInputs(a, b);
  const r = requested < n - requested ? requested : n - requested;

  if (r > 1_000n) {
    throw new CalcError('Math ERROR', 'Result exceeds calculator range');
  }

  let result = 1n;

  for (let k = 1n; k <= r; k++) {
    result = (result * (n - r + k)) / k;
  }

  return checkedRational(makeRational(result), ctx);
}

export function valGcd(
  a: MathValue,
  b: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar {
  return checkedRational(
    makeRational(gcdBig(exactInteger(a), exactInteger(b))),
    ctx,
  );
}

export function valLcm(
  a: MathValue,
  b: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar {
  const x = exactInteger(a);
  const y = exactInteger(b);

  if (x === 0n || y === 0n) {
    return scalarZero;
  }

  return checkedRational(
    makeRational(absBig((x / gcdBig(x, y)) * y)),
    ctx,
  );
}

export function valLn(
  value: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): MathValue {
  if (isScalar(value)) {
    const d = scalarToDec(value);

    if (d.lte(0)) {
      throw new CalcError('Math ERROR');
    }

    return decToScalar(d.ln(), ctx);
  }

  const z = asComplex(value);
  const x = scalarToDec(z.re);
  const y = scalarToDec(z.im);
  const radius = x.mul(x).plus(y.mul(y)).sqrt();

  if (radius.isZero()) {
    throw new CalcError('Math ERROR');
  }

  return complex(
    decToScalar(radius.ln(), ctx),
    decToScalar(Dec.atan2(y, x), ctx),
  );
}

export function valLog10(
  value: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): MathValue {
  if (isScalar(value)) {
    const d = scalarToDec(value);

    if (d.lte(0)) {
      throw new CalcError('Math ERROR');
    }

    return decToScalar(d.log(10), ctx);
  }

  return valDiv(valLn(value, ctx), decToScalar(new Dec(10).ln(), ctx), ctx);
}

export function valLogBase(
  base: MathValue,
  argument: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): MathValue {
  const b = scalarToDec(requireScalar(base));

  if (b.lte(0) || b.eq(1)) {
    throw new CalcError('Math ERROR');
  }

  if (isScalar(argument)) {
    const a = scalarToDec(argument);

    if (a.lte(0)) {
      throw new CalcError('Math ERROR');
    }

    return decToScalar(a.ln().div(b.ln()), ctx);
  }

  return valDiv(valLn(argument, ctx), decToScalar(b.ln(), ctx), ctx);
}

function angleToRadians(value: Scalar, ctx: MathContext): Decimal {
  const angle = scalarToDec(value);

  switch (ctx.angleUnit) {
    case 'RAD':
      return angle;

    case 'DEG':
      return angle.mul(PI).div(180);

    case 'GRAD':
      return angle.mul(PI).div(200);
  }
}

function radiansToAngle(value: Decimal, ctx: MathContext): Scalar {
  switch (ctx.angleUnit) {
    case 'RAD':
      return decToScalar(value, ctx);

    case 'DEG':
      return decToScalar(value.mul(180).div(PI), ctx);

    case 'GRAD':
      return decToScalar(value.mul(200).div(PI), ctx);
  }
}

function piCoefficientToAngle(
  coefficient: Rational,
  ctx: MathContext,
): Scalar {
  switch (ctx.angleUnit) {
    case 'RAD':
      return checkedPi(coefficient, ctx);

    case 'DEG':
      return checkedRational(rMul(coefficient, makeRational(180n)), ctx);

    case 'GRAD':
      return checkedRational(rMul(coefficient, makeRational(200n)), ctx);
  }
}

function specialAngleIndex(value: Scalar, ctx: MathContext): number | undefined {
  if (scalarIsZero(value)) {
    return 0;
  }

  let units: Rational;

  if (ctx.angleUnit === 'RAD' && value.kind === 'piMultiple') {
    units = rMul(value.coefficient, makeRational(12n));
  } else if (ctx.angleUnit !== 'RAD') {
    let angle: Rational;

    if (value.kind === 'rational') {
      angle = value.value;
    } else if (value.kind === 'decimal') {
      angle = decimalStringToRational(value.value);
    } else {
      return undefined;
    }

    units = rMul(
      angle,
      ctx.angleUnit === 'DEG'
        ? makeRational(1n, 15n)
        : makeRational(3n, 50n),
    );
  } else {
    return undefined;
  }

  if (!rIsInt(units)) {
    return undefined;
  }

  return Number(((units.p % 24n) + 24n) % 24n);
}

function rootTerm(
  n: bigint,
  p: bigint,
  q: bigint,
): RadicalTerm {
  return {
    radicand: n,
    coefficient: makeRational(p, q),
  };
}

function exactSinIndex(index: number, ctx: MathContext): Scalar {
  index = ((index % 24) + 24) % 24;

  if (index >= 12) {
    return sNeg(exactSinIndex(index - 12, ctx));
  }

  if (index > 6) {
    return exactSinIndex(12 - index, ctx);
  }

  switch (index) {
    case 0:
      return scalarZero;

    case 1:
      return normalizeScalar([
        rootTerm(6n, 1n, 4n),
        rootTerm(2n, -1n, 4n),
      ], ctx);

    case 2:
      return rational(1n, 2n);

    case 3:
      return normalizeScalar([rootTerm(2n, 1n, 2n)], ctx);

    case 4:
      return normalizeScalar([rootTerm(3n, 1n, 2n)], ctx);

    case 5:
      return normalizeScalar([
        rootTerm(6n, 1n, 4n),
        rootTerm(2n, 1n, 4n),
      ], ctx);

    default:
      return scalarOne;
  }
}

function complexTrig(
  value: MathValue,
  operation: 'sin' | 'cos',
  ctx: MathContext,
): MathValue {
  const z = asComplex(value);
  const x = angleToRadians(z.re, ctx);
  const y = angleToRadians(z.im, ctx);

  if (operation === 'sin') {
    return complex(
      decToScalar(x.sin().mul(y.cosh()), ctx),
      decToScalar(x.cos().mul(y.sinh()), ctx),
    );
  }

  return complex(
    decToScalar(x.cos().mul(y.cosh()), ctx),
    decToScalar(x.sin().mul(y.sinh()).neg(), ctx),
  );
}

export function valSin(
  value: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): MathValue {
  if (!isScalar(value)) {
    return complexTrig(value, 'sin', ctx);
  }

  const index = specialAngleIndex(value, ctx);

  return index === undefined
    ? decToScalar(angleToRadians(value, ctx).sin(), ctx)
    : exactSinIndex(index, ctx);
}

export function valCos(
  value: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): MathValue {
  if (!isScalar(value)) {
    return complexTrig(value, 'cos', ctx);
  }

  const index = specialAngleIndex(value, ctx);

  return index === undefined
    ? decToScalar(angleToRadians(value, ctx).cos(), ctx)
    : exactSinIndex(index + 6, ctx);
}

export function valTan(
  value: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): MathValue {
  if (!isScalar(value)) {
    return valDiv(valSin(value, ctx), valCos(value, ctx), ctx);
  }

  const index = specialAngleIndex(value, ctx);

  if (index !== undefined) {
    return sDiv(
      exactSinIndex(index, ctx),
      exactSinIndex(index + 6, ctx),
      ctx,
    );
  }

  const angle = angleToRadians(value, ctx);

  if (angle.cos().abs().lt('1e-40')) {
    throw new CalcError('Math ERROR', 'Undefined tangent');
  }

  return decToScalar(angle.tan(), ctx);
}

function exactScalarEqual(a: Scalar, b: Scalar): boolean {
  if (a.kind === 'rational' && b.kind === 'rational') {
    return rCmp(a.value, b.value) === 0;
  }

  if (a.kind === 'piMultiple' && b.kind === 'piMultiple') {
    return rCmp(a.coefficient, b.coefficient) === 0;
  }

  if (a.kind === 'radicalSum' && b.kind === 'radicalSum') {
    return (
      a.terms.length === b.terms.length &&
      a.terms.every((term, index) => {
        const other = b.terms[index];

        return (
          term.radicand === other.radicand &&
          rCmp(term.coefficient, other.coefficient) === 0
        );
      })
    );
  }

  return scalarToDec(a).eq(scalarToDec(b));
}

function inverseSpecialAngle(
  value: Scalar,
  operation: 'asin' | 'acos' | 'atan',
  ctx: MathContext,
): Scalar | undefined {
  const start = operation === 'acos' ? 0 : -6;
  const end = operation === 'acos' ? 12 : 6;

  for (let index = start; index <= end; index++) {
    let candidate: Scalar;

    if (operation === 'asin') {
      candidate = exactSinIndex(index, ctx);
    } else if (operation === 'acos') {
      candidate = exactSinIndex(index + 6, ctx);
    } else {
      if (index === -6 || index === 6) {
        continue;
      }

      candidate = sDiv(
        exactSinIndex(index, ctx),
        exactSinIndex(index + 6, ctx),
        ctx,
      );
    }

    if (exactScalarEqual(value, candidate)) {
      return piCoefficientToAngle(
        makeRational(BigInt(index), 12n),
        ctx,
      );
    }
  }

  return undefined;
}

export function valAsin(
  value: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar {
  const scalar = requireScalar(value);
  const exact = inverseSpecialAngle(scalar, 'asin', ctx);

  if (exact !== undefined) {
    return exact;
  }

  const d = scalarToDec(scalar);

  if (d.abs().gt(1)) {
    throw new CalcError('Math ERROR');
  }

  return radiansToAngle(d.asin(), ctx);
}

export function valAcos(
  value: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar {
  const scalar = requireScalar(value);
  const exact = inverseSpecialAngle(scalar, 'acos', ctx);

  if (exact !== undefined) {
    return exact;
  }

  const d = scalarToDec(scalar);

  if (d.abs().gt(1)) {
    throw new CalcError('Math ERROR');
  }

  return radiansToAngle(d.acos(), ctx);
}

export function valAtan(
  value: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar {
  const scalar = requireScalar(value);

  return inverseSpecialAngle(scalar, 'atan', ctx) ??
    radiansToAngle(scalarToDec(scalar).atan(), ctx);
}

export function valArg(
  value: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar {
  const z = asComplex(value);
  const x = scalarToDec(z.re);
  const y = scalarToDec(z.im);

  if (x.isZero() && y.isZero()) {
    throw new CalcError('Math ERROR', 'Argument of zero');
  }

  if (y.isZero()) {
    return x.isNegative()
      ? piCoefficientToAngle(makeRational(1n), ctx)
      : scalarZero;
  }

  if (x.isZero()) {
    return piCoefficientToAngle(
      makeRational(y.isNegative() ? -1n : 1n, 2n),
      ctx,
    );
  }

  const ratio = sDiv(z.im, z.re, ctx);
  const angle = valAtan(ratio, {
    ...ctx,
    angleUnit: 'RAD',
  });

  if (angle.kind === 'piMultiple') {
    const adjustment = x.isNegative()
      ? makeRational(y.isNegative() ? -1n : 1n)
      : makeRational(0n);

    return piCoefficientToAngle(
      rAdd(angle.coefficient, adjustment),
      ctx,
    );
  }

  return radiansToAngle(Dec.atan2(y, x), ctx);
}

export function valConjg(value: MathValue): MathValue {
  const z = asComplex(value);

  return complex(z.re, sNeg(z.im));
}

export function valReP(value: MathValue): Scalar {
  return asComplex(value).re;
}

export function valImP(value: MathValue): Scalar {
  return asComplex(value).im;
}

export function valComplexPolar(
  radius: MathValue,
  theta: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): MathValue {
  const r = requireScalar(radius);
  const angle = requireScalar(theta);

  return complex(
    sMul(r, requireScalar(valCos(angle, ctx)), ctx),
    sMul(r, requireScalar(valSin(angle, ctx)), ctx),
  );
}

export function valPol(
  x: MathValue,
  y: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): MathValue {
  const re = requireScalar(x);
  const im = requireScalar(y);

  const z: ComplexValue = {
    kind: 'complex',
    re,
    im,
  };

  const radius = valAbs(z, ctx);

  return {
    kind: 'vector',
    values: [
      radius,
      scalarIsZero(radius) ? scalarZero : valArg(z, ctx),
    ],
  };
}

export function valRec(
  radius: MathValue,
  theta: MathValue,
  ctx: MathContext = DEFAULT_CONTEXT,
): MathValue {
  const result = asComplex(valComplexPolar(radius, theta, ctx));

  return {
    kind: 'vector',
    values: [result.re, result.im],
  };
}
