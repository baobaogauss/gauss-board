import { getLocale, tr } from '../i18n';
import { analyzeVariationTable } from '../variationEngine';
import { exprToLatex } from '../exprToLatex';
import {
  detectCurriculumScope,
  validateCurriculumCompliance,
} from './curriculumVN';
import { deriveConstructionSteps } from './sceneBuilder';
import type {
  ConstructionStep,
  CurriculumScope,
  LessonScript,
  LessonStep,
} from './types';

// =============================================================================
// Layer 1: 0-VND 100% Offline Symbolic & Pedagogical Math Tutor
// Solves standard VN textbook Algebra / Calculus / Geometry problems locally
// across all 3 student levels (Weak / Standard / Advanced) with 0 API calls!
// =============================================================================

function fmtNum(n: number): string {
  if (Math.abs(n) < 1e-9) return '0';
  if (Number.isInteger(n)) return String(n);
  return Number(n.toFixed(3)).toString();
}

function fmtSigned(n: number, suffix = ''): string {
  if (Math.abs(n) < 1e-9) return '';
  const abs = Math.abs(n);
  const mag = suffix && Math.abs(abs - 1) < 1e-9 ? '' : fmtNum(abs);
  return `${n > 0 ? '+' : '-'}${mag}${suffix}`;
}

function fmtPolyQuad(a: number, b: number, c: number): string {
  const t1 = a === 1 ? 'x^2' : a === -1 ? '-x^2' : `${fmtNum(a)}x^2`;
  const t2 = fmtSigned(b, 'x');
  const t3 = fmtSigned(c);
  return `${t1}${t2}${t3}`;
}

function numberToCasioKeys(n: number): string[] {
  const s = fmtNum(n);
  const keys: string[] = [];
  for (const ch of s) {
    if (ch === '-') keys.push('NEG');
    else if (ch === '.') keys.push('DOT');
    else if (ch >= '0' && ch <= '9') keys.push(`N${ch}`);
  }
  return keys;
}

// -----------------------------------------------------------------------------
// 1. Offline Quadratic Equation Solver (Toán 9 HK2 — Δ formula + Casio macro)
// -----------------------------------------------------------------------------

function tryParseQuadratic(text: string): { a: number; b: number; c: number } | null {
  const cleaned = text
    .replace(/\s+/g, '')
    .replace(/−/g, '-')
    .replace(/²/g, '^2')
    .replace(/\*x/gi, 'x');
  const m = cleaned.match(/([+-]?\d*(?:\.\d+)?)x\^2([+-]\d*(?:\.\d+)?x)?([+-]\d+(?:\.\d+)?)?=0/i);
  if (!m) return null;
  const parseCoeff = (s: string | undefined, isVar: boolean): number => {
    if (s === undefined) return 0;
    const raw = isVar ? s.replace(/x/i, '') : s;
    if (raw === '' || raw === '+') return 1;
    if (raw === '-') return -1;
    const v = Number(raw);
    return Number.isFinite(v) ? v : 0;
  };
  const a = parseCoeff(m[1], false);
  if (Math.abs(a) < 1e-9) return null;
  const b = parseCoeff(m[2], true);
  const c = parseCoeff(m[3], false);
  return { a, b, c };
}

function buildQuadraticLesson(
  rawPrompt: string,
  a: number,
  b: number,
  c: number,
  scope: CurriculumScope,
): LessonScript {
  const eqLatex = `${fmtPolyQuad(a, b, c)} = 0`;
  const delta = b * b - 4 * a * c;
  const casioKeys = [
    'MENU',
    'N9',
    'N2',
    'N2',
    ...numberToCasioKeys(a),
    'EXE',
    ...numberToCasioKeys(b),
    'EXE',
    ...numberToCasioKeys(c),
    'EXE',
    'EXE',
  ];
  const isEn = getLocale() === 'en';
  const casioHint = isEn
    ? `MENU → 9 → 2 → 2 → enter a=${fmtNum(a)}, b=${fmtNum(b)}, c=${fmtNum(c)} → =`
    : `MENU → 9 → 2 → 2 → nhập a=${fmtNum(a)}, b=${fmtNum(b)}, c=${fmtNum(c)} → =`;

  let rootLine = '';
  let rootConclusion = '';
  if (delta > 1e-9) {
    const sq = Math.sqrt(delta);
    const x1 = (-b + sq) / (2 * a);
    const x2 = (-b - sq) / (2 * a);
    rootLine = `x_1 = \\frac{${fmtNum(-b)} + \\sqrt{${fmtNum(delta)}}}{${fmtNum(2 * a)}} = ${fmtNum(x1)}, \\quad x_2 = \\frac{${fmtNum(-b)} - \\sqrt{${fmtNum(delta)}}}{${fmtNum(2 * a)}} = ${fmtNum(x2)}`;
    rootConclusion = isEn
      ? `\\text{Thus, the equation has 2 distinct real roots: } S = \\{${fmtNum(x2)};\\; ${fmtNum(x1)}\\}`
      : `\\text{Vậy phương trình có 2 nghiệm phân biệt: } S = \\{${fmtNum(x2)};\\; ${fmtNum(x1)}\\}`;
  } else if (Math.abs(delta) <= 1e-9) {
    const x0 = -b / (2 * a);
    rootLine = `x_1 = x_2 = -\\frac{b}{2a} = ${fmtNum(x0)}`;
    rootConclusion = isEn
      ? `\\text{Thus, the equation has a double root: } x = ${fmtNum(x0)}`
      : `\\text{Vậy phương trình có nghiệm kép: } x = ${fmtNum(x0)}`;
  } else {
    rootLine = isEn
      ? `\\Delta = ${fmtNum(delta)} < 0 \\Rightarrow \\text{No real roots.}`
      : `\\Delta = ${fmtNum(delta)} < 0 \\Rightarrow \\text{Phương trình vô nghiệm thực.}`;
    rootConclusion = isEn
      ? `\\text{Conclusion: } S = \\varnothing`
      : `\\text{Kết luận: } S = \\varnothing`;
  }

  const weak: LessonStep[] = [
    {
      id: 'q-w-1',
      title: tr('Bước 1: Nhận dạng hệ số a, b, c', 'Step 1: Identify coefficients a, b, c'),
      latex: isEn
        ? `\\text{Quadratic equation } ax^2 + bx + c = 0 \\implies a = ${fmtNum(a)},\\; b = ${fmtNum(b)},\\; c = ${fmtNum(c)}`
        : `\\text{Phương trình bậc hai có dạng } ax^2 + bx + c = 0 \\implies a = ${fmtNum(a)},\\; b = ${fmtNum(b)},\\; c = ${fmtNum(c)}`,
      socraticPrompt: tr(
        'Hỏi HS: Hệ số đứng trước x² là bao nhiêu? Chú ý dấu âm của b và c nhé!',
        'Ask students: What is the coefficient of x²? Watch the signs of b and c!',
      ),
    },
    {
      id: 'q-w-2',
      title: tr('Bước 2: Nhắc lại công thức biệt thức Δ và thay số', 'Step 2: Recall discriminant Δ and substitute'),
      latex: `\\Delta = b^2 - 4ac = (${fmtNum(b)})^2 - 4 \\cdot (${fmtNum(a)}) \\cdot (${fmtNum(c)}) = ${fmtNum(delta)}`,
      socraticPrompt: tr(
        'Hỏi HS: Với Δ vừa tính được, phương trình có bao nhiêu nghiệm?',
        'Ask students: Based on the sign of Δ, how many real roots does the equation have?',
      ),
    },
    {
      id: 'q-w-3',
      title: tr('Bước 3: Áp dụng công thức nghiệm', 'Step 3: Apply the quadratic formula'),
      latex: rootLine,
      casioKeys,
      casioHint,
    },
    {
      id: 'q-w-4',
      title: tr('Bước 4: Kết luận & Kiểm tra lại bằng máy tính', 'Step 4: Conclusion & calculator check'),
      latex: rootConclusion,
      casioKeys,
      casioHint,
    },
  ];

  const standard: LessonStep[] = [
    {
      id: 'q-s-1',
      title: tr('Bước 1: Tính biệt thức Δ', 'Step 1: Compute discriminant Δ'),
      latex: `\\Delta = (${fmtNum(b)})^2 - 4 \\cdot (${fmtNum(a)}) \\cdot (${fmtNum(c)}) = ${fmtNum(delta)}`,
      socraticPrompt: tr(
        'Hỏi HS: Có thể dùng Δ′ nếu b chẵn để tính gọn hơn không?',
        'Ask students: Can we use the reduced discriminant Δ′ when b is even?',
      ),
    },
    {
      id: 'q-s-2',
      title: tr('Bước 2: Suy ra nghiệm của phương trình', 'Step 2: Find the roots'),
      latex: rootLine,
      casioKeys,
      casioHint,
    },
    {
      id: 'q-s-3',
      title: tr('Bước 3: Kết luận tập nghiệm', 'Step 3: State the solution set'),
      latex: rootConclusion,
    },
  ];

  const advanced: LessonStep[] = [
    {
      id: 'q-a-1',
      title: tr('Bước 1: Nhẩm nhanh Vi-ét / Tính nhanh Δ', 'Step 1: Quick Vieta / Discriminant'),
      latex: `\\Delta = ${fmtNum(delta)} \\implies ${rootLine}`,
      casioKeys,
      casioHint,
      socraticPrompt: tr(
        'Hỏi HS: Hãy thử kiểm tra nhanh tổng x₁ + x₂ = -b/a và tích x₁·x₂ = c/a!',
        'Ask students: Verify quickly using Vieta formulas x₁ + x₂ = -b/a and x₁·x₂ = c/a!',
      ),
    },
    {
      id: 'q-a-2',
      title: tr('Bước 2: Kết luận', 'Step 2: Conclusion'),
      latex: rootConclusion,
    },
  ];

  const effectiveScope: CurriculumScope = scope.autoDetected
    ? { grade: 9, semester: 2, chapter: tr('Phương trình bậc hai một ẩn', 'Quadratic Equations'), chapterId: 'kntt-9-c6', autoDetected: true }
    : scope;

  const script: LessonScript = {
    id: `sym-quad-${Date.now()}`,
    rawPrompt,
    title: tr(`Giải phương trình bậc hai ${eqLatex}`, `Solve quadratic equation ${eqLatex}`),
    problemLatex: isEn
      ? `\\begin{aligned}&\\textbf{Problem: } \\text{Solve the quadratic equation} \\\\ &${eqLatex}\\end{aligned}`
      : `\\begin{aligned}&\\textbf{Đề bài: } \\text{Giải phương trình bậc hai} \\\\ &${eqLatex}\\end{aligned}`,
    problemNarration: isEn
      ? `Solve the quadratic equation ${fmtNum(a)} x squared ${b >= 0 ? 'plus' : 'minus'} ${fmtNum(Math.abs(b))} x ${c >= 0 ? 'plus' : 'minus'} ${fmtNum(Math.abs(c))} equals 0.`
      : `Đề bài yêu cầu giải phương trình bậc hai ${fmtNum(a)} x bình phương ${b >= 0 ? 'cộng' : 'trừ'} ${fmtNum(Math.abs(b))} x ${c >= 0 ? 'cộng' : 'trừ'} ${fmtNum(Math.abs(c))} bằng 0.`,
    curriculum: effectiveScope,
    source: 'offline-symbolic',
    geometryActions: [
      { kind: 'axes-graph', expr: `${a}*x^2 + (${b})*x + (${c})`, color: '#38bdf8', originX: 430, originY: 640 },
    ],
    constructionSteps: [
      {
        id: 'quad-c-1',
        title: tr('Vẽ đồ thị Parabol minh họa nghiệm', 'Plot Parabola to visualize roots'),
        narration: tr(
          'Ta vẽ đồ thị Parabol tương ứng để quan sát trực quan các giao điểm với trục hoành.',
          'Plot the corresponding parabola to visualize its x-intercepts.',
        ),
        actions: [
          { kind: 'axes-graph', expr: `${a}*x^2 + (${b})*x + (${c})`, color: '#38bdf8', originX: 430, originY: 640 },
        ],
      },
    ],
    levels: { weak, standard, advanced },
    createdAt: Date.now(),
  };
  script.violations = validateCurriculumCompliance(script, effectiveScope);
  return script;
}

// -----------------------------------------------------------------------------
// 2. Offline Function Analysis & Variation Table (Toán 12 HK1 OR Toán 10 Parabol!)
// -----------------------------------------------------------------------------

function tryParseFunctionExpr(text: string): string | null {
  const m = text.match(/(?:y|f\s*\(\s*x\s*\))\s*=\s*([^\n,;]+)/i);
  if (!m) return null;
  let expr = m[1]!
    .trim()
    .replace(/−/g, '-')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/⁴/g, '^4')
    .replace(/(\d)(x)/gi, '$1*$2')
    .replace(/\.\s*$/, '');
  if (!/x/i.test(expr) || expr.length > 60) return null;
  return expr;
}

function buildFunctionLesson(
  rawPrompt: string,
  expr: string,
  scope: CurriculumScope,
): LessonScript | null {
  const isEn = getLocale() === 'en';
  const analysis = analyzeVariationTable(expr);
  if (!analysis || !analysis.ok) return null;

  const fxTex = analysis.latexExpr || exprToLatex(expr);
  const dfTex = analysis.derivativeLatex || `y'`;

  const poles = analysis.columns
    .filter((c) => c.kind === 'pole' || c.kind === 'hole')
    .map((c) => c.xLatex);
  const domainLatex =
    poles.length > 0
      ? `D = \\mathbb{R} \\setminus \\{${poles.join(';\\; ')}\\}`
      : 'D = \\mathbb{R}';

  // Strictly respect Grade 10! If Grade 10 is locked, DO NOT use derivatives!
  const isGrade10NoDeriv = scope.grade <= 10;
  const effectiveScope: CurriculumScope = scope.autoDetected
    ? {
        grade: 12,
        semester: 1,
        chapter: tr('Ứng dụng đạo hàm & Khảo sát hàm số', 'Applications of Derivatives & Curve Sketching'),
        chapterId: 'kntt-12-c1',
        autoDetected: true,
      }
    : scope;

  const crits = analysis.columns.filter(
    (c) => (c.kind === 'stationary' || c.kind === 'non-diff') && c.yValue.kind === 'finite',
  );
  const critSummary =
    crits.length > 0
      ? crits
          .map((c) => `x = ${c.xLatex} \\Rightarrow y = ${c.yValue.latex}`)
          .join(',\\quad ')
      : isEn
        ? '\\text{The function has no local extrema.}'
        : '\\text{Hàm số không có cực trị.}';

  if (isGrade10NoDeriv) {
    const weak: LessonStep[] = [
      {
        id: 'f10-w-1',
        title: tr(
          'Bước 1: Xác định tập xác định & dạng đồ thị (Toán 10 — không dùng đạo hàm)',
          'Step 1: Determine domain & parabola shape (Grade 10 — no derivatives)',
        ),
        latex: isEn
          ? `\\text{Function } y = ${fxTex} \\text{ has domain } D = \\mathbb{R}.`
          : `\\text{Hàm số } y = ${fxTex} \\text{ có tập xác định } D = \\mathbb{R}.`,
        socraticPrompt: tr(
          'Hỏi HS: Hệ số a của x² dương hay âm? Bề lõm quay lên hay quay xuống?',
          'Ask students: Is the coefficient a positive or negative? Does the parabola open upward or downward?',
        ),
      },
      {
        id: 'f10-w-2',
        title: tr(
          'Bước 2: Tìm tọa độ đỉnh I(-b/2a; -Δ/4a) và trục đối xứng',
          'Step 2: Find vertex I(-b/2a, -Δ/4a) and axis of symmetry',
        ),
        latex: critSummary,
      },
      {
        id: 'f10-w-3',
        title: tr(
          'Bước 3: Kết luận khoảng đồng biến, nghịch biến & vẽ Parabol',
          'Step 3: State intervals of increase/decrease & sketch parabola',
        ),
        latex: isEn
          ? `\\text{Observe the parabola on the left to determine its monotonicity.}`
          : `\\text{Quan sát đồ thị Parabol bên trái để suy ra chiều biến thiên.}`,
      },
    ];
    const script: LessonScript = {
      id: `sym-fn10-${Date.now()}`,
      rawPrompt,
      title: tr(`Khảo sát hàm số (Toán 10): y = ${expr}`, `Analyze Function (Grade 10): y = ${expr}`),
      problemLatex: isEn
        ? `\\text{Problem: Analyze and sketch the graph of } y = ${fxTex}`
        : `\\text{Đề bài: Khảo sát sự biến thiên và vẽ đồ thị } y = ${fxTex}`,
      curriculum: effectiveScope,
      source: 'offline-symbolic',
      geometryActions: [{ kind: 'axes-graph', expr, color: '#38bdf8' }],
      levels: { weak, standard: weak, advanced: weak.slice(1) },
      createdAt: Date.now(),
    };
    script.violations = validateCurriculumCompliance(script, effectiveScope);
    return script;
  }

  const weak: LessonStep[] = [
    {
      id: 'fn-w-1',
      title: tr('Bước 1: Tìm tập xác định của hàm số', 'Step 1: Find the domain'),
      latex: isEn ? `\\text{Domain: } ${domainLatex}` : `\\text{Tập xác định: } ${domainLatex}`,
      socraticPrompt: tr(
        'Hỏi HS: Hàm số có mẫu thức hay căn bậc chẵn nào cần đặt điều kiện không?',
        'Ask students: Are there any denominators or even roots restricting the domain?',
      ),
    },
    {
      id: 'fn-w-2',
      title: tr(
        'Bước 2: Tính đạo hàm y′ (áp dụng quy tắc (xⁿ)′ = n·xⁿ⁻¹)',
        'Step 2: Differentiate y′ using power rule (xⁿ)′ = n·xⁿ⁻¹',
      ),
      latex: `y' = ${dfTex}`,
      socraticPrompt: tr(
        'Hỏi HS: Đạo hàm của hằng số bằng mấy? Đạo hàm của x³ bằng gì?',
        'Ask students: What is the derivative of a constant? What is the derivative of x³?',
      ),
    },
    {
      id: 'fn-w-3',
      title: tr('Bước 3: Giải phương trình y′ = 0 tìm điểm cực trị', 'Step 3: Solve y′ = 0 for critical points'),
      latex: `y' = 0 \\iff ${critSummary}`,
    },
    {
      id: 'fn-w-4',
      title: tr(
        'Bước 4: Lập Bảng biến thiên & Kết luận đồng biến, nghịch biến',
        'Step 4: Build Variation Table & conclude monotonicity',
      ),
      latex: isEn
        ? `\\text{Refer to the Variation Table and Graph on the left for full conclusions.}`
        : `\\text{Quan sát Bảng biến thiên và Đồ thị bên trái để kết luận đầy đủ.}`,
      socraticPrompt: tr(
        'Hỏi HS: Trên khoảng nào y′ > 0 (mũi tên đi lên), trên khoảng nào y′ < 0 (mũi tên đi xuống)?',
        'Ask students: On which intervals is y′ > 0 (increasing) vs y′ < 0 (decreasing)?',
      ),
    },
  ];

  const standard: LessonStep[] = [
    {
      id: 'fn-s-1',
      title: tr('Bước 1: Tập xác định & Đạo hàm', 'Step 1: Domain & Derivative'),
      latex: `${domainLatex}; \\quad y' = ${dfTex}`,
    },
    {
      id: 'fn-s-2',
      title: tr('Bước 2: Tìm nghiệm y′ = 0 & Giá trị cực trị', 'Step 2: Critical points & local extrema'),
      latex: `y' = 0 \\iff ${critSummary}`,
    },
    {
      id: 'fn-s-3',
      title: tr('Bước 3: Bảng biến thiên & Đồ thị', 'Step 3: Variation Table & Graph'),
      latex: isEn
        ? `\\text{From the Variation Table on the left, read off monotonicity and local extrema.}`
        : `\\text{Từ Bảng biến thiên bên trái, suy ra các khoảng đơn điệu và cực trị.}`,
    },
  ];

  const advanced: LessonStep[] = [
    {
      id: 'fn-a-1',
      title: tr('Bước 1: Đạo hàm nhanh & Xác định cực trị', 'Step 1: Fast derivative & extrema'),
      latex: `y' = ${dfTex} = 0 \\iff ${critSummary}`,
      socraticPrompt: tr(
        'Hỏi HS: Dựa vào dấu hệ số bậc cao nhất, nhánh cuối cùng bên phải đi lên hay đi xuống?',
        'Ask students: Based on the leading coefficient, does the right tail rise or fall?',
      ),
    },
    {
      id: 'fn-a-2',
      title: tr('Bước 2: Phác nhanh dáng đồ thị & Bảng biến thiên', 'Step 2: Sketch graph & variation table'),
      latex: isEn
        ? `\\text{Verify immediately with the Variation Table and Graph on the left.}`
        : `\\text{Đối chiếu ngay Bảng biến thiên và Đồ thị bên trái.}`,
    },
  ];

  const fnGeoActions: LessonScript['geometryActions'] = [
    { kind: 'variation-table', expr, x: 56, y: 265, width: 760, height: 260 },
    { kind: 'axes-graph', expr, color: '#38bdf8', originX: 436, originY: 805 },
  ];
  const script: LessonScript = {
    id: `sym-fn12-${Date.now()}`,
    rawPrompt,
    title: tr(`Khảo sát hàm số y = ${expr}`, `Curve Sketching: y = ${expr}`),
    problemLatex: isEn
      ? `\\begin{aligned}&\\textbf{Problem: } \\text{Analyze the variation} \\\\ &\\text{and sketch the graph of } y = ${fxTex}\\end{aligned}`
      : `\\begin{aligned}&\\textbf{Đề bài: } \\text{Khảo sát sự biến thiên} \\\\ &\\text{và vẽ đồ thị hàm số } y = ${fxTex}\\end{aligned}`,
    problemNarration: isEn
      ? `Analyze the variation and sketch the graph of the function y equals ${expr}.`
      : `Đề bài yêu cầu khảo sát sự biến thiên và vẽ đồ thị của hàm số y bằng ${expr}.`,
    curriculum: effectiveScope,
    source: 'offline-symbolic',
    geometryActions: fnGeoActions,
    constructionSteps: deriveConstructionSteps(fnGeoActions),
    levels: { weak, standard, advanced },
    createdAt: Date.now(),
  };
  script.violations = validateCurriculumCompliance(script, effectiveScope);
  return script;
}

// -----------------------------------------------------------------------------
// 3. Built-in 0-VND Showcase Lessons with Full 60fps Geometric Visual Effects!
// -----------------------------------------------------------------------------

export type BuiltinDemoId =
  | 'demo-g7-triangles'
  | 'demo-g9-cyclic'
  | 'demo-g12-cubic'
  | 'demo-g11-pyramid';

export function buildBuiltinDemoLesson(demoId: BuiltinDemoId): LessonScript {
  const isEn = getLocale() === 'en';
  if (demoId === 'demo-g7-triangles') {
    const scope: CurriculumScope = {
      grade: 7,
      semester: 1,
      chapter: tr('Chương IV: Tam giác bằng nhau', 'Ch. IV: Congruent Triangles'),
      chapterId: 'kntt-7-c4',
      lessonId: '7-b13',
      lessonTitle: tr(
        'Bài 13: Hai tam giác bằng nhau — Trường hợp c.c.c',
        'Lesson 13: Congruent Triangles — SSS',
      ),
      autoDetected: false,
    };
    const constructionSteps: ConstructionStep[] = [
      {
        id: 'g7-c1',
        title: tr('Dựng ΔABC có hai cạnh bên AB = AC', 'Construct ΔABC with AB = AC'),
        narration: tr(
          'Đầu tiên, ta vẽ tam giác A B C có hai cạnh bên A B bằng A C.',
          'First, draw triangle A B C with equal sides A B and A C.',
        ),
        actions: [
          { kind: 'point', label: 'A', x: 420, y: 390, color: '#f8fafc' },
          { kind: 'point', label: 'B', x: 185, y: 830, color: '#f8fafc' },
          { kind: 'point', label: 'C', x: 655, y: 830, color: '#f8fafc' },
          { kind: 'segment', a: 'A', b: 'B', color: '#f8fafc' },
          { kind: 'segment', a: 'A', b: 'C', color: '#f8fafc' },
          { kind: 'segment', a: 'B', b: 'C', color: '#f8fafc' },
        ],
      },
      {
        id: 'g7-c2',
        title: tr('Lấy trung điểm M của cạnh đáy BC', 'Mark midpoint M of base BC'),
        narration: tr(
          'Tiếp theo, ta lấy điểm M là trung điểm của cạnh đáy B C.',
          'Next, mark point M as the midpoint of base B C.',
        ),
        actions: [
          { kind: 'point', label: 'M', x: 420, y: 830, color: '#34d399' },
        ],
      },
      {
        id: 'g7-c3',
        title: tr('Nối đường phụ AM chia đôi hình', 'Draw auxiliary segment AM'),
        narration: tr(
          'Bây giờ ta kẻ đoạn thẳng A M nối đỉnh A với trung điểm M để tạo ra hai tam giác A B M và A C M.',
          'Now draw segment A M connecting vertex A to midpoint M, forming triangles A B M and A C M.',
        ),
        actions: [
          { kind: 'segment', a: 'A', b: 'M', color: '#38bdf8', dashed: true },
        ],
      },
    ];
    const script: LessonScript = {
      id: 'demo-g7-triangles',
      rawPrompt: isEn
        ? 'Given triangle ABC with AB = AC. Let M be the midpoint of side BC.\na) Prove that ΔABM = ΔACM.\nb) Prove that AM ⊥ BC.'
        : 'Cho tam giác ABC có AB = AC. Gọi M là trung điểm của cạnh BC.\na) Chứng minh ΔABM = ΔACM.\nb) Chứng minh AM ⊥ BC.',
      title: tr(
        'Chứng minh hai tam giác bằng nhau (KNTT Toán 7 · Bài 13)',
        'Proving Congruent Triangles (Grade 7 · SSS)',
      ),
      problemLatex: isEn
        ? '\\begin{aligned}&\\text{Given } \\triangle ABC \\text{ with } AB = AC.\\; M \\text{ is the midpoint of } BC. \\\\ &\\textbf{a)}\\; \\text{Prove that } \\triangle ABM = \\triangle ACM. \\\\ &\\textbf{b)}\\; \\text{Prove that } AM \\perp BC.\\end{aligned}'
        : '\\begin{aligned}&\\text{Cho } \\triangle ABC \\text{ có } AB = AC.\\; M \\text{ là trung điểm } BC. \\\\ &\\textbf{a)}\\; \\text{Chứng minh } \\triangle ABM = \\triangle ACM. \\\\ &\\textbf{b)}\\; \\text{Chứng minh } AM \\perp BC.\\end{aligned}',
      problemNarration: isEn
        ? 'Welcome class. Let us solve this Grade 7 geometry problem: Given triangle A B C with A B equals A C, and M is the midpoint of side B C. Part a, prove triangle A B M is congruent to triangle A C M. Part b, prove A M is perpendicular to B C.'
        : 'Xin chào các em. Chúng ta cùng giải bài toán hình học lớp 7: Cho tam giác A B C có A B bằng A C, gọi M là trung điểm của cạnh B C. Câu a, chứng minh tam giác A B M bằng tam giác A C M. Câu b, chứng minh A M vuông góc với B C.',
      curriculum: scope,
      source: 'offline-symbolic',
      geometryActions: constructionSteps.flatMap((c) => c.actions),
      constructionSteps,
      levels: {
        weak: [
          {
            id: 'g7-w-1',
            partLabel: tr('Câu a', 'Part a'),
            title: tr('Bước 1: Xác định 2 tam giác cần chứng minh', 'Step 1: Identify the two triangles'),
            latex: isEn
              ? '\\text{We prove } \\triangle ABM = \\triangle ACM \\text{ (SSS).}'
              : '\\text{Ta cần chứng minh } \\triangle ABM = \\triangle ACM \\text{ (c.c.c).}',
            narration: tr(
              'Vào câu a, bước một, ta quan sát hai tam giác A B M màu xanh và A C M màu vàng cam cần chứng minh bằng nhau theo trường hợp cạnh, cạnh, cạnh.',
              'For part a, step one, observe triangles A B M in blue and A C M in amber, which we will prove congruent by side side side.',
            ),
            socraticPrompt: tr(
              'Hỏi HS: Để chứng minh 2 tam giác bằng nhau theo c.c.c, ta cần tìm mấy cặp cạnh bằng nhau?',
              'Ask students: How many pairs of equal sides do we need for SSS congruence?',
            ),
            visualCues: [
              { kind: 'highlight-polygon', pointLabels: ['A', 'B', 'M'], color: '#38bdf8', label: 'ΔABM' },
              { kind: 'highlight-polygon', pointLabels: ['A', 'C', 'M'], color: '#f59e0b', label: 'ΔACM' },
            ],
          },
          {
            id: 'g7-w-2',
            partLabel: tr('Câu a', 'Part a'),
            title: tr('Bước 2: Cặp cạnh thứ nhất — Giả thiết đề cho', 'Step 2: First pair of sides — Given'),
            latex: isEn ? 'AB = AC \\quad (\\text{given})' : 'AB = AC \\quad (\\text{giả thiết})',
            narration: tr(
              'Cặp cạnh thứ nhất: ta có A B bằng A C theo giả thiết của đề bài.',
              'First pair of sides: A B equals A C as given in the problem.',
            ),
            socraticPrompt: tr(
              'Hỏi HS: Đề bài đã cho hai cạnh bên nào bằng nhau rồi?',
              'Ask students: Which two sides are given to be equal?',
            ),
            visualCues: [
              { kind: 'mark-equal-segments', pairs: [['A', 'B'], ['A', 'C']], tickCount: 1, color: '#facc15' },
            ],
          },
          {
            id: 'g7-w-3',
            partLabel: tr('Câu a', 'Part a'),
            title: tr('Bước 3: Cặp cạnh thứ hai — Từ trung điểm M', 'Step 3: Second pair — From midpoint M'),
            latex: isEn
              ? 'MB = MC \\quad (\\text{since } M \\text{ is the midpoint of } BC)'
              : 'MB = MC \\quad (\\text{vì } M \\text{ là trung điểm của } BC)',
            narration: tr(
              'Cặp cạnh thứ hai: vì M là trung điểm của B C, nên ta có đoạn M B bằng đoạn M C.',
              'Second pair of sides: since M is the midpoint of B C, segment M B equals M C.',
            ),
            socraticPrompt: tr(
              'Hỏi HS: M là trung điểm của đoạn BC thì suy ra 2 đoạn nào bằng nhau?',
              'Ask students: Since M is the midpoint of BC, which two segments are equal?',
            ),
            visualCues: [
              { kind: 'mark-equal-segments', pairs: [['B', 'M'], ['M', 'C']], tickCount: 2, color: '#34d399' },
            ],
          },
          {
            id: 'g7-w-4',
            partLabel: tr('Câu a', 'Part a'),
            title: tr('Bước 4: Cặp cạnh thứ ba — Cạnh chung AM', 'Step 4: Third pair — Common side AM'),
            latex: isEn
              ? 'AM \\text{ is common} \\implies \\triangle ABM = \\triangle ACM \\; (\\text{SSS})'
              : 'AM \\text{ chung} \\implies \\triangle ABM = \\triangle ACM \\; (\\text{c.c.c})',
            narration: tr(
              'Cuối cùng, A M là cạnh chung của cả hai tam giác. Từ ba cặp cạnh bằng nhau, ta kết luận tam giác A B M bằng tam giác A C M theo trường hợp cạnh, cạnh, cạnh.',
              'Finally, A M is a common side of both triangles. Therefore, triangle A B M is congruent to triangle A C M by side side side.',
            ),
            visualCues: [
              { kind: 'reveal-aux-line', fromLabel: 'A', toLabel: 'M', color: '#38bdf8', dashed: false },
              { kind: 'highlight-polygon', pointLabels: ['A', 'B', 'M'], color: '#38bdf8' },
              { kind: 'highlight-polygon', pointLabels: ['A', 'C', 'M'], color: '#f59e0b' },
            ],
          },
          {
            id: 'g7-w-5',
            partLabel: tr('Câu b', 'Part b'),
            title: tr('Bước 5: Hai góc kề bù bằng nhau → AM ⊥ BC', 'Step 5: Equal supplementary angles → AM ⊥ BC'),
            latex: isEn
              ? '\\begin{aligned}&\\widehat{AMB} = \\widehat{AMC} \\text{ and } \\widehat{AMB} + \\widehat{AMC} = 180^\\circ \\\\ &\\implies \\widehat{AMB} = 90^\\circ \\implies AM \\perp BC\\end{aligned}'
              : '\\begin{aligned}&\\widehat{AMB} = \\widehat{AMC} \\text{ và } \\widehat{AMB} + \\widehat{AMC} = 180^\\circ \\\\ &\\implies \\widehat{AMB} = 90^\\circ \\implies AM \\perp BC\\end{aligned}',
            narration: tr(
              'Sang câu b, từ hai tam giác bằng nhau suy ra hai góc tương ứng A M B và A M C bằng nhau. Mà hai góc này kề bù nên có tổng bằng 180 độ. Do đó mỗi góc bằng 90 độ, suy ra A M vuông góc với B C, điều phải chứng minh.',
              'For part b, corresponding angles A M B and A M C are equal. Since they form a linear pair summing to 180 degrees, each angle equals 90 degrees, so A M is perpendicular to B C.',
            ),
            socraticPrompt: tr(
              'Hỏi HS: Hai góc bằng nhau mà cộng lại bằng 180° thì mỗi góc bằng bao nhiêu độ?',
              'Ask students: If two equal angles sum to 180°, what is the measure of each?',
            ),
            visualCues: [
              { kind: 'flash-angle', angles: [['A', 'M', 'B'], ['A', 'M', 'C']], isRightAngle: true, color: '#ef4444', label: '90°' },
            ],
          },
        ],
        standard: [
          {
            id: 'g7-s-1',
            partLabel: tr('Câu a', 'Part a'),
            title: tr('Bước 1: Xét ΔABM và ΔACM', 'Step 1: Compare ΔABM and ΔACM'),
            latex: isEn
              ? '\\begin{aligned}&\\text{In } \\triangle ABM \\text{ and } \\triangle ACM\\text{:} \\\\ &AB = AC\\; (\\text{given});\\; MB = MC\\; (\\text{midpoint});\\; AM \\text{ common}\\end{aligned}'
              : '\\begin{aligned}&\\text{Xét } \\triangle ABM \\text{ và } \\triangle ACM \\text{ có:} \\\\ &AB = AC\\; (\\text{gt});\\; MB = MC\\; (\\text{gt});\\; AM \\text{ chung}\\end{aligned}',
            narration: tr(
              'Câu a, ta xét tam giác A B M và tam giác A C M có: A B bằng A C theo giả thiết, M B bằng M C vì M là trung điểm B C, và A M là cạnh chung.',
              'In part a, compare triangles A B M and A C M: A B equals A C as given, M B equals M C since M is the midpoint, and A M is a common side.',
            ),
            visualCues: [
              { kind: 'highlight-polygon', pointLabels: ['A', 'B', 'M'], color: '#38bdf8' },
              { kind: 'highlight-polygon', pointLabels: ['A', 'C', 'M'], color: '#f59e0b' },
              { kind: 'mark-equal-segments', pairs: [['A', 'B'], ['A', 'C']], tickCount: 1, color: '#facc15' },
              { kind: 'mark-equal-segments', pairs: [['B', 'M'], ['M', 'C']], tickCount: 2, color: '#34d399' },
            ],
          },
          {
            id: 'g7-s-2',
            partLabel: tr('Câu a', 'Part a'),
            title: tr('Bước 2: Kết luận hai tam giác bằng nhau (c.c.c)', 'Step 2: Conclude congruence (SSS)'),
            latex: isEn
              ? '\\implies \\triangle ABM = \\triangle ACM \\; (\\text{SSS}) \\implies \\widehat{AMB} = \\widehat{AMC}'
              : '\\implies \\triangle ABM = \\triangle ACM \\; (\\text{c.c.c}) \\implies \\widehat{AMB} = \\widehat{AMC}',
            narration: tr(
              'Suy ra tam giác A B M bằng tam giác A C M theo trường hợp cạnh, cạnh, cạnh, từ đó suy ra góc A M B bằng góc A M C vì là hai góc tương ứng.',
              'Therefore triangle A B M is congruent to triangle A C M by SSS, so corresponding angles A M B and A M C are equal.',
            ),
            visualCues: [
              { kind: 'flash-angle', angles: [['A', 'M', 'B'], ['A', 'M', 'C']], color: '#f59e0b' },
            ],
          },
          {
            id: 'g7-s-3',
            partLabel: tr('Câu b', 'Part b'),
            title: tr('Bước 3: Chứng minh AM ⊥ BC từ 2 góc kề bù', 'Step 3: Deduce AM ⊥ BC from linear pair'),
            latex: isEn
              ? '\\begin{aligned}&\\text{Since } \\widehat{AMB} + \\widehat{AMC} = 180^\\circ \\; (\\text{linear pair}) \\\\ &\\implies \\widehat{AMB} = 90^\\circ \\implies AM \\perp BC.\\end{aligned}'
              : '\\begin{aligned}&\\text{Mà } \\widehat{AMB} + \\widehat{AMC} = 180^\\circ \\; (\\text{kề bù}) \\\\ &\\implies \\widehat{AMB} = 90^\\circ \\implies AM \\perp BC.\\end{aligned}',
            narration: tr(
              'Sang câu b, mà góc A M B cộng góc A M C bằng 180 độ do hai góc kề bù, suy ra góc A M B bằng 90 độ, vậy A M vuông góc với B C.',
              'For part b, since angles A M B and A M C form a linear pair summing to 180 degrees, angle A M B equals 90 degrees, hence A M is perpendicular to B C.',
            ),
            visualCues: [
              { kind: 'flash-angle', angles: [['A', 'M', 'B']], isRightAngle: true, color: '#ef4444', label: '90°' },
            ],
          },
        ],
        advanced: [
          {
            id: 'g7-a-1',
            partLabel: tr('Câu a & b', 'Parts a & b'),
            title: tr('Chìa khóa nhanh (Đúng chuẩn KNTT Toán 7 Bài 13)', 'Concise Proof (Grade 7 SSS)'),
            latex: isEn
              ? '\\begin{aligned}&\\triangle ABM = \\triangle ACM \\; (\\text{SSS}) \\\\ &\\implies \\widehat{AMB} = \\widehat{AMC} = 90^\\circ \\implies AM \\perp BC.\\end{aligned}'
              : '\\begin{aligned}&\\triangle ABM = \\triangle ACM \\; (\\text{c.c.c}) \\\\ &\\implies \\widehat{AMB} = \\widehat{AMC} = 90^\\circ \\implies AM \\perp BC.\\end{aligned}',
            narration: tr(
              'Ta chứng minh nhanh hai tam giác A B M và A C M bằng nhau theo cạnh, cạnh, cạnh, suy ra ngay hai góc kề bù tại M bằng nhau và cùng bằng 90 độ, nên A M vuông góc với B C.',
              'By SSS, triangles A B M and A C M are congruent, so the equal linear-pair angles at M are each 90 degrees, giving A M perpendicular to B C.',
            ),
            socraticPrompt: tr(
              'Gợi mở HS khá giỏi: Ngoài AM ⊥ BC, ta còn suy ra được AM là tia phân giác của góc BAC!',
              'Extension: Beyond AM ⊥ BC, we also get that AM bisects angle BAC!',
            ),
            visualCues: [
              { kind: 'highlight-polygon', pointLabels: ['A', 'B', 'M'], color: '#38bdf8' },
              { kind: 'highlight-polygon', pointLabels: ['A', 'C', 'M'], color: '#f59e0b' },
              { kind: 'flash-angle', angles: [['A', 'M', 'B']], isRightAngle: true, color: '#ef4444' },
            ],
          },
        ],
      },
      createdAt: Date.now(),
    };
    script.violations = validateCurriculumCompliance(script, scope);
    return script;
  }

  if (demoId === 'demo-g9-cyclic') {
    const scope: CurriculumScope = {
      grade: 9,
      semester: 2,
      chapter: tr('Chương IX: Tứ giác nội tiếp', 'Ch. IX: Cyclic Quadrilaterals'),
      chapterId: 'kntt-9-c9',
      lessonId: '9-b29',
      lessonTitle: tr('Bài 29: Tứ giác nội tiếp (chuẩn GDPT 2018)', 'Lesson 29: Cyclic Quadrilaterals'),
      autoDetected: false,
    };
    const g9Steps: ConstructionStep[] = [
      {
        id: 'g9-c1',
        title: tr('Dựng ΔABC nhọn', 'Construct acute ΔABC'),
        narration: tr('Đầu tiên ta dựng tam giác nhọn A B C.', 'First, draw acute triangle A B C.'),
        actions: [
          { kind: 'point', label: 'A', x: 390, y: 390, color: '#f8fafc' },
          { kind: 'point', label: 'B', x: 185, y: 840, color: '#f8fafc' },
          { kind: 'point', label: 'C', x: 665, y: 840, color: '#f8fafc' },
          { kind: 'segment', a: 'A', b: 'B', color: '#f8fafc' },
          { kind: 'segment', a: 'A', b: 'C', color: '#f8fafc' },
          { kind: 'segment', a: 'B', b: 'C', color: '#f8fafc' },
        ],
      },
      {
        id: 'g9-c2',
        title: tr('Vẽ hai đường cao BE và CF', 'Draw altitudes BE and CF'),
        narration: tr(
          'Tiếp theo ta hạ hai đường cao B E vuông góc với A C và C F vuông góc với A B.',
          'Next, drop altitudes B E perpendicular to A C and C F perpendicular to A B.',
        ),
        actions: [
          { kind: 'point', label: 'E', x: 562, y: 668, color: '#facc15' },
          { kind: 'point', label: 'F', x: 274, y: 646, color: '#facc15' },
          { kind: 'segment', a: 'B', b: 'E', color: '#38bdf8' },
          { kind: 'segment', a: 'C', b: 'F', color: '#38bdf8' },
        ],
      },
      {
        id: 'g9-c3',
        title: tr('Nối cạnh FE và lấy trung điểm M của BC', 'Connect FE and mark midpoint M of BC'),
        narration: tr(
          'Nối F E để thấy rõ tứ giác B F E C, đồng thời lấy trung điểm M của cạnh huyền B C làm tâm đường tròn.',
          'Connect F E to highlight quadrilateral B F E C, and mark midpoint M of hypotenuse B C as the circle center.',
        ),
        actions: [
          { kind: 'point', label: 'M', x: 425, y: 840, color: '#34d399' },
          { kind: 'segment', a: 'F', b: 'E', color: '#facc15', dashed: true },
        ],
      },
    ];
    const script: LessonScript = {
      id: 'demo-g9-cyclic',
      rawPrompt: isEn
        ? 'Given acute ΔABC with altitudes BE and CF. Prove that quadrilateral BFEC is cyclic with diameter BC.'
        : 'Cho ΔABC nhọn có hai đường cao BE và CF. Chứng minh tứ giác BFEC nội tiếp đường tròn đường kính BC.',
      title: tr(
        'Chứng minh Tứ giác nội tiếp (KNTT Toán 9 · Bài 29)',
        'Proving a Cyclic Quadrilateral (Grade 9)',
      ),
      problemLatex: isEn
        ? '\\begin{aligned}&\\text{Given acute } \\triangle ABC \\text{ with altitudes } BE, CF. \\\\ &\\textbf{a)}\\; \\text{Prove that quadrilateral } BFEC \\text{ is cyclic.}\\end{aligned}'
        : '\\begin{aligned}&\\text{Cho } \\triangle ABC \\text{ nhọn có hai đường cao } BE, CF. \\\\ &\\textbf{a)}\\; \\text{Chứng minh tứ giác } BFEC \\text{ nội tiếp.}\\end{aligned}',
      problemNarration: isEn
        ? 'Given acute triangle A B C with altitudes B E and C F. Prove that quadrilateral B F E C is inscribed in the circle with diameter B C.'
        : 'Cho tam giác A B C nhọn có hai đường cao B E và C F. Chứng minh tứ giác B F E C nội tiếp đường tròn đường kính B C.',
      curriculum: scope,
      source: 'offline-symbolic',
      geometryActions: g9Steps.flatMap((c) => c.actions),
      constructionSteps: g9Steps,
      levels: {
        weak: [
          {
            id: 'g9-w-1',
            title: tr(
              'Bước 1: Đọc dấu hiệu GDPT 2018 — Hai tam giác vuông chung cạnh huyền',
              'Step 1: Strategy — Two right triangles sharing hypotenuse BC',
            ),
            latex: isEn
              ? '\\text{Let } M \\text{ be the midpoint of } BC.\\; \\text{We show } B, F, E, C \\text{ lie on the circle centered at } M.'
              : '\\text{Gọi } M \\text{ là trung điểm của } BC.\\; \\text{Ta chứng minh } B, F, E, C \\text{ cùng thuộc đường tròn tâm } M.',
            socraticPrompt: tr(
              'Hỏi HS: Trong tam giác vuông, tâm đường tròn ngoại tiếp nằm ở đâu trên cạnh huyền?',
              'Ask students: Where is the circumcenter of a right triangle located?',
            ),
            visualCues: [
              { kind: 'highlight-polygon', pointLabels: ['B', 'F', 'C'], color: '#38bdf8' },
              { kind: 'highlight-polygon', pointLabels: ['B', 'E', 'C'], color: '#f59e0b' },
            ],
          },
          {
            id: 'g9-w-2',
            title: tr('Bước 2: Xét hai tam giác vuông ΔBFC và ΔBEC', 'Step 2: Apply median-to-hypotenuse in ΔBFC and ΔBEC'),
            latex: isEn
              ? '\\triangle BFC \\text{ right at } F \\implies MF = MB = MC = \\frac{BC}{2}; \\quad \\triangle BEC \\text{ right at } E \\implies ME = \\frac{BC}{2}'
              : '\\triangle BFC \\text{ vuông tại } F \\implies MF = MB = MC = \\frac{BC}{2}; \\quad \\triangle BEC \\text{ vuông tại } E \\implies ME = \\frac{BC}{2}',
            visualCues: [
              { kind: 'flash-angle', angles: [['B', 'F', 'C'], ['B', 'E', 'C']], isRightAngle: true, color: '#ef4444', label: '90°' },
            ],
          },
          {
            id: 'g9-w-3',
            title: tr(
              'Bước 3: Dựng đường tròn đường kính BC đi qua 4 đỉnh B, F, E, C',
              'Step 3: Conclude circle with diameter BC passes through B, F, E, C',
            ),
            latex: isEn
              ? '\\implies MB = MF = ME = MC = \\frac{BC}{2} \\implies BFEC \\text{ is cyclic on } \\left(M; \\frac{BC}{2}\\right).'
              : '\\implies MB = MF = ME = MC = \\frac{BC}{2} \\implies \\text{Tứ giác } BFEC \\text{ nội tiếp đường tròn } (M; \\frac{BC}{2}).',
            visualCues: [
              { kind: 'highlight-circle', centerLabel: 'M', throughLabel: 'B', color: '#34d399' },
            ],
          },
        ],
        standard: [
          {
            id: 'g9-s-1',
            title: tr('Bước 1: Chỉ ra 2 tam giác vuông chung cạnh huyền BC', 'Step 1: Two right triangles share hypotenuse BC'),
            latex: isEn
              ? '\\triangle BFC \\text{ right at } F,\\; \\triangle BEC \\text{ right at } E \\text{ (since } CF \\perp AB,\\; BE \\perp AC\\text{)}'
              : '\\triangle BFC \\text{ vuông tại } F,\\; \\triangle BEC \\text{ vuông tại } E \\text{ (vì } CF \\perp AB,\\; BE \\perp AC\\text{)}',
            visualCues: [
              { kind: 'flash-angle', angles: [['B', 'F', 'C'], ['B', 'E', 'C']], isRightAngle: true, color: '#ef4444' },
            ],
          },
          {
            id: 'g9-s-2',
            title: tr('Bước 2: Kết luận nội tiếp đường tròn đường kính BC', 'Step 2: Conclude cyclic on diameter BC'),
            latex: isEn
              ? '\\implies B, F, E, C \\text{ lie on the circle with diameter } BC \\implies BFEC \\text{ is cyclic.}'
              : '\\implies B, F, E, C \\text{ cùng thuộc đường tròn đường kính } BC \\implies BFEC \\text{ nội tiếp.}',
            visualCues: [
              { kind: 'highlight-circle', centerLabel: 'M', throughLabel: 'B', color: '#34d399' },
            ],
          },
        ],
        advanced: [
          {
            id: 'g9-a-1',
            title: tr('Nhìn nhanh mô hình đường tròn đường kính BC', 'Direct diameter-circle insight'),
            latex: isEn
              ? '\\widehat{BFC} = \\widehat{BEC} = 90^\\circ \\implies BFEC \\text{ cyclic on } \\left(M; \\frac{BC}{2}\\right) \\implies \\widehat{AEF} = \\widehat{ABC}.'
              : '\\widehat{BFC} = \\widehat{BEC} = 90^\\circ \\implies BFEC \\text{ nội tiếp } \\left(M; \\frac{BC}{2}\\right) \\implies \\widehat{AEF} = \\widehat{ABC}.',
            visualCues: [
              { kind: 'highlight-circle', centerLabel: 'M', throughLabel: 'B', color: '#34d399' },
              { kind: 'flash-angle', angles: [['B', 'F', 'C'], ['B', 'E', 'C']], isRightAngle: true, color: '#ef4444' },
            ],
          },
        ],
      },
      createdAt: Date.now(),
    };
    script.violations = validateCurriculumCompliance(script, scope);
    return script;
  }

  if (demoId === 'demo-g11-pyramid') {
    const scope: CurriculumScope = {
      grade: 11,
      semester: 2,
      chapter: tr('Chương VII: Quan hệ vuông góc trong không gian', 'Ch. VII: Perpendicularity in 3D Space'),
      chapterId: 'kntt-11-c7',
      lessonId: '11-b22',
      lessonTitle: tr(
        'Bài 22–23: Hai đường thẳng vuông góc & Đường thẳng vuông góc mặt phẳng',
        'Lessons 22–23: Perpendicular Lines & Line–Plane Perpendicularity',
      ),
      autoDetected: false,
    };
    const g11Actions: LessonScript['geometryActions'] = [
      { kind: 'solid-3d', preset: 'pyramid-sa', cx: 430, cy: 650, scale: 160, showAltitude: true },
    ];
    const script: LessonScript = {
      id: 'demo-g11-pyramid',
      rawPrompt: isEn
        ? 'Given pyramid S.ABCD with square base ABCD and SA ⊥ (ABCD). Prove that BC ⊥ (SAB).'
        : 'Cho hình chóp S.ABCD có đáy ABCD là hình vuông và SA ⊥ (ABCD). Chứng minh BC ⊥ (SAB).',
      title: tr(
        'Chứng minh đường thẳng vuông góc mặt phẳng (KNTT Toán 11)',
        'Proving Line Perpendicular to Plane (Grade 11 · 3D)',
      ),
      problemLatex: isEn
        ? '\\begin{aligned}&\\text{Given pyramid } S.ABCD \\text{ with square base, } SA \\perp (ABCD). \\\\ &\\textbf{a)}\\; \\text{Prove that } BC \\perp (SAB).\\end{aligned}'
        : '\\begin{aligned}&\\text{Cho hình chóp } S.ABCD \\text{ đáy hình vuông, } SA \\perp (ABCD). \\\\ &\\textbf{a)}\\; \\text{Chứng minh } BC \\perp (SAB).\\end{aligned}',
      problemNarration: isEn
        ? 'Given pyramid S dot A B C D with square base A B C D and S A perpendicular to the base plane. Prove that B C is perpendicular to plane S A B.'
        : 'Cho hình chóp S chấm A B C D có đáy A B C D là hình vuông và S A vuông góc với mặt phẳng đáy. Chứng minh B C vuông góc với mặt phẳng S A B.',
      curriculum: scope,
      source: 'offline-symbolic',
      geometryActions: g11Actions,
      constructionSteps: deriveConstructionSteps(g11Actions),
      levels: {
        weak: [
          {
            id: 'g11-w-1',
            title: tr('Bước 1: Nhắc lại dấu hiệu chứng minh d ⊥ (P)', 'Step 1: Recall line-to-plane perpendicularity criterion'),
            latex: isEn
              ? '\\text{To prove } BC \\perp (SAB),\\; \\text{show } BC \\text{ is perpendicular to 2 intersecting lines in } (SAB).'
              : '\\text{Muốn chứng minh } BC \\perp (SAB),\\; \\text{ta chứng minh } BC \\text{ vuông góc với 2 đường cắt nhau trong } (SAB).',
            socraticPrompt: tr(
              'Hỏi HS: Hãy tìm 2 cạnh nằm trong mặt phẳng (SAB) cùng vuông góc với BC!',
              'Ask students: Find 2 intersecting lines in plane (SAB) that are perpendicular to BC!',
            ),
          },
          {
            id: 'g11-w-2',
            title: tr('Bước 2: Chỉ ra BC ⊥ AB và BC ⊥ SA', 'Step 2: Show BC ⊥ AB and BC ⊥ SA'),
            latex: isEn
              ? '\\begin{cases} BC \\perp AB \\; (\\text{since } ABCD \\text{ is a square}) \\\\ BC \\perp SA \\; (\\text{since } SA \\perp (ABCD),\\; BC \\subset (ABCD)) \\end{cases}'
              : '\\begin{cases} BC \\perp AB \\; (\\text{vì } ABCD \\text{ là hình vuông}) \\\\ BC \\perp SA \\; (\\text{vì } SA \\perp (ABCD),\\; BC \\subset (ABCD)) \\end{cases}',
          },
          {
            id: 'g11-w-3',
            title: tr('Bước 3: Kết luận BC ⊥ (SAB)', 'Step 3: Conclude BC ⊥ (SAB)'),
            latex: isEn
              ? '\\text{Since } AB \\cap SA = \\{A\\} \\subset (SAB) \\implies BC \\perp (SAB) \\; (\\text{Q.E.D.}).'
              : '\\text{Mà } AB \\cap SA = \\{A\\} \\subset (SAB) \\implies BC \\perp (SAB) \\; (\\text{đpcm}).',
          },
        ],
        standard: [
          {
            id: 'g11-s-1',
            title: tr('Bước 1: Lập luận 2 quan hệ vuông góc', 'Step 1: Establish two perpendicularities'),
            latex: isEn
              ? 'BC \\perp AB \\text{ (square base) and } BC \\perp SA \\text{ (since } SA \\perp (ABCD)\\text{)}.'
              : 'BC \\perp AB \\text{ (đáy hình vuông) và } BC \\perp SA \\text{ (do } SA \\perp (ABCD)\\text{)}.',
          },
          {
            id: 'g11-s-2',
            title: tr('Bước 2: Kết luận', 'Step 2: Conclusion'),
            latex: '\\implies BC \\perp (SAB).',
          },
        ],
        advanced: [
          {
            id: 'g11-a-1',
            title: tr('Suy luận nhanh + Hệ quả góc phẳng nhị diện', 'Concise proof + Dihedral angle corollary'),
            latex: isEn
              ? 'BC \\perp AB,\\; BC \\perp SA \\implies BC \\perp (SAB) \\implies BC \\perp SB \\text{ and } ((SBC),(ABCD)) = \\widehat{SBA}.'
              : 'BC \\perp AB,\\; BC \\perp SA \\implies BC \\perp (SAB) \\implies BC \\perp SB \\text{ và } ((SBC),(ABCD)) = \\widehat{SBA}.',
          },
        ],
      },
      createdAt: Date.now(),
    };
    script.violations = validateCurriculumCompliance(script, scope);
    return script;
  }

  // Default: demo-g12-cubic
  return (
    buildFunctionLesson(
      tr(
        'Khảo sát sự biến thiên và vẽ đồ thị hàm số y = x^3 - 3*x + 2',
        'Analyze the variation and sketch the graph of y = x^3 - 3*x + 2',
      ),
      'x^3 - 3*x + 2',
      {
        grade: 12,
        semester: 1,
        chapter: tr('Ứng dụng đạo hàm & Khảo sát hàm số', 'Applications of Derivatives & Curve Sketching'),
        chapterId: 'kntt-12-c1',
        autoDetected: false,
      },
    ) ??
    buildQuadraticLesson(
      tr('Giải phương trình x^2 - 5x + 6 = 0', 'Solve equation x^2 - 5x + 6 = 0'),
      1,
      -5,
      6,
      { grade: 9, semester: 2, chapter: tr('Phương trình bậc hai', 'Quadratic Equations'), chapterId: 'kntt-9-c6', autoDetected: false },
    )
  );
}

/**
 * Layer 1 entry point: attempts to solve the user's math problem 100% OFFLINE (0 VND).
 * Returns null if the problem is an open/complex geometry/inequality proof that needs Layer 3 AI.
 */
export function trySolveOfflineSymbolic(
  rawPrompt: string,
  lockedScope: CurriculumScope | null,
): LessonScript | null {
  const scope = lockedScope ?? detectCurriculumScope(rawPrompt);
  const lower = rawPrompt.toLowerCase();

  // Check if user pasted one of our textbook geometric patterns
  if (lower.includes('ab = ac') && lower.includes('trung điểm') && lower.includes('abm')) {
    return buildBuiltinDemoLesson('demo-g7-triangles');
  }
  if (lower.includes('bfec') && lower.includes('nội tiếp')) {
    return buildBuiltinDemoLesson('demo-g9-cyclic');
  }
  if (lower.includes('s.abcd') && lower.includes('bc') && lower.includes('sab')) {
    return buildBuiltinDemoLesson('demo-g11-pyramid');
  }

  // Try quadratic equation ax^2 + bx + c = 0
  const quad = tryParseQuadratic(rawPrompt);
  if (quad) {
    return buildQuadraticLesson(rawPrompt, quad.a, quad.b, quad.c, scope);
  }

  // Try function analysis y = f(x)
  const fnExpr = tryParseFunctionExpr(rawPrompt);
  if (fnExpr) {
    return buildFunctionLesson(rawPrompt, fnExpr, scope);
  }

  return null;
}
