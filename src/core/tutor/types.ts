import type { GeometryObjectItem, Solid3DPresetKind } from '../types';

// =============================================================================
// Gauss Board — Automated AI & Hybrid Lesson Tutor Types (v2 Pro)
// =============================================================================

export type TutorLevel = 'weak' | 'standard' | 'advanced';
export type TutorFigureMode = 'auto' | 'with-figure' | 'no-figure';
export type TextPresentationStyle = 'latex' | 'handwriting';
export type CurriculumGrade = 6 | 7 | 8 | 9 | 10 | 11 | 12;
export type CurriculumSemester = 1 | 2 | 'full';
export type LessonSourceKind =
  | 'offline-symbolic'
  | 'local-cache'
  | 'ai-gemini'
  | 'ai-openai'
  | 'ai-codex'
  | 'manual-json';

export interface CurriculumScope {
  grade: CurriculumGrade;
  semester: CurriculumSemester;
  chapter: string;
  /** Optional specific KNTT 2026 chapter ID */
  chapterId?: string;
  /** Optional specific KNTT 2026 lesson ID (strictly forbids lessons after this!) */
  lessonId?: string;
  /** Display title of the locked KNTT 2026 lesson */
  lessonTitle?: string;
  autoDetected: boolean;
}

/** 60fps Synchronized Geometric Visual Proof Effects */
export type VisualCue =
  | {
      kind: 'highlight-polygon';
      pointLabels: string[];
      color: string;
      label?: string;
    }
  | {
      kind: 'mark-equal-segments';
      pairs: Array<[string, string]>;
      tickCount: 1 | 2 | 3;
      color: string;
    }
  | {
      kind: 'flash-angle';
      angles: Array<[string, string, string]>;
      color: string;
      isRightAngle?: boolean;
      label?: string;
    }
  | {
      kind: 'pulse-parallel';
      lines: Array<[string, string]>;
      color: string;
    }
  | {
      kind: 'highlight-circle';
      centerLabel: string;
      throughLabel: string;
      color: string;
    }
  | {
      kind: 'reveal-aux-line';
      fromLabel: string;
      toLabel: string;
      color: string;
      dashed?: boolean;
    };

/** Declarative geometric constraint operations solved analytically to 1e-10 precision (NO LLM pixel guessing!) */
export type GeoConstraintOp =
  | {
      kind: 'triangle-acute';
      a: string;
      b: string;
      c: string;
      circumcircleCenter?: string;
      incircleCenter?: string;
      color?: string;
    }
  | {
      kind: 'triangle-right';
      a: string;
      b: string;
      c: string;
      rightAt: string;
      circumcircleCenter?: string;
      incircleCenter?: string;
      color?: string;
    }
  | {
      kind: 'triangle-isosceles';
      a: string;
      b: string;
      c: string;
      apex: string;
      circumcircleCenter?: string;
      incircleCenter?: string;
      color?: string;
    }
  | {
      kind: 'triangle-equilateral';
      a: string;
      b: string;
      c: string;
      circumcircleCenter?: string;
      incircleCenter?: string;
      color?: string;
    }
  | {
      kind: 'circle-base';
      center: string;
      radius?: number;
      throughLabel?: string;
      color?: string;
      dashed?: boolean;
    }
  | {
      kind: 'diameter';
      center: string;
      a: string;
      b: string;
      angleDeg?: number;
      drawCircle?: boolean;
      color?: string;
    }
  | {
      kind: 'point-on-circle';
      label: string;
      center: string;
      angleDeg: number;
      color?: string;
    }
  | {
      kind: 'cyclic-quad';
      center: string;
      vertices: [string, string, string, string];
      anglesDeg?: [number, number, number, number];
      drawCircle?: boolean;
      color?: string;
    }
  | {
      kind: 'quad';
      shape:
        | 'parallelogram'
        | 'rectangle'
        | 'square'
        | 'rhombus'
        | 'trapezoid'
        | 'trapezoid-right'
        | 'trapezoid-isosceles';
      vertices: [string, string, string, string];
      color?: string;
    }
  | { kind: 'midpoint'; label: string; a: string; b: string; color?: string }
  | { kind: 'ratio-point'; label: string; a: string; b: string; t: number; color?: string }
  | {
      kind: 'altitude-foot';
      label: string;
      from: string;
      lineA: string;
      lineB: string;
      drawSegment?: boolean;
      dashed?: boolean;
      color?: string;
    }
  | { kind: 'reflect-point'; label: string; point: string; center: string; color?: string }
  | {
      kind: 'reflect-line';
      label: string;
      point: string;
      lineA: string;
      lineB: string;
      color?: string;
    }
  | {
      kind: 'parallel-point';
      label: string;
      through: string;
      dirA: string;
      dirB: string;
      scale?: number;
      color?: string;
    }
  | {
      kind: 'perpendicular-point';
      label: string;
      through: string;
      baseA: string;
      baseB: string;
      scale?: number;
      color?: string;
    }
  | {
      kind: 'angle-bisector-foot';
      label: string;
      vertex: string;
      rayA: string;
      rayB: string;
      oppA: string;
      oppB: string;
      drawSegment?: boolean;
      color?: string;
    }
  | {
      kind: 'intersect-lines';
      label: string;
      a1: string;
      a2: string;
      b1: string;
      b2: string;
      color?: string;
    }
  | {
      kind: 'intersect-line-circle';
      label: string;
      lineA: string;
      lineB: string;
      center: string;
      exclude?: string;
      pick?: 'first' | 'second' | 'far' | 'near';
      color?: string;
    }
  | {
      kind: 'intersect-circles';
      label: string;
      c1: string;
      c2: string;
      exclude?: string;
      pick?: 'upper' | 'lower';
      color?: string;
    }
  | {
      kind: 'tangent-points';
      label1: string;
      label2?: string;
      from: string;
      center: string;
      drawSegments?: boolean;
      color?: string;
    }
  | {
      kind: 'circumcircle';
      center: string;
      vertices: [string, string, string];
      drawCircle?: boolean;
      color?: string;
      dashed?: boolean;
    }
  | {
      kind: 'incircle';
      center: string;
      vertices: [string, string, string];
      drawCircle?: boolean;
      color?: string;
      dashed?: boolean;
    }
  | { kind: 'orthocenter'; label: string; vertices: [string, string, string]; color?: string }
  | { kind: 'centroid'; label: string; vertices: [string, string, string]; color?: string }
  | { kind: 'segment'; a: string; b: string; color?: string; dashed?: boolean }
  | { kind: 'line'; a: string; b: string; color?: string; dashed?: boolean }
  | { kind: 'circle'; center: string; through: string; color?: string; dashed?: boolean }
  | { kind: 'point-free'; label: string; x: number; y: number; color?: string };

export interface ConstraintConstructionStep {
  id: string;
  title: string;
  narration?: string;
  ops: GeoConstraintOp[];
}

export interface VerificationIssue {
  severity: 'error' | 'warning';
  category:
    | 'geometry-missing'
    | 'geometry-false'
    | 'algebra-false'
    | 'visual-cue-false'
    | 'syntax';
  stepIndex?: number;
  stepId?: string;
  claim: string;
  measured?: string;
  message: string;
}

export interface VerificationReport {
  passed: boolean;
  totalChecks: number;
  passedChecks: number;
  repairRounds: number;
  issues: VerificationIssue[];
  summary: string;
}

/** Declarative construction actions compiled into real interactive board objects */
export type GeometryBuildAction =
  | { kind: 'point'; label: string; x: number; y: number; color?: string }
  | { kind: 'segment'; a: string; b: string; color?: string; dashed?: boolean }
  | { kind: 'line'; a: string; b: string; color?: string; dashed?: boolean }
  | { kind: 'circle'; center: string; through: string; color?: string; dashed?: boolean }
  | { kind: 'variation-table'; expr: string; x?: number; y?: number; width?: number; height?: number }
  | { kind: 'axes-graph'; expr: string; color?: string; originX?: number; originY?: number }
  | {
      kind: 'solid-3d';
      preset: Solid3DPresetKind;
      cx?: number;
      cy?: number;
      scale?: number;
      showAltitude?: boolean;
      showOxyz?: boolean;
      vertexLabels?: Record<string, string>;
    };

/** One interactive step of drawing the figure (click-by-click or Auto-draw!) */
export interface ConstructionStep {
  id: string;
  title: string;
  /** Natural spoken Vietnamese narration for VieNeu TTS while drawing this step */
  narration?: string;
  actions: GeometryBuildAction[];
}

/** Clean exam-style part heading emitted once per sub-question on the board */
export interface ProofSection {
  id: string;
  /** Short label, e.g. "a)", "b)", "c)" */
  label: string;
  /** Complete KaTeX heading, e.g. "\\textbf{a) Chứng minh tứ giác } EFBM \\textbf{ là hình bình hành:}" */
  headerLatex: string;
}

export interface LessonStep {
  id: string;
  /** Section ID linking this atomic inference to its ProofSection */
  sectionId?: string;
  /** Optional part group label, e.g., "a)", "b)" */
  partLabel?: string;
  /** Teacher-only short metadata (NOT printed as "Bước 1" on the chalkboard!) */
  title: string;
  /** Pure exam-grade KaTeX math & Vietnamese line for this single inference */
  latex: string;
  /** Natural spoken Vietnamese narration for VieNeu TTS (Hải Đăng) */
  narration?: string;
  /** Teacher-only Socratic guiding question (never shown on Student TV/Video) */
  socraticPrompt?: string;
  /** Optional Casio GAUSS fx-580VN X keystroke sequence to run live */
  casioKeys?: string[];
  casioHint?: string;
  /** Synchronized 60fps visual effects rendered on the board & Student TV */
  visualCues?: VisualCue[];
}

export interface CurriculumViolation {
  /** 0-based index of the offending step */
  stepIndex: number;
  /** Offending concept / term */
  term: string;
  /** Why it is out of scope */
  reason: string;
}

export interface LessonScript {
  id: string;
  rawPrompt: string;
  title: string;
  /** Clean formatted KaTeX problem statement (multi-line, compact corner layout) */
  problemLatex: string;
  /** Clean plain text source of the problem (used for live width-reflow when dragging side handles) */
  problemPlainText?: string;
  /** Spoken Vietnamese narration for reading the problem statement */
  problemNarration?: string;
  curriculum: CurriculumScope;
  source: LessonSourceKind;
  /** Flat legacy/complete geometry build actions (fallback if constructionSteps omitted) */
  geometryActions: GeometryBuildAction[];
  /** Ordered step-by-step figure construction stages for interactive presentation */
  constructionSteps?: ConstructionStep[];
  /** Declarative geometric constraint steps (used for deterministic solving & 2-instance verification) */
  constraintSteps?: ConstraintConstructionStep[];
  /** Clean exam-grade part headers per level (emitted ONCE per section on board) */
  sections?: Record<TutorLevel, ProofSection[]>;
  levels: Record<TutorLevel, LessonStep[]>;
  /** Tracks which difficulty levels have already been generated (others load on-demand in 3-4s) */
  loadedLevels?: Partial<Record<TutorLevel, boolean>>;
  /** Automated Neuro-Symbolic math & geometry verification report */
  verification?: VerificationReport;
  /** Any curriculum guardrail violations detected (empty = 100% compliant) */
  violations?: CurriculumViolation[];
  createdAt: number;
}

export interface TutorAiConfig {
  provider: 'gemini' | 'openai' | 'codex-cli';
  apiKey: string;
  model: string;
  /** Optional custom OpenAI-compatible base URL (e.g. DeepSeek, OpenRouter) */
  baseUrl?: string;
  /** 'fast' = fast thinking; 'deep' = flagship deep reasoning */
  reasoningMode?: 'fast' | 'deep';
}

/** Geometry objects currently being drawn-in progressively (not yet committed to the board) */
export interface PendingGeoDraw {
  token: string;
  items: GeometryObjectItem[];
  durationMs: number;
  /** Local performance.now() when the draw-in began (re-based on the Student TV) */
  startedAt: number;
}

/** Synced 60fps visual state broadcast from Teacher -> Student TV & Pro Video Recorder */
export interface TutorVisualSyncState {
  active: boolean;
  cues: VisualCue[];
  /** Map of LaTeX node ID -> animation start timestamp (performance.now()) for L->R pen sweep */
  revealStarts: Record<string, number>;
  /** Monotonic token per node so replaying an already-visible line restarts on Student TV */
  revealTokens?: Record<string, number>;
  /** Duration in ms of left-to-right writing animation per step */
  revealDurationMs: number;
  /** Progressive figure construction in flight (points/segments/circles drawn one by one) */
  pendingGeo?: PendingGeoDraw | null;
  textStyle: TextPresentationStyle;
}

export const EMPTY_TUTOR_VISUAL_STATE: TutorVisualSyncState = {
  active: false,
  cues: [],
  revealStarts: {},
  revealDurationMs: 1800,
  pendingGeo: null,
  textStyle: 'latex',
};
