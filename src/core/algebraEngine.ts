import type {
  GeometryObjectItem,
  InequalityOp,
  LinearInequalitySpec,
  NumberLineRootSpec,
  NumberLineIntervalSpec,
} from './types';
import { exprToLatex } from './exprToLatex';
import { tr } from './i18n';
import {
  drawInlineLatex,
  measureInlineLatex,
  type InlineLatexRequest,
} from './latexEngine';

// -----------------------------------------------------------------------------
// Shared types and mathematical utilities
// -----------------------------------------------------------------------------

type Point = {
  x: number;
  y: number;
};

type Bounds = {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
};

type CoordinateWindow = Bounds & {
  originX: number;
  originY: number;
  unitPx: number;
  unitPxY?: number;
};

type ScreenRect = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
};

type BinaryOperator = '+' | '-' | '*' | '/' | '^';

type MathVariable = 'x' | 'y' | 'm';

type MathFunction = (value: number) => number;

const EPSILON = 1e-9;
const TAU = Math.PI * 2;

const MATH_FUNCTIONS = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sqrt: Math.sqrt,
  abs: Math.abs,
  ln: Math.log,
  log: Math.log10,
  exp: Math.exp,
  floor: Math.floor,
  ceil: Math.ceil,
} satisfies Record<string, MathFunction>;

type MathFunctionName = keyof typeof MATH_FUNCTIONS;

type MathNode =
  | { kind: 'number'; value: number }
  | { kind: 'variable'; name: MathVariable }
  | { kind: 'unary'; op: '+' | '-'; operand: MathNode }
  | {
      kind: 'binary';
      op: BinaryOperator;
      left: MathNode;
      right: MathNode;
    }
  | {
      kind: 'function';
      name: MathFunctionName;
      argument: MathNode;
    };

type Token =
  | { kind: 'number'; value: number }
  | { kind: 'variable'; name: MathVariable }
  | { kind: 'function'; name: MathFunctionName }
  | { kind: 'operator'; value: BinaryOperator }
  | { kind: 'left-paren' }
  | { kind: 'right-paren' }
  | { kind: 'end' };

type LinearForm = {
  a: number;
  b: number;
  constant: number;
};

type RenderPalette = {
  background: string;
  grid: string;
  axis: string;
  text: string;
  muted: string;
  border: string;
  labelBackground: string;
};

function getPalette(isDarkBg: boolean): RenderPalette {
  return isDarkBg
    ? {
        background: 'transparent',
        grid: 'rgba(226, 232, 240, 0.12)',
        axis: '#e2e8f0',
        text: '#f8fafc',
        muted: '#cbd5e1',
        border: 'rgba(226, 232, 240, 0.24)',
        labelBackground: 'rgba(15, 23, 42, 0.28)',
      }
    : {
        background: 'transparent',
        grid: 'rgba(100, 116, 139, 0.14)',
        axis: '#1e293b',
        text: '#0f172a',
        muted: '#475569',
        border: 'rgba(100, 116, 139, 0.28)',
        labelBackground: 'rgba(255, 255, 255, 0.45)',
      };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function formatNumber(value: number, decimals = 5): string {
  if (!Number.isFinite(value)) {
    return String(value);
  }

  const rounded = Number(value.toFixed(decimals));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function formatPoint(point: Point): string {
  return `(${formatNumber(point.x, 2)}, ${formatNumber(point.y, 2)})`;
}

function normalizeInput(input: string): string {
  return input
    .replace(/≤|â‰¤/g, '<=')
    .replace(/≥|â‰¥/g, '>=')
    .replace(/[−–]/g, '-')
    .replace(/[×·⋅]/g, '*')
    .replace(/÷/g, '/')
    .replace(/π/g, 'pi')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .trim()
    .toLowerCase();
}

function displayExpression(input: string): string {
  return input
    .replace(/<=/g, '≤')
    .replace(/>=/g, '≥')
    .replace(/\*/g, '·')
    .replace(/-/g, '−');
}

function splitInequality(
  input: string,
): { lhs: string; rhs: string; op: InequalityOp } | null {
  const normalized = normalizeInput(input);
  const match = /^([^<>]+?)(<=|>=|<|>)([^<>]+)$/.exec(normalized);

  if (!match) {
    return null;
  }

  const lhs = match[1]!.trim();
  const rhs = match[3]!.trim();

  if (!lhs || !rhs) {
    return null;
  }

  return {
    lhs,
    rhs,
    op: match[2]! as InequalityOp,
  };
}

function isInclusive(op: InequalityOp): boolean {
  return op === '<=' || op === '>=';
}

function satisfiesInequality(value: number, op: InequalityOp): boolean {
  if (!Number.isFinite(value)) {
    return false;
  }

  switch (op) {
    case '<=':
      return value <= 0;
    case '<':
      return value < 0;
    case '>=':
      return value >= 0;
    case '>':
      return value > 0;
  }
}

function validBounds(bounds: Bounds): boolean {
  return (
    Number.isFinite(bounds.xMin) &&
    Number.isFinite(bounds.xMax) &&
    Number.isFinite(bounds.yMin) &&
    Number.isFinite(bounds.yMax) &&
    Number.isFinite(bounds.xMax - bounds.xMin) &&
    Number.isFinite(bounds.yMax - bounds.yMin) &&
    bounds.xMax > bounds.xMin &&
    bounds.yMax > bounds.yMin
  );
}

function validCoordinateWindow(view: CoordinateWindow): boolean {
  return (
    validBounds(view) &&
    Number.isFinite(view.originX) &&
    Number.isFinite(view.originY) &&
    Number.isFinite(view.unitPx) &&
    view.unitPx > 0
  );
}

function safeEvaluate(
  fn: (x: number) => number,
  x: number,
): number {
  try {
    const value = fn(x);
    return Number.isFinite(value) ? value : NaN;
  } catch {
    return NaN;
  }
}

// -----------------------------------------------------------------------------
// Safe recursive-descent expression parser
// -----------------------------------------------------------------------------

const FUNCTION_NAMES = (
  Object.keys(MATH_FUNCTIONS) as MathFunctionName[]
).sort((a, b) => b.length - a.length);

function tokenize(input: string): Token[] {
  const source = normalizeInput(input);
  const tokens: Token[] = [];

  let index = 0;

  while (index < source.length) {
    const remaining = source.slice(index);
    const char = source.charAt(index);

    if (/\s/.test(char)) {
      index++;
      continue;
    }

    const numericMatch =
      /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/.exec(remaining);

    if (numericMatch) {
      const literal = numericMatch[0];
      const value = Number(literal);

      if (!Number.isFinite(value)) {
        throw new Error('Invalid numeric literal');
      }

      tokens.push({ kind: 'number', value });
      index += literal.length;
      continue;
    }

    const functionName = FUNCTION_NAMES.find((name) =>
      remaining.startsWith(name),
    );

    if (functionName) {
      tokens.push({
        kind: 'function',
        name: functionName,
      });

      index += functionName.length;
      continue;
    }

    if (remaining.startsWith('pi')) {
      tokens.push({
        kind: 'number',
        value: Math.PI,
      });

      index += 2;
      continue;
    }

    if (char === 'e') {
      tokens.push({
        kind: 'number',
        value: Math.E,
      });

      index++;
      continue;
    }

    if (char === 'x' || char === 'y' || char === 'm') {
      tokens.push({
        kind: 'variable',
        name: char,
      });

      index++;
      continue;
    }

    if (
      char === '+' ||
      char === '-' ||
      char === '*' ||
      char === '/' ||
      char === '^'
    ) {
      tokens.push({
        kind: 'operator',
        value: char,
      });

      index++;
      continue;
    }

    if (char === '(') {
      tokens.push({ kind: 'left-paren' });
      index++;
      continue;
    }

    if (char === ')') {
      tokens.push({ kind: 'right-paren' });
      index++;
      continue;
    }

    throw new Error(`Unexpected character: ${char}`);
  }

  tokens.push({ kind: 'end' });

  return tokens;
}

class MathParser {
  private index = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly allowedVariables: readonly MathVariable[],
  ) {}

  parse(): MathNode {
    const expression = this.parseAddition();

    if (this.peek().kind !== 'end') {
      throw new Error('Unexpected trailing token');
    }

    return expression;
  }

  private peek(): Token {
    return this.tokens[this.index] ?? { kind: 'end' };
  }

  private consume(): Token {
    const token = this.peek();
    this.index++;
    return token;
  }

  private parseAddition(): MathNode {
    let left = this.parseMultiplication();

    while (true) {
      const token = this.peek();

      if (
        token.kind !== 'operator' ||
        (token.value !== '+' && token.value !== '-')
      ) {
        break;
      }

      this.consume();

      left = {
        kind: 'binary',
        op: token.value,
        left,
        right: this.parseMultiplication(),
      };
    }

    return left;
  }

  private parseMultiplication(): MathNode {
    let left = this.parseUnary();

    while (true) {
      const token = this.peek();

      if (
        token.kind === 'operator' &&
        (token.value === '*' || token.value === '/')
      ) {
        this.consume();

        left = {
          kind: 'binary',
          op: token.value,
          left,
          right: this.parseUnary(),
        };

        continue;
      }

      // Implicit multiplication: 2x, 2mx, 3(x+1), 2sin(x), xpi.
      const previous = this.tokens[this.index - 1];

      const implicitMultiplication =
        token.kind === 'variable' ||
        token.kind === 'function' ||
        token.kind === 'left-paren' ||
        (token.kind === 'number' &&
          previous?.kind !== 'number');

      if (!implicitMultiplication) {
        break;
      }

      left = {
        kind: 'binary',
        op: '*',
        left,
        right: this.parseUnary(),
      };
    }

    return left;
  }

  private parseUnary(): MathNode {
    const token = this.peek();

    if (
      token.kind === 'operator' &&
      (token.value === '+' || token.value === '-')
    ) {
      this.consume();

      return {
        kind: 'unary',
        op: token.value,
        operand: this.parseUnary(),
      };
    }

    return this.parsePower();
  }

  private parsePower(): MathNode {
    const base = this.parsePrimary();
    const token = this.peek();

    // Exponentiation is right-associative.
    // -x^2 = -(x^2), 2^3^2 = 2^(3^2).
    if (token.kind === 'operator' && token.value === '^') {
      this.consume();

      return {
        kind: 'binary',
        op: '^',
        left: base,
        right: this.parseUnary(),
      };
    }

    return base;
  }

  private parsePrimary(): MathNode {
    const token = this.consume();

    switch (token.kind) {
      case 'number':
        return {
          kind: 'number',
          value: token.value,
        };

      case 'variable':
        if (!this.allowedVariables.includes(token.name)) {
          throw new Error(`Unsupported variable: ${token.name}`);
        }

        return {
          kind: 'variable',
          name: token.name,
        };

      case 'left-paren': {
        const expression = this.parseAddition();

        if (this.consume().kind !== 'right-paren') {
          throw new Error('Missing closing parenthesis');
        }

        return expression;
      }

      case 'function': {
        if (this.consume().kind !== 'left-paren') {
          throw new Error('Function arguments require parentheses');
        }

        const argument = this.parseAddition();

        if (this.consume().kind !== 'right-paren') {
          throw new Error('Missing closing parenthesis');
        }

        return {
          kind: 'function',
          name: token.name,
          argument,
        };
      }

      default:
        throw new Error('Expected a mathematical expression');
    }
  }
}

function parseMathExpression(
  expression: string,
  allowedVariables: readonly MathVariable[],
): MathNode | null {
  try {
    const tokens = tokenize(expression);

    if (tokens.length > 4096) {
      return null;
    }

    return new MathParser(tokens, allowedVariables).parse();
  } catch {
    return null;
  }
}

function evaluateMathNode(
  node: MathNode,
  x: number,
  m = 0,
  y = 0,
): number {
  switch (node.kind) {
    case 'number':
      return node.value;

    case 'variable':
      switch (node.name) {
        case 'x':
          return x;
        case 'y':
          return y;
        case 'm':
          return m;
      }

    case 'unary': {
      const value = evaluateMathNode(node.operand, x, m, y);
      return node.op === '-' ? -value : value;
    }

    case 'function':
      return MATH_FUNCTIONS[node.name](
        evaluateMathNode(node.argument, x, m, y),
      );

    case 'binary': {
      const left = evaluateMathNode(node.left, x, m, y);
      const right = evaluateMathNode(node.right, x, m, y);

      switch (node.op) {
        case '+':
          return left + right;
        case '-':
          return left - right;
        case '*':
          return left * right;
        case '/':
          return left / right;
        case '^': {
          if (left < 0 && Number.isFinite(right) && !Number.isInteger(right)) {
            // Preserve real-valued odd-denominator rational powers like x^(1/3), x^(2/3)
            for (const q of [3, 5, 7, 9]) {
              const p = Math.round(right * q);
              if (Math.abs(right - p / q) < 1e-6) {
                const mag = Math.pow(-left, p / q);
                return p % 2 === 0 ? mag : -mag;
              }
            }
          }
          return Math.pow(left, right);
        }
      }
    }
  }
}

function containsVariable(
  node: MathNode,
  variable: MathVariable,
): boolean {
  switch (node.kind) {
    case 'number':
      return false;

    case 'variable':
      return node.name === variable;

    case 'unary':
      return containsVariable(node.operand, variable);

    case 'binary':
      return (
        containsVariable(node.left, variable) ||
        containsVariable(node.right, variable)
      );

    case 'function':
      return containsVariable(node.argument, variable);
  }
}

/**
 * Compiles a mathematical expression with variables x and m.
 *
 * Supported examples:
 * 2x + 1
 * x^2 - 2mx + 3
 * 3(x + 1)
 * 2sin(x)
 * sqrt(abs(x))
 * exp(-x^2)
 */
export function compileMathExprWithParam(
  expr: string,
  m = 0,
): ((x: number) => number) | null {
  const tree = parseMathExpression(expr, ['x', 'm']);

  if (!tree || !Number.isFinite(m)) {
    return null;
  }

  return (x: number): number => evaluateMathNode(tree, x, m);
}

// -----------------------------------------------------------------------------
// Linear inequality parsing
// -----------------------------------------------------------------------------

function constantLinearForm(value: number): LinearForm {
  return {
    a: 0,
    b: 0,
    constant: value,
  };
}

function isConstantLinearForm(form: LinearForm): boolean {
  return form.a === 0 && form.b === 0;
}

function scaleLinearForm(
  form: LinearForm,
  scale: number,
): LinearForm {
  return {
    a: form.a * scale,
    b: form.b * scale,
    constant: form.constant * scale,
  };
}

function toLinearForm(node: MathNode): LinearForm | null {
  switch (node.kind) {
    case 'number':
      return constantLinearForm(node.value);

    case 'variable':
      if (node.name === 'x') {
        return { a: 1, b: 0, constant: 0 };
      }

      if (node.name === 'y') {
        return { a: 0, b: 1, constant: 0 };
      }

      return null;

    case 'unary': {
      const operand = toLinearForm(node.operand);

      if (!operand) {
        return null;
      }

      return scaleLinearForm(
        operand,
        node.op === '-' ? -1 : 1,
      );
    }

    case 'function': {
      const argument = toLinearForm(node.argument);

      if (!argument || !isConstantLinearForm(argument)) {
        return null;
      }

      const value = MATH_FUNCTIONS[node.name](argument.constant);

      return Number.isFinite(value)
        ? constantLinearForm(value)
        : null;
    }

    case 'binary': {
      const left = toLinearForm(node.left);
      const right = toLinearForm(node.right);

      if (!left || !right) {
        return null;
      }

      switch (node.op) {
        case '+':
          return {
            a: left.a + right.a,
            b: left.b + right.b,
            constant: left.constant + right.constant,
          };

        case '-':
          return {
            a: left.a - right.a,
            b: left.b - right.b,
            constant: left.constant - right.constant,
          };

        case '*':
          if (isConstantLinearForm(left)) {
            return scaleLinearForm(right, left.constant);
          }

          if (isConstantLinearForm(right)) {
            return scaleLinearForm(left, right.constant);
          }

          return null;

        case '/':
          if (
            !isConstantLinearForm(right) ||
            right.constant === 0
          ) {
            return null;
          }

          return scaleLinearForm(left, 1 / right.constant);

        case '^':
          if (
            isConstantLinearForm(left) &&
            isConstantLinearForm(right)
          ) {
            return constantLinearForm(
              Math.pow(left.constant, right.constant),
            );
          }

          if (
            isConstantLinearForm(right) &&
            right.constant === 1
          ) {
            return left;
          }

          return null;
      }
    }
  }
}

/**
 * Parses and normalizes a linear inequality into:
 *
 * a*x + b*y (op) c
 */
export function parseLinearInequality(
  input: string,
): Omit<LinearInequalitySpec, 'id' | 'color'> | null {
  const parts = splitInequality(input);

  if (!parts) {
    return null;
  }

  const leftTree = parseMathExpression(parts.lhs, ['x', 'y']);
  const rightTree = parseMathExpression(parts.rhs, ['x', 'y']);

  if (!leftTree || !rightTree) {
    return null;
  }

  const left = toLinearForm(leftTree);
  const right = toLinearForm(rightTree);

  if (!left || !right) {
    return null;
  }

  const a = left.a - right.a;
  const b = left.b - right.b;
  const c = right.constant - left.constant;

  if (
    !Number.isFinite(a) ||
    !Number.isFinite(b) ||
    !Number.isFinite(c) ||
    (a === 0 && b === 0)
  ) {
    return null;
  }

  return {
    a: a === 0 ? 0 : a,
    b: b === 0 ? 0 : b,
    c: c === 0 ? 0 : c,
    op: parts.op,
    raw: input.trim(),
  };
}

// -----------------------------------------------------------------------------
// Half-plane clipping
// -----------------------------------------------------------------------------

type HalfPlane = {
  a: number;
  b: number;
  c: number;
};

function viewportPolygon(bounds: Bounds): Point[] {
  return [
    { x: bounds.xMin, y: bounds.yMin },
    { x: bounds.xMax, y: bounds.yMin },
    { x: bounds.xMax, y: bounds.yMax },
    { x: bounds.xMin, y: bounds.yMax },
  ];
}

/**
 * Converts an inequality into the normalized half-plane
 * a*x + b*y - c <= 0.
 */
function inequalityHalfPlane(
  inequality: LinearInequalitySpec,
  excluded = false,
): HalfPlane | null {
  const length = Math.hypot(inequality.a, inequality.b);

  if (
    !Number.isFinite(length) ||
    length === 0 ||
    !Number.isFinite(inequality.c)
  ) {
    return null;
  }

  const direction =
    inequality.op === '>=' || inequality.op === '>' ? -1 : 1;

  const factor = (excluded ? -direction : direction) / length;

  return {
    a: inequality.a * factor,
    b: inequality.b * factor,
    c: inequality.c * factor,
  };
}

function halfPlaneDistance(
  point: Point,
  plane: HalfPlane,
): number {
  return plane.a * point.x + plane.b * point.y - plane.c;
}

function pointsEqual(
  a: Point,
  b: Point,
  tolerance = EPSILON,
): boolean {
  return (
    Math.abs(a.x - b.x) <= tolerance &&
    Math.abs(a.y - b.y) <= tolerance
  );
}

function deduplicatePolygon(
  polygon: Point[],
  tolerance = EPSILON,
): Point[] {
  const result: Point[] = [];

  for (const point of polygon) {
    const previous = result[result.length - 1];

    if (!previous || !pointsEqual(previous, point, tolerance)) {
      result.push(point);
    }
  }

  const first = result[0];
  const last = result[result.length - 1];

  if (
    result.length > 1 &&
    first &&
    last &&
    pointsEqual(first, last, tolerance)
  ) {
    result.pop();
  }

  return result;
}

/**
 * Sutherland–Hodgman clipping against a single half-plane.
 */
function clipPolygon(
  polygon: Point[],
  plane: HalfPlane,
): Point[] {
  if (polygon.length === 0) {
    return [];
  }

  const output: Point[] = [];

  let previous = polygon[polygon.length - 1]!;
  let previousDistance = halfPlaneDistance(previous, plane);
  let previousInside = previousDistance <= 0;

  for (const current of polygon) {
    const currentDistance = halfPlaneDistance(current, plane);
    const currentInside = currentDistance <= 0;

    if (currentInside !== previousInside) {
      const denominator = previousDistance - currentDistance;

      if (denominator !== 0) {
        const t = clamp(previousDistance / denominator, 0, 1);

        output.push({
          x: previous.x + t * (current.x - previous.x),
          y: previous.y + t * (current.y - previous.y),
        });
      }
    }

    if (currentInside) {
      output.push({ ...current });
    }

    previous = current;
    previousDistance = currentDistance;
    previousInside = currentInside;
  }

  return deduplicatePolygon(output);
}

/**
 * Returns the ordered vertices of the feasible region clipped
 * to the supplied viewport.
 *
 * Strict inequalities use the polygon closure for visualization.
 * A region lying entirely on a strict boundary is empty.
 */
export function solveInequalityPolygon(
  ineqs: LinearInequalitySpec[],
  bounds: Bounds,
): Array<{ x: number; y: number }> {
  if (!validBounds(bounds)) {
    return [];
  }

  let polygon = viewportPolygon(bounds);

  const strictPlanes: HalfPlane[] = [];

  for (const inequality of ineqs) {
    const plane = inequalityHalfPlane(inequality);

    if (!plane) {
      return [];
    }

    polygon = clipPolygon(polygon, plane);

    if (polygon.length === 0) {
      return [];
    }

    if (!isInclusive(inequality.op)) {
      strictPlanes.push(plane);
    }
  }

  // A convex region admits a point satisfying every strict constraint
  // when no strict constraint contains the entire region in its boundary.
  for (const plane of strictPlanes) {
    const hasStrictInterior = polygon.some((point) => {
      const tolerance =
        16 *
        Number.EPSILON *
        Math.max(
          1,
          Math.abs(point.x),
          Math.abs(point.y),
          Math.abs(plane.c),
        );

      return halfPlaneDistance(point, plane) < -tolerance;
    });

    if (!hasStrictInterior) {
      return [];
    }
  }

  return polygon;
}

// -----------------------------------------------------------------------------
// Numerical root detection
// -----------------------------------------------------------------------------

type RootSample = {
  x: number;
  value: number;
};

function oppositeSigns(a: number, b: number): boolean {
  return (a < 0 && b > 0) || (a > 0 && b < 0);
}

function rootResidualAccepted(
  candidate: number,
  leftValue: number,
  rightValue: number,
): boolean {
  if (!Number.isFinite(candidate)) {
    return false;
  }

  if (candidate === 0) {
    return true;
  }

  const reference = Math.min(
    Math.abs(leftValue),
    Math.abs(rightValue),
  );

  return reference > 0 && Math.abs(candidate) <= reference * 1e-7;
}

/**
 * Refines a sign-changing bracket by bisection.
 * Rejects discontinuities whose residual does not approach zero.
 */
function bisectZero(
  fn: (x: number) => number,
  leftSample: RootSample,
  rightSample: RootSample,
): number | null {
  let left = leftSample.x;
  let right = rightSample.x;
  let fLeft = leftSample.value;
  const fRight = rightSample.value;

  if (fLeft === 0) {
    return left;
  }

  if (fRight === 0) {
    return right;
  }

  if (!oppositeSigns(fLeft, fRight)) {
    return null;
  }

  let best =
    Math.abs(fLeft) < Math.abs(fRight)
      ? leftSample
      : rightSample;

  for (let iteration = 0; iteration < 64; iteration++) {
    const middle = left + (right - left) / 2;

    if (middle === left || middle === right) {
      break;
    }

    const value = safeEvaluate(fn, middle);

    if (!Number.isFinite(value)) {
      return null;
    }

    if (Math.abs(value) < Math.abs(best.value)) {
      best = { x: middle, value };
    }

    if (value === 0) {
      return middle;
    }

    if (oppositeSigns(fLeft, value)) {
      right = middle;
    } else {
      left = middle;
      fLeft = value;
    }
  }

  return rootResidualAccepted(
    best.value,
    leftSample.value,
    rightSample.value,
  )
    ? best.x
    : null;
}

/**
 * Refines a local minimum of |f(x)| through interval halving.
 * This detects tangent intersections and even-multiplicity roots.
 */
function refineTouchingZero(
  fn: (x: number) => number,
  leftSample: RootSample,
  middleSample: RootSample,
  rightSample: RootSample,
): number | null {
  let left = leftSample.x;
  let right = rightSample.x;
  let best = middleSample;

  for (let iteration = 0; iteration < 64; iteration++) {
    const middle = left + (right - left) / 2;
    const quarter = left + (middle - left) / 2;
    const threeQuarter = middle + (right - middle) / 2;

    if (quarter === left || threeQuarter === right) {
      break;
    }

    const fQuarter = safeEvaluate(fn, quarter);
    const fMiddle = safeEvaluate(fn, middle);
    const fThreeQuarter = safeEvaluate(fn, threeQuarter);

    if (
      !Number.isFinite(fQuarter) ||
      !Number.isFinite(fMiddle) ||
      !Number.isFinite(fThreeQuarter)
    ) {
      return null;
    }

    const samples: RootSample[] = [
      { x: quarter, value: fQuarter },
      { x: middle, value: fMiddle },
      { x: threeQuarter, value: fThreeQuarter },
    ];

    for (const sample of samples) {
      if (Math.abs(sample.value) < Math.abs(best.value)) {
        best = sample;
      }
    }

    if (best.value === 0) {
      return best.x;
    }

    const q = Math.abs(fQuarter);
    const m = Math.abs(fMiddle);
    const tq = Math.abs(fThreeQuarter);

    if (q < m && q <= tq) {
      right = middle;
    } else if (tq < m && tq < q) {
      left = middle;
    } else {
      left = quarter;
      right = threeQuarter;
    }
  }

  return rootResidualAccepted(
    best.value,
    leftSample.value,
    rightSample.value,
  )
    ? best.x
    : null;
}

function deduplicateNumbers(
  values: number[],
  tolerance: number,
): number[] {
  const sorted = values
    .filter(Number.isFinite)
    .sort((a, b) => a - b);

  const unique: number[] = [];

  for (const value of sorted) {
    const previous = unique[unique.length - 1];

    if (
      previous === undefined ||
      Math.abs(value - previous) > tolerance
    ) {
      unique.push(value);
    }
  }

  return unique;
}

function findNumericalZeros(
  fn: (x: number) => number,
  xMin: number,
  xMax: number,
  intervalCount: number,
): number[] {
  if (
    !Number.isFinite(xMin) ||
    !Number.isFinite(xMax) ||
    !Number.isFinite(xMax - xMin) ||
    xMax <= xMin ||
    intervalCount < 2
  ) {
    return [];
  }

  const step = (xMax - xMin) / intervalCount;
  const samples: RootSample[] = [];
  const roots: number[] = [];

  for (let i = 0; i <= intervalCount; i++) {
    const x = i === intervalCount ? xMax : xMin + i * step;

    samples.push({
      x,
      value: safeEvaluate(fn, x),
    });
  }

  for (let i = 0; i < samples.length; i++) {
    const current = samples[i]!;

    if (!Number.isFinite(current.value)) {
      continue;
    }

    const previous = samples[i - 1];
    const next = samples[i + 1];

    // Skip continuous stretches on which the expression is identically zero.
    if (current.value === 0) {
      const isolated =
        (!previous ||
          !Number.isFinite(previous.value) ||
          previous.value !== 0) &&
        (!next ||
          !Number.isFinite(next.value) ||
          next.value !== 0);

      if (isolated) {
        roots.push(current.x);
      }

      continue;
    }

    if (
      next &&
      Number.isFinite(next.value) &&
      oppositeSigns(current.value, next.value)
    ) {
      const root = bisectZero(fn, current, next);

      if (root !== null) {
        roots.push(root);
      }
    }

    if (
      previous &&
      next &&
      Number.isFinite(previous.value) &&
      Number.isFinite(next.value) &&
      previous.value !== 0 &&
      next.value !== 0 &&
      !oppositeSigns(previous.value, current.value) &&
      !oppositeSigns(current.value, next.value)
    ) {
      const before = Math.abs(previous.value);
      const center = Math.abs(current.value);
      const after = Math.abs(next.value);

      const localMinimum =
        center <= before &&
        center <= after &&
        (center < before || center < after);

      if (localMinimum) {
        const root = refineTouchingZero(
          fn,
          previous,
          current,
          next,
        );

        if (root !== null) {
          roots.push(root);
        }
      }
    }
  }

  return deduplicateNumbers(
    roots,
    Math.max(1e-9, (xMax - xMin) * 1e-8),
  );
}

/**
 * Checks local continuity at a candidate intersection.
 * Nearby variation should shrink as the probe distance shrinks.
 */
function locallyContinuous(
  fn: (x: number) => number,
  x: number,
  value: number,
  probeDistance: number,
): boolean {
  const coarseLeft = safeEvaluate(fn, x - probeDistance);
  const coarseRight = safeEvaluate(fn, x + probeDistance);

  const fineLeft = safeEvaluate(fn, x - probeDistance / 32);
  const fineRight = safeEvaluate(fn, x + probeDistance / 32);

  if (!Number.isFinite(fineLeft) || !Number.isFinite(fineRight)) {
    return false;
  }

  const fineVariation = Math.max(
    Math.abs(fineLeft - value),
    Math.abs(fineRight - value),
  );

  const tolerance = 1e-6 * Math.max(1, Math.abs(value));

  if (fineVariation <= tolerance) {
    return true;
  }

  if (
    !Number.isFinite(coarseLeft) ||
    !Number.isFinite(coarseRight)
  ) {
    return true;
  }

  const coarseVariation = Math.max(
    Math.abs(coarseLeft - value),
    Math.abs(coarseRight - value),
  );

  return fineVariation < coarseVariation * 0.8;
}

/**
 * Finds isolated intersections using 400 sampling intervals,
 * sign-change bisection and tangent-root refinement.
 */
export function findGraphIntersections(
  fnA: (x: number) => number,
  fnB: (x: number) => number,
  xMin: number,
  xMax: number,
): Array<{ x: number; y: number }> {
  if (
    !Number.isFinite(xMin) ||
    !Number.isFinite(xMax) ||
    !Number.isFinite(xMax - xMin) ||
    xMax <= xMin
  ) {
    return [];
  }

  const difference = (x: number): number =>
    safeEvaluate(fnA, x) - safeEvaluate(fnB, x);

  const roots = findNumericalZeros(
    difference,
    xMin,
    xMax,
    400,
  );

  const probeDistance = Math.max(
    1e-8,
    (xMax - xMin) / 40000,
  );

  const intersections: Point[] = [];

  for (const x of roots) {
    const yA = safeEvaluate(fnA, x);
    const yB = safeEvaluate(fnB, x);

    if (!Number.isFinite(yA) || !Number.isFinite(yB)) {
      continue;
    }

    const residualTolerance =
      1e-7 * Math.max(1, Math.abs(yA), Math.abs(yB));

    if (Math.abs(yA - yB) > residualTolerance) {
      continue;
    }

    // Permit intersections at endpoints of continuous function domains.
    const continuousA =
      x === xMin ||
      x === xMax ||
      locallyContinuous(fnA, x, yA, probeDistance);

    const continuousB =
      x === xMin ||
      x === xMax ||
      locallyContinuous(fnB, x, yB, probeDistance);

    if (!continuousA || !continuousB) {
      continue;
    }

    intersections.push({
      x: Math.abs(x) < EPSILON ? 0 : x,
      y: Math.abs(yA / 2 + yB / 2) < EPSILON
        ? 0
        : yA / 2 + yB / 2,
    });
  }

  return intersections;
}

// -----------------------------------------------------------------------------
// Shared Canvas coordinate rendering
// -----------------------------------------------------------------------------

function unitY(view: CoordinateWindow): number {
  return view.unitPxY && Number.isFinite(view.unitPxY) && view.unitPxY > 0
    ? view.unitPxY
    : view.unitPx;
}

function toScreen(
  point: Point,
  view: CoordinateWindow,
): Point {
  return {
    x: view.originX + point.x * view.unitPx,
    y: view.originY - point.y * unitY(view),
  };
}

function getScreenRect(view: CoordinateWindow): ScreenRect {
  const uy = unitY(view);
  const left = view.originX + view.xMin * view.unitPx;
  const right = view.originX + view.xMax * view.unitPx;
  const top = view.originY - view.yMax * uy;
  const bottom = view.originY - view.yMin * uy;

  return {
    left,
    right,
    top,
    bottom,
    width: right - left,
    height: bottom - top,
  };
}

export function getAlgebraWidgetBounds(
  item: Extract<
    GeometryObjectItem,
    { kind: 'axes-graph' | 'inequality-system' | 'number-line' | 'variation-table' }
  >,
): { x: number; y: number; width: number; height: number } {
  if (item.kind === 'variation-table') {
    return { x: item.x, y: item.y, width: item.width, height: item.height };
  }
  if (item.kind === 'number-line') {
    return {
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height && item.height > 100 ? item.height : 184,
    };
  }
  const rect = getScreenRect(item);
  return {
    x: rect.left,
    y: rect.top,
    width: rect.width,
    height: rect.height,
  };
}

export function collectAlgebraLatexRequests(
  item: Extract<
    GeometryObjectItem,
    { kind: 'axes-graph' | 'inequality-system' | 'number-line' }
  >,
  isDarkBg: boolean,
): InlineLatexRequest[] {
  const palette = getPalette(isDarkBg);
  if (item.kind === 'axes-graph') {
    const reqs: InlineLatexRequest[] = [];
    const usesM = item.functions.some((f) => /\bm\b/i.test(f.expr));
    if (usesM) {
      reqs.push({
        tex: `m = ${formatNumber(item.paramM ?? 0)}`,
        fontSize: 16,
        color: palette.text,
      });
    }
    for (const spec of item.functions) {
      const tex = exprToLatex(spec.expr, { prefix: 'y = ' });
      if (tex) {
        reqs.push({ tex, fontSize: 16, color: palette.text });
      }
    }
    return reqs;
  }
  if (item.kind === 'number-line') {
    const tex = exprToLatex(item.expr);
    return tex ? [{ tex, fontSize: 19, color: palette.text }] : [];
  }
  return [];
}

function validScreenRect(rect: ScreenRect): boolean {
  return (
    Number.isFinite(rect.left) &&
    Number.isFinite(rect.right) &&
    Number.isFinite(rect.top) &&
    Number.isFinite(rect.bottom) &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    rect.width > 0 &&
    rect.height > 0
  );
}

function clipToRect(
  ctx: CanvasRenderingContext2D,
  rect: ScreenRect,
): void {
  ctx.beginPath();
  ctx.rect(rect.left, rect.top, rect.width, rect.height);
  ctx.clip();
}

function tracePolygon(
  ctx: CanvasRenderingContext2D,
  points: Point[],
): void {
  ctx.beginPath();

  const first = points[0];

  if (!first) {
    return;
  }

  ctx.moveTo(first.x, first.y);

  for (let i = 1; i < points.length; i++) {
    const point = points[i]!;
    ctx.lineTo(point.x, point.y);
  }

  ctx.closePath();
}

function strokeLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  size = 11,
): void {
  ctx.beginPath();
  ctx.moveTo(x, y);

  ctx.lineTo(
    x - size * Math.cos(angle - Math.PI / 6),
    y - size * Math.sin(angle - Math.PI / 6),
  );

  ctx.lineTo(
    x - size * Math.cos(angle + Math.PI / 6),
    y - size * Math.sin(angle + Math.PI / 6),
  );

  ctx.closePath();
  ctx.fill();
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);

  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);

  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(
    x + width,
    y + height,
    x + width - r,
    y + height,
  );

  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);

  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Keeps grid density readable when the user zooms out.
 * Grid spacing remains an integer number of mathematical units.
 */
function getGridStep(unitPx: number): number {
  if (unitPx >= 18) {
    return 1;
  }

  const minimum = 18 / unitPx;
  const magnitude = Math.pow(
    10,
    Math.floor(Math.log10(minimum)),
  );

  for (const factor of [1, 2, 5, 10]) {
    if (factor * magnitude >= minimum) {
      return Math.max(1, factor * magnitude);
    }
  }

  return Math.max(1, Math.ceil(minimum));
}

function forEachGridValue(
  min: number,
  max: number,
  step: number,
  callback: (value: number) => void,
): void {
  const first = Math.ceil(min / step);
  const last = Math.floor(max / step);
  const count = Math.min(2000, Math.max(0, last - first + 1));

  for (let i = 0; i < count; i++) {
    callback((first + i) * step);
  }
}

function drawCoordinateGrid(
  ctx: CanvasRenderingContext2D,
  view: CoordinateWindow,
  rect: ScreenRect,
  palette: RenderPalette,
): void {
  ctx.save();

  // Transparent background: draw directly onto the board surface with no opaque card box
  const step = getGridStep(view.unitPx);

  ctx.strokeStyle = palette.grid;
  ctx.lineWidth = 1;
  ctx.setLineDash([]);

  ctx.beginPath();

  forEachGridValue(view.xMin, view.xMax, step, (value) => {
    const x = view.originX + value * view.unitPx;
    const crispX = Math.round(x) + 0.5;

    ctx.moveTo(crispX, rect.top);
    ctx.lineTo(crispX, rect.bottom);
  });

  forEachGridValue(view.yMin, view.yMax, step, (value) => {
    const y = view.originY - value * view.unitPx;
    const crispY = Math.round(y) + 0.5;

    ctx.moveTo(rect.left, crispY);
    ctx.lineTo(rect.right, crispY);
  });

  ctx.stroke();
  ctx.restore();
}

function drawCoordinateAxes(
  ctx: CanvasRenderingContext2D,
  view: CoordinateWindow,
  rect: ScreenRect,
  palette: RenderPalette,
): void {
  ctx.save();

  const step = getGridStep(view.unitPx);

  const xAxisVisible = view.yMin <= 0 && view.yMax >= 0;
  const yAxisVisible = view.xMin <= 0 && view.xMax >= 0;

  const axisX = clamp(view.originX, rect.left, rect.right);
  const axisY = clamp(view.originY, rect.top, rect.bottom);

  ctx.strokeStyle = palette.axis;
  ctx.fillStyle = palette.axis;
  ctx.lineWidth = 1.8;
  ctx.setLineDash([]);
  ctx.lineCap = 'round';

  if (xAxisVisible) {
    strokeLine(ctx, rect.left, axisY, rect.right - 2, axisY);

    drawArrowhead(
      ctx,
      rect.right - 3,
      axisY,
      0,
    );
  }

  if (yAxisVisible) {
    strokeLine(ctx, axisX, rect.bottom, axisX, rect.top + 2);

    drawArrowhead(
      ctx,
      axisX,
      rect.top + 3,
      -Math.PI / 2,
    );
  }

  ctx.font = '13px Arial, sans-serif';
  ctx.fillStyle = palette.muted;
  ctx.strokeStyle = palette.axis;
  ctx.lineWidth = 1.2;

  const xLabelY =
    axisY + 22 <= rect.bottom
      ? axisY + 16
      : axisY - 15;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  forEachGridValue(view.xMin, view.xMax, step, (value) => {
    if (Math.abs(value) < EPSILON) {
      return;
    }

    const x = view.originX + value * view.unitPx;

    if (xAxisVisible) {
      strokeLine(ctx, x, axisY - 4, x, axisY + 4);
    }

    if (
      x > rect.left + 15 &&
      x < rect.right - 18
    ) {
      ctx.fillText(formatNumber(value), x, xLabelY);
    }
  });

  const yLabelsOnRight = axisX - 36 < rect.left;

  ctx.textAlign = yLabelsOnRight ? 'left' : 'right';

  const yLabelX = yLabelsOnRight
    ? axisX + 8
    : axisX - 8;

  forEachGridValue(view.yMin, view.yMax, step, (value) => {
    if (Math.abs(value) < EPSILON) {
      return;
    }

    const y = view.originY - value * view.unitPx;

    if (yAxisVisible) {
      strokeLine(ctx, axisX - 4, y, axisX + 4, y);
    }

    if (
      y > rect.top + 14 &&
      y < rect.bottom - 12
    ) {
      ctx.fillText(formatNumber(value), yLabelX, y);
    }
  });

  ctx.fillStyle = palette.text;
  ctx.font = 'italic 600 17px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (xAxisVisible) {
    ctx.fillText(
      'x',
      rect.right - 13,
      clamp(axisY - 15, rect.top + 10, rect.bottom - 10),
    );
  }

  if (yAxisVisible) {
    ctx.fillText(
      'y',
      clamp(axisX + 14, rect.left + 10, rect.right - 10),
      rect.top + 15,
    );
  }

  if (xAxisVisible && yAxisVisible) {
    ctx.font = 'italic 14px Arial, sans-serif';

    ctx.fillText(
      'O',
      clamp(axisX - 12, rect.left + 8, rect.right - 8),
      clamp(axisY + 14, rect.top + 8, rect.bottom - 8),
    );
  }

  ctx.restore();
}

function drawWindowBorder(
  _ctx: CanvasRenderingContext2D,
  _rect: ScreenRect,
  _palette: RenderPalette,
): void {
  // Intentionally empty: render graphs & inequality axes directly onto the board without an outer box frame.
}

// -----------------------------------------------------------------------------
// Hatching and coordinate labels
// -----------------------------------------------------------------------------

/**
 * Draws equally spaced 45-degree hatching clipped to a polygon.
 */
function drawHatching(
  ctx: CanvasRenderingContext2D,
  polygon: Point[],
  color: string,
  spacing = 12,
  reverse = false,
  opacity = 0.28,
): void {
  if (polygon.length < 3 || spacing <= 0) {
    return;
  }

  const left = Math.min(...polygon.map((point) => point.x));
  const right = Math.max(...polygon.map((point) => point.x));
  const top = Math.min(...polygon.map((point) => point.y));
  const bottom = Math.max(...polygon.map((point) => point.y));

  const width = right - left;
  const height = bottom - top;

  if (width <= EPSILON || height <= EPSILON) {
    return;
  }

  ctx.save();

  tracePolygon(ctx, polygon);
  ctx.clip();

  ctx.globalAlpha *= opacity;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.35;
  ctx.lineCap = 'butt';
  ctx.setLineDash([]);

  // Each successive diagonal is displaced by spacing pixels
  // measured perpendicular to the hatch direction.
  const increment = spacing * Math.SQRT2;
  const count = Math.min(
    6000,
    Math.ceil((width + height) / increment) + 2,
  );

  ctx.beginPath();

  for (let i = 0; i < count; i++) {
    const offset = -height + i * increment;

    if (reverse) {
      ctx.moveTo(left + offset, top);
      ctx.lineTo(left + offset + height, bottom);
    } else {
      ctx.moveTo(left + offset, bottom);
      ctx.lineTo(left + offset + height, top);
    }
  }

  ctx.stroke();
  ctx.restore();
}

function drawCoordinatePoint(
  ctx: CanvasRenderingContext2D,
  point: Point,
  screenPoint: Point,
  rect: ScreenRect,
  palette: RenderPalette,
  color: string,
  glow = false,
  hollow = false,
): void {
  ctx.save();

  if (glow) {
    ctx.shadowColor = color;
    ctx.shadowBlur = 13;
  }

  ctx.beginPath();
  ctx.arc(screenPoint.x, screenPoint.y, 5.5, 0, TAU);

  ctx.fillStyle = hollow ? palette.labelBackground : color;
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = hollow ? color : (palette.axis);
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const text = formatPoint(point);

  ctx.font = '600 14px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const padding = 5;
  const labelWidth = Math.min(
    ctx.measureText(text).width + padding * 2,
    Math.max(1, rect.width - 4),
  );

  const labelHeight = 23;

  const preferredX =
    screenPoint.x + 10 + labelWidth > rect.right
      ? screenPoint.x - labelWidth - 10
      : screenPoint.x + 10;

  const preferredY =
    screenPoint.y - labelHeight - 8 < rect.top
      ? screenPoint.y + 10
      : screenPoint.y - labelHeight - 8;

  const labelX = clamp(
    preferredX,
    rect.left + 2,
    Math.max(rect.left + 2, rect.right - labelWidth - 2),
  );

  const labelY = clamp(
    preferredY,
    rect.top + 2,
    Math.max(rect.top + 2, rect.bottom - labelHeight - 2),
  );

  ctx.fillStyle = palette.labelBackground;

  roundedRectPath(
    ctx,
    labelX,
    labelY,
    labelWidth,
    labelHeight,
    4,
  );

  ctx.fill();

  ctx.fillStyle = color;

  ctx.fillText(
    text,
    labelX + padding,
    labelY + labelHeight / 2,
    Math.max(1, labelWidth - padding * 2),
  );

  ctx.restore();
}

// -----------------------------------------------------------------------------
// Inequality system rendering — Grade 10
// -----------------------------------------------------------------------------

function formatLinearEquation(
  inequality: LinearInequalitySpec,
): string {
  const terms: string[] = [];

  const appendTerm = (
    coefficient: number,
    variable: string,
  ): void => {
    if (coefficient === 0) {
      return;
    }

    const magnitude = Math.abs(coefficient);

    const body =
      magnitude === 1
        ? variable
        : `${formatNumber(magnitude)}${variable}`;

    if (terms.length === 0) {
      terms.push(coefficient < 0 ? `−${body}` : body);
    } else {
      terms.push(coefficient < 0 ? ` − ${body}` : ` + ${body}`);
    }
  };

  appendTerm(inequality.a, 'x');
  appendTerm(inequality.b, 'y');

  return `${terms.join('') || '0'} = ${formatNumber(inequality.c)}`;
}

function boundarySegment(
  inequality: LinearInequalitySpec,
  bounds: Bounds,
): [Point, Point] | null {
  const plane = inequalityHalfPlane(inequality);

  if (!plane) {
    return null;
  }

  const candidates: Point[] = [];
  const tolerance = 1e-8;

  const addPoint = (point: Point): void => {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      return;
    }

    if (
      point.x < bounds.xMin - tolerance ||
      point.x > bounds.xMax + tolerance ||
      point.y < bounds.yMin - tolerance ||
      point.y > bounds.yMax + tolerance
    ) {
      return;
    }

    const clamped: Point = {
      x: clamp(point.x, bounds.xMin, bounds.xMax),
      y: clamp(point.y, bounds.yMin, bounds.yMax),
    };

    if (
      !candidates.some((candidate) =>
        pointsEqual(candidate, clamped, tolerance),
      )
    ) {
      candidates.push(clamped);
    }
  };

  if (plane.b !== 0) {
    addPoint({
      x: bounds.xMin,
      y: (plane.c - plane.a * bounds.xMin) / plane.b,
    });

    addPoint({
      x: bounds.xMax,
      y: (plane.c - plane.a * bounds.xMax) / plane.b,
    });
  }

  if (plane.a !== 0) {
    addPoint({
      x: (plane.c - plane.b * bounds.yMin) / plane.a,
      y: bounds.yMin,
    });

    addPoint({
      x: (plane.c - plane.b * bounds.yMax) / plane.a,
      y: bounds.yMax,
    });
  }

  if (candidates.length < 2) {
    return null;
  }

  let first = candidates[0]!;
  let second = candidates[1]!;
  let greatestDistance = Math.hypot(
    second.x - first.x,
    second.y - first.y,
  );

  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const a = candidates[i]!;
      const b = candidates[j]!;

      const distance = Math.hypot(
        b.x - a.x,
        b.y - a.y,
      );

      if (distance > greatestDistance) {
        first = a;
        second = b;
        greatestDistance = distance;
      }
    }
  }

  return [first, second];
}

function drawBoundaryLine(
  ctx: CanvasRenderingContext2D,
  inequality: LinearInequalitySpec,
  view: CoordinateWindow,
  rect: ScreenRect,
  palette: RenderPalette,
  index: number,
): void {
  const segment = boundarySegment(inequality, view);

  if (!segment) {
    return;
  }

  const a = toScreen(segment[0], view);
  const b = toScreen(segment[1], view);

  const color = inequality.color || '#2563eb';

  ctx.save();

  ctx.strokeStyle = color;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'butt';

  ctx.setLineDash(
    isInclusive(inequality.op) ? [] : [10, 7],
  );

  strokeLine(ctx, a.x, a.y, b.x, b.y);

  ctx.setLineDash([]);

  const length = Math.hypot(b.x - a.x, b.y - a.y);

  if (length >= 24) {
    const text = formatLinearEquation(inequality);

    let angle = Math.atan2(b.y - a.y, b.x - a.x);

    if (angle > Math.PI / 2) {
      angle -= Math.PI;
    } else if (angle < -Math.PI / 2) {
      angle += Math.PI;
    }

    const t = [0.68, 0.34, 0.5][index % 3] ?? 0.5;

    const midpoint: Point = {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    };

    const normalX = -Math.sin(angle);
    const normalY = Math.cos(angle);

    let position: Point = {
      x: midpoint.x - normalX * 16,
      y: midpoint.y - normalY * 16,
    };

    if (
      position.x < rect.left + 12 ||
      position.x > rect.right - 12 ||
      position.y < rect.top + 12 ||
      position.y > rect.bottom - 12
    ) {
      position = {
        x: midpoint.x + normalX * 16,
        y: midpoint.y + normalY * 16,
      };
    }

    ctx.translate(position.x, position.y);
    ctx.rotate(angle);

    ctx.font = '600 14px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const labelWidth = Math.min(
      ctx.measureText(text).width + 12,
      Math.max(1, length - 8),
    );

    ctx.fillStyle = palette.labelBackground;

    roundedRectPath(
      ctx,
      -labelWidth / 2,
      -11,
      labelWidth,
      22,
      4,
    );

    ctx.fill();

    ctx.fillStyle = color;

    ctx.fillText(
      text,
      0,
      0,
      Math.max(1, labelWidth - 8),
    );
  }

  ctx.restore();
}

function pointOnBoundary(
  point: Point,
  inequality: LinearInequalitySpec,
): boolean {
  const plane = inequalityHalfPlane(inequality);

  if (!plane) {
    return false;
  }

  const tolerance =
    1e-8 *
    Math.max(
      1,
      Math.abs(point.x),
      Math.abs(point.y),
      Math.abs(plane.c),
    );

  return Math.abs(halfPlaneDistance(point, plane)) <= tolerance;
}

/**
 * Renders a two-variable linear inequality system.
 *
 * Excluded half-planes are hatched individually following
 * the Vietnamese high-school textbook convention.
 */
export function renderInequalitySystem(
  ctx: CanvasRenderingContext2D,
  item: Extract<
    GeometryObjectItem,
    { kind: 'inequality-system' }
  >,
  isDarkBg: boolean,
): void {
  if (!validCoordinateWindow(item)) {
    return;
  }

  const rect = getScreenRect(item);

  if (!validScreenRect(rect)) {
    return;
  }

  const palette = getPalette(isDarkBg);
  const inequalities = item.inequalities;

  ctx.save();

  try {
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;

    clipToRect(ctx, rect);
    drawCoordinateGrid(ctx, item, rect, palette);

    // Hatch each individual excluded half-plane.
    if (item.shadeExcluded) {
      inequalities.forEach((inequality, index) => {
        const excludedPlane = inequalityHalfPlane(
          inequality,
          true,
        );

        if (!excludedPlane) {
          return;
        }

        const excludedPolygon = clipPolygon(
          viewportPolygon(item),
          excludedPlane,
        );

        drawHatching(
          ctx,
          excludedPolygon.map((point) => toScreen(point, item)),
          inequality.color || palette.muted,
          11,
          index % 2 === 1,
          isDarkBg ? 0.36 : 0.27,
        );
      });
    }

    // Draw the surviving feasible region.
    const feasible = solveInequalityPolygon(
      inequalities,
      item,
    );

    if (feasible.length >= 3) {
      const screenPolygon = feasible.map((point) =>
        toScreen(point, item),
      );

      tracePolygon(ctx, screenPolygon);

      ctx.fillStyle = isDarkBg
        ? 'rgba(52, 211, 153, 0.21)'
        : 'rgba(16, 185, 129, 0.17)';

      ctx.fill();

      ctx.strokeStyle = isDarkBg
        ? 'rgba(52, 211, 153, 0.55)'
        : 'rgba(5, 150, 105, 0.45)';

      ctx.lineWidth = 1.2;
      ctx.stroke();
    } else if (feasible.length === 2) {
      const a = toScreen(feasible[0]!, item);
      const b = toScreen(feasible[1]!, item);

      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 4;

      strokeLine(ctx, a.x, a.y, b.x, b.y);
    } else if (feasible.length === 1) {
      const point = toScreen(feasible[0]!, item);

      ctx.beginPath();
      ctx.arc(point.x, point.y, 4, 0, TAU);
      ctx.fillStyle = '#10b981';
      ctx.fill();
    }

    drawCoordinateAxes(ctx, item, rect, palette);

    inequalities.forEach((inequality, index) => {
      drawBoundaryLine(
        ctx,
        inequality,
        item,
        rect,
        palette,
        index,
      );
    });

    if (item.showVertices) {
      for (const vertex of feasible) {
        const activeBoundaries = inequalities.filter(
          (inequality) => pointOnBoundary(vertex, inequality),
        );

        const onViewport =
          Math.abs(vertex.x - item.xMin) <= EPSILON ||
          Math.abs(vertex.x - item.xMax) <= EPSILON ||
          Math.abs(vertex.y - item.yMin) <= EPSILON ||
          Math.abs(vertex.y - item.yMax) <= EPSILON;

        // Pure viewport corners carry no algebraic significance.
        if (onViewport && activeBoundaries.length === 0) {
          continue;
        }

        const excludedVertex = activeBoundaries.some(
          (inequality) => !isInclusive(inequality.op),
        );

        drawCoordinatePoint(
          ctx,
          vertex,
          toScreen(vertex, item),
          rect,
          palette,
          isDarkBg ? '#34d399' : '#047857',
          false,
          excludedVertex,
        );
      }
    }

    drawWindowBorder(ctx, rect, palette);
  } finally {
    ctx.restore();
  }
}

// -----------------------------------------------------------------------------
// Multi-function graph rendering — Grades 10–12
// -----------------------------------------------------------------------------

type CompiledGraphFunction = {
  expr: string;
  color: string;
  evaluate: (x: number) => number;
  usesM: boolean;
};

function graphExpression(expr: string): string {
  return expr
    .trim()
    .replace(/^\s*(?:y|f\s*\(\s*x\s*\))\s*=\s*/i, '');
}

function drawFunctionCurve(
  ctx: CanvasRenderingContext2D,
  fn: CompiledGraphFunction,
  view: CoordinateWindow,
  rect: ScreenRect,
): void {
  const sampleCount = Math.max(
    400,
    Math.min(6000, Math.ceil(rect.width * 1.5)),
  );

  const step = (view.xMax - view.xMin) / sampleCount;
  const maximumJump = 3 * view.unitPx;

  ctx.save();

  ctx.strokeStyle = fn.color;
  ctx.lineWidth = 2.8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);

  ctx.beginPath();

  let previous: Point | null = null;

  for (let i = 0; i <= sampleCount; i++) {
    const x = i === sampleCount
      ? view.xMax
      : view.xMin + i * step;

    const y = safeEvaluate(fn.evaluate, x);

    if (!Number.isFinite(y)) {
      previous = null;
      continue;
    }

    const point = toScreen({ x, y }, view);

    if (
      !Number.isFinite(point.x) ||
      !Number.isFinite(point.y)
    ) {
      previous = null;
      continue;
    }

    if (
      previous === null ||
      Math.abs(point.y - previous.y) > maximumJump
    ) {
      ctx.moveTo(point.x, point.y);
    } else {
      ctx.lineTo(point.x, point.y);
    }

    previous = point;
  }

  ctx.stroke();
  ctx.restore();
}

function drawFunctionLegend(
  ctx: CanvasRenderingContext2D,
  functions: CompiledGraphFunction[],
  m: number,
  rect: ScreenRect,
  palette: RenderPalette,
): void {
  if (
    functions.length === 0 ||
    rect.width < 70 ||
    rect.height < 40
  ) {
    return;
  }

  ctx.save();

  const rowHeight = 23;
  const padding = 9;
  const usesM = functions.some((fn) => fn.usesM);

  const labels = functions.map(
    (fn, index) =>
      `${index === 0 ? 'y' : `y${index + 1}`} = ${displayExpression(fn.expr)}`,
  );

  ctx.font = '14px Arial, sans-serif';

  const texLabels = functions.map((fn) =>
    exprToLatex(fn.expr, { prefix: 'y = ' }),
  );
  const labelFontSize = 16;
  const mTex = `m = ${formatNumber(m)}`;

  const measuredLabels = texLabels.map((tex) =>
    measureInlineLatex(tex, labelFontSize, palette.text),
  );
  const measuredM = usesM
    ? measureInlineLatex(mTex, labelFontSize, palette.text)
    : { width: 0, height: 0 };

  const dynamicRowHeight = Math.max(
    rowHeight,
    ...measuredLabels.map((s) => s.height + 6),
    measuredM.height + 4,
  );

  const maximumTextWidth = Math.max(
    ...measuredLabels.map((s) => s.width),
    measuredM.width,
  );

  const width = Math.min(
    maximumTextWidth + 52,
    Math.max(1, rect.width - 20),
  );

  const maximumRows = Math.max(
    1,
    Math.floor((rect.height - 20 - padding * 2) / dynamicRowHeight),
  );

  const availableFunctionRows = Math.max(
    0,
    maximumRows - (usesM ? 1 : 0),
  );

  const truncated = functions.length > availableFunctionRows;

  const visibleFunctions = Math.max(
    0,
    Math.min(
      functions.length,
      availableFunctionRows - (truncated ? 1 : 0),
    ),
  );

  const visibleRows =
    visibleFunctions +
    (usesM ? 1 : 0) +
    (truncated && availableFunctionRows > 0 ? 1 : 0);

  if (visibleRows === 0) {
    ctx.restore();
    return;
  }

  const height = visibleRows * dynamicRowHeight + padding * 2;

  const x = rect.left + 10;
  const y = rect.top + 10;

  // Transparent legend text directly on board (no opaque box overlay)
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  let rowY = y + padding + dynamicRowHeight / 2;

  if (usesM) {
    drawInlineLatex(
      ctx,
      mTex,
      x + padding,
      rowY,
      labelFontSize,
      palette.text,
      'left',
      'middle',
    );
    rowY += dynamicRowHeight;
  }

  for (let i = 0; i < visibleFunctions; i++) {
    const fn = functions[i]!;

    ctx.strokeStyle = fn.color;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';

    strokeLine(
      ctx,
      x + padding,
      rowY,
      x + padding + 20,
      rowY,
    );

    drawInlineLatex(
      ctx,
      texLabels[i]!,
      x + padding + 28,
      rowY,
      labelFontSize,
      palette.text,
      'left',
      'middle',
    );

    rowY += dynamicRowHeight;
  }

  if (truncated && availableFunctionRows > 0) {
    ctx.font = '13px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = palette.muted;

    ctx.fillText(
      tr(
        `+${functions.length - visibleFunctions} hàm số`,
        `+${functions.length - visibleFunctions} functions`,
      ),
      x + padding,
      rowY,
      Math.max(1, width - padding * 2),
    );
  }

  ctx.restore();
}

/**
 * Renders multiple functions in one Cartesian coordinate window,
 * including parameter m and pairwise intersection points.
 */
export function compileGraphEvaluator(
  rawExpr: string,
  paramM = 0,
): ((x: number) => number) | null {
  const expression = graphExpression(rawExpr);
  const tree = parseMathExpression(expression, ['x', 'm']);
  if (!tree || !Number.isFinite(paramM)) return null;
  return (x: number): number => evaluateMathNode(tree, x, paramM);
}

export function renderMultiFunctionGraph(
  ctx: CanvasRenderingContext2D,
  item: Extract<
    GeometryObjectItem,
    { kind: 'axes-graph' }
  >,
  isDarkBg: boolean,
): void {
  if (!validCoordinateWindow(item)) {
    return;
  }

  const rect = getScreenRect(item);

  if (!validScreenRect(rect)) {
    return;
  }

  const palette = getPalette(isDarkBg);
  const m = item.paramM ?? 0;

  const functions: Array<CompiledGraphFunction & { id: string }> = [];

  for (const spec of item.functions) {
    const expression = graphExpression(spec.expr);
    const tree = parseMathExpression(expression, ['x', 'm']);

    if (!tree || !Number.isFinite(m)) {
      continue;
    }

    functions.push({
      id: spec.id,
      expr: expression,
      color: spec.color || '#2563eb',
      evaluate: (x: number): number =>
        evaluateMathNode(tree, x, m),
      usesM: containsVariable(tree, 'm'),
    });
  }

  ctx.save();

  try {
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;

    clipToRect(ctx, rect);

    drawCoordinateGrid(ctx, item, rect, palette);
    drawCoordinateAxes(ctx, item, rect, palette);

    const activeLesson = item.lesson;
    for (const fn of functions) {
      const isLessonTarget = Boolean(activeLesson && activeLesson.functionId === fn.id);
      if (isLessonTarget && activeLesson?.mode.kind === 'points') {
        // Suppress finished curve during point-by-point formation so students see points converge!
        continue;
      }
      if (isLessonTarget && activeLesson?.mode.kind === 'transform') {
        // Draw original f(x) as faint dashed reference curve while morphed curve animates on top
        ctx.save();
        ctx.globalAlpha = 0.34;
        ctx.setLineDash([7, 5]);
        drawFunctionCurve(ctx, fn, item, rect);
        ctx.restore();
        continue;
      }
      drawFunctionCurve(ctx, fn, item, rect);
    }

    if (
      item.showIntersections !== false &&
      functions.length >= 2
    ) {
      const intersectionPoints: Point[] = [];
      const dedupTolerance = Math.max(
        1e-7,
        (item.xMax - item.xMin) * 1e-8,
      );

      for (let i = 0; i < functions.length; i++) {
        for (let j = i + 1; j < functions.length; j++) {
          const intersections = findGraphIntersections(
            functions[i]!.evaluate,
            functions[j]!.evaluate,
            item.xMin,
            item.xMax,
          );

          for (const point of intersections) {
            if (
              point.y < item.yMin - EPSILON ||
              point.y > item.yMax + EPSILON
            ) {
              continue;
            }

            const duplicate = intersectionPoints.some(
              (existing) =>
                pointsEqual(
                  existing,
                  point,
                  dedupTolerance,
                ),
            );

            if (!duplicate) {
              intersectionPoints.push(point);
            }
          }
        }
      }

      const intersectionColor = isDarkBg
        ? '#fb923c'
        : '#ea580c';

      for (const point of intersectionPoints) {
        drawCoordinatePoint(
          ctx,
          point,
          toScreen(point, item),
          rect,
          palette,
          intersectionColor,
          true,
        );
      }
    }

    drawFunctionLegend(ctx, functions, m, rect, palette);
    drawWindowBorder(ctx, rect, palette);
  } finally {
    ctx.restore();
  }
}

// -----------------------------------------------------------------------------
// Sign number line construction — Grades 10–11
// -----------------------------------------------------------------------------

type SpecialPoint = {
  value: number;
  undefinedPoint: boolean;
};

/**
 * Collects denominator expressions, including denominators
 * within nested fractions and bases of negative powers.
 */
function collectDenominators(
  node: MathNode,
  result: MathNode[],
): void {
  switch (node.kind) {
    case 'number':
    case 'variable':
      return;

    case 'unary':
      collectDenominators(node.operand, result);
      return;

    case 'function':
      collectDenominators(node.argument, result);
      return;

    case 'binary':
      if (node.op === '/') {
        result.push(node.right);
      }

      if (
        node.op === '^' &&
        !containsVariable(node.right, 'x') &&
        evaluateMathNode(node.right, 0) < 0
      ) {
        result.push(node.left);
      }

      collectDenominators(node.left, result);
      collectDenominators(node.right, result);
  }
}

/**
 * Collects expressions whose zeros may be hidden by
 * even powers, multiplication, or a rational expression.
 */
function collectRootCandidates(
  node: MathNode,
  result: MathNode[],
): void {
  result.push(node);

  if (node.kind === 'unary') {
    collectRootCandidates(node.operand, result);
    return;
  }

  if (node.kind === 'function' && node.name === 'abs') {
    collectRootCandidates(node.argument, result);
    return;
  }

  if (node.kind !== 'binary') {
    return;
  }

  if (node.op === '*') {
    collectRootCandidates(node.left, result);
    collectRootCandidates(node.right, result);
  } else if (node.op === '/' || node.op === '^') {
    collectRootCandidates(node.left, result);
  }
}

function greatestCommonDivisor(a: number, b: number): number {
  let left = Math.abs(a);
  let right = Math.abs(b);

  while (right !== 0) {
    const remainder = left % right;
    left = right;
    right = remainder;
  }

  return left || 1;
}

/**
 * Snaps numbers close to integer, half, third, or quarter values
 * and produces compact reduced fractional labels.
 */
function snapTextbookValue(
  value: number,
): { value: number; label: string } {
  const tolerance = 1e-7 * Math.max(1, Math.abs(value));

  for (const denominator of [1, 2, 3, 4]) {
    const numerator = Math.round(value * denominator);
    const snapped = numerator / denominator;

    if (Math.abs(value - snapped) <= tolerance) {
      const divisor = greatestCommonDivisor(
        numerator,
        denominator,
      );

      const reducedNumerator = numerator / divisor;
      const reducedDenominator = denominator / divisor;

      return {
        value: snapped === 0 ? 0 : snapped,
        label:
          reducedDenominator === 1
            ? String(reducedNumerator)
            : `${reducedNumerator}/${reducedDenominator}`,
      };
    }
  }

  return {
    value,
    label: formatNumber(value, 4),
  };
}

function mergeSpecialPoints(
  points: SpecialPoint[],
  tolerance = 1e-7,
): SpecialPoint[] {
  const sorted = points
    .filter((point) => Number.isFinite(point.value))
    .sort((a, b) => a.value - b.value);

  const merged: SpecialPoint[] = [];

  for (const point of sorted) {
    const previous = merged[merged.length - 1];

    if (
      previous &&
      Math.abs(previous.value - point.value) <= tolerance
    ) {
      // A denominator zero takes precedence over an ordinary root.
      if (point.undefinedPoint) {
        previous.value = point.value;
        previous.undefinedPoint = true;
      }
    } else {
      merged.push({ ...point });
    }
  }

  return merged;
}

function evaluateInterval(
  fn: (x: number) => number,
  left: number | undefined,
  right: number | undefined,
): number {
  let candidates: number[];

  if (left === undefined && right === undefined) {
    candidates = [0, 1, -1, 2, -2, 10, -10];
  } else if (left === undefined && right !== undefined) {
    candidates = [
      right - 1,
      right - 0.5,
      right - 2,
      right - 5,
    ];
  } else if (right === undefined && left !== undefined) {
    candidates = [
      left + 1,
      left + 0.5,
      left + 2,
      left + 5,
    ];
  } else {
    const a = left!;
    const b = right!;
    const width = b - a;

    candidates = [
      a + width / 2,
      a + width / 4,
      a + width * 3 / 4,
      a + width / 8,
      a + width * 7 / 8,
    ];
  }

  let foundZero = false;

  for (const x of candidates) {
    const value = safeEvaluate(fn, x);

    if (Number.isFinite(value)) {
      if (value !== 0) {
        return value;
      }

      foundZero = true;
    }
  }

  return foundZero ? 0 : NaN;
}

/**
 * Builds a one-variable sign chart.
 *
 * Roots and denominator zeros are searched within [-20, 20].
 * Intervals are returned in ascending order, from -∞ to +∞.
 */
export function buildSignNumberLine(
  expr: string,
): {
  roots: NumberLineRootSpec[];
  intervals: NumberLineIntervalSpec[];
} | null {
  const parts = splitInequality(expr);

  if (!parts) {
    return null;
  }

  const lhs = parseMathExpression(parts.lhs, ['x']);
  const rhs = parseMathExpression(parts.rhs, ['x']);

  if (!lhs || !rhs) {
    return null;
  }

  const tree: MathNode = {
    kind: 'binary',
    op: '-',
    left: lhs,
    right: rhs,
  };

  const evaluate = (x: number): number =>
    evaluateMathNode(tree, x);

  const xMin = -20;
  const xMax = 20;
  const sampleCount = 8000;

  const denominators: MathNode[] = [];

  collectDenominators(lhs, denominators);
  collectDenominators(rhs, denominators);

  const specialPoints: SpecialPoint[] = [];

  // Search denominator expressions independently to retain
  // removable singularities and even-multiplicity poles.
  for (const denominator of denominators) {
    const denominatorFn = (x: number): number =>
      evaluateMathNode(denominator, x);

    if (
      !containsVariable(denominator, 'x') &&
      denominatorFn(0) === 0
    ) {
      return null;
    }

    const poles = findNumericalZeros(
      denominatorFn,
      xMin,
      xMax,
      sampleCount,
    );

    for (const pole of poles) {
      specialPoints.push({
        value: pole,
        undefinedPoint: true,
      });
    }
  }

  const rootCandidates: MathNode[] = [tree];

  // When one side is identically zero, preserve the structure
  // of the other side to resolve factored and rational roots.
  if (
    !containsVariable(rhs, 'x') &&
    evaluateMathNode(rhs, 0) === 0
  ) {
    collectRootCandidates(lhs, rootCandidates);
  }

  if (
    !containsVariable(lhs, 'x') &&
    evaluateMathNode(lhs, 0) === 0
  ) {
    collectRootCandidates(rhs, rootCandidates);
  }

  for (const candidate of rootCandidates) {
    if (!containsVariable(candidate, 'x')) {
      continue;
    }

    const candidateFn = (x: number): number =>
      evaluateMathNode(candidate, x);

    const numericalRoots = findNumericalZeros(
      candidateFn,
      xMin,
      xMax,
      sampleCount,
    );

    for (const root of numericalRoots) {
      const value = safeEvaluate(evaluate, root);

      if (!Number.isFinite(value)) {
        continue;
      }

      if (candidate !== tree) {
        const probe = 1e-4;

        const nearbyValues = [
          Math.abs(safeEvaluate(evaluate, root - probe)),
          Math.abs(safeEvaluate(evaluate, root + probe)),
        ].filter(Number.isFinite);

        const reference =
          nearbyValues.length > 0
            ? Math.max(...nearbyValues)
            : 0;

        if (
          value !== 0 &&
          (reference === 0 ||
            Math.abs(value) > reference * 1e-6)
        ) {
          continue;
        }
      }

      specialPoints.push({
        value: root,
        undefinedPoint: false,
      });
    }
  }

  const merged = mergeSpecialPoints(specialPoints);

  const snappedPoints = mergeSpecialPoints(
    merged.map((point) => ({
      value: snapTextbookValue(point.value).value,
      undefinedPoint: point.undefinedPoint,
    })),
  );

  const roots: NumberLineRootSpec[] = snappedPoints.map((point) => {
    const snapped = snapTextbookValue(point.value);

    return {
      value: snapped.value,
      label: snapped.label,
      included:
        !point.undefinedPoint && isInclusive(parts.op),
      ...(point.undefinedPoint
        ? { undefinedPoint: true }
        : {}),
    };
  });

  const intervals: NumberLineIntervalSpec[] = [];

  let hasDefinedInterval = false;

  for (let i = 0; i <= roots.length; i++) {
    const left = roots[i - 1]?.value;
    const right = roots[i]?.value;

    const value = evaluateInterval(evaluate, left, right);

    if (Number.isFinite(value)) {
      hasDefinedInterval = true;
    }

    intervals.push({
      sign: value >= 0 ? '+' : '-',
      satisfied: satisfiesInequality(value, parts.op),
    });
  }

  if (!hasDefinedInterval && roots.length === 0) {
    return null;
  }

  return {
    roots,
    intervals,
  };
}

// -----------------------------------------------------------------------------
// Sign number line rendering
// -----------------------------------------------------------------------------

function rectanglePolygon(
  left: number,
  top: number,
  right: number,
  bottom: number,
): Point[] {
  return [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ];
}

function rootMarker(
  root: NumberLineRootSpec,
  leftSatisfied: boolean,
  rightSatisfied: boolean,
): string {
  if (root.undefinedPoint) {
    return '||';
  }

  const openLeft = root.included ? '[' : '(';
  const openRight = root.included ? ']' : ')';

  if (leftSatisfied && rightSatisfied) {
    return root.included ? '◆' : ')(';
  }

  if (leftSatisfied) {
    return openRight;
  }

  if (rightSatisfied) {
    return openLeft;
  }

  return root.included ? '[]' : '()';
}

function drawNumberLineRoot(
  ctx: CanvasRenderingContext2D,
  root: NumberLineRootSpec,
  x: number,
  axisY: number,
  labelY: number,
  leftSatisfied: boolean,
  rightSatisfied: boolean,
  maximumLabelWidth: number,
  palette: RenderPalette,
  isDarkBg: boolean,
): void {
  ctx.save();

  const markerColor = root.undefinedPoint
    ? palette.text
    : isDarkBg
      ? '#60a5fa'
      : '#1d4ed8';

  ctx.strokeStyle = markerColor;
  ctx.fillStyle = markerColor;
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'square';
  ctx.setLineDash([]);

  if (root.undefinedPoint) {
    strokeLine(
      ctx,
      x - 4,
      axisY - 17,
      x - 4,
      axisY + 17,
    );

    strokeLine(
      ctx,
      x + 4,
      axisY - 17,
      x + 4,
      axisY + 17,
    );
  } else {
    const marker = rootMarker(
      root,
      leftSatisfied,
      rightSatisfied,
    );

    if (marker === '◆') {
      ctx.beginPath();
      ctx.moveTo(x, axisY - 6);
      ctx.lineTo(x + 6, axisY);
      ctx.lineTo(x, axisY + 6);
      ctx.lineTo(x - 6, axisY);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.font = '600 32px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(marker, x, axisY - 1);
    }
  }

  ctx.font = '700 18px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = palette.text;

  ctx.fillText(
    root.label,
    x,
    labelY,
    Math.max(1, maximumLabelWidth),
  );

  ctx.restore();
}

/**
 * Renders a Vietnamese textbook-style sign number line.
 *
 * Blue segments represent the solution intervals.
 * Diagonal hatching marks excluded intervals.
 */
export function renderNumberLine(
  ctx: CanvasRenderingContext2D,
  item: Extract<
    GeometryObjectItem,
    { kind: 'number-line' }
  >,
  isDarkBg: boolean,
): void {
  if (
    !Number.isFinite(item.x) ||
    !Number.isFinite(item.y) ||
    !Number.isFinite(item.width) ||
    item.width <= 40
  ) {
    return;
  }

  const palette = getPalette(isDarkBg);

  const x = item.x;
  const y = item.y;
  const width = item.width;
  const height = item.height && item.height > 100 ? item.height : 184;

  let roots = item.roots;
  let intervals = item.intervals;

  // Rebuild inconsistent or uninitialized persisted chart data.
  if (intervals.length !== roots.length + 1) {
    const computed = buildSignNumberLine(item.expr);

    if (!computed) {
      return;
    }

    roots = computed.roots;
    intervals = computed.intervals;
  }

  const padding = Math.min(32, width * 0.08);
  const axisLeft = x + padding;
  const axisRight = x + width - padding;
  const axisY = y + 104;

  const axisWidth = axisRight - axisLeft;
  const rootSpacing = axisWidth / (roots.length + 1);

  const blue = isDarkBg ? '#60a5fa' : '#2563eb';

  const positiveColor = isDarkBg
    ? '#34d399'
    : '#059669';

  const negativeColor = isDarkBg
    ? '#fb7185'
    : '#e11d48';

  const positions = roots.map(
    (_, index) => axisLeft + (index + 1) * rootSpacing,
  );

  const boundaries = [
    axisLeft,
    ...positions,
    axisRight,
  ];

  ctx.save();

  try {
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;

    // Transparent background: draw sign chart directly on the board without an opaque box
    // Header and inequality expression (rendered in crisp textbook KaTeX).
    drawInlineLatex(
      ctx,
      exprToLatex(item.expr),
      x + Math.min(20, padding),
      y + 26,
      19,
      palette.text,
      'left',
      'middle',
    );

    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1;

    strokeLine(
      ctx,
      x + Math.min(16, padding),
      y + 48,
      x + width - Math.min(16, padding),
      y + 48,
    );

    // Interval strips and sign labels.
    for (let i = 0; i < intervals.length; i++) {
      const interval = intervals[i]!;
      const left = boundaries[i]!;
      const right = boundaries[i + 1]!;
      const intervalWidth = right - left;

      if (intervalWidth <= 0) {
        continue;
      }

      const gap = Math.min(6, intervalWidth * 0.15);

      if (interval.satisfied) {
        ctx.fillStyle = isDarkBg
          ? 'rgba(96, 165, 250, 0.15)'
          : 'rgba(37, 99, 235, 0.11)';

        ctx.fillRect(
          left + gap,
          axisY - 18,
          Math.max(0, intervalWidth - gap * 2),
          36,
        );
      } else {
        drawHatching(
          ctx,
          rectanglePolygon(
            left + gap,
            axisY - 18,
            right - gap,
            axisY + 18,
          ),
          palette.muted,
          8,
          false,
          isDarkBg ? 0.48 : 0.38,
        );
      }

      ctx.font = '700 25px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      ctx.fillStyle =
        interval.sign === '+'
          ? positiveColor
          : negativeColor;

      ctx.fillText(
        interval.sign === '+' ? '+' : '−',
        (left + right) / 2,
        axisY - 32,
        Math.max(1, intervalWidth - 4),
      );
    }

    // Main real-number axis.
    ctx.strokeStyle = palette.axis;
    ctx.fillStyle = palette.axis;
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';

    strokeLine(
      ctx,
      axisLeft - 5,
      axisY,
      axisRight + 5,
      axisY,
    );

    drawArrowhead(
      ctx,
      axisRight + 6,
      axisY,
      0,
      10,
    );

    // Strong blue segments indicate the solution set.
    ctx.strokeStyle = blue;
    ctx.lineWidth = 5.5;
    ctx.lineCap = 'butt';

    for (let i = 0; i < intervals.length; i++) {
      if (!intervals[i]!.satisfied) {
        continue;
      }

      const left = boundaries[i]!;
      const right = boundaries[i + 1]!;
      const gap = Math.min(10, (right - left) * 0.15);

      strokeLine(
        ctx,
        i === 0 ? left - 3 : left + gap,
        axisY,
        i === intervals.length - 1
          ? right + 2
          : right - gap,
        axisY,
      );
    }

    // Root and pole markers.
    roots.forEach((root, index) => {
      drawNumberLineRoot(
        ctx,
        root,
        positions[index]!,
        axisY,
        axisY + 40,
        intervals[index]?.satisfied ?? false,
        intervals[index + 1]?.satisfied ?? false,
        rootSpacing - 5,
        palette,
        isDarkBg,
      );
    });

    ctx.fillStyle = palette.muted;
    ctx.font = 'italic 16px Arial, sans-serif';
    ctx.textBaseline = 'middle';

    ctx.textAlign = 'center';

    ctx.fillText(
      '−∞',
      axisLeft,
      axisY + 40,
      Math.max(1, rootSpacing / 2),
    );

    ctx.fillText(
      '+∞',
      axisRight,
      axisY + 40,
      Math.max(1, rootSpacing / 2),
    );

    ctx.fillStyle = palette.text;
    ctx.font = 'italic 600 16px Arial, sans-serif';
    ctx.textAlign = 'right';

    ctx.fillText(
      'x',
      x + width - 8,
      axisY - 11,
    );
  } finally {
    ctx.restore();
  }
}