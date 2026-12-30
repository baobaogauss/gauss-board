// The workspace rejected write approval, so src/core/tutor/mathVerifier.ts remains unsaved.
// Strict TypeScript checks used the supplied tutor types and an assumed solver signature.
// The solver integration and the 5 ms runtime target remain unverified.

import { tr } from '../i18n';
import type {
  ConstraintConstructionStep,
  GeometryBuildAction,
  LessonScript,
  LessonStep,
  VerificationIssue,
  VerificationReport,
  VisualCue,
} from './types';
import {
  solveGeometricConstraints,
  type SolvedPoint,
  type SolvedCircle,
} from './geoConstraintSolver';

type Point = Pick<SolvedPoint, 'x' | 'y'>;
type Figure = {
  points: ReadonlyMap<string, Point>;
  circles: readonly SolvedCircle[];
  actions: readonly GeometryBuildAction[];
};
type Check = { ok: boolean; measured: string };
type Claim = {
  text: string;
  labels: string[];
  test: (points: Point[], figure: Figure) => Check;
};

const tolerance = 1e-3;
const angleTolerance = 0.015;
const circleTerms =
  /đường\s+tròn|nội\s+tiếp|ngoại\s+tiếp|tiếp\s+tuyến|đường\s+kính|cung\s+tròn|dây\s+cung|tâm\s+o\b|\bcircle\b|\bcircumcircle\b|\bincircle\b|\binscribed\b|\bcircumscribed\b|\bcyclic\b|\btangent\b|\bdiameter\b|\bchord\b|\bcenter\s+o\b/iu;

function display(value: number): string {
  return Number.isFinite(value)
    ? String(Number(value.toPrecision(8)))
    : tr('không xác định', 'undefined');
}

function difference(a: Point, b: Point): Point {
  return { x: a.x - b.x, y: a.y - b.y };
}

function length(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function direction(a: Point, b: Point): Point {
  const size = length(a, b);
  return { x: (b.x - a.x) / size, y: (b.y - a.y) / size };
}

function dot(a: Point, b: Point): number {
  return a.x * b.x + a.y * b.y;
}

function cross(a: Point, b: Point): number {
  return a.x * b.y - a.y * b.x;
}

function angle(a: Point, b: Point, c: Point): number {
  const u = direction(b, a);
  const v = direction(b, c);
  return Math.atan2(Math.abs(cross(u, v)), dot(u, v));
}

function compareLengths(a: number, b: number, scale = 1): Check {
  const error = Math.abs(a - scale * b) / Math.max(a, b);
  return {
    ok: scale > 0 && a > 0 && b > 0 && error < tolerance,
    measured:
      display(a) +
      tr(' so với ', ' vs ',) +
      display(scale * b) +
      tr(', sai số tương đối ', ', rel error ') +
      display(error),
  };
}

function alignment(points: Point[], perpendicular: boolean): Check {
  const u = direction(points[0], points[1]);
  const v = direction(points[2], points[3]);
  const value = Math.abs(perpendicular ? dot(u, v) : cross(u, v));
  return {
    ok: value < tolerance,
    measured: (perpendicular ? '|cos| = ' : '|sin| = ') + display(value),
  };
}

function cyclic([a, b, c, d]: Point[]): Check {
  const u = difference(b, a);
  const v = difference(c, a);
  const determinant = 2 * cross(u, v);
  if (determinant === 0) {
    return { ok: false, measured: tr('Ba đỉnh đầu thẳng hàng', 'First three vertices are collinear') };
  }
  const center = {
    x: (dot(u, u) * v.y - dot(v, v) * u.y) / determinant,
    y: (dot(v, v) * u.x - dot(u, u) * v.x) / determinant,
  };
  const radius = Math.hypot(center.x, center.y);
  const distance = length(center, difference(d, a));
  const error = Math.abs(distance - radius) / radius;
  return {
    ok: error < tolerance && [a, b, c].every(p => length(p, d) > 0),
    measured:
      'R = ' +
      display(radius) +
      ', OD = ' +
      display(distance) +
      tr(', sai số ', ', error ') +
      display(error),
  };
}

function triangles(points: Point[], similar: boolean): Check {
  const sides = ([a, b, c]: Point[]) => [length(a, b), length(b, c), length(c, a)];
  const first = sides(points);
  const second = sides(points.slice(3));
  const ratios = first.map((side, i) => side / second[i]);
  const valid = [0, 3].every(i =>
    Math.abs(cross(direction(points[i], points[i + 1]), direction(points[i], points[i + 2]))) > 0,
  );
  return {
    ok: valid && (similar
      ? Math.max(...ratios) - Math.min(...ratios) < tolerance
      : first.every((side, i) => compareLengths(side, second[i]).ok)),
    measured:
      tr('Tỉ số ba cạnh tương ứng = ', 'Corresponding side ratios = ') +
      ratios.map(display).join(', '),
  };
}

function normalize(text: string): string {
  return text.normalize('NFC')
    .replace(/\\(?:textbf|text|mathrm|operatorname|mathbf|mathit|boxed)\{([^{}]*)\}/g, ' $1 ')
    .replace(/\\(?:left|right|displaystyle|bigl|bigr)\b|\$/g, '')
    .replace(/\\(?:quad|qquad|,|;|!|:| )|~/g, ' ')
    .replace(/\\(?:dfrac|tfrac)/g, '\\frac')
    .replace(/\\(?:cdot|times)|[×·]/g, '*')
    .replace(/−/g, '-')
    .replace(/\\(?:implies|Rightarrow|Leftrightarrow|Longrightarrow|therefore|iff|land|lor|begin\{[^}]*\}|end\{[^}]*\})|\\\\|&/g, ';')
    .replace(/\s+/g, ' ');
}

const vertex = "[A-Z](?:'|_?\\d+)*";
const segment = '(' + vertex + '\\s*' + vertex + ')';
const triple = '(' + vertex + '\\s*' + vertex + '\\s*' + vertex + ')';
const labelsOf = (text: string): string[] => text.match(new RegExp(vertex, 'g')) ?? [];
const factor = String.raw`(?:\\frac\s*\{[\d.]+\}\s*\{[\d.]+\}|\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?)`;
const side = '(?:(' + factor + ')\\s*\\*?\\s*)?' + segment;
const relation = new RegExp('(?<![\\w.])' + side + '\\s*(=|\\\\perp|\\\\parallel|⊥|∥)\\s*' + side + '(?![\\w])', 'g');
const angleToken = '(?:\\\\(?:widehat|hat|angle|measuredangle)|∠)\\s*\\{?\\s*' + triple + '\\s*\\}?';
const angles = new RegExp(angleToken + '\\s*=\\s*(?:' + angleToken + '|90\\s*(?:\\^\\s*\\{?\\s*\\\\circ\\s*\\}?|°))', 'g');
const triangle = '(?:\\\\triangle|△)\\s*\\{?\\s*' + triple + '\\s*\\}?';
const triangleRelation = new RegExp(triangle + '\\s*(\\\\sim|\\\\cong|∼|≅|=)\\s*' + triangle, 'g');

function coefficient(value?: string): number {
  if (!value) return 1;
  const parts = value.replace(',', '.').match(/[\d.]+/g) ?? [];
  return Number(parts[0]) / Number(parts[1] ?? 1);
}

function geometricClaims(latex: string): Claim[] {
  const text = normalize(latex).replace(/_\{(\d+)\}/g, '_$1');
  const claims: Claim[] = [];
  for (const match of text.matchAll(relation)) {
    const [, left, ab, op, right, cd] = match;
    const start = match.index ?? 0;
    const before = text.slice(0, start).trimEnd();
    const after = text.slice(start + match[0].length).trimStart();
    if (/[*/^]$/.test(before) || /^[*/^]/.test(after) || /\\(?:triangle|angle|widehat)\s*\{?$/.test(before)) continue;
    const scale = coefficient(right) / coefficient(left);
    claims.push({
      text: match[0],
      labels: labelsOf(ab + cd),
      test: points => op === '='
        ? compareLengths(length(points[0], points[1]), length(points[2], points[3]), scale)
        : alignment(points, op === '\\perp' || op === '⊥'),
    });
  }
  for (const match of text.matchAll(angles)) {
    const [, abc, def] = match;
    claims.push({
      text: match[0],
      labels: labelsOf(abc + (def ?? '')),
      test: points => {
        const [a, b, c, d, e, f] = points;
        if (!def) return alignment([b, a, b, c], true);
        const first = angle(a, b, c);
        const second = angle(d, e, f);
        return {
          ok: Math.abs(first - second) < angleTolerance,
          measured: display(first) + tr(' và ', ' and ') + display(second) + ' rad',
        };
      },
    });
  }
  for (const match of text.matchAll(triangleRelation)) {
    claims.push({
      text: match[0],
      labels: labelsOf(match[1] + match[3]),
      test: points => triangles(points, match[2] === '\\sim' || match[2] === '∼'),
    });
  }
  const prose = text.replace(/[{}]/g, '');
  const cyclicPattern =
    /tứ giác\s+([A-Z](?:\s*[A-Z]){3})\s+nội tiếp|(?:4|bốn)\s+điểm\s+([A-Z](?:\s*,\s*[A-Z]){3})\s+cùng thuộc\s+(?:một\s+)?đường tròn|quadrilateral\s+([A-Z](?:\s*[A-Z]){3})\s+is\s+cyclic|cyclic\s+quadrilateral\s+([A-Z](?:\s*[A-Z]){3})/giu;
  for (const match of prose.matchAll(cyclicPattern)) {
    const labels = labelsOf(match[1] ?? match[2] ?? match[3] ?? match[4]);
    if (labels.length === 4) claims.push({ text: match[0], labels, test: cyclic });
  }
  for (const match of prose.matchAll(
    /([A-Z]\s*,\s*[A-Z]\s*,\s*[A-Z])\s+(?:thẳng hàng|are\s+collinear)/giu,
  )) {
    const labels = labelsOf(match[1]);
    if (labels.length === 3) {
      claims.push({ text: match[0], labels, test: ([a, b, c]) => alignment([a, b, a, c], false) });
    }
  }
  return claims;
}

function circleCheck(center: Point, through: Point, label: string, figure: Figure): Check {
  const radius = length(center, through);
  const radii: number[] = [];
  for (const circle of figure.circles) {
    const data: object = circle;
    const origin = 'center' in data ? data.center : undefined;
    const name = 'centerLabel' in data ? data.centerLabel : origin;
    const coordinates = typeof origin === 'object' && origin !== null ? origin : data;
    const x = 'cx' in coordinates ? coordinates.cx : 'x' in coordinates ? coordinates.x : undefined;
    const y = 'cy' in coordinates ? coordinates.cy : 'y' in coordinates ? coordinates.y : undefined;
    const r = 'radius' in data ? data.radius : 'r' in data ? data.r : undefined;
    if (typeof r !== 'number') continue;
    if (name === label || (typeof x === 'number' && typeof y === 'number' &&
      Math.hypot(x - center.x, y - center.y) < tolerance * r)) {
      radii.push(r);
    }
  }
  if (!figure.circles.length) {
    for (const action of figure.actions) {
      if (action.kind !== 'circle' || action.center !== label) continue;
      const point = figure.points.get(action.through);
      if (point) radii.push(length(center, point));
    }
  }
  return {
    ok: radii.some(r => compareLengths(radius, r).ok),
    measured:
      tr('Khoảng cách đến tâm = ', 'Distance to center = ') +
      display(radius) +
      tr(', bán kính = ', ', radius = ') +
      (radii.map(display).join(', ') ||
        tr('không có đường tròn tại tâm ', 'no circle centered at ') + label),
  };
}

function visualClaim(cue: VisualCue): Claim {
  const plain = (labels: string[]): Claim => ({
    text: cue.kind + ' ' + labels.join(', '),
    labels,
    test: () => ({ ok: true, measured: '' }),
  });
  switch (cue.kind) {
    case 'highlight-polygon':
      return plain(cue.pointLabels);
    case 'reveal-aux-line':
      return plain([cue.fromLabel, cue.toLabel]);
    case 'highlight-circle':
      return {
        text:
          tr('Đường tròn tâm ', 'Circle centered at ') +
          cue.centerLabel +
          tr(' qua ', ' through ') +
          cue.throughLabel,
        labels: [cue.centerLabel, cue.throughLabel],
        test: ([center, through], figure) => circleCheck(center, through, cue.centerLabel, figure),
      };
    case 'flash-angle':
      return {
        text:
          tr('Góc ', 'Angle ') +
          cue.angles.map(a => a.join('')).join(', ') +
          (cue.isRightAngle ? tr(' vuông', ' (right)') : ''),
        labels: cue.angles.flat(),
        test: points => {
          const values = cue.angles.map((_, i) => angle(points[3 * i], points[3 * i + 1], points[3 * i + 2]));
          const ok = values.length > 0 && values.every(Number.isFinite) && (cue.isRightAngle
            ? values.every(value => Math.abs(Math.cos(value)) < tolerance)
            : Math.max(...values) - Math.min(...values) < angleTolerance);
          return { ok, measured: values.map(display).join(', ') + ' rad' };
        },
      };
    case 'mark-equal-segments':
    case 'pulse-parallel': {
      const pairs = cue.kind === 'mark-equal-segments' ? cue.pairs : cue.lines;
      return {
        text: pairs.map(pair => pair.join('')).join(cue.kind === 'mark-equal-segments' ? ' = ' : ' ∥ '),
        labels: pairs.flat(),
        test: points => {
          const sizes = pairs.map((_, i) => length(points[2 * i], points[2 * i + 1]));
          if (!sizes.length || sizes.some(size => !(size > 0))) {
            return {
              ok: false,
              measured: tr('Độ dài = ', 'Length = ') + sizes.map(display).join(', '),
            };
          }
          if (cue.kind === 'mark-equal-segments') {
            return compareLengths(Math.max(...sizes), Math.min(...sizes));
          }
          for (let i = 2; i < points.length; i += 2) {
            const result = alignment([points[0], points[1], points[i], points[i + 1]], false);
            if (!result.ok) return result;
          }
          return { ok: true, measured: '' };
        },
      };
    }
  }
}

type Expression = (x: number) => number;
const functions: ReadonlyMap<string, (value: number) => number> = new Map([
  ['sqrt', Math.sqrt], ['abs', Math.abs], ['sin', Math.sin], ['cos', Math.cos],
  ['tan', (value: number) => Math.abs(Math.cos(value)) < Number.EPSILON ? NaN : Math.tan(value)],
  ['ln', Math.log], ['log', Math.log10],
]);

function arithmetic(text: string): string {
  return normalize(text)
    .replace(/\\(sqrt|abs|sin|cos|tan|ln|log|pi|frac)\b/g, '$1')
    .replace(/π/g, 'pi')
    .replace(/√/g, 'sqrt')
    .replace(/÷/g, '/')
    .replace(/\|([^|]+)\|/g, 'abs($1)')
    .replace(/\[/g, '(').replace(/\]/g, ')')
    .replace(/(\d),(\d)/g, '$1.$2');
}

function finite(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError('Ngoài miền xác định');
  return value;
}

function parseExpression(source: string, allowX: boolean): Expression | undefined {
  const tokens = source.match(/\d+(?:\.\d+)?|\.\d+|[a-z]+|[()+*/^{}-]|\S/gi) ?? [];
  if (!tokens.length || tokens.length > 256) return undefined;
  let position = 0;
  const peek = () => tokens[position];
  const take = () => tokens[position++];
  const expect = (token: string) => {
    if (take() !== token) throw new SyntaxError();
  };

  function group(): Expression {
    const opening = take();
    if (opening !== '(' && opening !== '{') throw new SyntaxError();
    const value = sum();
    expect(opening === '(' ? ')' : '}');
    return value;
  }

  function atom(): Expression {
    if (peek() === '(' || peek() === '{') return group();
    const token = take();
    if (token === 'x' && allowX) return x => x;
    if (token === 'pi') return () => Math.PI;
    if (token === 'e') return () => Math.E;
    if (token === 'frac') {
      const numerator = group();
      const denominator = group();
      return x => finite(numerator(x) / denominator(x));
    }
    const fn = functions.get(token);
    if (fn) {
      const argument = signed();
      return x => finite(fn(argument(x)));
    }
    const number = Number(token);
    if (!Number.isFinite(number)) throw new SyntaxError();
    return () => number;
  }

  function signed(): Expression {
    if (peek() === '+') {
      take();
      return signed();
    }
    if (peek() === '-') {
      take();
      const operand = signed();
      return x => -operand(x);
    }
    const base = atom();
    if (peek() !== '^') return base;
    take();
    const exponent = signed();
    return x => finite(Math.pow(base(x), exponent(x)));
  }

  function product(): Expression {
    let value = signed();
    while (peek() === '*' || peek() === '/' || /^(?:x|pi|e|frac|sqrt|abs|sin|cos|tan|ln|log|\(|\{)$/.test(peek())) {
      const divide = peek() === '/';
      if (divide || peek() === '*') take();
      const left = value;
      const right = signed();
      value = divide ? x => finite(left(x) / right(x)) : x => finite(left(x) * right(x));
    }
    return value;
  }

  function sum(): Expression {
    let value = product();
    while (peek() === '+' || peek() === '-') {
      const subtract = take() === '-';
      const left = value;
      const right = product();
      value = subtract ? x => finite(left(x) - right(x)) : x => finite(left(x) + right(x));
    }
    return value;
  }

  try {
    const expression = sum();
    return position === tokens.length ? expression : undefined;
  } catch {
    return undefined;
  }
}

type Equation = { left: Expression; right: Expression; text: string };

function findEquation(problem: string): Equation | undefined {
  const source = arithmetic(problem).replace(
    /(?:giải\s+)?phương trình\s*[:：]?\s*|(?:solve\s+(?:the\s+)?(?:quadratic\s+)?)?equation\s*[:：]?\s*/giu,
    ';',
  );
  const expression = /(?:(?<![a-z])(?:sqrt|abs|sin|cos|tan|ln|log|frac|pi|e|x)(?![a-z])|[\d.()+*/^{}\s-])+/g;
  const parts = source.split('=');
  if (parts.length !== 2) return undefined;
  const left = parts[0].trimEnd().match(expression)?.pop()?.trim();
  const right = parts[1].trimStart().match(expression)?.[0].trim().replace(/\.$/, '');
  if (!left || !right || !/x/.test(left + right)) return undefined;
  const lhs = parseExpression(left, true);
  const rhs = parseExpression(right, true);
  return lhs && rhs ? { left: lhs, right: rhs, text: left + ' = ' + right } : undefined;
}

function rootsOf(step: LessonStep): string[] {
  const source = arithmetic(step.latex);
  const roots: string[] = [];
  const pattern = /(?:^|[^\w])x\s*=\s*([+-]?\s*(?:frac\s*\{[^{}]+\}\s*\{[^{}]+\}|(?:\d+(?:\.\d+)?|\.\d+)(?:\s*\/\s*[+-]?\s*\d+(?:\.\d+)?)?))(?![\w]|\.\d|\s*[+*/^-])/g;
  for (const match of source.matchAll(pattern)) roots.push(match[1]);
  return roots;
}

function verifyRoot(equation: Equation, root: string): Check {
  const expression = parseExpression(root, false);
  try {
    if (!expression) throw new SyntaxError();
    const x = expression(0);
    const left = equation.left(x);
    const right = equation.right(x);
    const residual = Math.abs(left - right);
    return {
      ok: residual < 1e-6,
      measured:
        tr('Vế trái = ', 'LHS = ') +
        display(left) +
        tr(', vế phải = ', ', RHS = ') +
        display(right) +
        tr(', độ lệch = ', ', residual = ') +
        display(residual),
    };
  } catch {
    return {
      ok: false,
      measured: tr(
        'Giá trị hoặc phép thế ngoài miền xác định',
        'Value or substitution outside domain',
      ),
    };
  }
}

export function verifyLessonMathematics(options: {
  script: LessonScript;
  problemText: string;
  constraintSteps?: readonly ConstraintConstructionStep[];
  solvedPoints?: ReadonlyMap<string, SolvedPoint>;
  solvedCircles?: readonly SolvedCircle[];
  repairRounds?: number;
}): { report: VerificationReport; sanitizedScript: LessonScript } {
  const { script, problemText, solvedPoints, solvedCircles } = options;
  const constraints = options.constraintSteps ?? script.constraintSteps;
  const actions = script.geometryActions;
  const figures: Figure[] = [];
  const issues: VerificationIssue[] = [];
  let totalChecks = 0;
  let passedChecks = 0;

  function record(issue?: VerificationIssue): void {
    totalChecks++;
    if (issue) issues.push(issue);
    else passedChecks++;
  }

  if (constraints) {
    for (const perturbationSeed of [0, 1]) {
      const claim = tr('Dựng hình, cấu hình ', 'Construction, config ') + perturbationSeed;
      try {
        const result = solveGeometricConstraints([...constraints], { perturbationSeed });
        if (!result.ok || result.errors.length) {
          record({
            severity: 'error',
            category: 'geometry-missing',
            claim,
            message: tr(
              'Không giải được các ràng buộc dựng hình.',
              'Failed to solve geometric constraints.',
            ),
            measured: result.errors.join(', ') || 'ok = false',
          });
          continue;
        }
        figures.push({ points: result.points, circles: result.circles, actions });
        record();
      } catch (error) {
        record({
          severity: 'error',
          category: 'geometry-missing',
          claim,
          message: tr('Lỗi khi giải ràng buộc dựng hình.', 'Error solving geometric constraints.'),
          measured: String(error),
        });
      }
    }
  } else {
    const points = new Map<string, Point>();
    for (const action of actions) {
      if (action.kind === 'point') points.set(action.label, action);
    }
    figures.push({ points: solvedPoints ?? points, circles: solvedCircles ?? [], actions });
  }

  if (circleTerms.test(normalize(problemText))) {
    const hasCircle = actions.some(action => action.kind === 'circle') ||
      !!solvedCircles?.length || figures.some(figure => figure.circles.length > 0);
    record(hasCircle ? undefined : {
      severity: 'error',
      category: 'geometry-missing',
      claim: tr('Đường tròn', 'Circle'),
      message: tr(
        'Đề bài có yếu tố đường tròn/nội tiếp nhưng hình vẽ chưa có đường tròn nào!',
        'The problem mentions a circle/inscribed figure, but no circle was constructed!',
      ),
      measured: tr('0 đường tròn', '0 circles'),
    });
  }

  const equation = findEquation(problemText);
  const levels = { ...script.levels };
  for (const level of ['weak', 'standard', 'advanced'] as const) {
    if (script.loadedLevels?.[level] === false || !levels[level]) continue;
    const steps = levels[level];
    const roots = equation ? steps.map(rootsOf) : [];
    let lastRoot = roots.length - 1;
    while (lastRoot >= 0 && !roots[lastRoot].length) lastRoot--;
    let firstRoot = lastRoot;
    while (firstRoot > 0 && roots[firstRoot - 1].length) firstRoot--;

    levels[level] = steps.map((step, stepIndex) => {
      const location = { stepIndex, stepId: step.id };

      function verify(claim: Claim, visual: boolean): boolean {
        const missing = claim.labels.filter(label => !figures.length ||
          figures.some(figure => !figure.points.has(label)) || (visual && solvedPoints && !solvedPoints.has(label)));
        if (missing.length) {
          if (visual) record({
            ...location,
            severity: 'warning',
            category: 'geometry-missing',
            claim: claim.text,
            message: tr(
              'Đã bỏ hiệu ứng vì thiếu điểm.',
              'Removed visual cue due to missing point(s).',
            ),
            measured: [...new Set(missing)].join(', '),
          });
          return false;
        }
        for (let i = 0; i < figures.length; i++) {
          const figure = figures[i];
          const result = claim.test(claim.labels.map(label => figure.points.get(label)!), figure);
          if (!result.ok) {
            record({
              ...location,
              severity: 'error',
              category: visual ? 'visual-cue-false' : 'geometry-false',
              claim: claim.text,
              message: visual
                ? tr('Đã bỏ hiệu ứng sai hình học.', 'Removed geometrically false visual cue.')
                : tr('Mệnh đề hình học sai.', 'Geometrically false claim.'),
              measured: tr('Cấu hình ', 'Config ') + i + ', ' + result.measured,
            });
            return false;
          }
        }
        record();
        return true;
      }

      for (const claim of geometricClaims(step.latex)) verify(claim, false);
      if (equation && stepIndex >= firstRoot && stepIndex <= lastRoot) {
        for (const root of roots[stepIndex]) {
          const result = verifyRoot(equation, root);
          record(result.ok ? undefined : {
            ...location,
            severity: 'error',
            category: 'algebra-false',
            claim: 'x = ' + root,
            message: tr('Nghiệm sai của phương trình ', 'Incorrect root for equation ') + equation.text + '.',
            measured: result.measured,
          });
        }
      }
      if (!step.visualCues) return step;
      const visualCues = step.visualCues.filter(cue => verify(visualClaim(cue), true));
      return { ...step, visualCues };
    });
  }

  const errors = issues.filter(issue => issue.severity === 'error').length;
  const report: VerificationReport = {
    passed: errors === 0,
    totalChecks,
    passedChecks,
    repairRounds: options.repairRounds ?? 0,
    issues,
    summary:
      passedChecks +
      '/' +
      totalChecks +
      tr(' kiểm tra đạt, ', ' checks passed, ') +
      errors +
      tr(' lỗi, ', ' errors, ') +
      (issues.length - errors) +
      tr(' cảnh báo.', ' warnings.'),
  };
  return { report, sanitizedScript: { ...script, levels, verification: report } };
}

export function formatVerificationFeedbackForAi(report: VerificationReport): string {
  return report.issues.filter(issue => issue.severity === 'error').slice(0, 8).map((issue, index) => {
    const step =
      issue.stepIndex === undefined
        ? ''
        : tr('Bước ', 'Step ') + (issue.stepIndex + 1) + ', ';
    const measured = issue.measured ? ' ' + issue.measured + '.' : '';
    return (index + 1) + '. ' + step + issue.claim + '. ' + issue.message + measured;
  }).join('\n');
}
