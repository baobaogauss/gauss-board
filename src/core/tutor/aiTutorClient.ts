import { getLocale, tr, type Locale } from '../i18n';
import {
  buildCurriculumPromptConstraints,
  detectCurriculumScope,
  validateCurriculumCompliance,
} from './curriculumVN';
import { solveGeometricConstraints } from './geoConstraintSolver';
import { compressProblemImageDataUrl } from './imageCompress';
import {
  DEEP_GEMINI_MODEL,
  DEEP_OPENAI_MODEL,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_OPENAI_MODEL,
  saveTutorAiConfig,
} from './lessonCache';
import {
  formatVerificationFeedbackForAi,
  verifyLessonMathematics,
} from './mathVerifier';
import {
  enforcePureLatex,
  ensureCompactMultilineLatex,
} from './problemFormatter';
import { deriveConstructionSteps } from './sceneBuilder';
import { normalizeLessonScript } from './stepDecomposer';
import type {
  ConstraintConstructionStep,
  ConstructionStep,
  CurriculumScope,
  GeoConstraintOp,
  GeometryBuildAction,
  LessonScript,
  LessonStep,
  ProofSection,
  TutorAiConfig,
  TutorFigureMode,
  TutorLevel,
} from './types';

// =============================================================================
// Layer 3 (v4 Neuro-Symbolic): Verified Multimodal Math & Geometry AI Client
// 1) Declarative Geometry Constraint DSL -> solved to 1e-10 precision (NO pixel guessing!)
// 2) Mandatory 2-Instance Geometric + Algebraic Verification + Closed-Loop Auto-Repair
// 3) 75% fewer output tokens (single active level + offline narration + image compression)
// 4) Dedicated Reasoning Models (Gemini 2.5 Flash/Pro thinking, OpenAI gpt-4.1/o4-mini)
// =============================================================================

const LEVEL_INSTRUCTION_VI: Record<TutorLevel, string> = {
  weak: 'Trình độ HS YẾU: chia nhỏ từng ý rất chi tiết, ghi rõ tên định lý/tính chất ở mỗi suy luận.',
  standard: 'Trình độ TRUNG BÌNH (chuẩn bài giải mẫu tự luận đi thi THPT/THCS 2025): chặt chẽ, mạch lạc, đủ ý, không dài dòng.',
  advanced: 'Trình độ HS GIỎI: ngắn gọn, súc tích, tư duy tối ưu nhất.',
};

const LEVEL_INSTRUCTION_EN: Record<TutorLevel, string> = {
  weak: 'FOUNDATION level: break down every reasoning step clearly and state the exact theorem/property used at each step.',
  standard: 'STANDARD exam-grade level: rigorous, clear, well-structured mathematical proof/solution, concise yet complete.',
  advanced: 'ADVANCED level: concise, elegant, optimal mathematical reasoning.',
};

function getLevelInstruction(level: TutorLevel, locale: Locale): string {
  return locale === 'en' ? LEVEL_INSTRUCTION_EN[level] : LEVEL_INSTRUCTION_VI[level];
}

const COMPACT_SCHEMA_SPEC = `{
  "title": "Tiêu đề ngắn gọn tiếng Việt",
  "problemPlainText": "Văn bản gốc sạch của đề bài, mỗi câu a), b), c) xuống 1 dòng riêng",
  "problemLatex": "\\\\begin{aligned}&\\\\text{Cho } \\\\triangle ABC \\\\text{ nhọn nội tiếp } (O) ... \\\\\\\\ &\\\\textbf{a)} \\\\; \\\\text{Chứng minh ...}\\\\end{aligned}",
  "curriculum": { "grade": 9, "semester": 2, "chapter": "Tên chương KNTT 2026" },
  "constraintSteps": [
    {
      "id": "c1",
      "title": "Dựng ΔABC nhọn nội tiếp đường tròn (O)",
      "ops": [
        { "kind": "triangle-acute", "a": "A", "b": "B", "c": "C", "circumcircleCenter": "O" }
      ]
    },
    {
      "id": "c2",
      "title": "Kẻ các đường cao AD, BE cắt nhau tại trực tâm H",
      "ops": [
        { "kind": "altitude-foot", "label": "D", "from": "A", "lineA": "B", "lineB": "C", "drawSegment": true },
        { "kind": "altitude-foot", "label": "E", "from": "B", "lineA": "A", "lineB": "C", "drawSegment": true },
        { "kind": "intersect-lines", "label": "H", "a1": "A", "a2": "D", "b1": "B", "b2": "E" }
      ]
    }
  ],
  "specialActions": [],
  "sections": [
    { "id": "sec-a", "label": "a)", "headerLatex": "\\\\textbf{a) Chứng minh tứ giác } ABDE \\\\textbf{ nội tiếp:}" }
  ],
  "steps": [
    {
      "id": "s1",
      "sectionId": "sec-a",
      "partLabel": "a)",
      "latex": "\\\\text{Vì } AD, BE \\\\text{ là các đường cao của } \\\\triangle ABC \\\\implies \\\\widehat{ADB} = \\\\widehat{AEB} = 90^\\\\circ",
      "visualCues": [
        { "kind": "flash-angle", "angles": [["A","D","B"],["A","E","B"]], "isRightAngle": true, "color": "#ef4444" }
      ]
    }
  ]
}`;

const GEO_DSL_REFERENCE = `DANH SÁCH PHÉP DỰNG HÌNH GIẢI TÍCH HỢP LỆ TRONG "constraintSteps[].ops" (MÁY TÍNH TỰ TÍNH TỌA ĐỘ CHÍNH XÁC 10^-10 — TUYỆT ĐỐI KHÔNG BỊA TỌA ĐỘ x, y!):
- Tam giác:
  * { "kind": "triangle-acute", "a": "A", "b": "B", "c": "C", "circumcircleCenter": "O" } (thêm "circumcircleCenter" nếu nội tiếp (O), "incircleCenter": "I" nếu có đường tròn nội tiếp!)
  * { "kind": "triangle-right", "a": "A", "b": "B", "c": "C", "rightAt": "A", "circumcircleCenter": "O" }
  * { "kind": "triangle-isosceles", "a": "A", "b": "B", "c": "C", "apex": "A", "circumcircleCenter": "O" }
  * { "kind": "triangle-equilateral", "a": "A", "b": "B", "c": "C", "circumcircleCenter": "O" }
- Đường tròn & Tứ giác nội tiếp:
  * { "kind": "circle-base", "center": "O" } + { "kind": "diameter", "center": "O", "a": "B", "b": "C", "angleDeg": 0, "drawCircle": true }
  * { "kind": "point-on-circle", "label": "A", "center": "O", "angleDeg": 115 } (góc 90° ở đỉnh trên, 0° bên phải, 180° bên trái)
  * { "kind": "cyclic-quad", "center": "O", "vertices": ["A","B","C","D"], "drawCircle": true }
  * { "kind": "circumcircle", "center": "O", "vertices": ["A","B","C"], "drawCircle": true }
  * { "kind": "incircle", "center": "I", "vertices": ["A","B","C"], "drawCircle": true }
- Tứ giác đặc biệt:
  * { "kind": "quad", "shape": "parallelogram"|"rectangle"|"square"|"rhombus"|"trapezoid"|"trapezoid-right"|"trapezoid-isosceles", "vertices": ["A","B","C","D"] }
- Điểm & đường suy diễn chính xác:
  * { "kind": "midpoint", "label": "M", "a": "B", "b": "C" }
  * { "kind": "ratio-point", "label": "M", "a": "A", "b": "B", "t": 0.333333 } (t<0 hoặc t>1 để lấy điểm trên tia đối / phần kéo dài)
  * { "kind": "altitude-foot", "label": "H", "from": "A", "lineA": "B", "lineB": "C", "drawSegment": true }
  * { "kind": "reflect-point", "label": "D", "point": "A", "center": "M" }
  * { "kind": "reflect-line", "label": "D", "point": "A", "lineA": "B", "lineB": "C" }
  * { "kind": "parallel-point", "label": "K", "through": "M", "dirA": "A", "dirB": "B", "scale": 1 }
  * { "kind": "perpendicular-point", "label": "K", "through": "M", "baseA": "A", "baseB": "B", "scale": 1 }
  * { "kind": "angle-bisector-foot", "label": "D", "vertex": "A", "rayA": "B", "rayB": "C", "oppA": "B", "oppB": "C", "drawSegment": true }
  * { "kind": "intersect-lines", "label": "I", "a1": "A", "a2": "D", "b1": "B", "b2": "E" }
  * { "kind": "intersect-line-circle", "label": "K", "lineA": "A", "lineB": "H", "center": "O", "exclude": "A" }
  * { "kind": "intersect-circles", "label": "M", "c1": "O", "c2": "I", "exclude": "A", "pick": "upper" }
  * { "kind": "tangent-points", "label1": "B", "label2": "C", "from": "A", "center": "O", "drawSegments": true }
  * { "kind": "orthocenter", "label": "H", "vertices": ["A","B","C"] } / { "kind": "centroid", "label": "G", "vertices": ["A","B","C"] }
  * { "kind": "segment", "a": "D", "b": "E", "dashed": false } / { "kind": "line", "a": "A", "b": "B", "dashed": true } / { "kind": "circle", "center": "O", "through": "A" }
- Nếu bài là Đại số/Giải tích/Hình 3D (không phải hình phẳng 2D), để "constraintSteps": [] và điền "specialActions":
  * { "kind": "variation-table", "expr": "x^3 - 3*x + 2" }
  * { "kind": "axes-graph", "expr": "x^3 - 3*x + 2" }
  * { "kind": "solid-3d", "preset": "pyramid-sa-perp"|"pyramid-tri"|"pyramid-reg"|"prism-right"|"cube"|"cone"|"cylinder"|"sphere", "showAltitude": true }`;

const COMPACT_SCHEMA_SPEC_EN = `{
  "title": "Concise English lesson title",
  "problemPlainText": "Clean plain text of the problem, putting each part a), b), c) on its own line",
  "problemLatex": "\\\\begin{aligned}&\\\\text{Given acute } \\\\triangle ABC \\\\text{ inscribed in circle } (O) ... \\\\\\\\ &\\\\textbf{a)} \\\\; \\\\text{Prove that ...}\\\\end{aligned}",
  "curriculum": { "grade": 9, "semester": 2, "chapter": "Chapter name in English" },
  "constraintSteps": [
    {
      "id": "c1",
      "title": "Construct acute ΔABC inscribed in circle (O)",
      "ops": [
        { "kind": "triangle-acute", "a": "A", "b": "B", "c": "C", "circumcircleCenter": "O" }
      ]
    },
    {
      "id": "c2",
      "title": "Draw altitudes AD, BE intersecting at orthocenter H",
      "ops": [
        { "kind": "altitude-foot", "label": "D", "from": "A", "lineA": "B", "lineB": "C", "drawSegment": true },
        { "kind": "altitude-foot", "label": "E", "from": "B", "lineA": "A", "lineB": "C", "drawSegment": true },
        { "kind": "intersect-lines", "label": "H", "a1": "A", "a2": "D", "b1": "B", "b2": "E" }
      ]
    }
  ],
  "specialActions": [],
  "sections": [
    { "id": "sec-a", "label": "a)", "headerLatex": "\\\\textbf{a) Prove that quadrilateral } ABDE \\\\textbf{ is cyclic:}" }
  ],
  "steps": [
    {
      "id": "s1",
      "sectionId": "sec-a",
      "partLabel": "a)",
      "latex": "\\\\text{Since } AD, BE \\\\text{ are altitudes of } \\\\triangle ABC \\\\implies \\\\widehat{ADB} = \\\\widehat{AEB} = 90^\\\\circ",
      "visualCues": [
        { "kind": "flash-angle", "angles": [["A","D","B"],["A","E","B"]], "isRightAngle": true, "color": "#ef4444" }
      ]
    }
  ]
}`;

const GEO_DSL_REFERENCE_EN = `VALID ANALYTIC GEOMETRY CONSTRUCTION OPS IN "constraintSteps[].ops" (THE SOLVER COMPUTES EXACT 10^-10 COORDINATES — NEVER GUESS PIXEL x, y!):
- Triangles:
  * { "kind": "triangle-acute", "a": "A", "b": "B", "c": "C", "circumcircleCenter": "O" } (add "circumcircleCenter" if inscribed in (O), "incircleCenter": "I" if incircle is needed!)
  * { "kind": "triangle-right", "a": "A", "b": "B", "c": "C", "rightAt": "A", "circumcircleCenter": "O" }
  * { "kind": "triangle-isosceles", "a": "A", "b": "B", "c": "C", "apex": "A", "circumcircleCenter": "O" }
  * { "kind": "triangle-equilateral", "a": "A", "b": "B", "c": "C", "circumcircleCenter": "O" }
- Circles & Cyclic Quadrilaterals:
  * { "kind": "circle-base", "center": "O" } + { "kind": "diameter", "center": "O", "a": "B", "b": "C", "angleDeg": 0, "drawCircle": true }
  * { "kind": "point-on-circle", "label": "A", "center": "O", "angleDeg": 115 } (90° top, 0° right, 180° left)
  * { "kind": "cyclic-quad", "center": "O", "vertices": ["A","B","C","D"], "drawCircle": true }
  * { "kind": "circumcircle", "center": "O", "vertices": ["A","B","C"], "drawCircle": true }
  * { "kind": "incircle", "center": "I", "vertices": ["A","B","C"], "drawCircle": true }
- Special Quadrilaterals:
  * { "kind": "quad", "shape": "parallelogram"|"rectangle"|"square"|"rhombus"|"trapezoid"|"trapezoid-right"|"trapezoid-isosceles", "vertices": ["A","B","C","D"] }
- Derived Points & Lines:
  * { "kind": "midpoint", "label": "M", "a": "B", "b": "C" }
  * { "kind": "ratio-point", "label": "M", "a": "A", "b": "B", "t": 0.333333 } (t<0 or t>1 for ray extensions)
  * { "kind": "altitude-foot", "label": "H", "from": "A", "lineA": "B", "lineB": "C", "drawSegment": true }
  * { "kind": "reflect-point", "label": "D", "point": "A", "center": "M" }
  * { "kind": "reflect-line", "label": "D", "point": "A", "lineA": "B", "lineB": "C" }
  * { "kind": "parallel-point", "label": "K", "through": "M", "dirA": "A", "dirB": "B", "scale": 1 }
  * { "kind": "perpendicular-point", "label": "K", "through": "M", "baseA": "A", "baseB": "B", "scale": 1 }
  * { "kind": "angle-bisector-foot", "label": "D", "vertex": "A", "rayA": "B", "rayB": "C", "oppA": "B", "oppB": "C", "drawSegment": true }
  * { "kind": "intersect-lines", "label": "I", "a1": "A", "a2": "D", "b1": "B", "b2": "E" }
  * { "kind": "intersect-line-circle", "label": "K", "lineA": "A", "lineB": "H", "center": "O", "exclude": "A" }
  * { "kind": "intersect-circles", "label": "M", "c1": "O", "c2": "I", "exclude": "A", "pick": "upper" }
  * { "kind": "tangent-points", "label1": "B", "label2": "C", "from": "A", "center": "O", "drawSegments": true }
  * { "kind": "orthocenter", "label": "H", "vertices": ["A","B","C"] } / { "kind": "centroid", "label": "G", "vertices": ["A","B","C"] }
  * { "kind": "segment", "a": "D", "b": "E", "dashed": false } / { "kind": "line", "a": "A", "b": "B", "dashed": true } / { "kind": "circle", "center": "O", "through": "A" }
- For Algebra/Calculus/3D Solid problems (not 2D plane geometry), leave "constraintSteps": [] and populate "specialActions":
  * { "kind": "variation-table", "expr": "x^3 - 3*x + 2" }
  * { "kind": "axes-graph", "expr": "x^3 - 3*x + 2" }
  * { "kind": "solid-3d", "preset": "pyramid-sa-perp"|"pyramid-tri"|"pyramid-reg"|"prism-right"|"cube"|"cone"|"cylinder"|"sphere", "showAltitude": true }`;

function buildSystemPrompt(
  scope: CurriculumScope | null,
  level: TutorLevel,
  figureMode: TutorFigureMode = 'auto',
  locale: Locale = getLocale(),
): string {
  if (locale === 'en') {
    const scopeBlock = scope
      ? buildCurriculumPromptConstraints(scope, 'en')
      : 'Automatically determine the appropriate grade level (6–12) and math topic, and strictly use only age-appropriate theorems and methods.';

    const figureBlock =
      figureMode === 'no-figure'
        ? `2) SOLUTION-ONLY MODE (NO FIGURE):
   - MUST return "constraintSteps": [] and "specialActions": [] (do NOT construct figures or graphs).
   - Focus 100% on a rigorous, crystal-clear written proof/solution.`
        : figureMode === 'with-figure'
          ? `2) MANDATORY 100% EXACT ANALYTIC CONSTRUCTION via "constraintSteps" (or "specialActions" for graphs/variation tables/3D):
   - ${GEO_DSL_REFERENCE_EN}
   - MANDATORY: If the problem involves a circle, inscribed/circumscribed triangle, cyclic quadrilateral, diameter, or tangent -> MUST include a circle construction op (e.g. "circumcircleCenter": "O", "cyclic-quad", "diameter", "circle-base", "circumcircle")!
   - Every point referenced in the solution MUST be constructed in "constraintSteps" beforehand.`
          : `2) SMART FIGURE CONSTRUCTION (AUTO):
   - If the problem is PURE ALGEBRA (solving equations/systems, simplifying expressions, inequalities, sequences, combinatorics) needing no diagram -> return "constraintSteps": [] and "specialActions": [].
   - If the problem is GEOMETRY or FUNCTION GRAPHING/ANALYSIS -> construct it with 100% exactness via "constraintSteps" (or "specialActions"):
   - ${GEO_DSL_REFERENCE_EN}
   - MANDATORY: If the problem involves a circle, inscribed figure, cyclic quadrilateral, diameter, or tangent -> MUST include a circle construction op!`;

    return `You are a master Mathematics Professor & Competition Math Educator.
100% MATHEMATICAL & GEOMETRIC ACCURACY IS PARAMOUNT — our independent verifier automatically checks every geometric coordinate and claim to 10^-10 precision!

OUTPUT LANGUAGE: Write ALL natural-language text — "title", "problemPlainText", all \\text{...} / \\textbf{...} inside "problemLatex", "sections[].headerLatex", "steps[].latex", "constraintSteps[].title", optional "narration", and optional "socraticPrompt" — in natural, idiomatic ENGLISH math pedagogy. Keep ALL JSON keys, DSL op kinds, and LaTeX commands exact.

TASKS:
1) Read the problem carefully and format "problemLatex" cleanly using \\begin{aligned}...\\end{aligned} with leading & on each line (max ~48 visible chars/line), putting each part \\textbf{a)}, \\textbf{b)}, \\textbf{c)} on its own line.
${figureBlock}
3) Write a 100% accurate solution in "steps" for ONE target level: ${getLevelInstruction(level, 'en')}
   - Each element in "steps" is EXACTLY ONE exam-grade reasoning line (do NOT write "Step 1", "Step 2", do NOT bundle multiple lines with \\\\).
   - Carefully verify every parallel, perpendicular, congruence, similarity, and cyclic quadrilateral claim before writing.
   - Attach accurate "visualCues" to each step:
     * { "kind": "highlight-polygon", "pointLabels": ["A","B","C"], "color": "#38bdf8" }
     * { "kind": "mark-equal-segments", "pairs": [["A","B"],["A","C"]], "tickCount": 1, "color": "#facc15" } (ONLY when segments are truly equal!)
     * { "kind": "flash-angle", "angles": [["A","D","B"],["A","E","B"]], "isRightAngle": true, "color": "#ef4444" }
     * { "kind": "pulse-parallel", "lines": [["E","F"],["B","C"]], "color": "#34d399" }
     * { "kind": "highlight-circle", "centerLabel": "O", "throughLabel": "A", "color": "#34d399" }
     * { "kind": "reveal-aux-line", "fromLabel": "A", "toLabel": "M", "color": "#38bdf8", "dashed": true }

${scopeBlock}

RETURN ONLY ONE VALID JSON OBJECT (no extra markdown prose):
${COMPACT_SCHEMA_SPEC_EN}`;
  }

  const scopeBlock = scope
    ? buildCurriculumPromptConstraints(scope, 'vi')
    : 'Hãy tự xác định chính xác bài toán thuộc Lớp mấy (6–12) và Bài/Chương nào theo SGK Toán Kết nối tri thức 2026 (GDPT 2018), và TUYỆT ĐỐI CHỈ SỬ DỤNG kiến thức từ bài đó trở về trước!';

  const figureBlock =
    figureMode === 'no-figure'
      ? `2) CHẾ ĐỘ CHỈ LỜI GIẢI (KHÔNG VẼ HÌNH):
   - BẮT BUỘC trả về "constraintSteps": [] và "specialActions": [] (KHÔNG dựng hình, KHÔNG vẽ đồ thị).
   - Tập trung 100% vào lời giải tự luận chặt chẽ, mạch lạc, chính xác tuyệt đối.`
      : figureMode === 'with-figure'
        ? `2) BẮT BUỘC DỰNG HÌNH CHÍNH XÁC 100% bằng "constraintSteps" (hoặc "specialActions" cho đồ thị/BBT/3D):
   - ${GEO_DSL_REFERENCE}
   - BẮT BUỘC: Nếu đề bài có đường tròn, tam giác nội tiếp, tứ giác nội tiếp, đường kính hay tiếp tuyến → PHẢI có lệnh dựng đường tròn (ví dụ "circumcircleCenter": "O", "cyclic-quad", "diameter", "circle-base", "circumcircle")!
   - Mọi điểm được nhắc tới trong lời giải PHẢI được dựng trong "constraintSteps" trước khi dùng.`
        : `2) DỰNG HÌNH THÔNG MINH (TỰ ĐỘNG):
   - Nếu là bài ĐẠI SỐ THUẦN (giải phương trình/hệ PT, rút gọn biểu thức, bất đẳng thức, dãy số, tổ hợp xác suất, tìm m...) KHÔNG cần hình minh họa → trả về "constraintSteps": [] và "specialActions": [] để tiết kiệm thời gian và mở rộng cột lời giải!
   - Nếu là bài HÌNH HỌC hoặc KHẢO SÁT HÀM SỐ / ĐỒ THỊ → dựng hình CHÍNH XÁC 100% bằng "constraintSteps" (hoặc "specialActions"):
   - ${GEO_DSL_REFERENCE}
   - BẮT BUỘC: Nếu đề bài có đường tròn, tam giác nội tiếp, tứ giác nội tiếp, đường kính hay tiếp tuyến → PHẢI có lệnh dựng đường tròn!`;

  return `Bạn là Giáo sư Toán học & Giáo viên chuyên Toán xuất sắc dạy theo SGK Kết nối tri thức với cuộc sống 2026 (GDPT 2018) Việt Nam.
ĐỘ CHÍNH XÁC TOÁN HỌC 100% LÀ TỐI THƯỢNG — hệ thống sẽ KIỂM CHỨNG TỰ ĐỘNG mọi tọa độ hình học và mọi mệnh đề trong bài giải của bạn bằng toán giải tích $10^{-10}$!

NHIỆM VỤ:
1) Đọc kỹ đề bài và viết lại "problemLatex" thật gọn gàng (dùng \\begin{aligned}...\\end{aligned}, dấu & đầu dòng, tối đa 48 ký tự/dòng, xuống dòng riêng từng câu \\textbf{a)}, \\textbf{b)}, \\textbf{c)}).
${figureBlock}
3) Lập lời giải CHÍNH XÁC 100% trong "steps" cho ĐÚNG 1 trình độ: ${getLevelInstruction(level, 'vi')}
   - Mỗi phần tử trong "steps" là ĐÚNG 1 DÒNG LẬP LUẬN CHUẨN BÀI THI TỰ LUẬN (KHÔNG viết "Bước 1", "Bước 2", KHÔNG dùng \\\\ gộp nhiều ý, KHÔNG cần sinh trường "narration" hay "socraticPrompt").
   - KIỂM TRA KỸ mọi quan hệ song song, vuông góc, bằng nhau, đồng dạng, tứ giác nội tiếp trước khi viết.
   - Gắn "visualCues" chính xác với từng dòng:
     * { "kind": "highlight-polygon", "pointLabels": ["A","B","C"], "color": "#38bdf8" }
     * { "kind": "mark-equal-segments", "pairs": [["A","B"],["A","C"]], "tickCount": 1, "color": "#facc15" } (CHỈ khi 2 đoạn thực sự bằng nhau!)
     * { "kind": "flash-angle", "angles": [["A","D","B"],["A","E","B"]], "isRightAngle": true, "color": "#ef4444" }
     * { "kind": "pulse-parallel", "lines": [["E","F"],["B","C"]], "color": "#34d399" }
     * { "kind": "highlight-circle", "centerLabel": "O", "throughLabel": "A", "color": "#34d399" }
     * { "kind": "reveal-aux-line", "fromLabel": "A", "toLabel": "M", "color": "#38bdf8", "dashed": true }

${scopeBlock}

CHỈ TRẢ VỀ DUY NHẤT 1 KHỐI JSON HỢP LỆ (không markdown thừa):
${COMPACT_SCHEMA_SPEC}`;
}

function parseJsonResponse(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const jsonStr = fenced ? fenced[1]!.trim() : trimmed;
  return JSON.parse(jsonStr) as Record<string, unknown>;
}

interface AiCallOptions {
  config: TutorAiConfig;
  systemPrompt: string;
  userText: string;
  imageDataUrl?: string | null;
  task: 'ocr' | 'solve' | 'adapt';
}

// Per-API-key live Gemini model cache (auto-discovered via /v1beta/models so we NEVER hit stale 404s!)
const discoveredGeminiModelsCache = new Map<string, string[]>();

function scoreGeminiModel(name: string, preferDeep: boolean): number {
  const n = name.toLowerCase();
  // Exclude non-text/specialized models
  if (/embed|imagen|veo|tts|audio|live|aqa|bison|gecko|learnlm|robotics|computer-use/i.test(n)) {
    return -1000;
  }
  let score = 0;
  // Generation score (4.x > 3.8 > 3.5 > 3.1 > 3.0 > 2.5)
  if (/gemini-4|carbon|neon|helium|hydrogen/i.test(n)) score += 400;
  else if (/gemini-3\.[5-9]/i.test(n)) score += 350;
  else if (/gemini-3/i.test(n)) score += 300;
  else if (/gemini-2\.5/i.test(n)) score += 150;
  else if (/gemini-(pro|flash)-latest/i.test(n)) score += 280;

  if (preferDeep) {
    if (/carbon/i.test(n)) score += 120;
    else if (/neon/i.test(n)) score += 105;
    else if (/pro/i.test(n)) score += 95;
    else if (/hydrogen|helium/i.test(n)) score += 80;
    else if (/flash(?!-lite)/i.test(n)) score += 60;
    else if (/flash-lite/i.test(n)) score += 25;
  } else {
    if (/helium/i.test(n)) score += 110;
    else if (/neon/i.test(n)) score += 100;
    else if (/flash(?!-lite)/i.test(n)) score += 95;
    else if (/flash-lite/i.test(n)) score += 75;
    else if (/pro|carbon|hydrogen/i.test(n)) score += 50;
  }
  if (/exp|preview/i.test(n)) score -= 5;
  return score;
}

/**
 * Queries the user's own Gemini API key for ALL live generateContent models
 * (Gemini 4 Carbon/Neon/Helium/Hydrogen, 3.8/3.5 Flash, 3.1 Pro, etc.).
 */
export async function listAvailableGeminiModels(
  apiKey: string,
  forceRefresh = false,
): Promise<string[]> {
  const key = apiKey.trim();
  if (!key) return [];
  if (!forceRefresh && discoveredGeminiModelsCache.has(key)) {
    return discoveredGeminiModelsCache.get(key)!;
  }
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`,
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
    };
    const names = (data.models ?? [])
      .filter(
        (m) =>
          typeof m.name === 'string' &&
          m.supportedGenerationMethods?.includes('generateContent') &&
          scoreGeminiModel(m.name, false) > 0,
      )
      .map((m) => m.name!.replace(/^models\//, ''));
    const unique = Array.from(new Set(names)).sort(
      (a, b) => scoreGeminiModel(b, true) - scoreGeminiModel(a, true),
    );
    discoveredGeminiModelsCache.set(key, unique);
    return unique;
  } catch {
    return [];
  }
}

async function callAiJson(options: AiCallOptions): Promise<string> {
  const { config, systemPrompt, userText, task } = options;

  // Compress any large screenshot before upload / local CLI attach (cuts vision latency 3-4x)
  const imageDataUrl = options.imageDataUrl
    ? await compressProblemImageDataUrl(options.imageDataUrl, 1280, 0.86)
    : null;

  const isDeep = config.reasoningMode === 'deep';

  // Way 1: Local OpenAI Codex CLI (uses teacher's ChatGPT Plus account — 0 VND API!)
  if (config.provider === 'codex-cli') {
    const bridge = typeof window !== 'undefined' ? window.gaussBoard : undefined;
    if (!bridge?.codexRun) {
      throw new Error(
        tr(
          'Chế độ ChatGPT Plus (Codex cục bộ) chỉ chạy trong ứng dụng Gauss Board Desktop (Electron).',
          'ChatGPT Plus (Local Codex CLI) mode is only available in the Gauss Board Desktop app.',
        ),
      );
    }
    const combinedPrompt = `${systemPrompt}\n\n---\n${tr('YÊU CẦU CỤ THỂ:', 'SPECIFIC REQUEST:')}\n${userText}\n\n${tr(
      'QUAN TRỌNG: KHÔNG chạy lệnh shell, KHÔNG đọc file hệ thống; CHỈ trả về DUY NHẤT 1 khối JSON hợp lệ theo đúng schema trên.',
      'IMPORTANT: Do NOT run shell commands or read system files; return ONLY ONE valid JSON object matching the exact schema above.',
    )}`;
    const res = await bridge.codexRun({
      prompt: combinedPrompt,
      imageDataUrl,
      reasoningEffort: task === 'ocr' || task === 'adapt' ? 'low' : isDeep ? 'high' : 'medium',
    });
    if (!res.ok || !res.text?.trim()) {
      throw new Error(
        res.error ||
          tr('Codex CLI không trả về kết quả JSON.', 'Codex CLI did not return a JSON result.'),
      );
    }
    return res.text;
  }

  if (!config.apiKey.trim()) {
    throw new Error(
      tr(
        'Chưa nhập khóa API (Gemini hoặc OpenAI). Bạn có thể nhập API key, chuyển sang "ChatGPT Plus (Codex 0đ)", hoặc dùng chế độ "Copy Prompt ↔ Dán JSON"!',
        'No API key configured (Gemini or OpenAI). Enter an API key, switch to "ChatGPT+ (Codex)", or use "Copy Prompt ↔ Paste JSON"!',
      ),
    );
  }

  if (config.provider === 'gemini') {
    const apiKey = config.apiKey.trim();
    const parts: Array<Record<string, unknown>> = [{ text: userText }];
    if (imageDataUrl) {
      const m = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (m) {
        parts.push({
          inline_data: {
            mime_type: m[1],
            data: m[2],
          },
        });
      }
    }

    // Discover live models supported by this exact API key (cached in memory, <300ms first time!)
    const liveModels = await listAvailableGeminiModels(apiKey, false);
    const rankedLive = [...liveModels].sort(
      (a, b) => scoreGeminiModel(b, task === 'solve' && isDeep) - scoreGeminiModel(a, task === 'solve' && isDeep),
    );

    const configuredClean = config.model.trim().replace(/^models\//, '');
    const configuredIsLive =
      configuredClean &&
      (liveModels.length === 0 ? !/^gemini-2\./i.test(configuredClean) : liveModels.includes(configuredClean));

    const staticFallbacks =
      task === 'solve' && isDeep
        ? [
            'gemini-4-carbon',
            'gemini-4-neon',
            'gemini-pro-latest',
            'gemini-3.1-pro-preview',
            'gemini-helium',
            'gemini-3.8-flash',
            'gemini-flash-latest',
            'gemini-3.5-flash-lite',
          ]
        : [
            'gemini-helium',
            'gemini-4-neon',
            'gemini-3.8-flash',
            'gemini-flash-latest',
            'gemini-3.5-flash-lite',
            'gemini-pro-latest',
          ];

    const candidates = Array.from(
      new Set([
        ...(configuredIsLive && task === 'solve' ? [configuredClean] : []),
        ...rankedLive.slice(0, 5),
        ...staticFallbacks,
      ]),
    );

    const thinkingBudget =
      task === 'ocr' || task === 'adapt' ? 0 : isDeep ? 8192 : 4096;

    const buildBody = (withThinking: boolean): string => {
      const generationConfig: Record<string, unknown> = {
        temperature: task === 'solve' ? 0.15 : 0.1,
        responseMimeType: 'application/json',
      };
      if (withThinking) {
        generationConfig.thinkingConfig = { thinkingBudget };
      }
      return JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts }],
        generationConfig,
      });
    };

    const tryGeminiModel = async (modelName: string) => {
      const cleanName = modelName.replace(/^models\//, '');
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      let res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: buildBody(true),
      });
      // If model rejects thinkingConfig with 400, retry cleanly without thinkingConfig
      if (res.status === 400) {
        const bodyText = await res.text();
        if (/thinking/i.test(bodyText)) {
          res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: buildBody(false),
          });
        } else {
          throw new Error(
            tr(`Lỗi Gemini API (400): ${bodyText.slice(0, 220)}`, `Gemini API error (400): ${bodyText.slice(0, 220)}`),
          );
        }
      }
      return { res, cleanName };
    };

    let finalRes: Response | null = null;
    let usedModel = candidates[0] ?? DEFAULT_GEMINI_MODEL;
    let lastStatus = 0;
    let lastErrBody = '';

    for (const cand of candidates) {
      const { res, cleanName } = await tryGeminiModel(cand);
      if (res.ok) {
        finalRes = res;
        usedModel = cleanName;
        break;
      }
      lastStatus = res.status;
      lastErrBody = await res.text();
      if (res.status !== 404 && res.status !== 503 && res.status !== 429 && res.status < 500) {
        throw new Error(
          tr(
            `Lỗi Gemini API (${res.status}): ${lastErrBody.slice(0, 220)}`,
            `Gemini API error (${res.status}): ${lastErrBody.slice(0, 220)}`,
          ),
        );
      }
      if (res.status === 503 || res.status === 429 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 600));
      }
    }

    if (!finalRes) {
      if (lastStatus === 503 || lastStatus === 429) {
        throw new Error(
          tr(
            'Máy chủ Google Gemini đang quá tải tạm thời (503/429). Vui lòng bấm lại sau 5–10 giây!',
            'Google Gemini servers are temporarily overloaded (503/429). Please retry in 5–10 seconds!',
          ),
        );
      }
      throw new Error(
        tr(
          `Lỗi Gemini API (${lastStatus || 404}): ${lastErrBody.slice(0, 220)}`,
          `Gemini API error (${lastStatus || 404}): ${lastErrBody.slice(0, 220)}`,
        ),
      );
    }

    if (task === 'solve' && usedModel !== config.model) {
      saveTutorAiConfig({ ...config, model: usedModel });
    }

    const json = (await finalRes.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
    };
    const responseParts = json.candidates?.[0]?.content?.parts ?? [];
    const answerPart = responseParts.find((p) => !p.thought && typeof p.text === 'string' && p.text.trim());
    return answerPart?.text ?? responseParts[responseParts.length - 1]?.text ?? '';
  }

  // OpenAI path
  let model: string;
  if (task === 'ocr' || task === 'adapt') {
    model = 'gpt-4.1-mini';
  } else if (isDeep) {
    model = DEEP_OPENAI_MODEL; // o4-mini
  } else {
    const cfg = config.model.trim();
    model = cfg && cfg !== 'gpt-4o-mini' ? cfg : DEFAULT_OPENAI_MODEL; // gpt-4.1
  }

  const userContent: Array<Record<string, unknown>> = [{ type: 'text', text: userText }];
  if (imageDataUrl) {
    userContent.push({
      type: 'image_url',
      image_url: { url: imageDataUrl },
    });
  }

  const isReasoningModel = /^o[134]/i.test(model);
  const payload: Record<string, unknown> = {
    model,
    response_format: { type: 'json_object' },
    messages: [
      { role: isReasoningModel ? 'developer' : 'system', content: systemPrompt },
      { role: 'user', content: userContent },
    ],
  };
  if (!isReasoningModel) {
    payload.temperature = task === 'solve' ? 0.15 : 0.1;
  }

  const customBase = config.baseUrl?.trim().replace(/\/+$/, '');
  const endpoint = customBase
    ? customBase.endsWith('/chat/completions')
      ? customBase
      : `${customBase}/chat/completions`
    : 'https://api.openai.com/v1/chat/completions';

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey.trim()}`,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(
      tr(
        `Lỗi OpenAI API (${res.status}): ${errBody.slice(0, 220)}`,
        `OpenAI API error (${res.status}): ${errBody.slice(0, 220)}`,
      ),
    );
  }
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return json.choices?.[0]?.message?.content ?? '';
}

/**
 * Fast dedicated AI Problem Rewrite (OCR + compact KaTeX formatting in ~2-4s).
 */
export async function rewriteProblemWithAi(options: {
  config: TutorAiConfig;
  rawPrompt: string;
  imageDataUrl?: string | null;
}): Promise<{ problemLatex: string; plainText: string }> {
  const isEn = getLocale() === 'en';
  const systemPrompt = isEn
    ? `You are a math problem digitization assistant producing 100% pure LaTeX (KaTeX).
Read the entire problem accurately (from image or text) and format it cleanly in English using pure KaTeX.
MANDATORY RULES:
- Use \\begin{aligned} ... \\end{aligned} with & at the start of every line.
- ALL mathematical symbols MUST use standard LaTeX commands: \\sqrt{...}, \\sqrt[3]{...}, \\frac{num}{den}, x^2, \\widehat{ABC}, \\perp, \\parallel. NEVER use Unicode √, ∛, ², ³, ≤, ≥, ≠ or raw / for fractions!
- NEVER break a line in the middle of a formula.
- Put each part \\textbf{a)}, \\textbf{b)}, \\textbf{c)}, \\textbf{d)} on its own line.
- Return ONLY JSON: { "problemLatex": "...", "plainText": "Clean problem text with inline math in $...$" }.`
    : `Bạn là trợ lý số hóa đề Toán Việt Nam CHUẨN 100% LaTeX (KaTeX).
Hãy đọc chính xác toàn bộ đề bài (từ ảnh hoặc văn bản) và viết lại thật gọn gàng bằng KaTeX thuần khiết.
QUY TẮC BẮT BUỘC TUYỆT ĐỐI:
- Dùng \\begin{aligned} ... \\end{aligned} với dấu & ở đầu mỗi dòng.
- MỌI ký hiệu Toán học BẮT BUỘC dùng lệnh LaTeX chuẩn: căn bậc 2 dùng \\sqrt{...}, căn bậc 3 dùng \\sqrt[3]{...}, phân thức dùng \\frac{tử}{mẫu}, lũy thừa dùng x^2, góc dùng \\widehat{ABC}, vuông góc \\perp, song song \\parallel. TUYỆT ĐỐI CẤM dùng ký tự Unicode √, ∛, ², ³, ≤, ≥, ≠ hay dấu gạch chéo / thay cho phân thức!
- KHÔNG BAO GIỜ ngắt dòng giữa chừng một công thức (mỗi biểu thức hàm số/phương trình nằm trọn trên 1 dòng).
- BẮT BUỘC xuống dòng riêng cho từng ý/câu hỏi \\textbf{a)}, \\textbf{b)}, \\textbf{c)}, \\textbf{d)} (hoặc A., B., C., D.).
- Trả về JSON duy nhất: { "problemLatex": "...", "plainText": "Văn bản đề bài gốc giữ công thức trong $...$" }.`;

  const userText = options.rawPrompt.trim()
    ? isEn
      ? `Format the following math problem cleanly in KaTeX (put each part a, b, c, d on its own line):\n${options.rawPrompt.trim()}`
      : `Hãy trình bày gọn đẹp đề bài sau bằng KaTeX (xuống dòng rõ từng câu a, b, c, d):\n${options.rawPrompt.trim()}`
    : isEn
      ? 'Transcribe the entire math problem from the image accurately and format it cleanly in KaTeX (put each part a, b, c, d on its own line).'
      : 'Hãy đọc chính xác toàn bộ đề bài trong ảnh và trình bày gọn đẹp bằng KaTeX (xuống dòng rõ từng câu a, b, c, d).';

  const contentText = await callAiJson({
    config: options.config,
    systemPrompt,
    userText,
    imageDataUrl: options.imageDataUrl,
    task: 'ocr',
  });

  const parsed = parseJsonResponse(contentText);
  const rawLatex =
    typeof parsed.problemLatex === 'string' && parsed.problemLatex.trim()
      ? parsed.problemLatex.trim()
      : `\\text{${tr('Đề bài', 'Problem')}}`;

  return {
    problemLatex: enforcePureLatex(ensureCompactMultilineLatex(rawLatex, 52)),
    plainText: typeof parsed.plainText === 'string' ? parsed.plainText.trim() : options.rawPrompt,
  };
}

function parseStepsArray(arr: unknown, prefix: string): LessonStep[] {
  if (!Array.isArray(arr)) return [];
  return arr.map((s, idx) => {
    const item = (s ?? {}) as Record<string, unknown>;
    return {
      id: typeof item.id === 'string' ? item.id : `${prefix}-${idx + 1}`,
      sectionId: typeof item.sectionId === 'string' ? item.sectionId : undefined,
      partLabel: typeof item.partLabel === 'string' ? item.partLabel : undefined,
      title: typeof item.title === 'string' ? item.title : tr(`Ý ${idx + 1}`, `Line ${idx + 1}`),
      latex: typeof item.latex === 'string' ? enforcePureLatex(item.latex) : '',
      narration: typeof item.narration === 'string' ? item.narration : undefined,
      socraticPrompt:
        typeof item.socraticPrompt === 'string' ? item.socraticPrompt : undefined,
      visualCues: Array.isArray(item.visualCues)
        ? (item.visualCues as LessonStep['visualCues'])
        : undefined,
      casioKeys: Array.isArray(item.casioKeys) ? (item.casioKeys as string[]) : undefined,
      casioHint: typeof item.casioHint === 'string' ? item.casioHint : undefined,
    };
  });
}

function parseConstraintSteps(raw: unknown): ConstraintConstructionStep[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((cs, idx) => {
      const obj = (cs ?? {}) as Record<string, unknown>;
      const ops = Array.isArray(obj.ops) ? (obj.ops as GeoConstraintOp[]) : [];
      return {
        id: typeof obj.id === 'string' ? obj.id : `c-${idx + 1}`,
        title: typeof obj.title === 'string' ? obj.title : tr(`Bước dựng ${idx + 1}`, `Construction Step ${idx + 1}`),
        narration: typeof obj.narration === 'string' ? obj.narration : undefined,
        ops,
      };
    })
    .filter((cs) => cs.ops.length > 0);
}

function assembleLessonFromParsed(options: {
  parsed: Record<string, unknown>;
  config: TutorAiConfig;
  rawPrompt: string;
  lockedScope: CurriculumScope | null;
  targetLevel: TutorLevel;
  repairRounds: number;
  figureMode?: TutorFigureMode;
  sourceOverride?: LessonScript['source'];
}): {
  script: LessonScript;
  constraintSteps: ConstraintConstructionStep[];
  solverErrors: string[];
} {
  const {
    parsed,
    config,
    rawPrompt,
    lockedScope,
    targetLevel,
    repairRounds,
    figureMode = 'auto',
    sourceOverride,
  } = options;

  const rawCurr = parsed.curriculum as Partial<CurriculumScope> | undefined;
  const problemPlain =
    typeof parsed.problemPlainText === 'string' && parsed.problemPlainText.trim()
      ? parsed.problemPlainText.trim()
      : rawPrompt;
  const detectedFallback = detectCurriculumScope(problemPlain || String(parsed.problemLatex ?? ''));
  const curriculum: CurriculumScope = lockedScope ?? {
    grade:
      typeof rawCurr?.grade === 'number' && rawCurr.grade >= 6 && rawCurr.grade <= 12
        ? (rawCurr.grade as CurriculumScope['grade'])
        : detectedFallback.grade,
    semester:
      rawCurr?.semester === 1 || rawCurr?.semester === 2 || rawCurr?.semester === 'full'
        ? rawCurr.semester
        : detectedFallback.semester,
    chapter:
      typeof rawCurr?.chapter === 'string' && rawCurr.chapter.trim()
        ? rawCurr.chapter.trim()
        : detectedFallback.chapter,
    autoDetected: true,
  };

  // 1) Solve declarative geometry constraints analytically to 1e-10 precision!
  const constraintSteps =
    figureMode === 'no-figure' ? [] : parseConstraintSteps(parsed.constraintSteps);
  let constructionSteps: ConstructionStep[] = [];
  let flatGeoActions: GeometryBuildAction[] = [];
  let solverErrors: string[] = [];
  let solvedPoints: Map<string, { x: number; y: number }> | undefined;
  let solvedCircles: Array<{
    center: string;
    through: string;
    cx: number;
    cy: number;
    r: number;
    color?: string;
    dashed?: boolean;
  }> | undefined;

  if (constraintSteps.length > 0) {
    const solved = solveGeometricConstraints(constraintSteps, {
      defaultColor: '#f8fafc',
      perturbationSeed: 0,
    });
    constructionSteps = solved.constructionSteps;
    flatGeoActions = [...solved.flatActions];
    solverErrors = [...solved.errors];
    solvedPoints = solved.points;
    solvedCircles = solved.circles;
  } else if (
    figureMode !== 'no-figure' &&
    Array.isArray(parsed.constructionSteps) &&
    parsed.constructionSteps.length > 0
  ) {
    constructionSteps = parsed.constructionSteps.map((cs, idx) => {
      const obj = (cs ?? {}) as Record<string, unknown>;
      return {
        id: typeof obj.id === 'string' ? obj.id : `c-${idx + 1}`,
        title: typeof obj.title === 'string' ? obj.title : tr(`Bước vẽ ${idx + 1}`, `Draw Step ${idx + 1}`),
        narration: typeof obj.narration === 'string' ? obj.narration : undefined,
        actions: Array.isArray(obj.actions) ? (obj.actions as GeometryBuildAction[]) : [],
      };
    });
    flatGeoActions = constructionSteps.flatMap((cs) => cs.actions);
  } else if (figureMode !== 'no-figure' && Array.isArray(parsed.geometryActions)) {
    flatGeoActions = parsed.geometryActions as GeometryBuildAction[];
    constructionSteps = deriveConstructionSteps(flatGeoActions);
  }

  // Merge any specialActions (variation-table, axes-graph, solid-3d)
  if (
    figureMode !== 'no-figure' &&
    Array.isArray(parsed.specialActions) &&
    parsed.specialActions.length > 0
  ) {
    const specials = parsed.specialActions as GeometryBuildAction[];
    flatGeoActions = [...flatGeoActions, ...specials];
    constructionSteps = [...constructionSteps, ...deriveConstructionSteps(specials)];
  }

  const parsedSections: ProofSection[] = Array.isArray(parsed.sections)
    ? parsed.sections
        .map((s, idx) => {
          const obj = (s ?? {}) as Record<string, unknown>;
          return {
            id: typeof obj.id === 'string' ? obj.id : `sec-${idx + 1}`,
            label: typeof obj.label === 'string' ? obj.label : '',
            headerLatex:
              typeof obj.headerLatex === 'string' ? enforcePureLatex(obj.headerLatex) : '',
          };
        })
        .filter((s) => Boolean(s.headerLatex.trim()))
    : [];

  // Parse single-level fast format ("steps") OR legacy 3-level format ("levels")
  const levelsObj = (parsed.levels ?? {}) as Record<string, unknown>;
  const singleSteps = parseStepsArray(parsed.steps, targetLevel[0] ?? 's');
  const weakRaw = parseStepsArray(levelsObj.weak, 'w');
  const standardRaw = parseStepsArray(levelsObj.standard, 's');
  const advancedRaw = parseStepsArray(levelsObj.advanced, 'a');

  const activeSteps =
    singleSteps.length > 0
      ? singleSteps
      : targetLevel === 'weak'
        ? weakRaw.length > 0
          ? weakRaw
          : standardRaw
        : targetLevel === 'advanced'
          ? advancedRaw.length > 0
            ? advancedRaw
            : standardRaw
          : standardRaw.length > 0
            ? standardRaw
            : weakRaw;

  const loadedLevels: Partial<Record<TutorLevel, boolean>> = {
    weak: weakRaw.length > 0 || targetLevel === 'weak',
    standard: standardRaw.length > 0 || targetLevel === 'standard',
    advanced: advancedRaw.length > 0 || targetLevel === 'advanced',
  };

  const rawProbLatex =
    typeof parsed.problemLatex === 'string'
      ? parsed.problemLatex
      : `\\text{${rawPrompt.slice(0, 120)}}`;

  const rawScript: LessonScript = {
    id: `ai-${Date.now()}`,
    rawPrompt: rawPrompt || String(parsed.title ?? tr('Bài toán từ ảnh', 'Problem from image')),
    title: typeof parsed.title === 'string' ? parsed.title : tr('Bài giảng AI Tự động', 'AI Auto Lesson'),
    problemLatex: enforcePureLatex(ensureCompactMultilineLatex(rawProbLatex, 48)),
    problemPlainText: problemPlain || undefined,
    problemNarration:
      typeof parsed.problemNarration === 'string' ? parsed.problemNarration : undefined,
    curriculum,
    source:
      sourceOverride ??
      (config.provider === 'codex-cli'
        ? 'ai-codex'
        : config.provider === 'gemini'
          ? 'ai-gemini'
          : 'ai-openai'),
    geometryActions: flatGeoActions,
    constructionSteps,
    constraintSteps: constraintSteps.length > 0 ? constraintSteps : undefined,
    sections:
      parsedSections.length > 0
        ? { weak: parsedSections, standard: parsedSections, advanced: parsedSections }
        : undefined,
    levels: {
      weak: weakRaw.length > 0 ? weakRaw : activeSteps,
      standard: standardRaw.length > 0 ? standardRaw : activeSteps,
      advanced: advancedRaw.length > 0 ? advancedRaw : activeSteps,
    },
    loadedLevels,
    createdAt: Date.now(),
  };

  const normalized = normalizeLessonScript(rawScript);
  const { sanitizedScript } = verifyLessonMathematics({
    script: normalized,
    // When user explicitly chose "no-figure", skip missing-circle geometry error
    problemText:
      figureMode === 'no-figure'
        ? (problemPlain || rawPrompt || normalized.title).replace(
            /đường tròn|nội tiếp|ngoại tiếp|tiếp tuyến|đường kính|\bcircle\b|\binscribed\b|\bcircumscribed\b|\bcyclic\b|\btangent\b|\bdiameter\b/gi,
            '',
          )
        : problemPlain || rawPrompt || normalized.title,
    constraintSteps: constraintSteps.length > 0 ? constraintSteps : undefined,
    solvedPoints,
    solvedCircles,
    repairRounds,
  });

  sanitizedScript.violations = validateCurriculumCompliance(sanitizedScript, curriculum);
  return { script: sanitizedScript, constraintSteps, solverErrors };
}

export async function generateLessonWithAi(options: {
  config: TutorAiConfig;
  rawPrompt: string;
  imageDataUrl?: string | null;
  lockedScope: CurriculumScope | null;
  targetLevel?: TutorLevel;
  figureMode?: TutorFigureMode;
  onStage?: (label: string) => void;
}): Promise<LessonScript> {
  const { config, rawPrompt, imageDataUrl, lockedScope, onStage } = options;
  const targetLevel: TutorLevel = options.targetLevel ?? 'standard';
  const figureMode: TutorFigureMode = options.figureMode ?? 'auto';

  const locale = getLocale();
  const isEn = locale === 'en';
  const systemPrompt = buildSystemPrompt(lockedScope, targetLevel, figureMode, locale);
  const userText = rawPrompt.trim()
    ? isEn
      ? `Problem:\n${rawPrompt.trim()}`
      : `Đề bài:\n${rawPrompt.trim()}`
    : figureMode === 'no-figure'
      ? tr(
          'Hãy đọc chính xác đề bài toán trong hình ảnh đính kèm và lập lời giải tự luận chuẩn mực 100% chính xác (KHÔNG vẽ hình).',
          'Read the math problem in the attached image accurately and write a 100% accurate exam-grade solution in English (NO figure).',
          locale,
        )
      : tr(
          'Hãy đọc chính xác đề bài toán trong hình ảnh đính kèm, dựng hình bằng các phép dựng giải tích trong "constraintSteps" (chỉ vẽ khi bài cần hình, nhớ vẽ đường tròn nếu đề có đường tròn/nội tiếp), và lập lời giải chuẩn mực 100% chính xác.',
          'Read the math problem in the attached image accurately, construct the figure using exact analytic ops in "constraintSteps" (only when a diagram is needed; always include the circle if the problem mentions a circle/inscribed/cyclic figure), and write a 100% accurate exam-grade solution in English.',
          locale,
        );

  onStage?.(
    tr(
      '1/3 Đang phân tích đề & dựng hình giải tích...',
      '1/3 Analyzing problem & solving analytic geometry...',
      locale,
    ),
  );
  let contentText = await callAiJson({
    config,
    systemPrompt,
    userText,
    imageDataUrl,
    task: 'solve',
  });

  if (!contentText.trim()) {
    throw new Error(
      tr(
        'AI không trả về nội dung bài giảng. Vui lòng thử lại.',
        'AI returned an empty lesson response. Please try again.',
        locale,
      ),
    );
  }

  let parsed = parseJsonResponse(contentText);
  onStage?.(
    tr(
      '2/3 Đang kiểm định 100% Toán & Hình học trên 2 cấu hình tọa độ...',
      '2/3 Verifying 100% math & geometry across 2 coordinate configurations...',
      locale,
    ),
  );
  let assembled = assembleLessonFromParsed({
    parsed,
    config,
    rawPrompt,
    lockedScope,
    targetLevel,
    repairRounds: 0,
    figureMode,
  });

  // Closed-Loop Auto-Repair (max 2 fast targeted rounds when any math/geometry error is detected!)
  const MAX_REPAIR_ROUNDS = 2;
  for (let round = 1; round <= MAX_REPAIR_ROUNDS; round += 1) {
    const report = assembled.script.verification;
    if (report && report.passed && assembled.solverErrors.length === 0) {
      break;
    }

    const feedbackLines: string[] = [];
    if (assembled.solverErrors.length > 0) {
      feedbackLines.push(
        `${tr('Lỗi dựng hình giải tích:', 'Analytic construction errors:', locale)}\n${assembled.solverErrors.map((e, i) => `- (${i + 1}) ${e}`).join('\n')}`,
      );
    }
    if (report && !report.passed) {
      const formatted = formatVerificationFeedbackForAi(report);
      if (formatted) {
        feedbackLines.push(
          `${tr('Lỗi kiểm định Toán & Hình học:', 'Math & geometry verification errors:', locale)}\n${formatted}`,
        );
      }
    }
    if (feedbackLines.length === 0) break;

    onStage?.(
      tr(
        `2/3 Phát hiện sai sót Toán/Hình — đang tự sửa vòng ${round}/${MAX_REPAIR_ROUNDS}...`,
        `2/3 Found math/geometry issue — auto-repairing round ${round}/${MAX_REPAIR_ROUNDS}...`,
        locale,
      ),
    );
    const currentJson = JSON.stringify({
      title: parsed.title,
      problemPlainText: parsed.problemPlainText,
      problemLatex: parsed.problemLatex,
      curriculum: parsed.curriculum,
      constraintSteps: parsed.constraintSteps,
      specialActions: parsed.specialActions,
      sections: parsed.sections,
      steps: parsed.steps,
    });
    const repairUserText = isEn
      ? `Original problem:
${assembled.script.problemPlainText || rawPrompt || assembled.script.title}

THE INDEPENDENT MATH VERIFIER DETECTED THESE ERRORS IN YOUR JSON:
${feedbackLines.join('\n\n')}

Current JSON (fix 100% of the errors above while keeping the exact schema and English output):
${currentJson}

Fix ALL errors completely (add missing circles to constraintSteps; fix any false geometric claim or root) and return the complete corrected JSON.`
      : `Đề bài gốc:
${assembled.script.problemPlainText || rawPrompt || assembled.script.title}

BỘ KIỂM ĐỊNH TOÁN HỌC ĐỘC LẬP ĐÃ PHÁT HIỆN CÁC LỖI SAU TRONG JSON VỪA TẠO:
${feedbackLines.join('\n\n')}

JSON hiện tại (cần sửa dứt điểm 100% các lỗi trên, giữ nguyên cấu trúc):
${currentJson}

Hãy SỬA ĐÚNG TOÀN BỘ các lỗi trên (nếu thiếu đường tròn thì thêm đường tròn vào constraintSteps; nếu mệnh đề hình học/nghiệm sai thì sửa lại phép dựng hoặc lời giải cho đúng 100%) và trả về JSON hoàn chỉnh.`;

    contentText = await callAiJson({
      config,
      systemPrompt,
      userText: repairUserText,
      imageDataUrl: null, // Text already digitized — repair call is much faster without re-uploading image!
      task: 'solve',
    });

    if (!contentText.trim()) break;
    parsed = parseJsonResponse(contentText);
    assembled = assembleLessonFromParsed({
      parsed,
      config,
      rawPrompt,
      lockedScope,
      targetLevel,
      repairRounds: round,
      figureMode,
    });
  }

  onStage?.(
    tr('3/3 Hoàn tất kiểm định bài giảng!', '3/3 Lesson verification complete!', locale),
  );
  return assembled.script;
}

/**
 * Fast on-demand level adaptation (~3-4s): rewrites the already-verified solution
 * into 'weak' or 'advanced' without re-solving the figure or re-uploading the image!
 */
export async function adaptLessonLevelWithAi(options: {
  config: TutorAiConfig;
  script: LessonScript;
  targetLevel: TutorLevel;
}): Promise<LessonStep[]> {
  const { config, script, targetLevel } = options;
  const locale = getLocale();
  const isEn = locale === 'en';
  const baseSteps =
    script.levels.standard.length > 0 ? script.levels.standard : script.levels.weak;
  const sections = script.sections?.standard ?? [];

  const systemPrompt = isEn
    ? `You are a mathematics educator. Adapt the following ALREADY-VERIFIED solution to this level:
${getLevelInstruction(targetLevel, 'en')}
RULES:
- Preserve 100% mathematical accuracy, point labels, conclusions, and existing sectionIds.
- Do NOT add "Step 1/2"; each item is one exam-grade KaTeX line in English.
- Return ONLY JSON: { "steps": [ { "id": "...", "sectionId": "...", "partLabel": "...", "latex": "...", "visualCues": [...] } ] }`
    : `Bạn là giáo viên Toán Việt Nam. Hãy chuyển đổi bài giải ĐÃ KIỂM ĐỊNH ĐÚNG sau sang trình độ:
${getLevelInstruction(targetLevel, 'vi')}
QUY TẮC:
- GIỮ NGUYÊN 100% tính đúng đắn toán học, tên điểm, kết luận và các sectionId hiện có.
- Không thêm "Bước 1/2", mỗi phần tử là 1 dòng KaTeX chuẩn bài thi tự luận.
- Trả về JSON duy nhất: { "steps": [ { "id": "...", "sectionId": "...", "partLabel": "...", "latex": "...", "visualCues": [...] } ] }`;

  const userText = `${tr('Đề bài:', 'Problem:', locale)} ${script.problemPlainText || script.rawPrompt}
${tr('Các phần (sections):', 'Sections:', locale)} ${JSON.stringify(sections)}
${tr('Bài giải gốc đã kiểm định:', 'Original verified solution:', locale)} ${JSON.stringify(
    baseSteps.map((s) => ({
      sectionId: s.sectionId,
      partLabel: s.partLabel,
      latex: s.latex,
      visualCues: s.visualCues,
    })),
  )}`;

  const contentText = await callAiJson({
    config,
    systemPrompt,
    userText,
    task: 'adapt',
  });

  const parsed = parseJsonResponse(contentText);
  const adapted = parseStepsArray(parsed.steps, targetLevel[0] ?? 'l');
  return adapted.length > 0 ? adapted : baseSteps;
}

/**
 * Way 2 (0 VND with Web ChatGPT Plus / Gemini Pro):
 * Builds a single self-contained prompt that the teacher can 1-click Copy & Paste
 * into ChatGPT Plus or Gemini Pro web, then paste the returned JSON back!
 */
export function buildManualCopyPrompt(options: {
  rawPrompt: string;
  lockedScope: CurriculumScope | null;
  targetLevel?: TutorLevel;
  figureMode?: TutorFigureMode;
}): string {
  const locale = getLocale();
  const level = options.targetLevel ?? 'standard';
  const sys = buildSystemPrompt(options.lockedScope, level, options.figureMode ?? 'auto', locale);
  const userPart = options.rawPrompt.trim()
    ? `${tr('ĐỀ BÀI CẦN GIẢI:', 'PROBLEM TO SOLVE:', locale)}\n${options.rawPrompt.trim()}`
    : tr(
        'ĐỀ BÀI CẦN GIẢI: (Tôi sẽ đính kèm ảnh đề bài ngay cùng tin nhắn này — hãy đọc ảnh đề bài, dựng hình bằng constraintSteps và lập lời giải chuẩn 100% chính xác!)',
        'PROBLEM TO SOLVE: (I will attach the problem image with this message — transcribe it, construct the figure using constraintSteps, and write a 100% accurate solution in English!)',
        locale,
      );
  return `${sys}\n\n====================\n${userPart}`;
}

/**
 * Way 2 (0 VND): Imports JSON copied from Web ChatGPT Plus / Gemini Pro,
 * runs the exact 1e-10 Geometric Constraint Solver + 2-Instance Math Verifier,
 * and returns a fully verified LessonScript ready for the board!
 */
export function importManualAiJson(options: {
  rawJsonText: string;
  rawPrompt: string;
  config: TutorAiConfig;
  lockedScope: CurriculumScope | null;
  targetLevel?: TutorLevel;
}): LessonScript {
  const parsed = parseJsonResponse(options.rawJsonText);
  const { script } = assembleLessonFromParsed({
    parsed,
    config: options.config,
    rawPrompt: options.rawPrompt,
    lockedScope: options.lockedScope,
    targetLevel: options.targetLevel ?? 'standard',
    repairRounds: 0,
    sourceOverride: 'manual-json',
  });
  return script;
}
