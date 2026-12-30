import Decimal from 'decimal.js';
import type {
  FormattedResult,
  InequalitySolution,
  MathContext,
  Scalar,
} from '../types';
import {
  CalcError,
  decimalStringToRational,
  makeRational,
  rAdd,
  rMul,
  scalarToDec,
} from '../mathKernel';
import { formatMathValue } from '../resultFormatter';
import { solvePolynomial } from './polynomial';

const Dec = Decimal.clone({
  precision: 48,
  rounding: Decimal.ROUND_HALF_UP,
});

type InequalityOperator = '>' | '<' | '>=' | '<=';

interface RealRoot {
  decimal: Decimal;
  formatted: FormattedResult;
  multiplicity: number;
}

interface Interval {
  lower: RealRoot | null;
  upper: RealRoot | null;
  lowerClosed: boolean;
  upperClosed: boolean;
}

function polynomialSign(
  coefficients: readonly Scalar[],
  x: Decimal,
): number {
  if (coefficients.every(coefficient => coefficient.kind === 'rational')) {
    const point = decimalStringToRational(x.toString());
    let result = makeRational(0n);

    for (const coefficient of coefficients) {
      if (coefficient.kind !== 'rational') {
        throw new CalcError('Math ERROR');
      }

      result = rAdd(rMul(result, point), coefficient.value);
    }

    return result.p < 0n ? -1 : result.p > 0n ? 1 : 0;
  }

  const result = coefficients.reduce<Decimal>(
    (value, coefficient) =>
      value.mul(x).plus(scalarToDec(coefficient)),
    new Dec(0),
  );

  return result.cmp(0);
}

function intervalSample(
  lower: RealRoot | null,
  upper: RealRoot | null,
): Decimal {
  if (!lower && !upper) {
    return new Dec(0);
  }

  if (!lower && upper) {
    return upper.decimal.minus(
      Dec.max(1, upper.decimal.abs()),
    );
  }

  if (lower && !upper) {
    return lower.decimal.plus(
      Dec.max(1, lower.decimal.abs()),
    );
  }

  if (lower && upper) {
    return lower.decimal.plus(
      upper.decimal.minus(lower.decimal).div(2),
    );
  }

  throw new CalcError('Math ERROR');
}

function intervalDisplay(interval: Interval): string {
  const { lower, upper, lowerClosed, upperClosed } = interval;

  if (
    lower && upper &&
    lower.decimal.eq(upper.decimal) &&
    lowerClosed && upperClosed
  ) {
    return `x = ${lower.formatted.displayText}`;
  }

  if (!lower && upper) {
    return `x ${upperClosed ? '≤' : '<'} ${upper.formatted.displayText}`;
  }

  if (lower && !upper) {
    return `${lower.formatted.displayText} ${lowerClosed ? '≤' : '<'} x`;
  }

  if (lower && upper) {
    return [
      lower.formatted.displayText,
      lowerClosed ? '≤' : '<',
      'x',
      upperClosed ? '≤' : '<',
      upper.formatted.displayText,
    ].join(' ');
  }

  return 'All Real Numbers';
}

function intervalLatex(interval: Interval): string {
  const { lower, upper, lowerClosed, upperClosed } = interval;

  if (
    lower && upper &&
    lower.decimal.eq(upper.decimal) &&
    lowerClosed && upperClosed
  ) {
    return `x = ${lower.formatted.latex}`;
  }

  if (!lower && upper) {
    return `x ${upperClosed ? '\\le' : '<'} ${upper.formatted.latex}`;
  }

  if (lower && !upper) {
    return `${lower.formatted.latex} ${lowerClosed ? '\\le' : '<'} x`;
  }

  if (lower && upper) {
    return (
      `${lower.formatted.latex} ` +
      `${lowerClosed ? '\\le' : '<'} x ` +
      `${upperClosed ? '\\le' : '<'} ${upper.formatted.latex}`
    );
  }

  return 'x\\in\\mathbb{R}';
}

export function solvePolynomialInequality(
  coeffs: readonly Scalar[],
  op: InequalityOperator,
  ctx: MathContext,
): InequalitySolution {
  const solution = solvePolynomial(coeffs, ctx);
  const includeRoots = op === '>=' || op === '<=';
  const seekPositive = op === '>' || op === '>=';

  const realRoots: RealRoot[] = [];

  for (const root of solution.roots) {
    const value = root.value;

    if (value.kind === 'vector' || value.kind === 'matrix') {
      continue;
    }

    if (
      value.kind === 'complex' &&
      !scalarToDec(value.im).isZero()
    ) {
      continue;
    }

    const scalar = value.kind === 'complex' ? value.re : value;

    realRoots.push({
      decimal: new Dec(scalarToDec(scalar)),
      formatted: formatMathValue(scalar, ctx, 'exact'),
      multiplicity: solution.roots.length === 1
        ? solution.degree
        : 1,
    });
  }

  realRoots.sort((a, b) => a.decimal.cmp(b.decimal));

  const roots: RealRoot[] = [];

  for (const root of realRoots) {
    const previous = roots[roots.length - 1];

    if (previous && previous.decimal.eq(root.decimal)) {
      previous.multiplicity += root.multiplicity;
    } else {
      roots.push({ ...root });
    }
  }

  const count = roots.length;

  // Even cells represent open intervals; odd cells represent roots.
  const valid = Array.from({ length: 2 * count + 1 }, () => false);
  const leadingSign = scalarToDec(coeffs[0]).cmp(0);

  let signFromMultiplicity = leadingSign;

  for (let i = count; i >= 0; i--) {
    const lower = i === 0 ? null : roots[i - 1];
    const upper = i === count ? null : roots[i];
    const x = intervalSample(lower, upper);

    let sign = polynomialSign(coeffs, x);

    if (sign === 0) {
      // The sample may round onto a root when two endpoints are close.
      sign = signFromMultiplicity;
    }

    valid[2 * i] = seekPositive ? sign > 0 : sign < 0;

    if (i > 0) {
      valid[2 * i - 1] = includeRoots;

      if (roots[i - 1].multiplicity % 2 === 1) {
        signFromMultiplicity = -signFromMultiplicity;
      }
    }
  }

  if (valid.every(Boolean)) {
    return {
      kind: 'all',
      displayLines: ['All Real Numbers'],
      latex: 'x\\in\\mathbb{R}',
    };
  }

  if (valid.every(value => !value)) {
    return {
      kind: 'none',
      displayLines: ['No Solution'],
      latex: '\\varnothing',
    };
  }

  const intervals: Interval[] = [];
  let cell = 0;

  while (cell < valid.length) {
    if (!valid[cell]) {
      cell++;
      continue;
    }

    const first = cell;

    while (cell + 1 < valid.length && valid[cell + 1]) {
      cell++;
    }

    const last = cell;

    const lower = first === 0
      ? null
      : roots[Math.floor((first - 1) / 2)];

    const upper = last === valid.length - 1
      ? null
      : roots[Math.floor(last / 2)];

    intervals.push({
      lower,
      upper,
      lowerClosed: first % 2 === 1,
      upperClosed: last % 2 === 1,
    });

    cell++;
  }

  return {
    kind: 'intervals',
    displayLines: [intervals.map(intervalDisplay).join(', ')],
    latex: intervals
      .map(intervalLatex)
      .join('\\quad\\text{or}\\quad '),
  };
}

