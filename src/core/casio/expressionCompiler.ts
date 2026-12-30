import Decimal from 'decimal.js';
import type {
  BaseNRadix,
  CalculatorMemory,
  MathContext,
  MathNode,
  MathValue,
  Scalar,
  Slot,
  VariableName,
} from './types';

import {
  CalcError,
  decToScalar,
  decimalStringToRational,
  isScalar,
  makeRational,
  normalizeScalar,
  requireScalar,
  scalarFromNumber,
  scalarOne,
  scalarToDec,
  scalarZero,
  valAbs,
  valAcos,
  valAdd,
  valArg,
  valAsin,
  valAtan,
  valComplexPolar,
  valConjg,
  valCos,
  valDiv,
  valFact,
  valGcd,
  valImP,
  valLcm,
  valLn,
  valLog10,
  valLogBase,
  valMul,
  valNcr,
  valNeg,
  valNpr,
  valNthRoot,
  valPol,
  valPow,
  valRec,
  valReP,
  valSin,
  valSqrt,
  valSub,
  valTan,
} from './mathKernel';

const Dec = Decimal.clone({
  precision: 48,
  rounding: Decimal.ROUND_HALF_UP,
});

type ScalarFunction = (x: Scalar) => Scalar;
type Overrides = Partial<Record<VariableName, Scalar>>;

export interface CalculusHooks {
  integral?: (
    fn: ScalarFunction,
    lower: Scalar,
    upper: Scalar,
    ctx: MathContext,
  ) => Scalar;

  derivative?: (
    fn: ScalarFunction,
    point: Scalar,
    ctx: MathContext,
  ) => Scalar;

  sum?: (
    fn: ScalarFunction,
    lower: Scalar,
    upper: Scalar,
    ctx: MathContext,
  ) => Scalar;

  product?: (
    fn: ScalarFunction,
    lower: Scalar,
    upper: Scalar,
    ctx: MathContext,
  ) => Scalar;
}

type Evaluate = (
  ctx: MathContext,
  mem: CalculatorMemory,
  overrides?: Overrides,
  calculusHooks?: CalculusHooks,
) => MathValue;

export interface CompiledExpr {
  (
    ctx: MathContext,
    mem: CalculatorMemory,
    overrides?: Overrides,
    calculusHooks?: CalculusHooks,
  ): MathValue;

  readonly variables: readonly VariableName[];
  readonly evaluate: Evaluate;
  readonly evaluateResidual: Evaluate;
}

interface EvaluationState {
  ctx: MathContext;
  mem: CalculatorMemory;
  overrides: Overrides;
  calculusHooks?: CalculusHooks;
  equalityMode: 'verify' | 'residual';
}

type Expression = (state: EvaluationState) => MathValue;

type Token =
  | { kind: 'number'; text: string }
  | { kind: 'symbol'; text: string }
  | { kind: 'atom'; evaluate: Expression }
  | { kind: 'power'; evaluate: Expression };

const VARIABLE_NAMES: readonly VariableName[] = [
  'A', 'B', 'C', 'D', 'E', 'F', 'x', 'y', 'z', 'M',
];

const VARIABLE_SET = new Set<string>(VARIABLE_NAMES);

const MATRIX_NAMES = [
  'MatA', 'MatB', 'MatC', 'MatD', 'MatAns',
] as const;

const VECTOR_NAMES = [
  'VctA', 'VctB', 'VctC', 'VctD', 'VctAns',
] as const;

type MatrixName = typeof MATRIX_NAMES[number];
type VectorName = typeof VECTOR_NAMES[number];

function isMatrixName(name: string): name is MatrixName {
  return (MATRIX_NAMES as readonly string[]).includes(name);
}

function isVectorName(name: string): name is VectorName {
  return (VECTOR_NAMES as readonly string[]).includes(name);
}

const FUNCTION_ARITY: Readonly<Record<string, number>> = {
  sin: 1,
  cos: 1,
  tan: 1,
  asin: 1,
  acos: 1,
  atan: 1,
  sinh: 1,
  cosh: 1,
  tanh: 1,
  asinh: 1,
  acosh: 1,
  atanh: 1,
  sqrt: 1,
  cbrt: 1,
  exp: 1,
  ln: 1,
  log: 1,
  Abs: 1,
  Arg: 1,
  Conjg: 1,
  ReP: 1,
  ImP: 1,
  Det: 1,
  Trn: 1,
  DotP: 2,
  Angle: 2,
  UnitV: 1,
  Pol: 2,
  Rec: 2,
  GCD: 2,
  LCM: 2,
  Int: 1,
  Intg: 1,
  Rnd: 1,
  RanInt: 2,
  nPr: 2,
  nCr: 2,
  root: 2,
  logBase: 2,
};

const FUNCTION_NAMES = new Set(Object.keys(FUNCTION_ARITY));

const ALIASES: Readonly<Record<string, string>> = {
  'sin⁻¹': 'asin',
  'cos⁻¹': 'acos',
  'tan⁻¹': 'atan',
  'sin^-1': 'asin',
  'cos^-1': 'acos',
  'tan^-1': 'atan',
  'arcsin': 'asin',
  'arccos': 'acos',
  'arctan': 'atan',
  '√': 'sqrt',
  '∛': 'cbrt',
  'abs': 'Abs',
  'arg': 'Arg',
  'conj': 'Conjg',
  'det': 'Det',
  'transpose': 'Trn',
  'gcd': 'GCD',
  'lcm': 'LCM',
  'pol': 'Pol',
  'rec': 'Rec',
  'floor': 'Intg',
  'pi': 'π',
  'ℯ': 'e',
  'ⅈ': 'i',
  '×': '*',
  '·': '*',
  '∙': '*',
  '÷': '/',
  '−': '-',
  '–': '-',
  '−¹': '⁻¹',
  '(-)': '-',
  '⁻': '-',
  '＝': '=',
};

const NAMED_TOKENS = Array.from(new Set([
  ...Object.keys(FUNCTION_ARITY),
  ...Object.keys(ALIASES),
  ...MATRIX_NAMES,
  ...VECTOR_NAMES,
  ...VARIABLE_NAMES,
  'PreAns',
  'Ans',
  'Ran#',
  'AND',
  'OR',
  'XOR',
  'XNOR',
  'NOT',
  'π',
  'e',
  'i',
  '²',
  '³',
  '⁻¹',
  '°',
])).sort((a, b) => b.length - a.length);

function lexText(text: string, radix: BaseNRadix): Token[] {
  const tokens: Token[] = [];
  let offset = 0;

  while (offset < text.length) {
    const remaining = text.slice(offset);

    const whitespace = remaining.match(/^\s+/);

    if (whitespace) {
      offset += whitespace[0].length;
      continue;
    }

    const explicitBase = remaining.match(
      /^0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)/,
    );

    if (explicitBase) {
      tokens.push({ kind: 'number', text: explicitBase[0] });
      offset += explicitBase[0].length;
      continue;
    }

    const hex = radix === 'HEX'
      ? remaining.match(/^[0-9A-Fa-f]+/)
      : null;

    const longerName = NAMED_TOKENS.find(name =>
      name.length > 1 &&
      remaining.startsWith(name) &&
      !VARIABLE_SET.has(name),
    );

    if (hex && !longerName) {
      tokens.push({ kind: 'number', text: hex[0] });
      offset += hex[0].length;
      continue;
    }

    const number = remaining.match(
      /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/,
    );

    if (number) {
      tokens.push({ kind: 'number', text: number[0] });
      offset += number[0].length;
      continue;
    }

    const name = NAMED_TOKENS.find(candidate =>
      remaining.startsWith(candidate),
    );

    if (name) {
      tokens.push({
        kind: 'symbol',
        text: ALIASES[name] ?? name,
      });

      offset += name.length;
      continue;
    }

    const character = remaining[0];

    if ('+-*/^!%(),=∠'.includes(character)) {
      tokens.push({ kind: 'symbol', text: character });
      offset++;
      continue;
    }

    throw new CalcError(
      'Syntax ERROR',
      `Unexpected token "${character}"`,
    );
  }

  return tokens;
}

function numberLiteral(
  text: string,
  ctx: MathContext,
): Scalar {
  if (/^0[xXbBoO]/.test(text)) {
    return normalizeScalar({
      kind: 'rational',
      value: makeRational(BigInt(text)),
    }, ctx);
  }

  if (ctx.baseRadix !== 'DEC') {
    const radix = ctx.baseRadix === 'HEX'
      ? 16
      : ctx.baseRadix === 'OCT' ? 8 : 2;

    const pattern =
      radix === 16 ? /^[0-9a-fA-F]+$/ :
        radix === 8 ? /^[0-7]+$/ : /^[01]+$/;

    if (!pattern.test(text)) {
      throw new CalcError('Syntax ERROR', 'Invalid base-N digit');
    }

    const prefix = radix === 16 ? '0x' : radix === 8 ? '0o' : '0b';
    const integer = BigInt(prefix + text);

    if (integer > 0xffff_ffffn) {
      throw new CalcError('Math ERROR');
    }

    return {
      kind: 'rational',
      value: makeRational(BigInt.asIntN(32, integer)),
    };
  }

  return normalizeScalar({
    kind: 'rational',
    value: decimalStringToRational(text),
  }, ctx);
}

function lookupSymbol(name: string, state: EvaluationState): MathValue {
  const { ctx, mem, overrides } = state;

  if (VARIABLE_SET.has(name)) {
    const variable = name as VariableName;

    return overrides[variable] ?? mem.variables[variable];
  }

  switch (name) {
    case 'Ans':
      return mem.ans;

    case 'PreAns':
      return mem.preAns;

    case 'π':
      return {
        kind: 'piMultiple',
        coefficient: makeRational(1n),
      };

    case 'e':
      return decToScalar(new Dec(1).exp(), ctx);

    case 'i':
      return {
        kind: 'complex',
        re: scalarZero,
        im: scalarOne,
      };

    case 'Ran#':
      return {
        kind: 'rational',
        value: makeRational(
          BigInt(Math.floor(Math.random() * 1_000)),
          1_000n,
        ),
      };
  }

  if (isMatrixName(name)) {
    const rows = mem.matrices[name];

    if (rows === null) {
      throw new CalcError('Dimension ERROR', `${name} is undefined`);
    }

    return { kind: 'matrix', rows };
  }

  if (isVectorName(name)) {
    const values = mem.vectors[name];

    if (values === null) {
      throw new CalcError('Dimension ERROR', `${name} is undefined`);
    }

    return { kind: 'vector', values };
  }

  throw new CalcError('Syntax ERROR', `Unknown symbol ${name}`);
}

function integerValue(value: MathValue): bigint {
  const scalar = requireScalar(value);

  if (scalar.kind === 'rational' && scalar.value.q === 1n) {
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

function bitwiseOperand(value: MathValue): bigint {
  const integer = integerValue(value);

  if (integer < -0x8000_0000n || integer > 0xffff_ffffn) {
    throw new CalcError('Math ERROR');
  }

  return BigInt.asIntN(32, integer);
}

function bitwiseResult(value: bigint): Scalar {
  return {
    kind: 'rational',
    value: makeRational(BigInt.asIntN(32, value)),
  };
}

function requireVector(value: MathValue): readonly Scalar[] {
  if (value.kind !== 'vector' || value.values.length === 0) {
    throw new CalcError('Argument ERROR', 'Vector required');
  }

  return value.values;
}

function vectorDot(
  a: MathValue,
  b: MathValue,
  ctx: MathContext,
): Scalar {
  const x = requireVector(a);
  const y = requireVector(b);

  if (x.length !== y.length) {
    throw new CalcError('Dimension ERROR');
  }

  let result: MathValue = scalarZero;

  for (let i = 0; i < x.length; i++) {
    result = valAdd(result, valMul(x[i], y[i], ctx), ctx);
  }

  return requireScalar(result);
}

function determinant(
  rows: readonly (readonly Scalar[])[],
  ctx: MathContext,
): Scalar {
  const size = rows.length;

  if (
    size === 0 ||
    size > 4 ||
    rows.some(row => row.length !== size)
  ) {
    throw new CalcError('Dimension ERROR');
  }

  if (size === 1) {
    return rows[0][0];
  }

  let result: MathValue = scalarZero;

  for (let column = 0; column < size; column++) {
    const minor = rows.slice(1).map(row =>
      row.filter((_, index) => index !== column),
    );

    const term = valMul(
      rows[0][column],
      determinant(minor, ctx),
      ctx,
    );

    result = column % 2 === 0
      ? valAdd(result, term, ctx)
      : valSub(result, term, ctx);
  }

  return requireScalar(result);
}

function valuesEqual(a: MathValue, b: MathValue): boolean {
  if (isScalar(a) && isScalar(b)) {
    if (a.kind === 'rational' && b.kind === 'rational') {
      return a.value.p * b.value.q === b.value.p * a.value.q;
    }

    return scalarToDec(a).eq(scalarToDec(b));
  }

  if (a.kind === 'complex' || b.kind === 'complex') {
    if (
      a.kind === 'vector' || a.kind === 'matrix' ||
      b.kind === 'vector' || b.kind === 'matrix'
    ) {
      return false;
    }

    return (
      valuesEqual(valReP(a), valReP(b)) &&
      valuesEqual(valImP(a), valImP(b))
    );
  }

  if (a.kind === 'vector' && b.kind === 'vector') {
    return (
      a.values.length === b.values.length &&
      a.values.every((value, i) => valuesEqual(value, b.values[i]))
    );
  }

  if (a.kind === 'matrix' && b.kind === 'matrix') {
    return (
      a.rows.length === b.rows.length &&
      a.rows.every((row, i) =>
        row.length === b.rows[i].length &&
        row.every((value, j) => valuesEqual(value, b.rows[i][j])),
      )
    );
  }

  return false;
}

function randomInteger(
  lower: MathValue,
  upper: MathValue,
): Scalar {
  const min = integerValue(lower);
  const max = integerValue(upper);

  if (
    min > max ||
    min < -999_999_999n ||
    max > 999_999_999n
  ) {
    throw new CalcError('Argument ERROR');
  }

  const span = Number(max - min + 1n);

  return {
    kind: 'rational',
    value: makeRational(
      min + BigInt(Math.floor(Math.random() * span)),
    ),
  };
}

function roundForDisplay(value: MathValue, ctx: MathContext): Scalar {
  const d = new Dec(scalarToDec(requireScalar(value)));
  const spec = ctx.numberFormat;

  switch (spec.kind) {
    case 'fix':
      return decToScalar(
        d.toDecimalPlaces(Math.max(0, Math.min(9, spec.digits))),
        ctx,
      );

    case 'sci':
      return decToScalar(
        d.toSignificantDigits(
          spec.digits === 0
            ? 10
            : Math.max(1, Math.min(10, spec.digits)),
        ),
        ctx,
      );

    case 'norm':
      return decToScalar(
        d.toSignificantDigits(ctx.model === 'fx580vnx' ? 10 : 12),
        ctx,
      );
  }
}

function callFunction(
  name: string,
  args: readonly MathValue[],
  state: EvaluationState,
): MathValue {
  const { ctx, mem } = state;

  if (args.length !== FUNCTION_ARITY[name]) {
    throw new CalcError('Argument ERROR', `${name} argument count`);
  }

  const a = args[0];
  const b = args[1];

  switch (name) {
    case 'sin':
      return valSin(a, ctx);

    case 'cos':
      return valCos(a, ctx);

    case 'tan':
      return valTan(a, ctx);

    case 'asin':
      return valAsin(a, ctx);

    case 'acos':
      return valAcos(a, ctx);

    case 'atan':
      return valAtan(a, ctx);

    case 'sqrt':
      return valSqrt(a, ctx);

    case 'cbrt':
      return valNthRoot(scalarFromNumber(3), a, ctx);

    case 'root':
      return valNthRoot(a, b, ctx);

    case 'exp':
      return decToScalar(
        scalarToDec(requireScalar(a)).exp(),
        ctx,
      );

    case 'sinh':
      return decToScalar(
        scalarToDec(requireScalar(a)).sinh(),
        ctx,
      );

    case 'cosh':
      return decToScalar(
        scalarToDec(requireScalar(a)).cosh(),
        ctx,
      );

    case 'tanh':
      return decToScalar(
        scalarToDec(requireScalar(a)).tanh(),
        ctx,
      );

    case 'asinh':
      return decToScalar(
        scalarToDec(requireScalar(a)).asinh(),
        ctx,
      );

    case 'acosh':
      return decToScalar(
        scalarToDec(requireScalar(a)).acosh(),
        ctx,
      );

    case 'atanh':
      return decToScalar(
        scalarToDec(requireScalar(a)).atanh(),
        ctx,
      );

    case 'ln':
      return valLn(a, ctx);

    case 'log':
      return valLog10(a, ctx);

    case 'logBase':
      return valLogBase(a, b, ctx);

    case 'Abs':
      return valAbs(a, ctx);

    case 'Arg':
      return valArg(a, ctx);

    case 'Conjg':
      return valConjg(a);

    case 'ReP':
      return valReP(a);

    case 'ImP':
      return valImP(a);

    case 'GCD':
      return valGcd(a, b, ctx);

    case 'LCM':
      return valLcm(a, b, ctx);

    case 'nPr':
      return valNpr(a, b, ctx);

    case 'nCr':
      return valNcr(a, b, ctx);

    case 'Pol':
    case 'Rec': {
      const result = name === 'Pol'
        ? valPol(a, b, ctx)
        : valRec(a, b, ctx);

      if (result.kind === 'vector' && result.values.length === 2) {
        mem.variables.x = result.values[0];
        mem.variables.y = result.values[1];
      }

      return result;
    }

    case 'Int':
      return decToScalar(
        scalarToDec(requireScalar(a)).trunc(),
        ctx,
      );

    case 'Intg':
      return decToScalar(
        scalarToDec(requireScalar(a)).floor(),
        ctx,
      );

    case 'Rnd':
      return roundForDisplay(a, ctx);

    case 'RanInt':
      return randomInteger(a, b);

    case 'Det':
      if (a.kind !== 'matrix') {
        throw new CalcError('Argument ERROR');
      }

      return determinant(a.rows, ctx);

    case 'Trn': {
      if (
        a.kind !== 'matrix' ||
        a.rows.length === 0 ||
        a.rows[0].length === 0 ||
        a.rows.some(row => row.length !== a.rows[0].length)
      ) {
        throw new CalcError('Dimension ERROR');
      }

      return {
        kind: 'matrix',
        rows: a.rows[0].map((_, column) =>
          a.rows.map(row => row[column]),
        ),
      };
    }

    case 'DotP':
      return vectorDot(a, b, ctx);

    case 'Angle': {
      const numerator = vectorDot(a, b, ctx);
      const denominator = valMul(valAbs(a, ctx), valAbs(b, ctx), ctx);

      const cosine = requireScalar(valDiv(numerator, denominator, ctx));
      const decimal = scalarToDec(cosine);

      if (decimal.gt(1) && decimal.minus(1).lt('1e-12')) {
        return valAcos(scalarOne, ctx);
      }

      if (decimal.lt(-1) && decimal.plus(1).abs().lt('1e-12')) {
        return valAcos(scalarFromNumber(-1), ctx);
      }

      return valAcos(cosine, ctx);
    }

    case 'UnitV':
      requireVector(a);
      return valDiv(a, valAbs(a, ctx), ctx);

    default:
      throw new CalcError('Syntax ERROR', `Unknown function ${name}`);
  }
}

function degreePostfix(value: MathValue, ctx: MathContext): MathValue {
  const angle = requireScalar(value);

  if (ctx.angleUnit === 'DEG') {
    return angle;
  }

  if (ctx.angleUnit === 'GRAD') {
    return valMul(
      angle,
      { kind: 'rational', value: makeRational(10n, 9n) },
      ctx,
    );
  }

  return valMul(
    angle,
    { kind: 'piMultiple', coefficient: makeRational(1n, 180n) },
    ctx,
  );
}

function applyPostfix(
  operator: string,
  operand: MathValue,
  state: EvaluationState,
): MathValue {
  const { ctx } = state;

  switch (operator) {
    case '²':
      return valPow(operand, scalarFromNumber(2), ctx);

    case '³':
      return valPow(operand, scalarFromNumber(3), ctx);

    case '⁻¹':
      return valPow(operand, scalarFromNumber(-1), ctx);

    case '!':
      return valFact(operand, ctx);

    case '%':
      return valDiv(operand, scalarFromNumber(100), ctx);

    case '°':
      return degreePostfix(operand, ctx);

    default:
      throw new CalcError('Syntax ERROR');
  }
}

function applyBinary(
  operator: string,
  a: MathValue,
  b: MathValue,
  state: EvaluationState,
): MathValue {
  const { ctx } = state;

  switch (operator) {
    case '+':
      return valAdd(a, b, ctx);

    case '-':
      return valSub(a, b, ctx);

    case '*':
    case 'implicit':
      return valMul(a, b, ctx);

    case '/':
      return valDiv(a, b, ctx);

    case '^':
      return valPow(a, b, ctx);

    case 'nPr':
      return valNpr(a, b, ctx);

    case 'nCr':
      return valNcr(a, b, ctx);

    case '∠':
      return valComplexPolar(a, b, ctx);

    case 'AND':
      return bitwiseResult(bitwiseOperand(a) & bitwiseOperand(b));

    case 'OR':
      return bitwiseResult(bitwiseOperand(a) | bitwiseOperand(b));

    case 'XOR':
      return bitwiseResult(bitwiseOperand(a) ^ bitwiseOperand(b));

    case 'XNOR':
      return bitwiseResult(~(bitwiseOperand(a) ^ bitwiseOperand(b)));

    case '=':
      return state.equalityMode === 'residual'
        ? valSub(a, b, ctx)
        : valuesEqual(a, b) ? scalarOne : scalarZero;

    default:
      throw new CalcError('Syntax ERROR', `Unknown operator ${operator}`);
  }
}

// Binding powers increase with precedence.
const PRECEDENCE: Readonly<Record<string, number>> = {
  '=': 10,
  OR: 20,
  XOR: 20,
  XNOR: 20,
  AND: 30,
  '+': 40,
  '-': 40,
  '*': 50,
  '/': 50,
  nPr: 60,
  nCr: 60,
  implicit: 70,
  '∠': 75,
  '^': 100,
};

const PREFIX_PRECEDENCE = 80;
const ROOT_PRECEDENCE = 90;
const POSTFIX_PRECEDENCE = 110;
const TEMPLATE_POWER_PRECEDENCE = 100;

const POSTFIX_OPERATORS = new Set([
  '²', '³', '⁻¹', '!', '%', '°',
]);

function startsAtom(token: Token | undefined): boolean {
  if (token === undefined) {
    return false;
  }

  if (token.kind === 'number' || token.kind === 'atom') {
    return true;
  }

  if (token.kind !== 'symbol') {
    return false;
  }

  const text = token.text;

  return (
    text === '(' ||
    text === 'NOT' ||
    VARIABLE_SET.has(text) ||
    FUNCTION_NAMES.has(text) ||
    isMatrixName(text) ||
    isVectorName(text) ||
    ['Ans', 'PreAns', 'π', 'e', 'i', 'Ran#'].includes(text)
  );
}

class Parser {
  private position = 0;

  constructor(
    private readonly tokens: readonly Token[],
    private readonly variables: Set<VariableName>,
    private readonly boundX: boolean,
  ) {}

  parse(): Expression {
    if (this.tokens.length === 0) {
      throw new CalcError('Syntax ERROR', 'Empty expression');
    }

    const expression = this.parseExpression(0);

    if (this.position !== this.tokens.length) {
      throw new CalcError('Syntax ERROR', 'Unexpected trailing token');
    }

    return expression;
  }

  private peek(): Token | undefined {
    return this.tokens[this.position];
  }

  private take(): Token {
    const token = this.peek();

    if (token === undefined) {
      throw new CalcError('Syntax ERROR', 'Incomplete expression');
    }

    this.position++;

    return token;
  }

  private matches(symbol: string): boolean {
    const token = this.peek();

    return token?.kind === 'symbol' && token.text === symbol;
  }

  private consume(symbol: string): boolean {
    if (!this.matches(symbol)) {
      return false;
    }

    this.position++;

    return true;
  }

  private closeParenthesis(): void {
    if (this.consume(')')) {
      return;
    }

    // EXE permits omitted closing parentheses at the end of input.
    if (this.peek() !== undefined) {
      throw new CalcError('Syntax ERROR', 'Expected closing parenthesis');
    }
  }

  private parseExpression(minimumPrecedence: number): Expression {
    let left = this.parsePrefix();

    for (;;) {
      const token = this.peek();

      if (token === undefined) {
        break;
      }

      if (token.kind === 'power') {
        if (TEMPLATE_POWER_PRECEDENCE < minimumPrecedence) {
          break;
        }

        this.take();

        const base = left;
        const exponent = token.evaluate;

        left = state =>
          valPow(base(state), exponent(state), state.ctx);

        continue;
      }

      if (
        token.kind === 'symbol' &&
        POSTFIX_OPERATORS.has(token.text)
      ) {
        if (POSTFIX_PRECEDENCE < minimumPrecedence) {
          break;
        }

        this.take();

        const operand = left;
        const operator = token.text;

        left = state => applyPostfix(operator, operand(state), state);

        continue;
      }

      let operator: string;
      let implicit = false;

      if (
        token.kind === 'symbol' &&
        Object.prototype.hasOwnProperty.call(PRECEDENCE, token.text)
      ) {
        operator = token.text;
      } else if (startsAtom(token)) {
        operator = 'implicit';
        implicit = true;
      } else {
        break;
      }

      const precedence = PRECEDENCE[operator];

      if (precedence < minimumPrecedence) {
        break;
      }

      if (!implicit) {
        this.take();
      }

      const rightAssociative = operator === '^';
      const right = this.parseExpression(
        rightAssociative ? precedence : precedence + 1,
      );

      const previous = left;

      left = state =>
        applyBinary(operator, previous(state), right(state), state);
    }

    return left;
  }

  private parsePrefix(): Expression {
    const token = this.take();

    if (token.kind === 'number') {
      return state => numberLiteral(token.text, state.ctx);
    }

    if (token.kind === 'atom') {
      return token.evaluate;
    }

    if (token.kind === 'power') {
      throw new CalcError('Syntax ERROR', 'Power has no base');
    }

    const name = token.text;

    if (name === '(') {
      const expression = this.parseExpression(0);

      this.closeParenthesis();

      return expression;
    }

    if (name === '+' || name === '-') {
      const operand = this.parseExpression(PREFIX_PRECEDENCE);

      return name === '-'
        ? state => valNeg(operand(state))
        : operand;
    }

    if (name === 'NOT') {
      const operand = this.parseExpression(PREFIX_PRECEDENCE);

      return state => bitwiseResult(~bitwiseOperand(operand(state)));
    }

    if (FUNCTION_NAMES.has(name)) {
      return this.parseFunction(name);
    }

    if (VARIABLE_SET.has(name)) {
      const variable = name as VariableName;

      if (!(variable === 'x' && this.boundX)) {
        this.variables.add(variable);
      }

      return state => lookupSymbol(name, state);
    }

    if (
      isMatrixName(name) ||
      isVectorName(name) ||
      ['Ans', 'PreAns', 'π', 'e', 'i', 'Ran#'].includes(name)
    ) {
      if (name === 'Ran#' && this.consume('(')) {
        this.closeParenthesis();
      }

      return state => lookupSymbol(name, state);
    }

    throw new CalcError('Syntax ERROR', `Unexpected token ${name}`);
  }

  private parseFunction(name: string): Expression {
    const explicit = this.consume('(');
    const args: Expression[] = [];

    if (this.matches(')')) {
      throw new CalcError('Argument ERROR', `${name} requires arguments`);
    }

    // Linear radical notation binds to the following powered operand.
    if (!explicit && (name === 'sqrt' || name === 'cbrt')) {
      args.push(this.parseExpression(ROOT_PRECEDENCE));
    } else {
      // Casio function keys insert an opening parenthesis automatically.
      // In the linear representation an omitted "(" has the same scope.
      args.push(this.parseExpression(0));

      while (this.consume(',')) {
        args.push(this.parseExpression(0));
      }

      if (explicit || this.matches(')')) {
        this.closeParenthesis();
      }
    }

    if (args.length !== FUNCTION_ARITY[name]) {
      if (!(name === 'log' && args.length === 2)) {
        throw new CalcError('Argument ERROR', `${name} argument count`);
      }
    }

    const operation = name === 'log' && args.length === 2
      ? 'logBase'
      : name;

    return state => callFunction(
      operation,
      args.map(argument => argument(state)),
      state,
    );
  }
}

// Positive abscissae and weights of the 15-point Kronrod rule.
// The embedded 7-point Gauss rule uses indices 1, 3, 5 and 7.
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

function decimalArgument(value: Decimal): Scalar {
  return {
    kind: 'decimal',
    value: value.toString(),
  };
}

function builtInIntegral(
  fn: ScalarFunction,
  lower: Scalar,
  upper: Scalar,
  ctx: MathContext,
): Scalar {
  const a = new Dec(scalarToDec(lower));
  const b = new Dec(scalarToDec(upper));

  if (a.eq(b)) {
    return scalarZero;
  }

  const tolerance = new Dec(
    ctx.internalDigits === 15 ? '1e-11' : '1e-17',
  );

  let evaluations = 0;

  const evaluate = (x: Decimal): Decimal => {
    evaluations++;

    if (evaluations > 100_000) {
      throw new CalcError('Math ERROR', 'Integration did not converge');
    }

    return scalarToDec(fn(decimalArgument(x)));
  };

  const integrate = (
    left: Decimal,
    right: Decimal,
    absoluteTolerance: Decimal,
    depth: number,
  ): Decimal => {
    const center = left.plus(right).div(2);
    const half = right.minus(left).div(2);
    const centerValue = evaluate(center);

    let kronrod = centerValue.mul(KRONROD_WEIGHTS[7]);
    let gauss = centerValue.mul(GAUSS_WEIGHTS[3]);

    for (let i = 0; i < 7; i++) {
      const offset = half.mul(KRONROD_NODES[i]);

      const pair = evaluate(center.minus(offset))
        .plus(evaluate(center.plus(offset)));

      kronrod = kronrod.plus(pair.mul(KRONROD_WEIGHTS[i]));

      if (i % 2 === 1) {
        gauss = gauss.plus(
          pair.mul(GAUSS_WEIGHTS[(i - 1) / 2]),
        );
      }
    }

    kronrod = kronrod.mul(half);
    gauss = gauss.mul(half);

    const error = kronrod.minus(gauss).abs();

    const acceptable = Dec.max(
      absoluteTolerance,
      kronrod.abs().mul(tolerance),
    );

    if (error.lte(acceptable)) {
      return kronrod;
    }

    if (depth >= 18 || center.eq(left) || center.eq(right)) {
      throw new CalcError('Math ERROR', 'Integration did not converge');
    }

    const halfTolerance = absoluteTolerance.div(2);

    return integrate(left, center, halfTolerance, depth + 1)
      .plus(integrate(center, right, halfTolerance, depth + 1));
  };

  const result = a.lt(b)
    ? integrate(a, b, tolerance, 0)
    : integrate(b, a, tolerance, 0).neg();

  return decToScalar(result, ctx);
}

function builtInDerivative(
  fn: ScalarFunction,
  point: Scalar,
  ctx: MathContext,
): Scalar {
  const x = new Dec(scalarToDec(point));
  const scale = Dec.max(x.abs(), 1);

  let step = scale.mul('0.01');

  const tolerance = new Dec(
    ctx.internalDigits === 15 ? '1e-9' : '1e-15',
  );

  let previous: Decimal[] = [];
  let best: Decimal | undefined;
  let bestError: Decimal | undefined;
  let increasingErrors = 0;

  for (let level = 0; level < 14; level++) {
    const plus = scalarToDec(
      fn(decimalArgument(x.plus(step))),
    );

    const minus = scalarToDec(
      fn(decimalArgument(x.minus(step))),
    );

    const row: Decimal[] = [
      plus.minus(minus).div(step.mul(2)),
    ];

    for (let column = 1; column <= Math.min(level, 6); column++) {
      const factor = new Dec(4).pow(column);

      row[column] = row[column - 1].mul(factor)
        .minus(previous[column - 1])
        .div(factor.minus(1));
    }

    const estimate = row[row.length - 1];

    if (level > 0) {
      const old = previous[previous.length - 1];
      const error = estimate.minus(old).abs();

      if (bestError === undefined || error.lt(bestError)) {
        best = estimate;
        bestError = error;
        increasingErrors = 0;
      } else {
        increasingErrors++;
      }

      if (error.lte(Dec.max(1, estimate.abs()).mul(tolerance))) {
        return decToScalar(estimate, ctx);
      }

      if (increasingErrors >= 3) {
        break;
      }
    }

    previous = row;
    step = step.div(2);
  }

  if (
    best === undefined ||
    bestError === undefined ||
    bestError.gt(Dec.max(1, best.abs()).mul(tolerance).mul(100))
  ) {
    throw new CalcError('Math ERROR', 'Derivative did not converge');
  }

  return decToScalar(best, ctx);
}

function builtInSeries(
  operation: 'sum' | 'product',
  fn: ScalarFunction,
  lower: Scalar,
  upper: Scalar,
  ctx: MathContext,
): Scalar {
  const start = integerValue(lower);
  const end = integerValue(upper);

  if (end < start) {
    throw new CalcError('Argument ERROR', 'Invalid summation bounds');
  }

  if (end - start > 100_000n) {
    throw new CalcError('Range ERROR');
  }

  let result: MathValue = operation === 'sum'
    ? scalarZero
    : scalarOne;

  for (let index = start; index <= end; index++) {
    const term = fn({
      kind: 'rational',
      value: makeRational(index),
    });

    result = operation === 'sum'
      ? valAdd(result, term, ctx)
      : valMul(result, term, ctx);
  }

  return requireScalar(result);
}

function bindCalculusVariable(
  expression: Expression,
  state: EvaluationState,
): ScalarFunction {
  return x => requireScalar(
    expression({
      ...state,
      overrides: {
        ...state.overrides,
        x,
      },
    }),
  );
}

function compileTemplate(
  node: Exclude<MathNode, { kind: 'token' }>,
  variables: Set<VariableName>,
  radix: BaseNRadix,
  boundX: boolean,
): Token {
  const compile = (slot: Slot): Expression =>
    compileSlotInternal(slot, variables, radix, boundX);

  const compileBody = (slot: Slot): Expression =>
    compileSlotInternal(slot, variables, radix, true);

  let evaluate: Expression;

  switch (node.kind) {
    case 'fraction': {
      const numerator = compile(node.numerator);
      const denominator = compile(node.denominator);

      evaluate = state =>
        valDiv(numerator(state), denominator(state), state.ctx);

      break;
    }

    case 'mixedFraction': {
      const whole = compile(node.whole);
      const numerator = compile(node.numerator);
      const denominator = compile(node.denominator);

      evaluate = state => {
        const integer = requireScalar(whole(state));
        const fraction = valDiv(
          numerator(state),
          denominator(state),
          state.ctx,
        );

        return scalarToDec(integer).isNegative()
          ? valSub(integer, fraction, state.ctx)
          : valAdd(integer, fraction, state.ctx);
      };

      break;
    }

    case 'sqrt': {
      const radicand = compile(node.radicand);

      evaluate = state => valSqrt(radicand(state), state.ctx);

      break;
    }

    case 'nthRoot': {
      const degree = compile(node.degree);
      const radicand = compile(node.radicand);

      evaluate = state =>
        valNthRoot(degree(state), radicand(state), state.ctx);

      break;
    }

    case 'power':
      return {
        kind: 'power',
        evaluate: compile(node.exponent),
      };

    case 'logBase': {
      const base = compile(node.base);
      const argument = compile(node.argument);

      evaluate = state =>
        valLogBase(base(state), argument(state), state.ctx);

      break;
    }

    case 'abs': {
      const argument = compile(node.argument);

      evaluate = state => valAbs(argument(state), state.ctx);

      break;
    }

    case 'integral': {
      const lower = compile(node.lower);
      const upper = compile(node.upper);
      const integrand = compileBody(node.integrand);

      evaluate = state => {
        const fn = bindCalculusVariable(integrand, state);
        const a = requireScalar(lower(state));
        const b = requireScalar(upper(state));

        const integrate =
          state.calculusHooks?.integral ?? builtInIntegral;

        return integrate(fn, a, b, state.ctx);
      };

      break;
    }

    case 'derivative': {
      const expression = compileBody(node.expression);
      const point = compile(node.point);

      evaluate = state => {
        const fn = bindCalculusVariable(expression, state);
        const x = requireScalar(point(state));

        const derivative =
          state.calculusHooks?.derivative ?? builtInDerivative;

        return derivative(fn, x, state.ctx);
      };

      break;
    }

    case 'sum':
    case 'product': {
      const lower = compile(node.lower);
      const upper = compile(node.upper);
      const body = compileBody(node.body);
      const operation = node.kind;

      evaluate = state => {
        const fn = bindCalculusVariable(body, state);
        const a = requireScalar(lower(state));
        const b = requireScalar(upper(state));

        const hook = operation === 'sum'
          ? state.calculusHooks?.sum
          : state.calculusHooks?.product;

        return hook
          ? hook(fn, a, b, state.ctx)
          : builtInSeries(operation, fn, a, b, state.ctx);
      };

      break;
    }
  }

  return {
    kind: 'atom',
    evaluate,
  };
}

function compileSlotInternal(
  slot: Slot,
  variables: Set<VariableName>,
  radix: BaseNRadix,
  boundX = false,
): Expression {
  const tokens: Token[] = [];
  let pendingText = '';

  const flushText = (): void => {
    if (pendingText.length > 0) {
      tokens.push(...lexText(pendingText, radix));
      pendingText = '';
    }
  };

  for (const node of slot.children) {
    if (node.kind === 'token') {
      pendingText += node.text;
    } else {
      flushText();

      tokens.push(
        compileTemplate(node, variables, radix, boundX),
      );
    }
  }

  flushText();

  return new Parser(tokens, variables, boundX).parse();
}

function plainExpressionSlot(exprText: string): Slot {
  return {
    id: 'expression',
    children: [
      {
        id: 'expression-text',
        kind: 'token',
        text: exprText,
      },
    ],
  };
}

function cloneSlot(slot: Slot): Slot {
  const cloneNode = (node: MathNode): MathNode => {
    switch (node.kind) {
      case 'token':
        return { ...node };

      case 'fraction':
        return {
          ...node,
          numerator: cloneSlot(node.numerator),
          denominator: cloneSlot(node.denominator),
        };

      case 'mixedFraction':
        return {
          ...node,
          whole: cloneSlot(node.whole),
          numerator: cloneSlot(node.numerator),
          denominator: cloneSlot(node.denominator),
        };

      case 'sqrt':
        return {
          ...node,
          radicand: cloneSlot(node.radicand),
        };

      case 'nthRoot':
        return {
          ...node,
          degree: cloneSlot(node.degree),
          radicand: cloneSlot(node.radicand),
        };

      case 'power':
        return {
          ...node,
          exponent: cloneSlot(node.exponent),
        };

      case 'logBase':
        return {
          ...node,
          base: cloneSlot(node.base),
          argument: cloneSlot(node.argument),
        };

      case 'integral':
        return {
          ...node,
          lower: cloneSlot(node.lower),
          upper: cloneSlot(node.upper),
          integrand: cloneSlot(node.integrand),
        };

      case 'derivative':
        return {
          ...node,
          expression: cloneSlot(node.expression),
          point: cloneSlot(node.point),
        };

      case 'sum':
      case 'product':
        return {
          ...node,
          lower: cloneSlot(node.lower),
          upper: cloneSlot(node.upper),
          body: cloneSlot(node.body),
        };

      case 'abs':
        return {
          ...node,
          argument: cloneSlot(node.argument),
        };
    }
  };

  return {
    id: slot.id,
    children: slot.children.map(cloneNode),
  };
}

function translateError(error: unknown): never {
  if (error instanceof CalcError) {
    throw error;
  }

  if (error instanceof RangeError) {
    throw new CalcError('Stack ERROR');
  }

  if (error instanceof Error) {
    throw new CalcError('Math ERROR', error.message);
  }

  throw new CalcError('Math ERROR');
}

export function compileSlot(slot: Slot | string): CompiledExpr {
  const source = typeof slot === 'string'
    ? plainExpressionSlot(slot)
    : cloneSlot(slot);

  const variables = new Set<VariableName>();
  const compiledByRadix = new Map<BaseNRadix, Expression>();

  let decimalError: unknown;

  try {
    compiledByRadix.set(
      'DEC',
      compileSlotInternal(source, variables, 'DEC'),
    );
  } catch (error) {
    decimalError = error;

    // A hexadecimal literal may contain digit sequences invalid in DEC.
    try {
      compiledByRadix.set(
        'HEX',
        compileSlotInternal(source, new Set<VariableName>(), 'HEX'),
      );
    } catch {
      translateError(decimalError);
    }
  }

  const getEvaluator = (radix: BaseNRadix): Expression => {
    const existing = compiledByRadix.get(radix);

    if (existing !== undefined) {
      return existing;
    }

    if (radix === 'DEC' && decimalError !== undefined) {
      return translateError(decimalError);
    }

    const expression = compileSlotInternal(
      source,
      new Set<VariableName>(),
      radix,
    );

    compiledByRadix.set(radix, expression);

    return expression;
  };

  const execute = (
    equalityMode: EvaluationState['equalityMode'],
    ctx: MathContext,
    mem: CalculatorMemory,
    overrides: Overrides = {},
    calculusHooks?: CalculusHooks,
  ): MathValue => {
    try {
      return getEvaluator(ctx.baseRadix)({
        ctx,
        mem,
        overrides,
        calculusHooks,
        equalityMode,
      });
    } catch (error) {
      return translateError(error);
    }
  };

  const evaluate: Evaluate = (
    ctx,
    mem,
    overrides,
    calculusHooks,
  ) => execute('verify', ctx, mem, overrides, calculusHooks);

  const evaluateResidual: Evaluate = (
    ctx,
    mem,
    overrides,
    calculusHooks,
  ) => execute('residual', ctx, mem, overrides, calculusHooks);

  return Object.assign(evaluate, {
    variables: Object.freeze(Array.from(variables)),
    evaluate,
    evaluateResidual,
  });
}

export function evaluateSlot(
  slot: Slot,
  ctx: MathContext,
  mem: CalculatorMemory,
  overrides?: Partial<Record<VariableName, Scalar>>,
  calculusHooks?: CalculusHooks,
): MathValue {
  return compileSlot(slot).evaluate(ctx, mem, overrides, calculusHooks);
}

export function evaluateSimpleScalarExpr(
  exprText: string,
  ctx: MathContext,
  mem: CalculatorMemory,
): Scalar {
  const result = compileSlot(exprText).evaluate(ctx, mem);

  if (!isScalar(result)) {
    throw new CalcError('Math ERROR', 'Real scalar result required');
  }

  return result;
}

export function extractVariables(slot: Slot): VariableName[] {
  return Array.from(compileSlot(slot).variables);
}
