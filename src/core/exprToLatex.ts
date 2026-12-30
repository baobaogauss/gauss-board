/**
 * Gauss Board — Shared Math Expression Pratt AST Parser, Symbolic Differentiator,
 * Publication-Grade LaTeX Printer & Verified Exact Value Formatter.
 */

export type MathFunctionName =
  | 'sqrt'
  | 'cbrt'
  | 'abs'
  | 'sin'
  | 'cos'
  | 'tan'
  | 'asin'
  | 'acos'
  | 'atan'
  | 'ln'
  | 'log'
  | 'exp'
  | 'floor'
  | 'ceil';

export type BinaryOp = '+' | '-' | '*' | '/' | '^';

export type MathExpr =
  | { kind: 'number'; value: number; raw?: string }
  | { kind: 'symbol'; name: string }
  | { kind: 'negate'; operand: MathExpr }
  | { kind: 'binary'; op: BinaryOp; left: MathExpr; right: MathExpr }
  | { kind: 'call'; fn: MathFunctionName; arg: MathExpr };

const KNOWN_FUNCTIONS: ReadonlySet<string> = new Set<MathFunctionName>([
  'sqrt',
  'cbrt',
  'abs',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'ln',
  'log',
  'exp',
  'floor',
  'ceil',
]);

const FUNCTION_PREFIXES = Array.from(KNOWN_FUNCTIONS).sort(
  (a, b) => b.length - a.length,
);

type Token =
  | { kind: 'number'; value: number; raw: string }
  | { kind: 'ident'; name: string }
  | { kind: 'fn'; name: MathFunctionName }
  | { kind: 'op'; value: BinaryOp }
  | { kind: 'lparen' }
  | { kind: 'rparen' }
  | { kind: 'pipe' }
  | { kind: 'eof' };

export function normalizeMathInput(raw: string): string {
  return raw
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/[−–—]/g, '-')
    .replace(/[×·⋅]/g, '*')
    .replace(/÷/g, '/')
    .replace(/π/g, 'pi')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/⁴/g, '^4')
    .replace(/√\s*\(/g, 'sqrt(')
    .replace(/√\s*([a-zA-Z0-9]+)/g, 'sqrt($1)')
    .trim();
}

function tokenize(input: string): Token[] | null {
  const src = normalizeMathInput(input);
  const rawTokens: Token[] = [];
  let i = 0;

  while (i < src.length) {
    const ch = src[i]!;
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // Number literal
    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < src.length && /[0-9]/.test(src[i + 1]!))) {
      const start = i;
      let hasDot = false;
      while (i < src.length) {
        const c = src[i]!;
        if (/[0-9]/.test(c)) {
          i += 1;
        } else if (c === '.' && !hasDot) {
          hasDot = true;
          i += 1;
        } else {
          break;
        }
      }
      // Scientific notation e.g. 1e-5
      if (i < src.length && (src[i] === 'e' || src[i] === 'E')) {
        const expStart = i;
        let j = i + 1;
        if (j < src.length && (src[j] === '+' || src[j] === '-')) j += 1;
        if (j < src.length && /[0-9]/.test(src[j]!)) {
          while (j < src.length && /[0-9]/.test(src[j]!)) j += 1;
          i = j;
        } else {
          i = expStart;
        }
      }
      const raw = src.slice(start, i);
      const value = Number(raw);
      if (!Number.isFinite(value)) return null;
      rawTokens.push({ kind: 'number', value, raw });
      continue;
    }

    // Identifiers & reserved functions (supports implicit products like 2x, mx, xsin(x), 2pi)
    if (/[a-zA-Z]/.test(ch)) {
      const restLower = src.slice(i).toLowerCase();

      // Check reserved function names first
      let matchedFn: MathFunctionName | null = null;
      for (const fnName of FUNCTION_PREFIXES) {
        if (restLower.startsWith(fnName)) {
          const nextChar = src[i + fnName.length];
          // Must be followed by '(' or whitespace+'(' or a variable/number (e.g. sin x)
          if (
            nextChar === '(' ||
            nextChar === ' ' ||
            nextChar === undefined ||
            /[0-9]/.test(nextChar) ||
            (fnName.length >= 2 && nextChar === 'x')
          ) {
            matchedFn = fnName as MathFunctionName;
            break;
          }
        }
      }
      if (matchedFn) {
        rawTokens.push({ kind: 'fn', name: matchedFn });
        i += matchedFn.length;
        continue;
      }

      // Check 'pi'
      if (restLower.startsWith('pi') && !/[a-zA-Z]/.test(src[i + 2] ?? '')) {
        rawTokens.push({ kind: 'ident', name: 'pi' });
        i += 2;
        continue;
      }

      // Single-letter mathematical variable/constant (x, y, m, e, a, b, c, t...)
      rawTokens.push({ kind: 'ident', name: ch.toLowerCase() });
      i += 1;
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      rawTokens.push({ kind: 'op', value: ch });
      i += 1;
      continue;
    }

    if (ch === '(' || ch === '[') {
      rawTokens.push({ kind: 'lparen' });
      i += 1;
      continue;
    }

    if (ch === ')' || ch === ']') {
      rawTokens.push({ kind: 'rparen' });
      i += 1;
      continue;
    }

    if (ch === '|') {
      rawTokens.push({ kind: 'pipe' });
      i += 1;
      continue;
    }

    return null;
  }

  // Convert balanced |expr| pairs to abs(expr)
  const resolvedPipes: Token[] = [];
  let inAbs = false;
  for (let k = 0; k < rawTokens.length; k += 1) {
    const tok = rawTokens[k]!;
    if (tok.kind === 'pipe') {
      if (!inAbs) {
        resolvedPipes.push({ kind: 'fn', name: 'abs' }, { kind: 'lparen' });
        inAbs = true;
      } else {
        resolvedPipes.push({ kind: 'rparen' });
        inAbs = false;
      }
    } else {
      resolvedPipes.push(tok);
    }
  }
  if (inAbs) return null;

  // Insert implicit multiplication tokens where mathematically required
  const tokens: Token[] = [];
  for (let k = 0; k < resolvedPipes.length; k += 1) {
    const cur = resolvedPipes[k]!;
    if (tokens.length > 0) {
      const prev = tokens[tokens.length - 1]!;
      const prevEndsValue =
        prev.kind === 'number' ||
        prev.kind === 'ident' ||
        prev.kind === 'rparen';
      const curStartsValue =
        cur.kind === 'number' ||
        cur.kind === 'ident' ||
        cur.kind === 'fn' ||
        cur.kind === 'lparen';
      if (prevEndsValue && curStartsValue) {
        tokens.push({ kind: 'op', value: '*' });
      }
    }
    tokens.push(cur);
  }

  tokens.push({ kind: 'eof' });
  return tokens;
}

class ExprParser {
  private pos = 0;
  constructor(private readonly tokens: Token[]) {}

  private peek(): Token {
    return this.tokens[this.pos] ?? { kind: 'eof' };
  }

  private consume(): Token {
    const tok = this.peek();
    if (this.pos < this.tokens.length) this.pos += 1;
    return tok;
  }

  public parse(): MathExpr | null {
    const node = this.parseAddSub();
    if (!node || this.peek().kind !== 'eof') return null;
    return node;
  }

  private parseAddSub(): MathExpr | null {
    let left = this.parseMulDiv();
    if (!left) return null;
    while (true) {
      const tok = this.peek();
      if (tok.kind === 'op' && (tok.value === '+' || tok.value === '-')) {
        this.consume();
        const right = this.parseMulDiv();
        if (!right) return null;
        left = { kind: 'binary', op: tok.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private parseMulDiv(): MathExpr | null {
    let left = this.parseUnary();
    if (!left) return null;
    while (true) {
      const tok = this.peek();
      if (tok.kind === 'op' && (tok.value === '*' || tok.value === '/')) {
        this.consume();
        const right = this.parseUnary();
        if (!right) return null;
        left = { kind: 'binary', op: tok.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  // Note: unary minus has LOWER precedence than '^' so -x^2 === -(x^2), while (-x)^2 is explicit.
  private parseUnary(): MathExpr | null {
    const tok = this.peek();
    if (tok.kind === 'op' && tok.value === '+') {
      this.consume();
      return this.parseUnary();
    }
    if (tok.kind === 'op' && tok.value === '-') {
      this.consume();
      const operand = this.parseUnary();
      if (!operand) return null;
      return { kind: 'negate', operand };
    }
    return this.parsePower();
  }

  private parsePower(): MathExpr | null {
    const base = this.parsePrimary();
    if (!base) return null;
    const tok = this.peek();
    if (tok.kind === 'op' && tok.value === '^') {
      this.consume();
      // Right-associative & allows unary sign in exponent: e^-x^2
      const exponent = this.parseUnary();
      if (!exponent) return null;
      return { kind: 'binary', op: '^', left: base, right: exponent };
    }
    return base;
  }

  private parsePrimary(): MathExpr | null {
    const tok = this.peek();
    if (tok.kind === 'number') {
      this.consume();
      return { kind: 'number', value: tok.value, raw: tok.raw };
    }
    if (tok.kind === 'ident') {
      this.consume();
      return { kind: 'symbol', name: tok.name };
    }
    if (tok.kind === 'fn') {
      this.consume();
      if (this.peek().kind === 'lparen') {
        this.consume();
        const arg = this.parseAddSub();
        if (!arg || this.peek().kind !== 'rparen') return null;
        this.consume();
        return { kind: 'call', fn: tok.name, arg };
      }
      // Allow shorthand e.g. sin x or sqrt 2
      const arg = this.parseUnary();
      if (!arg) return null;
      return { kind: 'call', fn: tok.name, arg };
    }
    if (tok.kind === 'lparen') {
      this.consume();
      const inner = this.parseAddSub();
      if (!inner || this.peek().kind !== 'rparen') return null;
      this.consume();
      return inner;
    }
    return null;
  }
}

export function parseMathExpr(input: string): MathExpr | null {
  const cleaned = input.trim().replace(/^y\s*=\s*/i, '').replace(/^f\s*\(\s*x\s*\)\s*=\s*/i, '');
  if (!cleaned) return null;
  const tokens = tokenize(cleaned);
  if (!tokens) return null;
  return new ExprParser(tokens).parse();
}

// -----------------------------------------------------------------------------
// Fast AST Evaluator
// -----------------------------------------------------------------------------

export function evaluateMathExpr(
  node: MathExpr,
  env: { x: number; y?: number; m?: number },
): number {
  switch (node.kind) {
    case 'number':
      return node.value;
    case 'symbol': {
      if (node.name === 'x') return env.x;
      if (node.name === 'y') return env.y ?? 0;
      if (node.name === 'm') return env.m ?? 0;
      if (node.name === 'pi') return Math.PI;
      if (node.name === 'e') return Math.E;
      return NaN;
    }
    case 'negate':
      return -evaluateMathExpr(node.operand, env);
    case 'binary': {
      const l = evaluateMathExpr(node.left, env);
      const r = evaluateMathExpr(node.right, env);
      if (!Number.isFinite(l) || !Number.isFinite(r)) return NaN;
      switch (node.op) {
        case '+':
          return l + r;
        case '-':
          return l - r;
        case '*':
          return l * r;
        case '/':
          return Math.abs(r) < 1e-15 ? NaN : l / r;
        case '^': {
          // Preserve real odd roots of negative bases when exponent is integer or 1/odd
          if (l < 0 && !Number.isInteger(r)) {
            const inv = 1 / r;
            const roundedInv = Math.round(inv);
            if (Math.abs(inv - roundedInv) < 1e-9 && roundedInv % 2 !== 0) {
              return -Math.pow(-l, r);
            }
            return NaN;
          }
          const res = Math.pow(l, r);
          return Number.isFinite(res) ? res : NaN;
        }
      }
      break;
    }
    case 'call': {
      const a = evaluateMathExpr(node.arg, env);
      if (!Number.isFinite(a)) return NaN;
      switch (node.fn) {
        case 'sqrt':
          return a < 0 ? NaN : Math.sqrt(a);
        case 'cbrt':
          return Math.cbrt(a);
        case 'abs':
          return Math.abs(a);
        case 'sin':
          return Math.sin(a);
        case 'cos':
          return Math.cos(a);
        case 'tan':
          return Math.abs(Math.cos(a)) < 1e-12 ? NaN : Math.tan(a);
        case 'asin':
          return a < -1 || a > 1 ? NaN : Math.asin(a);
        case 'acos':
          return a < -1 || a > 1 ? NaN : Math.acos(a);
        case 'atan':
          return Math.atan(a);
        case 'ln':
          return a <= 0 ? NaN : Math.log(a);
        case 'log':
          return a <= 0 ? NaN : Math.log10(a);
        case 'exp':
          return Math.exp(a);
        case 'floor':
          return Math.floor(a);
        case 'ceil':
          return Math.ceil(a);
      }
    }
  }
  return NaN;
}

// -----------------------------------------------------------------------------
// Symbolic Differentiation & Algebraic Simplification
// -----------------------------------------------------------------------------

const ZERO: MathExpr = { kind: 'number', value: 0 };
const ONE: MathExpr = { kind: 'number', value: 1 };

export function substituteParamM(node: MathExpr, mValue: number): MathExpr {
  switch (node.kind) {
    case 'number':
      return node;
    case 'symbol':
      return node.name === 'm' ? { kind: 'number', value: mValue } : node;
    case 'negate':
      return { kind: 'negate', operand: substituteParamM(node.operand, mValue) };
    case 'binary':
      return {
        kind: 'binary',
        op: node.op,
        left: substituteParamM(node.left, mValue),
        right: substituteParamM(node.right, mValue),
      };
    case 'call':
      return { kind: 'call', fn: node.fn, arg: substituteParamM(node.arg, mValue) };
  }
}

export function simplifyMathExpr(node: MathExpr): MathExpr {
  switch (node.kind) {
    case 'number':
    case 'symbol':
      return node;
    case 'negate': {
      const op = simplifyMathExpr(node.operand);
      if (op.kind === 'number') {
        const val = -op.value;
        return { kind: 'number', value: Object.is(val, -0) ? 0 : val };
      }
      if (op.kind === 'negate') return op.operand;
      return { kind: 'negate', operand: op };
    }
    case 'call': {
      const arg = simplifyMathExpr(node.arg);
      return { kind: 'call', fn: node.fn, arg };
    }
    case 'binary': {
      const l = simplifyMathExpr(node.left);
      const r = simplifyMathExpr(node.right);
      if (l.kind === 'number' && r.kind === 'number') {
        const v = evaluateMathExpr({ kind: 'binary', op: node.op, left: l, right: r }, { x: 0 });
        if (Number.isFinite(v) && (node.op !== '/' || Number.isInteger(v))) {
          return { kind: 'number', value: Object.is(v, -0) ? 0 : v };
        }
      }
      if (node.op === '+') {
        if (l.kind === 'number' && l.value === 0) return r;
        if (r.kind === 'number' && r.value === 0) return l;
      } else if (node.op === '-') {
        if (r.kind === 'number' && r.value === 0) return l;
        if (l.kind === 'number' && l.value === 0) return simplifyMathExpr({ kind: 'negate', operand: r });
      } else if (node.op === '*') {
        if ((l.kind === 'number' && l.value === 0) || (r.kind === 'number' && r.value === 0)) {
          return ZERO;
        }
        if (l.kind === 'number' && l.value === 1) return r;
        if (r.kind === 'number' && r.value === 1) return l;
        if (l.kind === 'number' && l.value === -1) return simplifyMathExpr({ kind: 'negate', operand: r });
        if (r.kind === 'number' && r.value === -1) return simplifyMathExpr({ kind: 'negate', operand: l });
      } else if (node.op === '/') {
        if (l.kind === 'number' && l.value === 0) return ZERO;
        if (r.kind === 'number' && r.value === 1) return l;
      } else if (node.op === '^') {
        if (r.kind === 'number' && r.value === 0) return ONE;
        if (r.kind === 'number' && r.value === 1) return l;
        if (l.kind === 'number' && l.value === 1) return ONE;
      }
      return { kind: 'binary', op: node.op, left: l, right: r };
    }
  }
}

export function diffMathExpr(node: MathExpr, variable = 'x'): MathExpr {
  const d = (n: MathExpr): MathExpr => diffMathExpr(n, variable);
  const bin = (op: BinaryOp, left: MathExpr, right: MathExpr): MathExpr =>
    simplifyMathExpr({ kind: 'binary', op, left, right });

  switch (node.kind) {
    case 'number':
      return ZERO;
    case 'symbol':
      return node.name === variable ? ONE : ZERO;
    case 'negate':
      return simplifyMathExpr({ kind: 'negate', operand: d(node.operand) });
    case 'binary': {
      const { op, left: u, right: v } = node;
      if (op === '+' || op === '-') {
        return bin(op, d(u), d(v));
      }
      if (op === '*') {
        return bin('+', bin('*', d(u), v), bin('*', u, d(v)));
      }
      if (op === '/') {
        const num = bin('-', bin('*', d(u), v), bin('*', u, d(v)));
        const den = bin('^', v, { kind: 'number', value: 2 });
        return bin('/', num, den);
      }
      if (op === '^') {
        const dv = d(v);
        if (dv.kind === 'number' && dv.value === 0) {
          // Power rule: v * u^(v-1) * u'
          return bin(
            '*',
            bin('*', v, bin('^', u, bin('-', v, ONE))),
            d(u),
          );
        }
        const du = d(u);
        if (du.kind === 'number' && du.value === 0) {
          // Exponential rule: u^v * ln(u) * v'
          if (u.kind === 'symbol' && u.name === 'e') {
            return bin('*', node, dv);
          }
          return bin('*', bin('*', node, { kind: 'call', fn: 'ln', arg: u }), dv);
        }
        // General u^v: u^v * (v'*ln(u) + v*u'/u)
        return bin(
          '*',
          node,
          bin(
            '+',
            bin('*', dv, { kind: 'call', fn: 'ln', arg: u }),
            bin('/', bin('*', v, du), u),
          ),
        );
      }
      return ZERO;
    }
    case 'call': {
      const u = node.arg;
      const du = d(u);
      switch (node.fn) {
        case 'sqrt':
          return bin('/', du, bin('*', { kind: 'number', value: 2 }, { kind: 'call', fn: 'sqrt', arg: u }));
        case 'cbrt':
          return bin(
            '/',
            du,
            bin(
              '*',
              { kind: 'number', value: 3 },
              bin('^', { kind: 'call', fn: 'cbrt', arg: u }, { kind: 'number', value: 2 }),
            ),
          );
        case 'abs':
          // Piecewise derivative u * u' / |u| (undefined when u = 0)
          return bin('/', bin('*', u, du), { kind: 'call', fn: 'abs', arg: u });
        case 'sin':
          return bin('*', { kind: 'call', fn: 'cos', arg: u }, du);
        case 'cos':
          return simplifyMathExpr({
            kind: 'negate',
            operand: bin('*', { kind: 'call', fn: 'sin', arg: u }, du),
          });
        case 'tan':
          return bin('/', du, bin('^', { kind: 'call', fn: 'cos', arg: u }, { kind: 'number', value: 2 }));
        case 'asin':
          return bin('/', du, { kind: 'call', fn: 'sqrt', arg: bin('-', ONE, bin('^', u, { kind: 'number', value: 2 })) });
        case 'acos':
          return simplifyMathExpr({
            kind: 'negate',
            operand: bin('/', du, { kind: 'call', fn: 'sqrt', arg: bin('-', ONE, bin('^', u, { kind: 'number', value: 2 })) }),
          });
        case 'atan':
          return bin('/', du, bin('+', ONE, bin('^', u, { kind: 'number', value: 2 })));
        case 'ln':
          return bin('/', du, u);
        case 'log':
          return bin('/', du, bin('*', u, { kind: 'call', fn: 'ln', arg: { kind: 'number', value: 10 } }));
        case 'exp':
          return bin('*', { kind: 'call', fn: 'exp', arg: u }, du);
        default:
          return ZERO;
      }
    }
  }
}

// -----------------------------------------------------------------------------
// Precedence-Aware Publication-Grade LaTeX Printer (Zero raw '*' or '^')
// -----------------------------------------------------------------------------

function precedence(node: MathExpr): number {
  switch (node.kind) {
    case 'number':
    case 'symbol':
    case 'call':
      return 5;
    case 'negate':
      return 3;
    case 'binary':
      if (node.op === '+' || node.op === '-') return 1;
      if (node.op === '*' || node.op === '/') return 2;
      return 4;
  }
}

function startsWithNumber(node: MathExpr): boolean {
  if (node.kind === 'number') return true;
  if (node.kind === 'binary' && (node.op === '*' || node.op === '^')) {
    return startsWithNumber(node.left);
  }
  return false;
}

function endsWithNumber(node: MathExpr): boolean {
  if (node.kind === 'number') return true;
  if (node.kind === 'binary' && node.op === '*') {
    return endsWithNumber(node.right);
  }
  return false;
}

function wrapParens(tex: string): string {
  if (tex.includes('\\frac') || tex.includes('\\sqrt')) {
    return `\\left(${tex}\\right)`;
  }
  return `(${tex})`;
}

export function astToLatex(node: MathExpr): string {
  switch (node.kind) {
    case 'number': {
      if (node.raw && /^[0-9]+(\.[0-9]+)?$/.test(node.raw)) {
        return node.raw;
      }
      if (Number.isInteger(node.value)) return String(node.value);
      return String(Number(node.value.toFixed(6)));
    }
    case 'symbol': {
      if (node.name === 'pi') return '\\pi';
      return node.name;
    }
    case 'negate': {
      const inner = astToLatex(node.operand);
      if (node.operand.kind === 'binary' && (node.operand.op === '+' || node.operand.op === '-')) {
        return `-${wrapParens(inner)}`;
      }
      return `-${inner}`;
    }
    case 'call': {
      const inner = astToLatex(node.arg);
      switch (node.fn) {
        case 'sqrt':
          return `\\sqrt{${inner}}`;
        case 'cbrt':
          return `\\sqrt[3]{${inner}}`;
        case 'abs':
          return `\\left|${inner}\\right|`;
        case 'exp':
          return `e^{${inner}}`;
        case 'sin':
        case 'cos':
        case 'tan':
        case 'ln':
        case 'log':
          return `\\${node.fn}${wrapParens(inner)}`;
        case 'asin':
          return `\\arcsin${wrapParens(inner)}`;
        case 'acos':
          return `\\arccos${wrapParens(inner)}`;
        case 'atan':
          return `\\arctan${wrapParens(inner)}`;
        case 'floor':
          return `\\lfloor ${inner} \\rfloor`;
        case 'ceil':
          return `\\lceil ${inner} \\rceil`;
      }
      break;
    }
    case 'binary': {
      const { op, left, right } = node;
      if (op === '/') {
        return `\\frac{${astToLatex(left)}}{${astToLatex(right)}}`;
      }
      if (op === '^') {
        const leftTex = astToLatex(left);
        const needBaseParens =
          left.kind === 'negate' ||
          left.kind === 'binary' ||
          (left.kind === 'number' && left.value < 0) ||
          (left.kind === 'call' && left.fn !== 'abs');
        const baseStr = needBaseParens ? wrapParens(leftTex) : leftTex;
        return `${baseStr}^{${astToLatex(right)}}`;
      }
      if (op === '*') {
        const lStr =
          precedence(left) < 2 ? wrapParens(astToLatex(left)) : astToLatex(left);
        const rStr =
          precedence(right) < 2 || right.kind === 'negate'
            ? wrapParens(astToLatex(right))
            : astToLatex(right);
        // Use explicit \cdot only when adjacent numbers or fraction*number would be ambiguous
        const needDot =
          (endsWithNumber(left) && startsWithNumber(right)) ||
          (left.kind === 'binary' && left.op === '/' && startsWithNumber(right)) ||
          (right.kind === 'binary' && right.op === '/' && endsWithNumber(left));
        return needDot ? `${lStr} \\cdot ${rStr}` : `${lStr}${rStr}`;
      }
      if (op === '+') {
        if (right.kind === 'negate') {
          return `${astToLatex(left)} - ${astToLatex(right.operand)}`;
        }
        return `${astToLatex(left)} + ${astToLatex(right)}`;
      }
      if (op === '-') {
        const rTex = astToLatex(right);
        const needRParens =
          right.kind === 'binary' && (right.op === '+' || right.op === '-');
        return `${astToLatex(left)} - ${needRParens ? wrapParens(rTex) : rTex}`;
      }
    }
  }
  return '';
}

/**
 * Converts any user math expression or inequality into clean textbook LaTeX
 * (eliminating raw '*' and '^', building structural \frac, \sqrt, |x|, etc.).
 */
export function exprToLatex(
  rawInput: string,
  options?: { prefix?: string },
): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';

  // Handle inequalities like "2*x - y <= 3" or "x^2 - 3*x + 2 > 0"
  const norm = normalizeMathInput(trimmed);
  const ineqMatch = /^([^<>]+?)(<=|>=|<|>)([^<>]+)$/.exec(norm);
  if (ineqMatch) {
    const lhsAst = parseMathExpr(ineqMatch[1]!);
    const rhsAst = parseMathExpr(ineqMatch[3]!);
    if (lhsAst && rhsAst) {
      const opTex =
        ineqMatch[2] === '<='
          ? '\\le'
          : ineqMatch[2] === '>='
            ? '\\ge'
            : ineqMatch[2];
      return `${astToLatex(lhsAst)} ${opTex} ${astToLatex(rhsAst)}`;
    }
  }

  // Handle explicit "y = ..." prefix if user typed it
  const hasYPrefix = /^y\s*=/i.test(trimmed);
  const ast = parseMathExpr(trimmed);
  if (!ast) {
    // Graceful cleanup if user is mid-typing an incomplete expression
    return trimmed
      .replace(/<=/g, '\\le ')
      .replace(/>=/g, '\\ge ')
      .replace(/\*/g, '');
  }

  const body = astToLatex(ast);
  if (options?.prefix) {
    return `${options.prefix}${body}`;
  }
  return hasYPrefix ? `y = ${body}` : body;
}

// -----------------------------------------------------------------------------
// Exact Rational & Radical Value Formatter (Continued Fractions + Verification)
// -----------------------------------------------------------------------------

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

function bestRational(
  value: number,
  maxDen = 64,
  tol = 1e-7,
): { p: number; q: number } | null {
  if (!Number.isFinite(value)) return null;
  const sign = value < 0 ? -1 : 1;
  const x = Math.abs(value);
  let p0 = 0;
  let q0 = 1;
  let p1 = 1;
  let q1 = 0;
  let rem = x;

  for (let iter = 0; iter < 24; iter += 1) {
    const a = Math.floor(rem);
    const p2 = a * p1 + p0;
    const q2 = a * q1 + q0;
    if (q2 > maxDen) break;
    p0 = p1;
    q0 = q1;
    p1 = p2;
    q1 = q2;
    const err = Math.abs(x - p1 / q1);
    if (err <= tol * Math.max(1, x)) {
      const g = gcd(p1, q1);
      return { p: sign * (p1 / g), q: q1 / g };
    }
    const frac = rem - a;
    if (frac < 1e-12) break;
    rem = 1 / frac;
  }

  if (q1 > 0 && Math.abs(x - p1 / q1) <= tol * Math.max(1, x)) {
    const g = gcd(p1, q1);
    return { p: sign * (p1 / g), q: q1 / g };
  }
  return null;
}

function extractSquareFactor(n: number): { outer: number; inner: number } {
  let outer = 1;
  let inner = Math.abs(Math.round(n));
  for (let k = 2; k * k <= inner; k += 1) {
    while (inner % (k * k) === 0) {
      outer *= k;
      inner /= k * k;
    }
  }
  return { outer, inner };
}

/**
 * Formats a numerical value into exact textbook LaTeX (\frac{p}{q}, a\sqrt{d}/b, \pi)
 * when recognized with high precision (and optional symbolic verification callback),
 * otherwise falls back honestly to a compact decimal.
 */
export function formatExactValueLatex(
  value: number,
  verifyCandidate?: (candidate: number) => boolean,
): string {
  if (!Number.isFinite(value)) {
    return value > 0 ? '+\\infty' : value < 0 ? '-\\infty' : '?';
  }

  if (Math.abs(value) < 1e-9) return '0';

  const roundedInt = Math.round(value);
  if (Math.abs(value - roundedInt) < 1e-7) {
    if (!verifyCandidate || verifyCandidate(roundedInt)) {
      return String(roundedInt);
    }
  }

  // 1) Exact rational p/q (q <= 64)
  const rat = bestRational(value, 64, 1e-6);
  if (rat && rat.q <= 64) {
    const cand = rat.p / rat.q;
    if (!verifyCandidate || verifyCandidate(cand)) {
      if (rat.q === 1) return String(rat.p);
      return rat.p < 0
        ? `-\\frac{${-rat.p}}{${rat.q}}`
        : `\\frac{${rat.p}}{${rat.q}}`;
    }
  }

  // 2) Quadratic radical ±(a/b)*sqrt(d) by recognizing value^2 as rational p/q
  const sq = value * value;
  const sqRat = bestRational(sq, 36, 1e-6);
  if (sqRat && sqRat.p > 0 && sqRat.q > 0) {
    const { outer: outN, inner: inN } = extractSquareFactor(sqRat.p * sqRat.q);
    const den = sqRat.q;
    if (inN > 1 && inN <= 50) {
      const g = gcd(outN, den);
      const numCoeff = outN / g;
      const denCoeff = den / g;
      const sign = value < 0 ? -1 : 1;
      const cand = sign * ((numCoeff * Math.sqrt(inN)) / denCoeff);
      if (
        Math.abs(cand - value) < 1e-6 * Math.max(1, Math.abs(value)) &&
        (!verifyCandidate || verifyCandidate(cand))
      ) {
        const prefix = sign < 0 ? '-' : '';
        const rad = numCoeff === 1 ? `\\sqrt{${inN}}` : `${numCoeff}\\sqrt{${inN}}`;
        return denCoeff === 1 ? `${prefix}${rad}` : `${prefix}\\frac{${rad}}{${denCoeff}}`;
      }
    }
  }

  // 3) Rational multiple of pi (p/q * pi, q <= 12)
  const piRatio = bestRational(value / Math.PI, 12, 1e-6);
  if (piRatio && piRatio.p !== 0) {
    const cand = (piRatio.p / piRatio.q) * Math.PI;
    if (!verifyCandidate || verifyCandidate(cand)) {
      const prefix = piRatio.p < 0 ? '-' : '';
      const absP = Math.abs(piRatio.p);
      const top = absP === 1 ? '\\pi' : `${absP}\\pi`;
      return piRatio.q === 1 ? `${prefix}${top}` : `${prefix}\\frac{${top}}{${piRatio.q}}`;
    }
  }

  // 4) Clean decimal fallback
  const fixed = Number(value.toFixed(2));
  return Object.is(fixed, -0) ? '0' : String(fixed);
}
