import Decimal from 'decimal.js';
import type { MathContext, Scalar } from '../types';
import {
  CalcError,
  createDefaultContext,
  decToScalar,
  rAdd,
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
  valNeg,
  valSqrt,
  valSub,
} from '../mathKernel';

const Dec = Decimal.clone({
  precision: 48,
  rounding: Decimal.ROUND_HALF_UP,
});

const DEFAULT_CONTEXT = createDefaultContext('fx580vnx');

type Matrix = readonly (readonly Scalar[])[];
type Vector = readonly Scalar[];

function add(a: Scalar, b: Scalar, ctx: MathContext): Scalar {
  if (a.kind === 'rational' && b.kind === 'rational') {
    return {
      kind: 'rational',
      value: rAdd(a.value, b.value),
    };
  }

  return requireScalar(valAdd(a, b, ctx));
}

function sub(a: Scalar, b: Scalar, ctx: MathContext): Scalar {
  if (a.kind === 'rational' && b.kind === 'rational') {
    return {
      kind: 'rational',
      value: rSub(a.value, b.value),
    };
  }

  return requireScalar(valSub(a, b, ctx));
}

function mul(a: Scalar, b: Scalar, ctx: MathContext): Scalar {
  if (a.kind === 'rational' && b.kind === 'rational') {
    return {
      kind: 'rational',
      value: rMul(a.value, b.value),
    };
  }

  return requireScalar(valMul(a, b, ctx));
}

function div(a: Scalar, b: Scalar, ctx: MathContext): Scalar {
  if (a.kind === 'rational' && b.kind === 'rational') {
    return {
      kind: 'rational',
      value: rDiv(a.value, b.value),
    };
  }

  return requireScalar(valDiv(a, b, ctx));
}

function isZero(value: Scalar): boolean {
  return value.kind === 'rational'
    ? value.value.p === 0n
    : scalarToDec(value).isZero();
}

function matrixDimensions(matrix: Matrix): [number, number] {
  const rows = matrix.length;
  const columns = matrix[0]?.length ?? 0;

  if (
    rows < 1 ||
    rows > 4 ||
    columns < 1 ||
    columns > 4 ||
    matrix.some(row => row.length !== columns)
  ) {
    throw new CalcError('Dimension ERROR');
  }

  return [rows, columns];
}

function squareDimension(matrix: Matrix): number {
  const [rows, columns] = matrixDimensions(matrix);

  if (rows !== columns) {
    throw new CalcError('Dimension ERROR');
  }

  return rows;
}

function sameMatrixDimensions(a: Matrix, b: Matrix): void {
  const [aRows, aColumns] = matrixDimensions(a);
  const [bRows, bColumns] = matrixDimensions(b);

  if (aRows !== bRows || aColumns !== bColumns) {
    throw new CalcError('Dimension ERROR');
  }
}

function vectorDimension(vector: Vector): number {
  if (vector.length !== 2 && vector.length !== 3) {
    throw new CalcError('Dimension ERROR');
  }

  return vector.length;
}

function sameVectorDimension(a: Vector, b: Vector): number {
  const dimension = vectorDimension(a);

  if (dimension !== vectorDimension(b)) {
    throw new CalcError('Dimension ERROR');
  }

  return dimension;
}

function pivotRow(
  matrix: Matrix,
  start: number,
  column: number,
): number {
  let best = start;
  let bestMagnitude = scalarToDec(matrix[start][column]).abs();

  for (let i = start + 1; i < matrix.length; i++) {
    const magnitude = scalarToDec(matrix[i][column]).abs();

    if (magnitude.gt(bestMagnitude)) {
      best = i;
      bestMagnitude = magnitude;
    }
  }

  return best;
}

export function matAdd(
  a: Matrix,
  b: Matrix,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar[][] {
  sameMatrixDimensions(a, b);

  return a.map((row, i) =>
    row.map((value, j) => add(value, b[i][j], ctx)),
  );
}

export function matSub(
  a: Matrix,
  b: Matrix,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar[][] {
  sameMatrixDimensions(a, b);

  return a.map((row, i) =>
    row.map((value, j) => sub(value, b[i][j], ctx)),
  );
}

export function matMul(
  a: Matrix,
  b: Matrix,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar[][] {
  const [aRows, aColumns] = matrixDimensions(a);
  const [bRows, bColumns] = matrixDimensions(b);

  if (aColumns !== bRows) {
    throw new CalcError('Dimension ERROR');
  }

  return Array.from({ length: aRows }, (_, i) =>
    Array.from({ length: bColumns }, (_, j) => {
      let value = scalarZero;

      for (let k = 0; k < aColumns; k++) {
        value = add(value, mul(a[i][k], b[k][j], ctx), ctx);
      }

      return value;
    }),
  );
}

export function matScale(
  matrix: Matrix,
  factor: Scalar,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar[][] {
  matrixDimensions(matrix);

  return matrix.map(row =>
    row.map(value => mul(value, factor, ctx)),
  );
}

export function matTranspose(matrix: Matrix): Scalar[][] {
  const [rows, columns] = matrixDimensions(matrix);

  return Array.from({ length: columns }, (_, j) =>
    Array.from({ length: rows }, (_, i) => matrix[i][j]),
  );
}

export function matIdentity(n: number): Scalar[][] {
  if (!Number.isInteger(n) || n < 1 || n > 4) {
    throw new CalcError('Dimension ERROR');
  }

  return Array.from({ length: n }, (_, i) =>
    Array.from(
      { length: n },
      (_, j) => i === j ? scalarOne : scalarZero,
    ),
  );
}

export function matDet(
  matrix: Matrix,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar {
  const n = squareDimension(matrix);

  if (n === 1) {
    return matrix[0][0];
  }

  const work = matrix.map(row => [...row]);

  let previousPivot = scalarOne;
  let negative = false;

  // Fraction-free Bareiss elimination with row pivoting.
  for (let k = 0; k < n - 1; k++) {
    const pivot = pivotRow(work, k, k);

    if (isZero(work[pivot][k])) {
      return scalarZero;
    }

    if (pivot !== k) {
      [work[k], work[pivot]] = [work[pivot], work[k]];
      negative = !negative;
    }

    const currentPivot = work[k][k];

    for (let i = k + 1; i < n; i++) {
      for (let j = k + 1; j < n; j++) {
        const numerator = sub(
          mul(work[i][j], currentPivot, ctx),
          mul(work[i][k], work[k][j], ctx),
          ctx,
        );

        work[i][j] = div(numerator, previousPivot, ctx);
      }

      work[i][k] = scalarZero;
    }

    previousPivot = currentPivot;
  }

  const determinant = work[n - 1][n - 1];

  return negative
    ? requireScalar(valNeg(determinant))
    : determinant;
}

export function matInverse(
  matrix: Matrix,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar[][] {
  const n = squareDimension(matrix);
  const identity = matIdentity(n);

  const augmented = matrix.map((row, i) => [
    ...row,
    ...identity[i],
  ]);

  for (let column = 0; column < n; column++) {
    const pivot = pivotRow(augmented, column, column);

    if (isZero(augmented[pivot][column])) {
      throw new CalcError('Math ERROR', 'Singular matrix');
    }

    [augmented[pivot], augmented[column]] = [
      augmented[column],
      augmented[pivot],
    ];

    const divisor = augmented[column][column];

    for (let j = 0; j < 2 * n; j++) {
      augmented[column][j] = div(
        augmented[column][j],
        divisor,
        ctx,
      );
    }

    augmented[column][column] = scalarOne;

    for (let i = 0; i < n; i++) {
      if (i === column) {
        continue;
      }

      const factor = augmented[i][column];

      if (isZero(factor)) {
        continue;
      }

      for (let j = 0; j < 2 * n; j++) {
        augmented[i][j] = sub(
          augmented[i][j],
          mul(factor, augmented[column][j], ctx),
          ctx,
        );
      }

      augmented[i][column] = scalarZero;
    }
  }

  return augmented.map(row => row.slice(n));
}

export function vecAdd(
  u: Vector,
  v: Vector,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar[] {
  sameVectorDimension(u, v);
  return u.map((value, i) => add(value, v[i], ctx));
}

export function vecSub(
  u: Vector,
  v: Vector,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar[] {
  sameVectorDimension(u, v);
  return u.map((value, i) => sub(value, v[i], ctx));
}

export function vecScale(
  vector: Vector,
  factor: Scalar,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar[] {
  vectorDimension(vector);
  return vector.map(value => mul(value, factor, ctx));
}

export function vecDot(
  u: Vector,
  v: Vector,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar {
  sameVectorDimension(u, v);

  let result = scalarZero;

  for (let i = 0; i < u.length; i++) {
    result = add(result, mul(u[i], v[i], ctx), ctx);
  }

  return result;
}

export function vecCross(
  u: Vector,
  v: Vector,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar[] {
  if (sameVectorDimension(u, v) !== 3) {
    throw new CalcError('Dimension ERROR');
  }

  return [
    sub(mul(u[1], v[2], ctx), mul(u[2], v[1], ctx), ctx),
    sub(mul(u[2], v[0], ctx), mul(u[0], v[2], ctx), ctx),
    sub(mul(u[0], v[1], ctx), mul(u[1], v[0], ctx), ctx),
  ];
}

export function vecAbs(
  vector: Vector,
  ctx: MathContext = DEFAULT_CONTEXT,
): Scalar {
  return requireScalar(
    valSqrt(vecDot(vector, vector, ctx), ctx),
  );
}

export function vecAngle(
  u: Vector,
  v: Vector,
  ctx: MathContext,
): Scalar {
  const dimension = sameVectorDimension(u, v);

  const a = u.map(value => new Dec(scalarToDec(value)));
  const b = v.map(value => new Dec(scalarToDec(value)));

  const aScale = Dec.max(...a.map(value => value.abs()));
  const bScale = Dec.max(...b.map(value => value.abs()));

  if (aScale.isZero() || bScale.isZero()) {
    throw new CalcError('Math ERROR');
  }

  // Independent scaling keeps dot and cross products well-conditioned.
  const x = a.map(value => value.div(aScale));
  const y = b.map(value => value.div(bScale));

  let dot = new Dec(0);

  for (let i = 0; i < dimension; i++) {
    dot = dot.plus(x[i].mul(y[i]));
  }

  let crossMagnitude: Decimal;

  if (dimension === 2) {
    crossMagnitude = x[0].mul(y[1])
      .minus(x[1].mul(y[0]))
      .abs();
  } else {
    const crossX = x[1].mul(y[2]).minus(x[2].mul(y[1]));
    const crossY = x[2].mul(y[0]).minus(x[0].mul(y[2]));
    const crossZ = x[0].mul(y[1]).minus(x[1].mul(y[0]));

    crossMagnitude = crossX.mul(crossX)
      .plus(crossY.mul(crossY))
      .plus(crossZ.mul(crossZ))
      .sqrt();
  }

  let angle = Dec.atan2(crossMagnitude, dot);

  if (ctx.angleUnit === 'DEG') {
    angle = angle.mul(180).div(Dec.acos(-1));
  } else if (ctx.angleUnit === 'GRAD') {
    angle = angle.mul(200).div(Dec.acos(-1));
  }

  return decToScalar(angle, ctx);
}

export function vecUnit(
  vector: Vector,
  ctx: MathContext,
): Scalar[] {
  const magnitude = vecAbs(vector, ctx);

  if (isZero(magnitude)) {
    throw new CalcError('Math ERROR');
  }

  return vector.map(value => div(value, magnitude, ctx));
}

