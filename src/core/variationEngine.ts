/**
 * Gauss Board — Vietnamese THPT SGK Automatic Variation Table Engine (Bảng Biến Thiên)
 *
 * Domain-preserving symbolic differentiation + exact/hybrid root solver (Brent + tangency
 * minimization) + one-sided limit analysis + 3-row Vietnamese textbook KaTeX Canvas renderer.
 */

import {
  astToLatex,
  diffMathExpr,
  evaluateMathExpr,
  formatExactValueLatex,
  parseMathExpr,
  substituteParamM,
  type MathExpr,
} from './exprToLatex';
import {
  drawInlineLatex,
  measureInlineLatex,
  type InlineLatexRequest,
} from './latexEngine';
import type { GeometryObjectItem } from './types';
import { tr } from './i18n';

export type VariationTableItem = Extract<
  GeometryObjectItem,
  { kind: 'variation-table' }
>;

export type LimitValue =
  | { kind: 'finite'; value: number; latex: string }
  | { kind: 'pos-inf'; latex: '+\\infty' }
  | { kind: 'neg-inf'; latex: '-\\infty' }
  | { kind: 'none'; latex: string };

export interface VariationColumn {
  /** null for -infinity / +infinity */
  x: number | null;
  xLatex: string;
  kind: 'neg-inf' | 'pos-inf' | 'stationary' | 'non-diff' | 'pole' | 'hole' | 'boundary';
  /** Whether y' is 0, undefined (||), or none */
  yPrimeMark: '0' | '||' | '';
  /** Whether y itself is undefined (||) */
  yUndefined: boolean;
  /** Value of y at x (if defined) */
  yValue: LimitValue;
  /** Left limit x -> x0^- (for poles/holes or right boundary) */
  leftLimit: LimitValue;
  /** Right limit x -> x0^+ (for poles/holes or left boundary) */
  rightLimit: LimitValue;
}

export interface VariationIntervalCell {
  fromIndex: number;
  toIndex: number;
  inDomain: boolean;
  sign: '+' | '-' | '0' | '';
}

export interface VariationTableAnalysis {
  expr: string;
  latexExpr: string;
  derivativeLatex: string;
  columns: VariationColumn[];
  intervals: VariationIntervalCell[];
  ok: boolean;
  error?: string;
}

interface DomainConstraints {
  denominators: MathExpr[];
  sqrtArgs: MathExpr[];
  logArgs: MathExpr[];
  absArgs: MathExpr[];
  tanArgs: MathExpr[];
}

const ANALYSIS_CACHE = new Map<string, VariationTableAnalysis>();
const ANALYSIS_CACHE_LIMIT = 80;

function collectConstraints(node: MathExpr, out: DomainConstraints): void {
  switch (node.kind) {
    case 'number':
    case 'symbol':
      return;
    case 'negate':
      collectConstraints(node.operand, out);
      return;
    case 'binary':
      if (node.op === '/') {
        out.denominators.push(node.right);
      }
      collectConstraints(node.left, out);
      collectConstraints(node.right, out);
      return;
    case 'call':
      if (node.fn === 'sqrt') out.sqrtArgs.push(node.arg);
      if (node.fn === 'ln' || node.fn === 'log') out.logArgs.push(node.arg);
      if (node.fn === 'abs') out.absArgs.push(node.arg);
      if (node.fn === 'tan') out.tanArgs.push(node.arg);
      collectConstraints(node.arg, out);
      return;
  }
}

// -----------------------------------------------------------------------------
// Exact Polynomial Extraction (degree <= 4) + Hybrid Brent/Tangency Root Solver
// -----------------------------------------------------------------------------

function addPoly(a: number[], b: number[]): number[] {
  const len = Math.max(a.length, b.length);
  const res = new Array<number>(len).fill(0);
  for (let i = 0; i < len; i += 1) {
    res[i] = (a[i] ?? 0) + (b[i] ?? 0);
  }
  return trimPoly(res);
}

function mulPoly(a: number[], b: number[]): number[] {
  const res = new Array<number>(Math.max(1, a.length + b.length - 1)).fill(0);
  for (let i = 0; i < a.length; i += 1) {
    for (let j = 0; j < b.length; j += 1) {
      res[i + j] += a[i]! * b[j]!;
    }
  }
  return trimPoly(res);
}

function trimPoly(p: number[]): number[] {
  let end = p.length - 1;
  while (end > 0 && Math.abs(p[end]!) < 1e-12) end -= 1;
  return p.slice(0, end + 1);
}

function extractPoly(node: MathExpr): number[] | null {
  switch (node.kind) {
    case 'number':
      return [node.value];
    case 'symbol':
      if (node.name === 'x') return [0, 1];
      if (node.name === 'pi') return [Math.PI];
      if (node.name === 'e') return [Math.E];
      return null;
    case 'negate': {
      const p = extractPoly(node.operand);
      return p ? p.map((c) => -c) : null;
    }
    case 'call':
      return null;
    case 'binary': {
      const l = extractPoly(node.left);
      const r = extractPoly(node.right);
      if (!l || !r) return null;
      if (node.op === '+') return addPoly(l, r);
      if (node.op === '-') return addPoly(l, r.map((c) => -c));
      if (node.op === '*') {
        if (l.length - 1 + (r.length - 1) > 6) return null;
        return mulPoly(l, r);
      }
      if (node.op === '/') {
        if (r.length === 1 && Math.abs(r[0]!) > 1e-12) {
          return l.map((c) => c / r[0]!);
        }
        return null;
      }
      if (node.op === '^') {
        if (r.length === 1 && Number.isInteger(r[0]!) && r[0]! >= 0 && r[0]! <= 6) {
          const exp = r[0]!;
          if ((l.length - 1) * exp > 6) return null;
          let acc = [1];
          for (let k = 0; k < exp; k += 1) acc = mulPoly(acc, l);
          return acc;
        }
        return null;
      }
    }
  }
  return null;
}

function extractRational(node: MathExpr): { num: number[]; den: number[] } | null {
  const poly = extractPoly(node);
  if (poly) return { num: poly, den: [1] };
  if (node.kind === 'binary' && node.op === '/') {
    const num = extractPoly(node.left);
    const den = extractPoly(node.right);
    if (num && den) return { num, den };
  }
  if (node.kind === 'binary' && (node.op === '+' || node.op === '-')) {
    const l = extractRational(node.left);
    const r = extractRational(node.right);
    if (l && r) {
      const rNum = node.op === '-' ? r.num.map((c) => -c) : r.num;
      const num = addPoly(mulPoly(l.num, r.den), mulPoly(rNum, l.den));
      const den = mulPoly(l.den, r.den);
      if (num.length <= 7 && den.length <= 7) {
        return { num, den };
      }
    }
  }
  if (node.kind === 'negate') {
    const inner = extractRational(node.operand);
    if (inner) return { num: inner.num.map((c) => -c), den: inner.den };
  }
  return null;
}

function solvePolyRootsExact(coeffs: number[]): number[] | null {
  const p = trimPoly(coeffs);
  const deg = p.length - 1;
  if (deg <= 0) return [];
  if (deg === 1) {
    return [-p[0]! / p[1]!];
  }
  if (deg === 2) {
    const [c, b, a] = [p[0]!, p[1]!, p[2]!];
    const disc = b * b - 4 * a * c;
    if (disc < -1e-11) return [];
    if (Math.abs(disc) <= 1e-11) return [-b / (2 * a)];
    const s = Math.sqrt(disc);
    return [(-b - s) / (2 * a), (-b + s) / (2 * a)].sort((u, v) => u - v);
  }
  if (deg === 3) {
    // Normalize x^3 + b x^2 + c x + d = 0
    const a = p[3]!;
    const b = p[2]! / a;
    const c = p[1]! / a;
    const d = p[0]! / a;
    const p3 = c - (b * b) / 3;
    const q3 = (2 * b * b * b) / 27 - (b * c) / 3 + d;
    const disc = (q3 * q3) / 4 + (p3 * p3 * p3) / 27;
    const shift = -b / 3;
    if (disc > 1e-12) {
      const s = Math.sqrt(disc);
      return [Math.cbrt(-q3 / 2 + s) + Math.cbrt(-q3 / 2 - s) + shift];
    }
    if (Math.abs(disc) <= 1e-12) {
      if (Math.abs(q3) <= 1e-12) return [shift];
      const u = Math.cbrt(-q3 / 2);
      return [2 * u + shift, -u + shift].sort((x, y) => x - y);
    }
    const r = Math.sqrt((-p3 * p3 * p3) / 27);
    const phi = Math.acos(Math.max(-1, Math.min(1, -q3 / (2 * r))));
    const m = 2 * Math.cbrt(r);
    return [
      m * Math.cos(phi / 3) + shift,
      m * Math.cos((phi + 2 * Math.PI) / 3) + shift,
      m * Math.cos((phi + 4 * Math.PI) / 3) + shift,
    ].sort((x, y) => x - y);
  }
  // Biquadratic a x^4 + c x^2 + e = 0
  if (deg === 4 && Math.abs(p[3]!) < 1e-11 && Math.abs(p[1]!) < 1e-11) {
    const tRoots = solvePolyRootsExact([p[0]!, p[2]!, p[4]!]) ?? [];
    const out: number[] = [];
    for (const t of tRoots) {
      if (Math.abs(t) < 1e-11) {
        out.push(0);
      } else if (t > 0) {
        const s = Math.sqrt(t);
        out.push(-s, s);
      }
    }
    return out.sort((u, v) => u - v);
  }
  return null;
}

function brentRoot(
  fn: (x: number) => number,
  a0: number,
  b0: number,
  tol = 1e-11,
): number | null {
  let a = a0;
  let b = b0;
  let fa = fn(a);
  let fb = fn(b);
  if (!Number.isFinite(fa) || !Number.isFinite(fb)) return null;
  if (Math.abs(fa) < tol) return a;
  if (Math.abs(fb) < tol) return b;
  if (fa * fb > 0) return null;

  let c = a;
  let fc = fa;
  let d = b - a;
  let e = d;

  for (let iter = 0; iter < 80; iter += 1) {
    if ((fb > 0 && fc > 0) || (fb < 0 && fc < 0)) {
      c = a;
      fc = fa;
      d = b - a;
      e = d;
    }
    if (Math.abs(fc) < Math.abs(fb)) {
      a = b;
      b = c;
      c = a;
      fa = fb;
      fb = fc;
      fc = fa;
    }
    const tol1 = 2e-15 * Math.abs(b) + 0.5 * tol;
    const xm = 0.5 * (c - b);
    if (Math.abs(xm) <= tol1 || Math.abs(fb) < 1e-13) {
      return b;
    }
    if (Math.abs(e) >= tol1 && Math.abs(fa) > Math.abs(fb)) {
      const s = fb / fa;
      let p: number;
      let q: number;
      if (a === c) {
        p = 2 * xm * s;
        q = 1 - s;
      } else {
        q = fa / fc;
        const r = fb / fc;
        p = s * (2 * xm * q * (q - r) - (b - a) * (r - 1));
        q = (q - 1) * (r - 1) * (s - 1);
      }
      if (p > 0) q = -q;
      p = Math.abs(p);
      if (2 * p < Math.min(3 * xm * q - Math.abs(tol1 * q), Math.abs(e * q))) {
        e = d;
        d = p / q;
      } else {
        d = xm;
        e = d;
      }
    } else {
      d = xm;
      e = d;
    }
    a = b;
    fa = fb;
    b += Math.abs(d) > tol1 ? d : xm > 0 ? tol1 : -tol1;
    fb = fn(b);
    if (!Number.isFinite(fb)) return null;
  }
  return b;
}

function goldenMinAbs(
  fn: (x: number) => number,
  a0: number,
  b0: number,
  tol = 1e-10,
): { x: number; absVal: number } | null {
  const phi = (Math.sqrt(5) - 1) / 2;
  let a = a0;
  let b = b0;
  let c = b - phi * (b - a);
  let d = a + phi * (b - a);
  let fc = Math.abs(fn(c));
  let fd = Math.abs(fn(d));
  if (!Number.isFinite(fc) || !Number.isFinite(fd)) return null;

  for (let iter = 0; iter < 70 && b - a > tol; iter += 1) {
    if (fc < fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - phi * (b - a);
      fc = Math.abs(fn(c));
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + phi * (b - a);
      fd = Math.abs(fn(d));
    }
    if (!Number.isFinite(fc) || !Number.isFinite(fd)) return null;
  }
  const mid = 0.5 * (a + b);
  const v = Math.abs(fn(mid));
  return Number.isFinite(v) ? { x: mid, absVal: v } : null;
}

function dedupeSorted(values: number[], eps = 1e-5): number[] {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const out: number[] = [];
  for (const val of sorted) {
    const clean = Math.abs(val) < 1e-10 ? 0 : val;
    if (out.length === 0 || Math.abs(clean - out[out.length - 1]!) > eps) {
      out.push(clean);
    }
  }
  return out;
}

function stripPositiveExpFactors(expr: MathExpr): MathExpr {
  if (expr.kind === 'binary' && expr.op === '*') {
    if (expr.left.kind === 'call' && expr.left.fn === 'exp') {
      return stripPositiveExpFactors(expr.right);
    }
    if (expr.right.kind === 'call' && expr.right.fn === 'exp') {
      return stripPositiveExpFactors(expr.left);
    }
    return {
      kind: 'binary',
      op: '*',
      left: stripPositiveExpFactors(expr.left),
      right: stripPositiveExpFactors(expr.right),
    };
  }
  if (expr.kind === 'binary' && expr.op === '/') {
    return {
      kind: 'binary',
      op: '/',
      left: stripPositiveExpFactors(expr.left),
      right: expr.right,
    };
  }
  if (expr.kind === 'negate') {
    return { kind: 'negate', operand: stripPositiveExpFactors(expr.operand) };
  }
  return expr;
}

function findRealRoots(
  rawExpr: MathExpr,
  windowMin = -30,
  windowMax = 30,
): number[] {
  const expr = stripPositiveExpFactors(rawExpr);
  // Fast exact path for polynomials & rational numerators
  const rat = extractRational(expr);
  if (rat) {
    const exact = solvePolyRootsExact(rat.num);
    if (exact !== null) {
      return dedupeSorted(
        exact.filter((r) => {
          const denVal = rat.den.reduce((acc, c, idx) => acc + c * Math.pow(r, idx), 0);
          return Math.abs(denVal) > 1e-8;
        }),
      );
    }
  }

  const fn = (x: number) => evaluateMathExpr(expr, { x });
  const roots: number[] = [];

  // Build multi-resolution sample grid (dense near origin, wider further out)
  const xs: number[] = [];
  const innerMin = Math.max(windowMin, -12);
  const innerMax = Math.min(windowMax, 12);
  if (windowMin < innerMin) {
    const steps = 80;
    for (let i = 0; i < steps; i += 1) {
      xs.push(windowMin + ((innerMin - windowMin) * i) / steps);
    }
  }
  const innerSteps = 480;
  for (let i = 0; i <= innerSteps; i += 1) {
    xs.push(innerMin + ((innerMax - innerMin) * i) / innerSteps);
  }
  if (windowMax > innerMax) {
    const steps = 80;
    for (let i = 1; i <= steps; i += 1) {
      xs.push(innerMax + ((windowMax - innerMax) * i) / steps);
    }
  }

  const ys = xs.map(fn);

  for (let i = 0; i < xs.length; i += 1) {
    const y = ys[i]!;
    if (Number.isFinite(y) && Math.abs(y) < 1e-9) {
      const yPrev = i > 0 ? ys[i - 1]! : NaN;
      const yNext = i + 1 < xs.length ? ys[i + 1]! : NaN;
      const isFlatUnderflow =
        Number.isFinite(yPrev) &&
        Number.isFinite(yNext) &&
        Math.abs(yPrev) < 1e-11 &&
        Math.abs(yNext) < 1e-11;
      if (!isFlatUnderflow) {
        roots.push(xs[i]!);
      }
    }
    if (i + 1 < xs.length) {
      const y1 = ys[i]!;
      const y2 = ys[i + 1]!;
      if (Number.isFinite(y1) && Number.isFinite(y2) && y1 * y2 < 0) {
        // Avoid false brackets across vertical poles (huge jump)
        if (Math.abs(y1) < 1e4 && Math.abs(y2) < 1e4) {
          const r = brentRoot(fn, xs[i]!, xs[i + 1]!);
          if (r !== null && Math.abs(fn(r)) < 1e-5) {
            roots.push(r);
          }
        }
      }
    }
    // Catch even-multiplicity tangential roots (e.g. f'(x) = 3x^2 for y = x^3)
    if (i > 0 && i + 1 < xs.length) {
      const a0 = Math.abs(ys[i - 1]!);
      const a1 = Math.abs(ys[i]!);
      const a2 = Math.abs(ys[i + 1]!);
      if (
        Number.isFinite(a0) &&
        Number.isFinite(a1) &&
        Number.isFinite(a2) &&
        a1 <= a0 &&
        a1 <= a2 &&
        a1 < 0.25
      ) {
        const minRes = goldenMinAbs(fn, xs[i - 1]!, xs[i + 1]!);
        if (minRes && minRes.absVal < 1e-6) {
          roots.push(minRes.x);
        }
      }
    }
  }

  return dedupeSorted(roots, 1e-4);
}

// -----------------------------------------------------------------------------
// Symbolic & Numerical Limit Evaluation
// -----------------------------------------------------------------------------

function makeFiniteLimit(val: number): LimitValue {
  const clean = Math.abs(val) < 1e-9 ? 0 : val;
  return {
    kind: 'finite',
    value: clean,
    latex: formatExactValueLatex(clean),
  };
}

function evalLimitAtInfinity(
  expr: MathExpr,
  sign: -1 | 1,
): LimitValue {
  // Exact polynomial/rational limit at ±∞
  const rat = extractRational(expr);
  if (rat) {
    const nDeg = rat.num.length - 1;
    const dDeg = rat.den.length - 1;
    const nLead = rat.num[nDeg]!;
    const dLead = rat.den[dDeg]!;
    if (Math.abs(nLead) < 1e-12) {
      return makeFiniteLimit(0);
    }
    if (nDeg < dDeg) {
      return makeFiniteLimit(0);
    }
    if (nDeg === dDeg) {
      return makeFiniteLimit(nLead / dLead);
    }
    const diffDeg = nDeg - dDeg;
    const leadSign = Math.sign(nLead / dLead) * (diffDeg % 2 === 0 ? 1 : sign);
    return leadSign > 0
      ? { kind: 'pos-inf', latex: '+\\infty' }
      : { kind: 'neg-inf', latex: '-\\infty' };
  }

  // Numerical asymptotic probing
  const xs = [50, 200, 1000, 5000, 25000].map((v) => sign * v);
  const vals = xs.map((x) => evaluateMathExpr(expr, { x }));
  const finite = vals.filter(Number.isFinite);
  if (finite.length < 2) {
    return { kind: 'none', latex: '' };
  }
  const last = finite[finite.length - 1]!;
  const prev = finite[finite.length - 2]!;
  if (Math.abs(last) > 1e4 && Math.abs(last) > Math.abs(prev) * 1.4) {
    return last > 0
      ? { kind: 'pos-inf', latex: '+\\infty' }
      : { kind: 'neg-inf', latex: '-\\infty' };
  }
  if (Math.abs(last - prev) < 1e-3 * Math.max(1, Math.abs(last))) {
    return makeFiniteLimit(last);
  }
  // Slowly growing (e.g. ln(x) or sqrt(x))
  if (finite.length >= 3) {
    const d1 = finite[finite.length - 1]! - finite[finite.length - 2]!;
    const d0 = finite[finite.length - 2]! - finite[finite.length - 3]!;
    if (d1 > 0.05 && d0 > 0.05 && last > prev) {
      return { kind: 'pos-inf', latex: '+\\infty' };
    }
    if (d1 < -0.05 && d0 < -0.05 && last < prev) {
      return { kind: 'neg-inf', latex: '-\\infty' };
    }
  }
  return makeFiniteLimit(last);
}

function evalOneSidedLimit(
  expr: MathExpr,
  x0: number,
  side: -1 | 1,
): LimitValue {
  const hs = [1e-2, 1e-3, 1e-4, 1e-5, 1e-6, 1e-7];
  const vals: number[] = [];
  for (const h of hs) {
    const v = evaluateMathExpr(expr, { x: x0 + side * h });
    if (Number.isFinite(v)) vals.push(v);
  }
  if (vals.length === 0) {
    return { kind: 'none', latex: '' };
  }
  const last = vals[vals.length - 1]!;
  const prev = vals.length >= 2 ? vals[vals.length - 2]! : last;

  // Diverging pole check (rapid monotonic explosion as h -> 0)
  if (
    Math.abs(last) > 500 &&
    Math.abs(last) > Math.abs(prev) * 1.8 &&
    Math.sign(last) === Math.sign(prev)
  ) {
    return last > 0
      ? { kind: 'pos-inf', latex: '+\\infty' }
      : { kind: 'neg-inf', latex: '-\\infty' };
  }
  // Logarithmic divergence (e.g. ln(x) -> -inf as x -> 0+)
  if (vals.length >= 4) {
    const step1 = vals[vals.length - 1]! - vals[vals.length - 2]!;
    const step2 = vals[vals.length - 2]! - vals[vals.length - 3]!;
    if (step1 < -1.2 && step2 < -1.2) {
      return { kind: 'neg-inf', latex: '-\\infty' };
    }
    if (step1 > 1.2 && step2 > 1.2) {
      return { kind: 'pos-inf', latex: '+\\infty' };
    }
  }
  return makeFiniteLimit(last);
}

function isInDomainAt(
  expr: MathExpr,
  constraints: DomainConstraints,
  x: number,
): boolean {
  for (const den of constraints.denominators) {
    const v = evaluateMathExpr(den, { x });
    if (!Number.isFinite(v) || Math.abs(v) < 1e-9) return false;
  }
  for (const sq of constraints.sqrtArgs) {
    const v = evaluateMathExpr(sq, { x });
    if (!Number.isFinite(v) || v < -1e-9) return false;
  }
  for (const lg of constraints.logArgs) {
    const v = evaluateMathExpr(lg, { x });
    if (!Number.isFinite(v) || v <= 1e-9) return false;
  }
  const y = evaluateMathExpr(expr, { x });
  return Number.isFinite(y);
}

// -----------------------------------------------------------------------------
// Main Function Analyzer (Cached by expr + paramM)
// -----------------------------------------------------------------------------

export function analyzeVariationTable(
  rawExpr: string,
  paramM = 0,
): VariationTableAnalysis {
  const cacheKey = `${rawExpr.trim()}\0${Number(paramM.toFixed(4))}`;
  const cached = ANALYSIS_CACHE.get(cacheKey);
  if (cached) return cached;

  const parsed = parseMathExpr(rawExpr);
  if (!parsed) {
    return {
      expr: rawExpr,
      latexExpr: rawExpr,
      derivativeLatex: '',
      columns: [],
      intervals: [],
      ok: false,
      error: tr('Biểu thức hàm số chưa hợp lệ.', 'Invalid function expression.'),
    };
  }

  const expr = substituteParamM(parsed, paramM);
  const latexExpr = astToLatex(parsed);
  const derivAst = diffMathExpr(expr, 'x');
  const derivativeLatex = astToLatex(derivAst);

  // Stage A: Domain constraints from ORIGINAL AST (before simplification)
  const constraints: DomainConstraints = {
    denominators: [],
    sqrtArgs: [],
    logArgs: [],
    absArgs: [],
    tanArgs: [],
  };
  collectConstraints(expr, constraints);

  const denRoots: number[] = [];
  for (const d of constraints.denominators) {
    denRoots.push(...findRealRoots(d, -30, 30));
  }

  const boundaryRoots: number[] = [];
  for (const sq of constraints.sqrtArgs) {
    boundaryRoots.push(...findRealRoots(sq, -30, 30));
  }
  for (const lg of constraints.logArgs) {
    boundaryRoots.push(...findRealRoots(lg, -30, 30));
  }

  const nonDiffRoots: number[] = [];
  for (const ab of constraints.absArgs) {
    nonDiffRoots.push(...findRealRoots(ab, -30, 30));
  }

  // Stage B: Stationary points f'(x) = 0
  const isConstant =
    derivAst.kind === 'number' && Math.abs(derivAst.value) < 1e-12;
  const stationaryRoots = isConstant ? [] : findRealRoots(derivAst, -30, 30);

  // Merge all critical x-coordinates in ascending order (cap to 8 interior points for clean SGK table)
  const allFiniteX = dedupeSorted(
    [...denRoots, ...boundaryRoots, ...nonDiffRoots, ...stationaryRoots],
    1e-4,
  ).slice(0, 8);

  const hasMatch = (list: number[], x: number): boolean =>
    list.some((v) => Math.abs(v - x) < 1e-3);

  // Classify left & right unbounded domain presence
  const testLeftInf = allFiniteX.length > 0 ? allFiniteX[0]! - 5 : -5;
  const testRightInf = allFiniteX.length > 0 ? allFiniteX[allFiniteX.length - 1]! + 5 : 5;
  const hasLeftInfDomain = isInDomainAt(expr, constraints, testLeftInf);
  const hasRightInfDomain = isInDomainAt(expr, constraints, testRightInf);

  // Build ordered columns
  const columns: VariationColumn[] = [];

  // Always start with -∞ if left side is in domain OR there are no finite points
  if (hasLeftInfDomain || allFiniteX.length === 0) {
    const lim = hasLeftInfDomain
      ? evalLimitAtInfinity(expr, -1)
      : { kind: 'none' as const, latex: '' };
    columns.push({
      x: null,
      xLatex: '-\\infty',
      kind: 'neg-inf',
      yPrimeMark: '',
      yUndefined: false,
      yValue: lim,
      leftLimit: { kind: 'none', latex: '' },
      rightLimit: lim,
    });
  }

  for (const x0 of allFiniteX) {
    const isDenZero = hasMatch(denRoots, x0);
    const isLogZero = constraints.logArgs.some((lg) => {
      const v = evaluateMathExpr(lg, { x: x0 });
      return Number.isFinite(v) && Math.abs(v) < 1e-5;
    });
    const isSqrtZero = constraints.sqrtArgs.some((sq) => {
      const v = evaluateMathExpr(sq, { x: x0 });
      return Number.isFinite(v) && Math.abs(v) < 1e-5;
    });
    const inLeft = isInDomainAt(expr, constraints, x0 - 1e-3);
    const inRight = isInDomainAt(expr, constraints, x0 + 1e-3);

    // Skip points completely outside domain on both sides and at x0
    if (!inLeft && !inRight && !isInDomainAt(expr, constraints, x0)) {
      continue;
    }

    const leftLim = inLeft
      ? evalOneSidedLimit(expr, x0, -1)
      : { kind: 'none' as const, latex: '' };
    const rightLim = inRight
      ? evalOneSidedLimit(expr, x0, 1)
      : { kind: 'none' as const, latex: '' };

    const xLatex = formatExactValueLatex(x0);

    if (isDenZero || isLogZero) {
      const isPole =
        leftLim.kind === 'pos-inf' ||
        leftLim.kind === 'neg-inf' ||
        rightLim.kind === 'pos-inf' ||
        rightLim.kind === 'neg-inf';
      columns.push({
        x: x0,
        xLatex,
        kind: isPole ? 'pole' : 'hole',
        yPrimeMark: '||',
        yUndefined: true,
        yValue: { kind: 'none', latex: '' },
        leftLimit: leftLim,
        rightLimit: rightLim,
      });
      continue;
    }

    const yAt = evaluateMathExpr(expr, { x: x0 });
    const yVal: LimitValue = Number.isFinite(yAt)
      ? makeFiniteLimit(yAt)
      : leftLim.kind !== 'none'
        ? leftLim
        : rightLim;

    if (isSqrtZero && (!inLeft || !inRight)) {
      columns.push({
        x: x0,
        xLatex,
        kind: 'boundary',
        yPrimeMark: '||',
        yUndefined: false,
        yValue: yVal,
        leftLimit: inLeft ? yVal : { kind: 'none', latex: '' },
        rightLimit: inRight ? yVal : { kind: 'none', latex: '' },
      });
      continue;
    }

    if (hasMatch(nonDiffRoots, x0)) {
      // Check if left and right derivatives actually differ (e.g. |x| at 0)
      const dL = evaluateMathExpr(derivAst, { x: x0 - 1e-4 });
      const dR = evaluateMathExpr(derivAst, { x: x0 + 1e-4 });
      const nonDiff = !Number.isFinite(dL) || !Number.isFinite(dR) || Math.abs(dL - dR) > 1e-2;
      columns.push({
        x: x0,
        xLatex,
        kind: nonDiff ? 'non-diff' : 'stationary',
        yPrimeMark: nonDiff ? '||' : '0',
        yUndefined: false,
        yValue: yVal,
        leftLimit: yVal,
        rightLimit: yVal,
      });
      continue;
    }

    // Stationary point f'(x0) = 0 inside domain
    if (inLeft && inRight) {
      columns.push({
        x: x0,
        xLatex,
        kind: 'stationary',
        yPrimeMark: '0',
        yUndefined: false,
        yValue: yVal,
        leftLimit: yVal,
        rightLimit: yVal,
      });
    }
  }

  if (hasRightInfDomain || allFiniteX.length === 0) {
    const lim = hasRightInfDomain
      ? evalLimitAtInfinity(expr, 1)
      : { kind: 'none' as const, latex: '' };
    columns.push({
      x: null,
      xLatex: '+\\infty',
      kind: 'pos-inf',
      yPrimeMark: '',
      yUndefined: false,
      yValue: lim,
      leftLimit: lim,
      rightLimit: { kind: 'none', latex: '' },
    });
  }

  // Stage C: Evaluate derivative sign on each interval between adjacent columns
  const intervals: VariationIntervalCell[] = [];
  for (let i = 0; i < columns.length - 1; i += 1) {
    const cL = columns[i]!;
    const cR = columns[i + 1]!;
    let sampleX: number;
    if (cL.x === null && cR.x === null) {
      sampleX = 0;
    } else if (cL.x === null) {
      sampleX = cR.x! - 1.5;
    } else if (cR.x === null) {
      sampleX = cL.x + 1.5;
    } else {
      sampleX = 0.5 * (cL.x + cR.x);
    }

    const inDom = isInDomainAt(expr, constraints, sampleX);
    if (!inDom) {
      intervals.push({ fromIndex: i, toIndex: i + 1, inDomain: false, sign: '' });
      continue;
    }

    if (isConstant) {
      intervals.push({ fromIndex: i, toIndex: i + 1, inDomain: true, sign: '0' });
      continue;
    }

    let dVal = evaluateMathExpr(derivAst, { x: sampleX });
    // Fallback to central finite difference if symbolic derivative returned NaN
    if (!Number.isFinite(dVal)) {
      const h = 1e-4;
      dVal =
        (evaluateMathExpr(expr, { x: sampleX + h }) -
          evaluateMathExpr(expr, { x: sampleX - h })) /
        (2 * h);
    }

    const sign: '+' | '-' | '0' | '' =
      !Number.isFinite(dVal)
        ? ''
        : Math.abs(dVal) < 1e-10
          ? '0'
          : dVal > 0
            ? '+'
            : '-';
    intervals.push({ fromIndex: i, toIndex: i + 1, inDomain: true, sign });
  }

  const result: VariationTableAnalysis = {
    expr: rawExpr,
    latexExpr,
    derivativeLatex,
    columns,
    intervals,
    ok: columns.length >= 2,
  };

  if (ANALYSIS_CACHE.size >= ANALYSIS_CACHE_LIMIT) {
    const oldest = ANALYSIS_CACHE.keys().next().value;
    if (oldest !== undefined) ANALYSIS_CACHE.delete(oldest);
  }
  ANALYSIS_CACHE.set(cacheKey, result);
  return result;
}

// -----------------------------------------------------------------------------
// Vietnamese SGK 3-Row Variation Table Renderer (HiDPI + KaTeX + Responsive)
// -----------------------------------------------------------------------------

function getYAnchorTier(
  lim: LimitValue,
  neighborSign: '+' | '-' | '0' | '',
  side: 'left-of-interval' | 'right-of-interval',
): 'top' | 'mid' | 'bottom' {
  if (lim.kind === 'pos-inf') return 'top';
  if (lim.kind === 'neg-inf') return 'bottom';
  if (neighborSign === '0') return 'mid';
  if (side === 'left-of-interval') {
    return neighborSign === '+' ? 'bottom' : neighborSign === '-' ? 'top' : 'mid';
  }
  return neighborSign === '+' ? 'top' : neighborSign === '-' ? 'bottom' : 'mid';
}

function drawArrowSegment(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  lineWidth: number,
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 12) return;

  const angle = Math.atan2(dy, dx);
  const headLen = Math.min(13, Math.max(8, lineWidth * 4.6));
  const headAngle = Math.PI / 7;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2 - Math.cos(angle) * (headLen * 0.65), y2 - Math.sin(angle) * (headLen * 0.65));
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(
    x2 - headLen * Math.cos(angle - headAngle),
    y2 - headLen * Math.sin(angle - headAngle),
  );
  ctx.lineTo(
    x2 - headLen * Math.cos(angle + headAngle),
    y2 - headLen * Math.sin(angle + headAngle),
  );
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function collectVariationTableLatexRequests(
  item: VariationTableItem,
  isDarkBg: boolean,
): InlineLatexRequest[] {
  const analysis = analyzeVariationTable(item.expr, item.paramM ?? 0);
  if (!analysis.ok) return [];

  const textColor = isDarkBg ? '#f8fafc' : '#0f172a';
  const accentColor = isDarkBg ? '#93c5fd' : '#1d4ed8';
  const scaleFactor = Math.max(0.72, Math.min(1.45, Math.min(item.width / 760, item.height / 320)));
  const cellFont = Math.round(21 * scaleFactor);
  const titleFont = Math.round(20 * scaleFactor);

  const reqs: InlineLatexRequest[] = [
    { tex: `y = ${analysis.latexExpr}`, fontSize: titleFont, color: accentColor },
    { tex: 'x', fontSize: cellFont, color: textColor },
    { tex: "y'", fontSize: cellFont, color: textColor },
    { tex: 'y', fontSize: cellFont, color: textColor },
    { tex: '+', fontSize: cellFont, color: textColor },
    { tex: '-', fontSize: cellFont, color: textColor },
    { tex: '0', fontSize: cellFont, color: textColor },
  ];

  for (const col of analysis.columns) {
    if (col.xLatex) reqs.push({ tex: col.xLatex, fontSize: cellFont, color: textColor });
    if (col.yValue.latex) reqs.push({ tex: col.yValue.latex, fontSize: cellFont, color: textColor });
    if (col.leftLimit.latex) reqs.push({ tex: col.leftLimit.latex, fontSize: cellFont, color: textColor });
    if (col.rightLimit.latex) reqs.push({ tex: col.rightLimit.latex, fontSize: cellFont, color: textColor });
  }
  return reqs;
}

export function renderVariationTable(
  ctx: CanvasRenderingContext2D,
  item: VariationTableItem,
  isDarkBg: boolean,
): void {
  const analysis = analyzeVariationTable(item.expr, item.paramM ?? 0);

  const { x, y, width, height } = item;
  const border = isDarkBg ? 'rgba(226, 232, 240, 0.72)' : 'rgba(15, 23, 42, 0.82)';
  const gridLine = isDarkBg ? 'rgba(226, 232, 240, 0.52)' : 'rgba(30, 41, 59, 0.68)';
  const textColor = isDarkBg ? '#f8fafc' : '#0f172a';
  const accentColor = isDarkBg ? '#93c5fd' : '#1d4ed8';
  const arrowColor = isDarkBg ? '#38bdf8' : '#1e40af';
  const hatchColor = isDarkBg ? 'rgba(226, 232, 240, 0.25)' : 'rgba(100, 116, 139, 0.28)';

  const scaleFactor = Math.max(0.72, Math.min(1.45, Math.min(width / 760, height / 320)));
  const cellFont = Math.round(21 * scaleFactor);
  const titleFont = Math.round(20 * scaleFactor);
  const headerH = Math.round(40 * scaleFactor);

  ctx.save();
  try {
    // Transparent textbook table drawn directly onto the board (no dark/gray opaque fill)
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 6);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = border;
    ctx.stroke();

    ctx.font = `700 ${Math.round(14 * scaleFactor)}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillStyle = isDarkBg ? '#cbd5e1' : '#334155';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const headerTitle = item.title?.trim() || tr('Bảng biến thiên:', 'Variation Table:');
    ctx.fillText(headerTitle, x + 14, y + headerH / 2);
    const titlePrefixW = ctx.measureText(headerTitle).width;

    drawInlineLatex(
      ctx,
      `y = ${analysis.latexExpr}`,
      x + 22 + titlePrefixW,
      y + headerH / 2,
      titleFont,
      accentColor,
      'left',
      'middle',
    );

    if (!analysis.ok || analysis.columns.length < 2) {
      ctx.fillStyle = isDarkBg ? '#fca5a5' : '#dc2626';
      ctx.font = `600 15px "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(
        analysis.error ??
          tr(
            'Không thể phân tích bảng biến thiên cho hàm này.',
            'Unable to analyze variation table for this function.',
          ),
        x + width / 2,
        y + headerH + (height - headerH) / 2,
      );
      return;
    }

    // Table geometry below header
    const tableTop = y + headerH;
    const tableH = Math.max(120, height - headerH);
    const labelColW = Math.max(54, Math.min(82, width * 0.095));
    const rowXH = tableH * 0.22;
    const rowYpH = tableH * 0.22;
    const rowYH = tableH - rowXH - rowYpH;

    const yLine1 = tableTop + rowXH;
    const yLine2 = yLine1 + rowYpH;
    const contentLeft = x + labelColW;
    const contentW = Math.max(80, width - labelColW);

    // Outer table gridlines (classic Vietnamese SGK style)
    ctx.strokeStyle = gridLine;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    // Header separator
    ctx.moveTo(x, tableTop);
    ctx.lineTo(x + width, tableTop);
    // Row 1 / Row 2 divider
    ctx.moveTo(x, yLine1);
    ctx.lineTo(x + width, yLine1);
    // Row 2 / Row 3 divider
    ctx.moveTo(x, yLine2);
    ctx.lineTo(x + width, yLine2);
    // Label column vertical divider
    ctx.moveTo(contentLeft, tableTop);
    ctx.lineTo(contentLeft, y + height);
    ctx.stroke();

    // Row labels (x, y', y) in KaTeX
    drawInlineLatex(ctx, 'x', x + labelColW / 2, tableTop + rowXH / 2, cellFont, textColor, 'center', 'middle');
    drawInlineLatex(ctx, "y'", x + labelColW / 2, yLine1 + rowYpH / 2, cellFont, textColor, 'center', 'middle');
    drawInlineLatex(ctx, 'y', x + labelColW / 2, yLine2 + rowYH / 2, cellFont, textColor, 'center', 'middle');

    // Compute x-positions for every column
    const nCols = analysis.columns.length;
    const padEdge = Math.max(38, Math.min(68, contentW * 0.08));
    const usableW = Math.max(40, contentW - padEdge * 2);
    const colXs: number[] = [];
    for (let i = 0; i < nCols; i += 1) {
      colXs.push(contentLeft + padEdge + (usableW * i) / (nCols - 1));
    }

    // 1) Draw shaded excluded domain intervals first
    for (const iv of analysis.intervals) {
      if (iv.inDomain) continue;
      const xL = colXs[iv.fromIndex]!;
      const xR = colXs[iv.toIndex]!;
      ctx.save();
      ctx.beginPath();
      ctx.rect(xL, yLine1, xR - xL, rowYpH + rowYH);
      ctx.clip();
      ctx.fillStyle = isDarkBg ? 'rgba(51, 65, 85, 0.35)' : 'rgba(203, 213, 225, 0.35)';
      ctx.fillRect(xL, yLine1, xR - xL, rowYpH + rowYH);
      ctx.strokeStyle = hatchColor;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let hx = xL - (rowYpH + rowYH); hx < xR + (rowYpH + rowYH); hx += 12) {
        ctx.moveTo(hx, yLine1 + rowYpH + rowYH);
        ctx.lineTo(hx + rowYpH + rowYH, yLine1);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 2) Draw Row 1 (x values) & Row 2 (y' marks: 0 or ||)
    const doubleBarGap = 5;
    for (let i = 0; i < nCols; i += 1) {
      const col = analysis.columns[i]!;
      const cx = colXs[i]!;

      drawInlineLatex(
        ctx,
        col.xLatex,
        cx,
        tableTop + rowXH / 2,
        cellFont,
        textColor,
        'center',
        'middle',
      );

      if (col.yPrimeMark === '0') {
        drawInlineLatex(
          ctx,
          '0',
          cx,
          yLine1 + rowYpH / 2,
          cellFont,
          textColor,
          'center',
          'middle',
        );
      } else if (col.yPrimeMark === '||') {
        ctx.save();
        ctx.strokeStyle = textColor;
        ctx.lineWidth = 1.6;
        const barBottom = col.yUndefined ? y + height - 2 : yLine2 - 2;
        ctx.beginPath();
        ctx.moveTo(cx - doubleBarGap / 2, yLine1 + 2);
        ctx.lineTo(cx - doubleBarGap / 2, barBottom);
        ctx.moveTo(cx + doubleBarGap / 2, yLine1 + 2);
        ctx.lineTo(cx + doubleBarGap / 2, barBottom);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 3) Draw Row 2 interval signs (+, -, 0)
    for (const iv of analysis.intervals) {
      if (!iv.inDomain || !iv.sign) continue;
      const midX = 0.5 * (colXs[iv.fromIndex]! + colXs[iv.toIndex]!);
      const signColor =
        iv.sign === '+'
          ? isDarkBg
            ? '#4ade80'
            : '#15803d'
          : iv.sign === '-'
            ? isDarkBg
              ? '#f87171'
              : '#dc2626'
            : textColor;
      drawInlineLatex(
        ctx,
        iv.sign,
        midX,
        yLine1 + rowYpH / 2,
        cellFont,
        signColor,
        'center',
        'middle',
      );
    }

    // 4) Draw Row 3 (y values, split left/right limits around ||, and smooth diagonal arrows)
    const yTopAnchor = yLine2 + Math.max(24, rowYH * 0.21);
    const yMidAnchor = yLine2 + rowYH * 0.5;
    const yBotAnchor = yLine2 + rowYH - Math.max(24, rowYH * 0.21);

    const tierToY = (tier: 'top' | 'mid' | 'bottom'): number =>
      tier === 'top' ? yTopAnchor : tier === 'bottom' ? yBotAnchor : yMidAnchor;

    // Pre-compute vertical level for each column's left-side & right-side limit/value
    const leftYPos: number[] = new Array(nCols).fill(yMidAnchor);
    const rightYPos: number[] = new Array(nCols).fill(yMidAnchor);

    for (let i = 0; i < nCols; i += 1) {
      const col = analysis.columns[i]!;
      const leftIv = i > 0 ? analysis.intervals[i - 1] : undefined;
      const rightIv = i < nCols - 1 ? analysis.intervals[i] : undefined;

      if (col.yUndefined) {
        const lTier = getYAnchorTier(
          col.leftLimit,
          leftIv?.inDomain ? leftIv.sign : '',
          'right-of-interval',
        );
        const rTier = getYAnchorTier(
          col.rightLimit,
          rightIv?.inDomain ? rightIv.sign : '',
          'left-of-interval',
        );
        leftYPos[i] = tierToY(lTier);
        rightYPos[i] = tierToY(rTier);
      } else {
        // Continuous/included point: unify left & right Y position based on adjacent signs
        let tier: 'top' | 'mid' | 'bottom' = 'mid';
        if (col.yValue.kind === 'pos-inf') {
          tier = 'top';
        } else if (col.yValue.kind === 'neg-inf') {
          tier = 'bottom';
        } else if (leftIv?.inDomain && rightIv?.inDomain) {
          if (leftIv.sign === '+' && rightIv.sign === '-') tier = 'top';
          else if (leftIv.sign === '-' && rightIv.sign === '+') tier = 'bottom';
          else tier = 'mid';
        } else if (rightIv?.inDomain) {
          tier = getYAnchorTier(col.yValue, rightIv.sign, 'left-of-interval');
        } else if (leftIv?.inDomain) {
          tier = getYAnchorTier(col.yValue, leftIv.sign, 'right-of-interval');
        }
        leftYPos[i] = tierToY(tier);
        rightYPos[i] = tierToY(tier);
      }
    }

    // Draw labels in Row 3 & record horizontal clearance for arrows
    const leftEdgeClearance: number[] = new Array(nCols).fill(18);
    const rightEdgeClearance: number[] = new Array(nCols).fill(18);

    for (let i = 0; i < nCols; i += 1) {
      const col = analysis.columns[i]!;
      const cx = colXs[i]!;

      if (col.yUndefined) {
        if (col.leftLimit.latex) {
          const sz = measureInlineLatex(col.leftLimit.latex, cellFont, textColor);
          const lx = cx - doubleBarGap / 2 - 7;
          drawInlineLatex(ctx, col.leftLimit.latex, lx, leftYPos[i]!, cellFont, textColor, 'right', 'middle');
          leftEdgeClearance[i] = doubleBarGap / 2 + 12 + sz.width;
        }
        if (col.rightLimit.latex) {
          const sz = measureInlineLatex(col.rightLimit.latex, cellFont, textColor);
          const rx = cx + doubleBarGap / 2 + 7;
          drawInlineLatex(ctx, col.rightLimit.latex, rx, rightYPos[i]!, cellFont, textColor, 'left', 'middle');
          rightEdgeClearance[i] = doubleBarGap / 2 + 12 + sz.width;
        }
      } else if (col.yValue.latex) {
        const sz = measureInlineLatex(col.yValue.latex, cellFont, textColor);
        drawInlineLatex(ctx, col.yValue.latex, cx, leftYPos[i]!, cellFont, textColor, 'center', 'middle');
        leftEdgeClearance[i] = sz.width / 2 + 10;
        rightEdgeClearance[i] = sz.width / 2 + 10;
      }
    }

    // Draw arrows cleanly between adjacent in-domain columns
    for (const iv of analysis.intervals) {
      if (!iv.inDomain) continue;
      const iL = iv.fromIndex;
      const iR = iv.toIndex;
      const xStart = colXs[iL]! + rightEdgeClearance[iL]!;
      const xEnd = colXs[iR]! - leftEdgeClearance[iR]!;
      const yStart = rightYPos[iL]!;
      const yEnd = leftYPos[iR]!;
      if (xEnd - xStart > 10) {
        drawArrowSegment(
          ctx,
          xStart,
          yStart,
          xEnd,
          yEnd,
          arrowColor,
          Math.max(1.8, 2.2 * scaleFactor),
        );
      }
    }
  } finally {
    ctx.restore();
  }
}

/**
 * Renders a synchronized live vertical cursor & interval highlight on a Variation Table
 * matching a moving point `xValue` on a linked Function Graph.
 * Uses the exact same non-linear column geometry as `renderVariationTable`.
 */
export function renderVariationTableSyncCursor(
  ctx: CanvasRenderingContext2D,
  item: VariationTableItem,
  xValue: number,
  isDarkBg: boolean,
): void {
  if (!Number.isFinite(xValue)) return;
  const analysis = analyzeVariationTable(item.expr, item.paramM ?? 0);
  if (!analysis.ok || analysis.columns.length < 2) return;

  const { x, y, width, height } = item;
  const scaleFactor = Math.max(0.72, Math.min(1.45, Math.min(width / 760, height / 320)));
  const headerH = Math.round(40 * scaleFactor);
  const tableTop = y + headerH;
  const tableH = Math.max(120, height - headerH);
  const labelColW = Math.max(54, Math.min(82, width * 0.095));
  const rowXH = tableH * 0.22;
  const rowYpH = tableH * 0.22;
  const yLine1 = tableTop + rowXH;
  const yLine2 = yLine1 + rowYpH;
  const contentLeft = x + labelColW;
  const contentW = Math.max(80, width - labelColW);

  const nCols = analysis.columns.length;
  const padEdge = Math.max(38, Math.min(68, contentW * 0.08));
  const usableW = Math.max(40, contentW - padEdge * 2);
  const colXs: number[] = [];
  for (let i = 0; i < nCols; i += 1) {
    colXs.push(contentLeft + padEdge + (usableW * i) / (nCols - 1));
  }

  // Locate either an exact critical column snap OR the containing interval [fromIndex, toIndex]
  let matchedColIdx = -1;
  for (let i = 0; i < nCols; i += 1) {
    const col = analysis.columns[i]!;
    if (Number.isFinite(col.x) && Math.abs(col.x - xValue) < 0.085) {
      matchedColIdx = i;
      break;
    }
  }

  ctx.save();
  try {
    if (matchedColIdx >= 0) {
      const cx = colXs[matchedColIdx]!;
      const col = analysis.columns[matchedColIdx]!;
      const colColor = col.isAsymptote
        ? '#f43f5e'
        : '#f59e0b';
      // Glowing vertical highlight band on exact critical point column
      ctx.fillStyle = col.isAsymptote
        ? 'rgba(244, 63, 94, 0.22)'
        : 'rgba(245, 158, 11, 0.24)';
      ctx.fillRect(cx - 22, tableTop, 44, tableH);
      ctx.strokeStyle = colColor;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx, tableTop);
      ctx.lineTo(cx, y + height);
      ctx.stroke();

      // Badge at top of column
      const badgeText = `x = ${Number(col.x.toFixed(2))}`;
      ctx.font = `700 ${Math.round(12 * scaleFactor)}px "Segoe UI", sans-serif`;
      const bw = ctx.measureText(badgeText).width + 14;
      ctx.fillStyle = colColor;
      ctx.beginPath();
      ctx.roundRect(cx - bw / 2, tableTop - 22, bw, 20, 6);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, cx, tableTop - 12);
      return;
    }

    // Find containing interval
    for (const iv of analysis.intervals) {
      const cL = analysis.columns[iv.fromIndex]!;
      const cR = analysis.columns[iv.toIndex]!;
      const xMinIv = cL.x === -Infinity ? -1e9 : cL.x;
      const xMaxIv = cR.x === Infinity ? 1e9 : cR.x;
      if (xValue > xMinIv && xValue < xMaxIv) {
        const xL = colXs[iv.fromIndex]!;
        const xR = colXs[iv.toIndex]!;
        const isInc = iv.sign === '+';
        const isDec = iv.sign === '-';
        const bandFill = !iv.inDomain
          ? 'rgba(244, 63, 94, 0.16)'
          : isInc
            ? 'rgba(16, 185, 129, 0.18)'
            : isDec
              ? 'rgba(244, 63, 94, 0.18)'
              : 'rgba(56, 189, 248, 0.16)';
        const beamColor = !iv.inDomain
          ? '#fb7185'
          : isInc
            ? '#10b981'
            : isDec
              ? '#f43f5e'
              : '#38bdf8';

        // Highlight active monotony interval
        ctx.fillStyle = bandFill;
        ctx.fillRect(xL, yLine1, xR - xL, tableH - rowXH);

        // Compute smooth position within this interval
        let frac = 0.5;
        if (Number.isFinite(cL.x) && Number.isFinite(cR.x) && cR.x > cL.x) {
          frac = Math.max(0.08, Math.min(0.92, (xValue - cL.x) / (cR.x - cL.x)));
        } else if (!Number.isFinite(cL.x) && Number.isFinite(cR.x)) {
          frac = Math.max(0.12, Math.min(0.9, 1 - 1 / (1 + Math.exp(-(cR.x - xValue) * 0.45)) * 2 + 1));
          // Clean smooth monotonic map on (-inf, cR.x): closer to cR.x -> closer to 0.92
          const dist = Math.max(0, cR.x - xValue);
          frac = Math.max(0.12, Math.min(0.92, 0.92 - 0.8 * (dist / (dist + 2.5))));
        } else if (Number.isFinite(cL.x) && !Number.isFinite(cR.x)) {
          const dist = Math.max(0, xValue - cL.x);
          frac = Math.max(0.08, Math.min(0.88, 0.08 + 0.8 * (dist / (dist + 2.5))));
        } else {
          frac = Math.max(0.1, Math.min(0.9, 0.5 + 0.4 * Math.tanh(xValue / 4)));
        }

        const cx = xL + (xR - xL) * frac;
        ctx.strokeStyle = beamColor;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(cx, tableTop);
        ctx.lineTo(cx, y + height);
        ctx.stroke();
        ctx.setLineDash([]);

        // Glowing dot on x-row
        ctx.fillStyle = beamColor;
        ctx.beginPath();
        ctx.arc(cx, tableTop + rowXH * 0.5, 5, 0, Math.PI * 2);
        ctx.fill();

        const label = `x=${Number(xValue.toFixed(2))}`;
        ctx.font = `700 ${Math.round(11.5 * scaleFactor)}px "Segoe UI", sans-serif`;
        const bw = ctx.measureText(label).width + 12;
        ctx.fillStyle = isDarkBg ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.92)';
        ctx.strokeStyle = beamColor;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(cx - bw / 2, tableTop - 22, bw, 19, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = beamColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, cx, tableTop - 12.5);
        break;
      }
    }
  } finally {
    ctx.restore();
  }
}
