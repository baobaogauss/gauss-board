import Decimal from 'decimal.js';
import type {
  MathContext,
  MathValue,
  PolynomialSolution,
  Rational,
  Scalar,
} from '../types';
import {
  CalcError,
  decimalStringToRational,
  gcdBig,
  makeRational,
  primeFactorize,
  rAdd,
  rDiv,
  rMul,
  rNeg,
  rSub,
  requireScalar,
  scalarToDec,
  scalarZero,
  valAdd,
  valDiv,
  valMul,
  valNeg,
  valSqrt,
  valSub,
} from '../mathKernel';
import { formatMathValue } from '../resultFormatter';

const Dec = Decimal.clone({
  precision: 48,
  rounding: Decimal.ROUND_HALF_UP,
});

type Root = Scalar | Extract<MathValue, { kind: 'complex' }>;

interface Complex {
  re: Decimal;
  im: Decimal;
}

const integer = (n: bigint): Scalar => ({
  kind: 'rational',
  value: makeRational(n),
});

const rationalScalar = (value: Rational): Scalar => ({
  kind: 'rational',
  value,
});

const zeroRational = makeRational(0n);

function discriminant(
  a: Scalar,
  b: Scalar,
  c: Scalar,
  ctx: MathContext,
): Scalar {
  return requireScalar(
    valSub(
      valMul(b, b, ctx),
      valMul(integer(4n), valMul(a, c, ctx), ctx),
      ctx,
    ),
  );
}

function solveQuadratic(
  a: Scalar,
  b: Scalar,
  c: Scalar,
  ctx: MathContext,
): Root[] {
  const delta = discriminant(a, b, c, ctx);
  const denominator = valMul(integer(2n), a, ctx);
  const negativeB = valNeg(b);
  const sign = scalarToDec(delta).cmp(0);

  if (sign === 0) {
    const root = requireScalar(valDiv(negativeB, denominator, ctx));
    return [root, root];
  }

  if (sign > 0) {
    const radical = valSqrt(delta, ctx);

    return [
      requireScalar(
        valDiv(valAdd(negativeB, radical, ctx), denominator, ctx),
      ),
      requireScalar(
        valDiv(valSub(negativeB, radical, ctx), denominator, ctx),
      ),
    ];
  }

  const re = requireScalar(valDiv(negativeB, denominator, ctx));
  let im = requireScalar(
    valDiv(valSqrt(valNeg(delta), ctx), denominator, ctx),
  );

  if (scalarToDec(im).isNegative()) {
    im = requireScalar(valNeg(im));
  }

  return [
    { kind: 'complex', re, im },
    { kind: 'complex', re, im: requireScalar(valNeg(im)) },
  ];
}

function evaluatePolynomial(
  coefficients: readonly Scalar[],
  x: Scalar,
  ctx: MathContext,
): Scalar {
  return coefficients.reduce<Scalar>(
    (result, coefficient) =>
      requireScalar(valAdd(valMul(result, x, ctx), coefficient, ctx)),
    scalarZero,
  );
}

function asRational(value: Scalar): Rational | null {
  if (value.kind === 'rational') {
    return value.value;
  }

  if (value.kind === 'decimal') {
    return decimalStringToRational(value.value);
  }

  return null;
}

function absBig(n: bigint): bigint {
  return n < 0n ? -n : n;
}

function divisors(n: bigint): bigint[] {
  const magnitude = absBig(n);

  if (magnitude === 0n) {
    return [0n];
  }

  const result = [1n];

  for (const { prime, exp } of primeFactorize(magnitude)) {
    const previous = result.slice();
    let power = 1n;

    for (let exponent = 1; exponent <= exp; exponent++) {
      power *= prime;

      for (const factor of previous) {
        result.push(factor * power);
      }
    }
  }

  return result.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function clearDenominators(
  coefficients: readonly Rational[],
): bigint[] {
  let denominator = 1n;

  for (const coefficient of coefficients) {
    denominator =
      (denominator / gcdBig(denominator, coefficient.q)) * coefficient.q;
  }

  const integers = coefficients.map(
    ({ p, q }) => p * (denominator / q),
  );

  const content = integers.reduce(
    (gcd, value) => gcdBig(gcd, value),
    0n,
  );

  return integers.map(value => value / content);
}

function syntheticDivide(
  coefficients: readonly Rational[],
  root: Rational,
): { quotient: Rational[]; remainder: Rational } {
  const quotient: Rational[] = [];
  let accumulator = coefficients[0];

  for (let i = 1; i < coefficients.length; i++) {
    quotient.push(accumulator);
    accumulator = rAdd(rMul(accumulator, root), coefficients[i]);
  }

  return { quotient, remainder: accumulator };
}

function rationalRoots(
  coefficients: readonly Rational[],
): Rational[] {
  const integerCoefficients = clearDenominators(coefficients);
  const constant = integerCoefficients[integerCoefficients.length - 1];

  if (constant === 0n) {
    return [zeroRational];
  }

  const numerators = divisors(constant);
  const denominators = divisors(integerCoefficients[0]);
  const roots: Rational[] = [];

  for (const q of denominators) {
    for (const p of numerators) {
      if (gcdBig(p, q) !== 1n) {
        continue;
      }

      for (const sign of [1n, -1n]) {
        const candidate = makeRational(sign * p, q);

        if (syntheticDivide(coefficients, candidate).remainder.p === 0n) {
          roots.push(candidate);
        }
      }
    }
  }

  return roots;
}

function trimPolynomial(p: readonly Rational[]): Rational[] {
  const first = p.findIndex(coefficient => coefficient.p !== 0n);
  return first < 0 ? [] : p.slice(first);
}

function dividePolynomials(
  numerator: readonly Rational[],
  denominator: readonly Rational[],
): { quotient: Rational[]; remainder: Rational[] } {
  const divisor = trimPolynomial(denominator);
  const remainder = trimPolynomial(numerator);

  if (divisor.length === 0) {
    throw new CalcError('Math ERROR');
  }

  if (remainder.length < divisor.length) {
    return { quotient: [], remainder };
  }

  const quotient: Rational[] = [];
  const count = remainder.length - divisor.length + 1;

  for (let i = 0; i < count; i++) {
    const factor = rDiv(remainder[i], divisor[0]);
    quotient.push(factor);

    for (let j = 0; j < divisor.length; j++) {
      remainder[i + j] = rSub(
        remainder[i + j],
        rMul(factor, divisor[j]),
      );
    }
  }

  return {
    quotient: trimPolynomial(quotient),
    remainder: trimPolynomial(remainder),
  };
}

function polynomialGcd(
  first: readonly Rational[],
  second: readonly Rational[],
): Rational[] {
  let a = trimPolynomial(first);
  let b = trimPolynomial(second);

  while (b.length > 0) {
    const remainder = dividePolynomials(a, b).remainder;
    a = b;
    b = remainder;
  }

  return a.length === 0
    ? []
    : a.map(coefficient => rDiv(coefficient, a[0]));
}

function integerSqrt(n: bigint): bigint {
  if (n < 2n) {
    return n;
  }

  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));

  while (true) {
    const next = (x + n / x) >> 1n;

    if (next >= x) {
      return x;
    }

    x = next;
  }
}

function rationalSqrt(value: Rational): Rational | null {
  if (value.p < 0n) {
    return null;
  }

  const p = integerSqrt(value.p);
  const q = integerSqrt(value.q);

  return p * p === value.p && q * q === value.q
    ? makeRational(p, q)
    : null;
}

/**
 * Factor a monic quartic into rational quadratic factors using
 * the resolvent cubic of its depressed quartic.
 */
function factorQuartic(
  coefficients: readonly Rational[],
): [Rational[], Rational[]] | null {
  const one = makeRational(1n);
  const two = makeRational(2n);
  const four = makeRational(4n);

  const b = rDiv(coefficients[1], coefficients[0]);
  const c = rDiv(coefficients[2], coefficients[0]);
  const d = rDiv(coefficients[3], coefficients[0]);
  const e = rDiv(coefficients[4], coefficients[0]);

  const shift = rDiv(b, four);
  const shift2 = rMul(shift, shift);
  const shift3 = rMul(shift2, shift);
  const shift4 = rMul(shift2, shift2);

  const p = rSub(c, rMul(makeRational(6n), shift2));
  const q = rAdd(
    rSub(d, rMul(two, rMul(c, shift))),
    rMul(makeRational(8n), shift3),
  );
  const r = rSub(
    rAdd(rSub(e, rMul(d, shift)), rMul(c, shift2)),
    rMul(makeRational(3n), shift4),
  );

  const buildFactors = (
    s: Rational,
    t: Rational,
    v: Rational,
  ): [Rational[], Rational[]] => [
    [
      one,
      rAdd(rMul(two, shift), s),
      rAdd(rAdd(shift2, rMul(s, shift)), t),
    ],
    [
      one,
      rSub(rMul(two, shift), s),
      rAdd(rSub(shift2, rMul(s, shift)), v),
    ],
  ];

  const resolve = (m: Rational): [Rational[], Rational[]] | null => {
    const s = rationalSqrt(m);

    if (!s) {
      return null;
    }

    if (s.p === 0n) {
      if (q.p !== 0n) {
        return null;
      }

      const delta = rationalSqrt(
        rSub(rMul(p, p), rMul(four, r)),
      );

      if (!delta) {
        return null;
      }

      return buildFactors(
        zeroRational,
        rDiv(rAdd(p, delta), two),
        rDiv(rSub(p, delta), two),
      );
    }

    const total = rAdd(p, m);
    const difference = rDiv(q, s);

    return buildFactors(
      s,
      rDiv(rSub(total, difference), two),
      rDiv(rAdd(total, difference), two),
    );
  };

  if (q.p === 0n) {
    const direct = resolve(zeroRational);

    if (direct) {
      return direct;
    }

    // The remaining resolvent factor is quadratic.
    const delta = rationalSqrt(rMul(makeRational(16n), r));

    if (delta) {
      const twiceNegativeP = rNeg(rMul(two, p));

      for (const numerator of [
        rAdd(twiceNegativeP, delta),
        rSub(twiceNegativeP, delta),
      ]) {
        const factors = resolve(rDiv(numerator, two));

        if (factors) {
          return factors;
        }
      }
    }

    return null;
  }

  const resolvent = [
    one,
    rMul(two, p),
    rSub(rMul(p, p), rMul(four, r)),
    rNeg(rMul(q, q)),
  ];

  for (const root of rationalRoots(resolvent)) {
    const factors = resolve(root);

    if (factors) {
      return factors;
    }
  }

  return null;
}

function complex(
  re: Decimal.Value = 0,
  im: Decimal.Value = 0,
): Complex {
  return {
    re: new Dec(re),
    im: new Dec(im),
  };
}

function cAdd(a: Complex, b: Complex): Complex {
  return {
    re: a.re.plus(b.re),
    im: a.im.plus(b.im),
  };
}

function cSub(a: Complex, b: Complex): Complex {
  return {
    re: a.re.minus(b.re),
    im: a.im.minus(b.im),
  };
}

function cMul(a: Complex, b: Complex): Complex {
  return {
    re: a.re.mul(b.re).minus(a.im.mul(b.im)),
    im: a.re.mul(b.im).plus(a.im.mul(b.re)),
  };
}

function cScale(a: Complex, scale: Decimal): Complex {
  return {
    re: a.re.mul(scale),
    im: a.im.mul(scale),
  };
}

function cAbs(a: Complex): Decimal {
  return a.re.mul(a.re).plus(a.im.mul(a.im)).sqrt();
}

function cDiv(a: Complex, b: Complex): Complex {
  const denominator = b.re.mul(b.re).plus(b.im.mul(b.im));

  if (denominator.isZero()) {
    throw new CalcError('Math ERROR');
  }

  return {
    re: a.re.mul(b.re).plus(a.im.mul(b.im)).div(denominator),
    im: a.im.mul(b.re).minus(a.re.mul(b.im)).div(denominator),
  };
}

function evaluateComplex(
  coefficients: readonly Complex[],
  z: Complex,
): { value: Complex; derivative: Complex; bound: Decimal } {
  let value = coefficients[0];
  let derivative = complex();
  let bound = cAbs(value);
  const radius = cAbs(z);

  for (let i = 1; i < coefficients.length; i++) {
    derivative = cAdd(cMul(derivative, z), value);
    value = cAdd(cMul(value, z), coefficients[i]);
    bound = bound.mul(radius).plus(cAbs(coefficients[i]));
  }

  return { value, derivative, bound };
}

function relativeResidual(
  coefficients: readonly Complex[],
  root: Complex,
): Decimal {
  const { value, bound } = evaluateComplex(coefficients, root);
  return bound.isZero() ? cAbs(value) : cAbs(value).div(bound);
}

function complexDeflate(
  coefficients: readonly Complex[],
  root: Complex,
): Complex[] {
  const quotient = [coefficients[0]];

  for (let i = 1; i < coefficients.length - 1; i++) {
    quotient.push(
      cAdd(coefficients[i], cMul(root, quotient[i - 1])),
    );
  }

  return quotient;
}

/**
 * Initialize roots at coefficient-derived radii using the upper
 * convex hull of the logarithmic coefficient magnitudes.
 */
function initialGuesses(
  coefficients: readonly Complex[],
): Complex[] {
  const hull: Array<{ index: number; logMagnitude: Decimal }> = [];

  for (let i = 0; i < coefficients.length; i++) {
    const magnitude = cAbs(coefficients[i]);

    if (magnitude.isZero()) {
      continue;
    }

    const point = { index: i, logMagnitude: magnitude.ln() };

    while (hull.length >= 2) {
      const a = hull[hull.length - 2];
      const b = hull[hull.length - 1];

      const slope1 = b.logMagnitude
        .minus(a.logMagnitude)
        .div(b.index - a.index);

      const slope2 = point.logMagnitude
        .minus(b.logMagnitude)
        .div(point.index - b.index);

      if (slope1.gt(slope2)) {
        break;
      }

      hull.pop();
    }

    hull.push(point);
  }

  const guesses: Complex[] = [];
  const twoPi = Dec.acos(-1).mul(2);

  for (let i = 1; i < hull.length; i++) {
    const a = hull[i - 1];
    const b = hull[i];
    const count = b.index - a.index;

    const radius = b.logMagnitude
      .minus(a.logMagnitude)
      .div(count)
      .exp()
      .mul('1.1');

    for (let j = 0; j < count; j++) {
      const theta = twoPi
        .mul(new Dec(j).plus('0.375'))
        .div(count)
        .plus(new Dec(i).mul('0.113'));

      guesses.push({
        re: radius.mul(theta.cos()),
        im: radius.mul(theta.sin()),
      });
    }
  }

  return guesses;
}

function aberthEhrlich(
  coefficients: readonly Complex[],
): Complex[] {
  let roots = initialGuesses(coefficients);
  const tolerance = new Dec('1e-37');

  for (let iteration = 0; iteration < 1024; iteration++) {
    let converged = true;

    const next = roots.map((z, index) => {
      const { value, derivative, bound } = evaluateComplex(
        coefficients,
        z,
      );

      if (cAbs(value).isZero()) {
        return z;
      }

      const radius = Dec.max(cAbs(z), new Dec('1e-1000'));

      let interaction = complex();
      let collision = false;

      for (let j = 0; j < roots.length; j++) {
        if (j === index) {
          continue;
        }

        const difference = cSub(z, roots[j]);

        if (cAbs(difference).isZero()) {
          collision = true;
          break;
        }

        interaction = cAdd(
          interaction,
          cDiv(complex(1), difference),
        );
      }

      if (collision) {
        converged = false;

        return cAdd(
          z,
          complex(
            radius.mul('1e-12').mul(index + 1),
            radius.mul('1e-12'),
          ),
        );
      }

      const denominator = cSub(
        derivative,
        cMul(value, interaction),
      );

      let correction: Complex;

      if (!cAbs(denominator).isZero()) {
        correction = cDiv(value, denominator);
      } else if (!cAbs(derivative).isZero()) {
        correction = cDiv(value, derivative);
      } else {
        converged = false;

        return cAdd(
          z,
          complex(radius.mul('1e-10'), radius.mul('1e-10')),
        );
      }

      const correctionSize = cAbs(correction);
      const maxStep = radius.mul(4);

      if (correctionSize.gt(maxStep)) {
        correction = cScale(
          correction,
          maxStep.div(correctionSize),
        );
      }

      const residual = bound.isZero()
        ? cAbs(value)
        : cAbs(value).div(bound);

      if (
        correctionSize.gt(radius.mul(tolerance)) ||
        residual.gt(tolerance)
      ) {
        converged = false;
      }

      return cSub(z, correction);
    });

    roots = next;

    if (converged) {
      return roots;
    }
  }

  throw new CalcError('Math ERROR', 'Polynomial iteration did not converge');
}

function solveComplexPolynomial(
  coefficients: readonly Complex[],
  cleanMultiplicity: boolean,
): Complex[] {
  const degree = coefficients.length - 1;

  if (degree === 0) {
    return [];
  }

  if (degree === 1) {
    return [cDiv(cScale(coefficients[1], new Dec(-1)), coefficients[0])];
  }

  if (cAbs(coefficients[degree]).isZero()) {
    return [
      complex(),
      ...solveComplexPolynomial(
        coefficients.slice(0, -1),
        cleanMultiplicity,
      ),
    ];
  }

  if (cleanMultiplicity) {
    const derivative = coefficients
      .slice(0, -1)
      .map((coefficient, index) =>
        cScale(coefficient, new Dec(degree - index)),
      );

    const derivativeRoots = solveComplexPolynomial(derivative, true);

    for (const candidate of derivativeRoots) {
      let remainder: readonly Complex[] = coefficients;
      let multiplicity = 0;

      while (
        remainder.length > 1 &&
        relativeResidual(remainder, candidate).lte('1e-42')
      ) {
        remainder = complexDeflate(remainder, candidate);
        multiplicity++;
      }

      if (multiplicity >= 2) {
        return [
          ...Array.from({ length: multiplicity }, () => candidate),
          ...solveComplexPolynomial(remainder, true),
        ];
      }
    }
  }

  return aberthEhrlich(coefficients);
}

/**
 * Retain the calculated precision in the raw root. The formatter
 * applies the calculator model's display precision separately.
 */
function numericalScalar(value: Decimal): Scalar {
  if (!value.isFinite()) {
    throw new CalcError('Math ERROR');
  }

  if (value.isZero()) {
    return scalarZero;
  }

  return {
    kind: 'decimal',
    value: value.toSignificantDigits(40).toString(),
  };
}

function numericalRoots(
  coefficients: readonly Scalar[],
  cleanMultiplicity: boolean,
): Root[] {
  const roots = solveComplexPolynomial(
    coefficients.map(coefficient =>
      complex(scalarToDec(coefficient)),
    ),
    cleanMultiplicity,
  );

  return roots.map(root => {
    const re = numericalScalar(root.re);

    if (root.im.abs().lt('1e-18')) {
      return re;
    }

    return {
      kind: 'complex',
      re,
      im: numericalScalar(root.im),
    };
  });
}

function solveRationalPolynomial(
  coefficients: readonly Rational[],
  ctx: MathContext,
): Root[] {
  const degree = coefficients.length - 1;

  if (degree === 0) {
    return [];
  }

  if (degree === 1) {
    return [
      rationalScalar(
        rDiv(rNeg(coefficients[1]), coefficients[0]),
      ),
    ];
  }

  if (degree === 2) {
    return solveQuadratic(
      rationalScalar(coefficients[0]),
      rationalScalar(coefficients[1]),
      rationalScalar(coefficients[2]),
      ctx,
    );
  }

  const derivative = coefficients
    .slice(0, -1)
    .map((coefficient, index) =>
      rMul(coefficient, makeRational(BigInt(degree - index))),
    );

  // Split repeated factors exactly before invoking numerical iteration.
  const gcd = polynomialGcd(coefficients, derivative);

  if (gcd.length > 1) {
    const quotient = dividePolynomials(coefficients, gcd).quotient;

    return [
      ...solveRationalPolynomial(quotient, ctx),
      ...solveRationalPolynomial(gcd, ctx),
    ];
  }

  const roots = rationalRoots(coefficients);

  if (roots.length > 0) {
    const root = roots[0];
    const { quotient } = syntheticDivide(coefficients, root);

    return [
      rationalScalar(root),
      ...solveRationalPolynomial(quotient, ctx),
    ];
  }

  if (degree === 4) {
    const factors = factorQuartic(coefficients);

    if (factors) {
      return [
        ...solveRationalPolynomial(factors[0], ctx),
        ...solveRationalPolynomial(factors[1], ctx),
      ];
    }
  }

  return numericalRoots(coefficients.map(rationalScalar), false);
}

function solveRoots(
  coefficients: readonly Scalar[],
  ctx: MathContext,
): Root[] {
  if (coefficients.length === 2) {
    return [
      requireScalar(
        valDiv(valNeg(coefficients[1]), coefficients[0], ctx),
      ),
    ];
  }

  if (coefficients.length === 3) {
    return solveQuadratic(
      coefficients[0],
      coefficients[1],
      coefficients[2],
      ctx,
    );
  }

  const exact = coefficients.map(asRational);

  if (exact.every((value): value is Rational => value !== null)) {
    return solveRationalPolynomial(exact, ctx);
  }

  if (scalarToDec(coefficients[coefficients.length - 1]).isZero()) {
    return [
      scalarZero,
      ...solveRoots(coefficients.slice(0, -1), ctx),
    ];
  }

  return numericalRoots(coefficients, true);
}

function realPart(root: Root): Decimal {
  return scalarToDec(root.kind === 'complex' ? root.re : root);
}

function imaginaryPart(root: Root): Decimal {
  return root.kind === 'complex'
    ? scalarToDec(root.im)
    : new Dec(0);
}

export function solvePolynomial(
  coeffs: readonly Scalar[],
  ctx: MathContext,
): PolynomialSolution {
  const degree = coeffs.length - 1;

  if (degree !== 2 && degree !== 3 && degree !== 4) {
    throw new CalcError('Argument ERROR');
  }

  if (scalarToDec(coeffs[0]).isZero()) {
    throw new CalcError('Math ERROR');
  }

  let roots = solveRoots(coeffs, ctx);

  roots.sort((a, b) =>
    realPart(b).cmp(realPart(a)) ||
    imaginaryPart(b).cmp(imaginaryPart(a)),
  );

  if (
    roots.length > 1 &&
    roots.every(root =>
      realPart(root).eq(realPart(roots[0])) &&
      imaginaryPart(root).eq(imaginaryPart(roots[0])),
    )
  ) {
    roots = [roots[0]];
  }

  const extrema: PolynomialSolution['extrema'] = [];

  const addExtremum = (
    kind: 'max' | 'min',
    x: Scalar,
    y: Scalar,
  ): void => {
    extrema.push({
      kind,
      x,
      y,
      xFormatted: formatMathValue(x, ctx, 'exact'),
      yFormatted: formatMathValue(y, ctx, 'exact'),
    });
  };

  const [a, b, c] = coeffs;

  if (degree === 2) {
    const x = requireScalar(
      valDiv(valNeg(b), valMul(integer(2n), a, ctx), ctx),
    );

    const y = requireScalar(
      valSub(
        c,
        valDiv(
          valMul(b, b, ctx),
          valMul(integer(4n), a, ctx),
          ctx,
        ),
        ctx,
      ),
    );

    addExtremum(scalarToDec(a).gt(0) ? 'min' : 'max', x, y);
  }

  if (degree === 3) {
    const derivativeA = requireScalar(valMul(integer(3n), a, ctx));
    const derivativeB = requireScalar(valMul(integer(2n), b, ctx));

    const delta = discriminant(
      derivativeA,
      derivativeB,
      c,
      ctx,
    );

    if (scalarToDec(delta).gt(0)) {
      for (const root of solveQuadratic(
        derivativeA,
        derivativeB,
        c,
        ctx,
      )) {
        const x = requireScalar(root);

        const secondDerivative = requireScalar(
          valAdd(
            valMul(valMul(integer(6n), a, ctx), x, ctx),
            derivativeB,
            ctx,
          ),
        );

        const sign = scalarToDec(secondDerivative).cmp(0);

        if (sign !== 0) {
          addExtremum(
            sign < 0 ? 'max' : 'min',
            x,
            evaluatePolynomial(coeffs, x, ctx),
          );
        }
      }

      extrema.sort((first, second) =>
        scalarToDec(first.x).cmp(scalarToDec(second.x)),
      );
    }
  }

  const labels = ['x₁', 'x₂', 'x₃', 'x₄'];

  return {
    degree,
    roots: roots.map((value, index) => ({
      label: roots.length === 1 ? 'x' : labels[index],
      value,
      formatted: formatMathValue(value, ctx, 'exact'),
    })),
    extrema,
  };
}

