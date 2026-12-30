import { tr } from '../i18n';
import { extractPlainTextFromLatex, lineToLatex } from './problemFormatter';
import type {
  GeometryBuildAction,
  LessonScript,
  LessonStep,
  ProofSection,
  TutorLevel,
  VisualCue,
} from './types';

// =============================================================================
// Idempotent Exam-Grade Pedagogical Normalizer & Visual-Cue Verifier
// - ZERO "Câu a · Bước 1", "Bước 2", or "Suy ra quan hệ cạnh và góc" on board!
// - Emits clean ProofSection headers ONCE per part ("a) ...", "b) ...")
// - Splits bundled proofs at balanced top-level rows (preserves \begin{cases}!)
// - Prevents false equal-segment ticks on ratios like "EF = 1/2 AB"!
// =============================================================================

const PALETTE = ['#38bdf8', '#facc15', '#34d399', '#f59e0b', '#f472b6', '#a78bfa'];

function stripOuterAligned(tex: string): string {
  const m = tex.trim().match(/^\\begin\{aligned\}([\s\S]*)\\end\{aligned\}$/);
  return (m ? m[1]! : tex).trim();
}

/**
 * Splits a LaTeX block ONLY at top-level `\\` (never inside `\begin{cases}`,
 * `\begin{matrix}`, or `{...}` groups!).
 */
export function splitTopLevelLatexRows(tex: string): string[] {
  const inner = stripOuterAligned(tex);
  if (!inner) return [];

  const rows: string[] = [];
  let cur = '';
  let braceDepth = 0;
  let envDepth = 0;

  for (let i = 0; i < inner.length; i += 1) {
    // Track nested environments (cases, matrix, pmatrix, bmatrix, array)
    if (inner.startsWith('\\begin{', i)) {
      const endBrace = inner.indexOf('}', i + 7);
      if (endBrace > 0) {
        const envName = inner.slice(i + 7, endBrace).trim();
        if (envName !== 'aligned') envDepth += 1;
        cur += inner.slice(i, endBrace + 1);
        i = endBrace;
        continue;
      }
    }
    if (inner.startsWith('\\end{', i)) {
      const endBrace = inner.indexOf('}', i + 5);
      if (endBrace > 0) {
        const envName = inner.slice(i + 5, endBrace).trim();
        if (envName !== 'aligned') envDepth = Math.max(0, envDepth - 1);
        cur += inner.slice(i, endBrace + 1);
        i = endBrace;
        continue;
      }
    }

    const ch = inner[i]!;
    if (ch === '\\' && inner[i + 1] === '\\' && braceDepth === 0 && envDepth === 0) {
      const trimmed = cur.trim().replace(/^&+\s*/, '').trim();
      if (trimmed) rows.push(trimmed);
      cur = '';
      i += 1; // skip second backslash
      continue;
    }

    if (ch === '{') braceDepth += 1;
    else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
    cur += ch;
  }

  const last = cur.trim().replace(/^&+\s*/, '').trim();
  if (last) rows.push(last);
  return rows;
}

/**
 * Ensures EVERY top-level line starts with `&` for razor-sharp KaTeX left alignment.
 */
export function normalizeLeftAlignedLines(tex: string): { lines: string[]; body: string } {
  const rows = splitTopLevelLatexRows(tex);
  if (rows.length === 0) {
    return { lines: ['&\\text{...}'], body: '&\\text{...}' };
  }
  const lines = rows.map((r) => `&${r}`);
  return { lines, body: lines.join(' \\\\ ') };
}

/**
 * Strips any accidental robotic prefixes ("Câu a · Bước 1:", "Bước 2:", etc.)
 * from inside a mathematical reasoning line so it reads like a clean exam paper.
 */
function stripRoboticPrefix(row: string): string {
  return row
    .replace(
      /^\\textbf\{[^}]*(?:Bước\s*\d+|Step\s*\d+|(?:Câu|Part)\s*[a-d]\s*·\s*(?:Bước|Step))[^}]*\}\s*(?:\\\\)?\s*/i,
      '',
    )
    .replace(/^\\text\{\s*(?:(?:Bước|Step)\s*\d+[:.]?\s*)\}/i, '')
    .trim();
}

/**
 * Deterministically infers synchronized geometric VisualCues for ONE atomic line,
 * strictly avoiding false positives (e.g., `EF = \frac{1}{2} AB` is NOT `EF = AB`!).
 */
export function inferVisualCuesForStep(
  text: string,
  knownPoints: ReadonlySet<string>,
  seedIndex = 0,
): VisualCue[] {
  if (knownPoints.size === 0) return [];
  const cues: VisualCue[] = [];
  const hasPt = (p: string) => knownPoints.has(p);

  const plain = text
    .replace(/\\text(?:bf)?\{([^}]*)\}/g, ' $1 ')
    .replace(/\\parallel|\|\|/g, ' // ')
    .replace(/\\perp/g, ' ⊥ ')
    .replace(/\\widehat\{([A-Z]{2,3})\}/g, ' ∠$1 ')
    .replace(/\\hat\{([A-Z])\}/g, ' ∠$1 ')
    .replace(/\\triangle\s*([A-Z]{3})/g, ' Δ$1 ')
    // Mark scaled/fractional ratios explicitly so `EF = \frac{1}{2} AB` never matches `EF = AB`!
    .replace(/\\frac\{[^}]+\}\{[^}]+\}/g, ' __RATIO__ ')
    .replace(/\b\d+\s*\/\s*\d+\b/g, ' __RATIO__ ')
    .replace(/\b\d+\s*(?:\\cdot|\*|·)?\s*(?=[A-Z]{2}\b)/g, ' __RATIO__ ');

  // 1) Parallel lines: EF // AB, EM // FB
  const parallelPairs: Array<[string, string]> = [];
  const parRx = /\b([A-Z])([A-Z])\s*\/\/\s*([A-Z])([A-Z])\b/g;
  let m: RegExpExecArray | null;
  while ((m = parRx.exec(plain)) !== null) {
    if (hasPt(m[1]!) && hasPt(m[2]!) && hasPt(m[3]!) && hasPt(m[4]!)) {
      parallelPairs.push([m[1]!, m[2]!], [m[3]!, m[4]!]);
    }
  }
  if (parallelPairs.length > 0) {
    cues.push({
      kind: 'pulse-parallel',
      lines: parallelPairs.slice(0, 4),
      color: '#34d399',
    });
  }

  // 2) True equal segments ONLY (no __RATIO__ multiplier!): AB = AC, EF = MB, MB = MC
  const equalPairs: Array<[string, string]> = [];
  const eqRx = /(?<!__RATIO__\s*)\b([A-Z])([A-Z])\s*=\s*([A-Z])([A-Z])\b/g;
  while ((m = eqRx.exec(plain)) !== null) {
    if (
      m[1] !== m[2] &&
      m[3] !== m[4] &&
      hasPt(m[1]!) &&
      hasPt(m[2]!) &&
      hasPt(m[3]!) &&
      hasPt(m[4]!)
    ) {
      equalPairs.push([m[1]!, m[2]!], [m[3]!, m[4]!]);
    }
  }
  if (equalPairs.length > 0) {
    cues.push({
      kind: 'mark-equal-segments',
      pairs: equalPairs.slice(0, 4),
      tickCount: ((seedIndex % 2) + 1) as 1 | 2,
      color: '#facc15',
    });
  }

  // 3) Right angles / Equal angles
  const rightAngles: Array<[string, string, string]> = [];
  const normalAngles: Array<[string, string, string]> = [];
  const isRightCtx = /90\s*\^?\\?circ|90°|vuông|⊥/i.test(plain);
  const ang3Rx = /∠\s*([A-Z])([A-Z])([A-Z])\b/g;
  while ((m = ang3Rx.exec(plain)) !== null) {
    if (hasPt(m[1]!) && hasPt(m[2]!) && hasPt(m[3]!)) {
      if (isRightCtx) rightAngles.push([m[1]!, m[2]!, m[3]!]);
      else normalAngles.push([m[1]!, m[2]!, m[3]!]);
    }
  }
  if (rightAngles.length > 0) {
    cues.push({
      kind: 'flash-angle',
      angles: rightAngles.slice(0, 2),
      isRightAngle: true,
      color: '#ef4444',
      label: '90°',
    });
  } else if (normalAngles.length > 0) {
    cues.push({
      kind: 'flash-angle',
      angles: normalAngles.slice(0, 2),
      isRightAngle: false,
      color: '#f59e0b',
    });
  }

  // 4) Triangles or Quadrilaterals mentioned explicitly in this line
  const polyMatches: string[] = [];
  const triRx = /Δ\s*([A-Z]{3})\b/g;
  while ((m = triRx.exec(plain)) !== null) {
    const letters = m[1]!.split('');
    if (letters.every(hasPt) && !polyMatches.includes(m[1]!)) {
      polyMatches.push(m[1]!);
    }
  }
  const quadRx =
    /(?:tứ\s*giác|hình\s*bình\s*hành|hình\s*chữ\s*nhật|hình\s*thoi|hình\s*vuông|hình\s*thang(?:\s*cân)?|quadrilateral|parallelogram|rectangle|rhombus|square|trapezoid)\s+([A-Z]{4})\b/gi;
  while ((m = quadRx.exec(plain)) !== null) {
    const letters = m[1]!.split('');
    if (letters.every(hasPt) && !polyMatches.includes(m[1]!)) {
      polyMatches.push(m[1]!);
    }
  }
  polyMatches.slice(0, 2).forEach((poly, idx) => {
    cues.push({
      kind: 'highlight-polygon',
      pointLabels: poly.split(''),
      color: PALETTE[(seedIndex + idx) % PALETTE.length]!,
      label: poly.length === 3 ? `Δ${poly}` : poly,
    });
  });

  // 5) Fallback: highlight explicit segment mentioned (e.g. "trung điểm của AC")
  if (cues.length === 0) {
    const segRx = /\b([A-Z])([A-Z])\b/g;
    while ((m = segRx.exec(plain)) !== null) {
      if (m[1] !== m[2] && hasPt(m[1]!) && hasPt(m[2]!)) {
        cues.push({
          kind: 'reveal-aux-line',
          fromLabel: m[1]!,
          toLabel: m[2]!,
          color: '#38bdf8',
        });
        break;
      }
    }
  }

  return cues;
}

function normalizePartKey(partLabel?: string): { key: string; label: string } {
  if (!partLabel || !partLabel.trim()) {
    return { key: 'main', label: '' };
  }
  const s = partLabel.trim();
  const m = s.match(/(?:câu|ý|phần|part)?\s*([a-dA-D])\b/i);
  if (m) {
    const letter = m[1]!.toLowerCase();
    return { key: `sec-${letter}`, label: `${letter})` };
  }
  return { key: `sec-${s.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, label: s };
}

function extractProblemSubHeaders(plainProblem: string): Map<string, string> {
  const map = new Map<string, string>();
  const lines = plainProblem
    .replace(/\r\n/g, '\n')
    .replace(/([^\n])\s+([a-d]\)\s+)/g, '$1\n$2')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    const m = line.match(/^([a-d])\)\s*(.+)$/i);
    if (m) {
      const letter = m[1]!.toLowerCase();
      const body = m[2]!.trim().replace(/[.:\s]+$/, '');
      const compactBody = body.length > 68 ? `${body.slice(0, 65)}...` : body;
      map.set(`sec-${letter}`, `\\textbf{${letter})}\\; ${lineToLatex(compactBody)}\\textbf{:}`);
    }
  }
  return map;
}

/**
 * Sanitizes existing VisualCues on a line so every point reference exists in the figure
 * and removes false equal-segment ticks when the line actually states a ratio like EF = 1/2 AB.
 */
function sanitizeCuesForLine(
  cues: VisualCue[] | undefined,
  lineLatex: string,
  knownPoints: ReadonlySet<string>,
): VisualCue[] {
  if (!cues || cues.length === 0 || knownPoints.size === 0) return [];
  const hasRatioOnly =
    /\\frac\{[^}]+\}\{[^}]+\}|\b1\/2\b/.test(lineLatex) &&
    !/\b([A-Z]{2})\s*=\s*([A-Z]{2})\b/.test(
      lineLatex.replace(/\\frac\{[^}]+\}\{[^}]+\}/g, '__R__'),
    );

  const valid: VisualCue[] = [];
  for (const c of cues) {
    if (c.kind === 'mark-equal-segments') {
      if (hasRatioOnly) continue;
      const pairs = (c.pairs ?? []).filter(
        ([a, b]) => knownPoints.has(a.trim()) && knownPoints.has(b.trim()),
      );
      if (pairs.length > 0) valid.push({ ...c, pairs });
    } else if (c.kind === 'pulse-parallel') {
      const rawLines = (c as { lines?: Array<[string, string]>; pairs?: Array<[string, string]> }).lines ??
        (c as { pairs?: Array<[string, string]> }).pairs ?? [];
      const lines = rawLines.filter(
        ([a, b]) => knownPoints.has(a.trim()) && knownPoints.has(b.trim()),
      );
      if (lines.length > 0) valid.push({ kind: 'pulse-parallel', lines, color: c.color });
    } else if (c.kind === 'highlight-polygon') {
      const pts = (c.pointLabels ?? []).filter((p) => knownPoints.has(p.trim()));
      if (pts.length >= 3) valid.push({ ...c, pointLabels: pts });
    } else if (c.kind === 'flash-angle') {
      const angles = (c.angles ?? []).filter(
        ([a, v, b]) =>
          knownPoints.has(a.trim()) &&
          knownPoints.has(v.trim()) &&
          knownPoints.has(b.trim()),
      );
      if (angles.length > 0) valid.push({ ...c, angles });
    } else if (c.kind === 'highlight-circle') {
      if (knownPoints.has(c.centerLabel.trim()) && knownPoints.has(c.throughLabel.trim())) {
        valid.push(c);
      }
    } else if (c.kind === 'reveal-aux-line') {
      if (knownPoints.has(c.fromLabel.trim()) && knownPoints.has(c.toLabel.trim())) {
        valid.push(c);
      }
    }
  }
  return valid;
}

/**
 * Legacy helper kept for compatibility — normalizes one level's steps into atomic
 * exam-grade lines + clean ProofSection headers!
 */
export function normalizeProofLevel(
  steps: LessonStep[],
  existingSections: ProofSection[] | undefined,
  knownPoints: ReadonlySet<string>,
  problemPlainText: string,
): { sections: ProofSection[]; steps: LessonStep[] } {
  const sectionMap = new Map<string, ProofSection>();
  for (const sec of existingSections ?? []) {
    if (sec?.id && sec.headerLatex?.trim()) {
      sectionMap.set(sec.id, { ...sec });
    }
  }
  const problemSubHeaders = extractProblemSubHeaders(problemPlainText);
  const outSteps: LessonStep[] = [];
  const sectionOrder: string[] = [];

  const ensureSection = (step: LessonStep): string => {
    if (step.sectionId && sectionMap.has(step.sectionId)) {
      if (!sectionOrder.includes(step.sectionId)) sectionOrder.push(step.sectionId);
      return step.sectionId;
    }
    const norm = normalizePartKey(step.partLabel);
    if (!sectionMap.has(norm.key)) {
      const solWord = tr('Lời giải', 'Solution');
      const derivedHeader =
        problemSubHeaders.get(norm.key) ??
        (norm.label
          ? `\\textbf{${norm.label} ${solWord}:}`
          : `\\textbf{${solWord}:}`);
      sectionMap.set(norm.key, {
        id: norm.key,
        label: norm.label || solWord,
        headerLatex: derivedHeader,
      });
    }
    if (!sectionOrder.includes(norm.key)) sectionOrder.push(norm.key);
    return norm.key;
  };

  steps.forEach((step) => {
    const secId = ensureSection(step);
    const rawRows = splitTopLevelLatexRows(step.latex)
      .map(stripRoboticPrefix)
      .filter(Boolean);

    if (rawRows.length === 0) return;

    // 1 top-level row per atomic step -> pure exam-grade chalkboard line!
    rawRows.forEach((row, rIdx) => {
      const sanitizedProvided =
        rIdx === 0 ? sanitizeCuesForLine(step.visualCues, row, knownPoints) : [];
      const inferred = inferVisualCuesForStep(row, knownPoints, outSteps.length);
      const cues = sanitizedProvided.length > 0 ? sanitizedProvided : inferred;

      outSteps.push({
        id: rawRows.length === 1 ? step.id : `${step.id}-r${rIdx + 1}`,
        sectionId: secId,
        partLabel: sectionMap.get(secId)?.label,
        title: step.title,
        latex: row,
        narration: rawRows.length === 1 ? step.narration : undefined,
        socraticPrompt: rIdx === 0 ? step.socraticPrompt : undefined,
        casioKeys: rIdx === rawRows.length - 1 ? step.casioKeys : undefined,
        casioHint: rIdx === rawRows.length - 1 ? step.casioHint : undefined,
        visualCues: cues.length > 0 ? cues : undefined,
      });
    });
  });

  const sections = sectionOrder
    .map((id) => sectionMap.get(id))
    .filter((s): s is ProofSection => Boolean(s));

  return { sections, steps: outSteps };
}

export function decomposeAndEnrichSteps(
  steps: LessonStep[],
  knownPoints: ReadonlySet<string>,
): LessonStep[] {
  return normalizeProofLevel(steps, undefined, knownPoints, '').steps;
}

/**
 * Single idempotent normalization boundary called for AI output, cache reads,
 * built-in offline demos, and inline step edits!
 */
export function normalizeLessonScript(script: LessonScript): LessonScript {
  const knownPoints = new Set<string>(
    script.geometryActions
      .filter((a): a is Extract<GeometryBuildAction, { kind: 'point' }> => a.kind === 'point')
      .map((p) => p.label.trim()),
  );

  const plainText =
    script.problemPlainText?.trim() ||
    script.rawPrompt?.trim() ||
    extractPlainTextFromLatex(script.problemLatex);

  const levelsOut = {} as Record<TutorLevel, LessonStep[]>;
  const sectionsOut = {} as Record<TutorLevel, ProofSection[]>;

  for (const lv of ['weak', 'standard', 'advanced'] as const) {
    const res = normalizeProofLevel(
      script.levels[lv] ?? [],
      script.sections?.[lv],
      knownPoints,
      plainText,
    );
    levelsOut[lv] = res.steps;
    sectionsOut[lv] = res.sections;
  }

  return {
    ...script,
    problemPlainText: plainText,
    sections: sectionsOut,
    levels: levelsOut,
  };
}
