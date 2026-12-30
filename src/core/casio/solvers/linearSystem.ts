import Decimal from 'decimal.js';
import type {
  LinearSystemSolution,
  MathContext,
  Rational,
  Scalar,
} from '../types';
import {
  CalcError,
  decToScalar,
  makeRational,
  rDiv,
  rMul,
  rSub,
  scalarToDec,
} from '../mathKernel';
import { formatMathValue } from '../resultFormatter';

const Dec = Decimal.clone({
  precision: 48,
  rounding: Decimal.ROUND_HALF_UP,
});

const PIVOT_TOLERANCE = new Dec('1e-40');

type EliminationResult =
  | { kind: 'unique'; values: Scalar[] }
  | { kind: 'infinite' | 'none' };

function eliminateRational(
  augmented: Rational[][],
  n: number,
): EliminationResult {
  const pivotColumns: number[] = [];
  let rank = 0;

  for (let column = 0; column < n && rank < n; column++) {
    const pivot = augmented.findIndex(
      (row, index) => index >= rank && row[column].p !== 0n,
    );

    if (pivot < 0) {
      continue;
    }

    [augmented[rank], augmented[pivot]] = [
      augmented[pivot],
      augmented[rank],
    ];

    const divisor = augmented[rank][column];

    for (let j = column; j <= n; j++) {
      augmented[rank][j] = rDiv(augmented[rank][j], divisor);
    }

    for (let i = rank + 1; i < n; i++) {
      const factor = augmented[i][column];

      if (factor.p === 0n) {
        continue;
      }

      for (let j = column; j <= n; j++) {
        augmented[i][j] = rSub(
          augmented[i][j],
          rMul(factor, augmented[rank][j]),
        );
      }
    }

    pivotColumns.push(column);
    rank++;
  }

  for (let i = rank; i < n; i++) {
    if (augmented[i][n].p !== 0n) {
      return { kind: 'none' };
    }
  }

  if (rank < n) {
    return { kind: 'infinite' };
  }

  const solution: Rational[] = Array.from(
    { length: n },
    () => makeRational(0n),
  );

  for (let i = rank - 1; i >= 0; i--) {
    const column = pivotColumns[i];
    let value = augmented[i][n];

    for (let j = column + 1; j < n; j++) {
      value = rSub(
        value,
        rMul(augmented[i][j], solution[j]),
      );
    }

    solution[column] = value;
  }

  return {
    kind: 'unique',
    values: solution.map(value => ({
      kind: 'rational',
      value,
    })),
  };
}

function eliminateDecimal(
  augmented: Decimal[][],
  n: number,
  ctx: MathContext,
): EliminationResult {
  const scales = augmented.map(row =>
    Dec.max(...row.slice(0, n).map(value => value.abs())),
  );

  // Track the magnitude of RHS contributions independently from
  // coefficient scales for augmented-rank detection.
  const rhsScales = augmented.map(row => row[n].abs());

  const pivotColumns: number[] = [];
  let rank = 0;

  for (let column = 0; column < n && rank < n; column++) {
    let pivot = -1;
    let bestRatio = new Dec(0);

    for (let i = rank; i < n; i++) {
      if (scales[i].isZero()) {
        continue;
      }

      const ratio = augmented[i][column].abs().div(scales[i]);

      if (ratio.gt(bestRatio)) {
        bestRatio = ratio;
        pivot = i;
      }
    }

    if (pivot < 0 || bestRatio.lte(PIVOT_TOLERANCE)) {
      continue;
    }

    [augmented[rank], augmented[pivot]] = [
      augmented[pivot],
      augmented[rank],
    ];

    [scales[rank], scales[pivot]] = [
      scales[pivot],
      scales[rank],
    ];

    [rhsScales[rank], rhsScales[pivot]] = [
      rhsScales[pivot],
      rhsScales[rank],
    ];

    const divisor = augmented[rank][column];

    for (let i = rank + 1; i < n; i++) {
      const factor = augmented[i][column].div(divisor);

      if (factor.isZero()) {
        continue;
      }

      augmented[i][column] = new Dec(0);

      for (let j = column + 1; j <= n; j++) {
        augmented[i][j] = augmented[i][j].minus(
          factor.mul(augmented[rank][j]),
        );
      }

      rhsScales[i] = rhsScales[i].plus(
        factor.abs().mul(rhsScales[rank]),
      );
    }

    pivotColumns.push(column);
    rank++;
  }

  for (let i = rank; i < n; i++) {
    const threshold = rhsScales[i].mul(PIVOT_TOLERANCE);

    if (augmented[i][n].abs().gt(threshold)) {
      return { kind: 'none' };
    }
  }

  if (rank < n) {
    return { kind: 'infinite' };
  }

  const solution = Array.from({ length: n }, () => new Dec(0));

  for (let i = rank - 1; i >= 0; i--) {
    const column = pivotColumns[i];
    let value = augmented[i][n];

    for (let j = column + 1; j < n; j++) {
      value = value.minus(augmented[i][j].mul(solution[j]));
    }

    solution[column] = value.div(augmented[i][column]);
  }

  return {
    kind: 'unique',
    values: solution.map(value => decToScalar(value, ctx)),
  };
}

export function solveLinearSystem(
  matrix: readonly (readonly Scalar[])[],
  rhs: readonly Scalar[],
  ctx: MathContext,
): LinearSystemSolution {
  const n = matrix.length;

  if (
    (n !== 2 && n !== 3 && n !== 4) ||
    rhs.length !== n ||
    matrix.some(row => row.length !== n)
  ) {
    throw new CalcError('Dimension ERROR');
  }

  const augmented = matrix.map((row, i) => [...row, rhs[i]]);

  const exact = augmented.every(row =>
    row.every(value => value.kind === 'rational'),
  );

  let result: EliminationResult;

  if (exact) {
    const rationalMatrix = augmented.map(row =>
      row.map(value => {
        if (value.kind !== 'rational') {
          throw new CalcError('Math ERROR');
        }

        return value.value;
      }),
    );

    result = eliminateRational(rationalMatrix, n);
  } else {
    const decimalMatrix = augmented.map(row =>
      row.map(value => new Dec(scalarToDec(value))),
    );

    if (decimalMatrix.some(row => row.some(value => !value.isFinite()))) {
      throw new CalcError('Math ERROR');
    }

    result = eliminateDecimal(decimalMatrix, n, ctx);
  }

  if (result.kind !== 'unique') {
    return {
      kind: result.kind,
      unknowns: n,
      values: [],
    };
  }

  const labels = ['x', 'y', 'z', 't'];

  return {
    kind: 'unique',
    unknowns: n,
    values: result.values.map((value, index) => ({
      label: labels[index],
      value,
      formatted: formatMathValue(value, ctx, 'exact'),
    })),
  };
}

