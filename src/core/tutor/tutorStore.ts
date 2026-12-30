import { getLocale, tr } from '../i18n';
import { boardStore } from '../store';
import { boardRecorder } from '../recorderService';
import { calculatorStore } from '../casio/calculatorStore';
import {
  ensureLatexNodeReady,
  getLatexBounds,
  getLatexInkMetrics,
} from '../latexEngine';
import { isDarkBackground, type GeometryObjectItem, type LatexItem } from '../types';
import {
  KNTT_CATALOG,
  detectCurriculumScope,
  findLessonById,
  validateCurriculumCompliance,
} from './curriculumVN';
import {
  buildBuiltinDemoLesson,
  trySolveOfflineSymbolic,
  type BuiltinDemoId,
} from './symbolicTutor';
import {
  getCachedLesson,
  hashProblemKey,
  loadTutorAiConfig,
  saveCachedLesson,
  saveTutorAiConfig,
} from './lessonCache';
import {
  adaptLessonLevelWithAi,
  buildManualCopyPrompt,
  generateLessonWithAi,
  importManualAiJson,
  rewriteProblemWithAi,
} from './aiTutorClient';
import { extractCircleBounds } from './geoConstraintSolver';
import { verifyLessonMathematics } from './mathVerifier';
import { compileConstructionActions, deriveConstructionSteps } from './sceneBuilder';
import {
  enforcePureLatex,
  formatProblemForBoxWidth,
  formatProblemToCompactLatex,
  latexBlockToInlineSource,
} from './problemFormatter';
import { normalizeLessonScript } from './stepDecomposer';
import { latexToEnglishSpeech } from './mathSpeechEN';
import { latexToVietnameseSpeech } from './mathSpeechVN';
import { narrationService } from './narrationService';

function latexToSpeech(raw: string): string {
  return getLocale() === 'en' ? latexToEnglishSpeech(raw) : latexToVietnameseSpeech(raw);
}
import {
  EMPTY_TUTOR_VISUAL_STATE,
  type ConstructionStep,
  type CurriculumGrade,
  type CurriculumScope,
  type CurriculumSemester,
  type LessonScript,
  type LessonStep,
  type ProofSection,
  type TextPresentationStyle,
  type TutorAiConfig,
  type TutorFigureMode,
  type TutorLevel,
  type TutorVisualSyncState,
} from './types';

// =============================================================================
// Authoritative Lesson Tutor Store v3 (Teacher & Student TV synced at 60fps!)
// 1) Pure measured zero-overlap layout solver (Problem / Figure / Solution)
// 2) Live width-reflow problem box preserved across stepping & Undo/Redo
// 3) Constant-linear-speed pixel-exact pen sweep (0 px air-writing on short lines)
// 4) Strict exam-grade chalkboard output (1 clean section header, NO "Bước 1/2")
// 5) 1 click -> 1 exact line + replayable visual cues + VieNeu "Hải Đăng" voice
// =============================================================================

const PROBLEM_X = 60;
const PROBLEM_Y = 112;
const PROBLEM_DEFAULT_WIDTH = 640;
const PROBLEM_FONT = 24;
const SECTION_HEADER_FONT = 24;
const STEP_FONT = 23;
const FIGURE_CLEARANCE_Y = 44;
const COLUMN_GAP_X = 56;
/** Calm, natural chalkboard teacher writing speed (logical ink px / second at 1x) */
const BASE_INK_PX_PER_SEC = 135;

export type TutorPickMode = 'none' | 'figure' | 'solution';

interface RectBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface TutorStoreSnapshot {
  script: LessonScript | null;
  level: TutorLevel;
  figureMode: TutorFigureMode;
  textStyle: TextPresentationStyle;
  /** Number of solution lines currently revealed */
  revealedCount: number;
  /** Exact IDs of currently revealed atomic lines */
  revealedIds: string[];
  /** Exact IDs of currently revealed section headers ("a) ...", "b) ...") */
  revealedSectionIds: string[];
  /** Currently highlighted / actively-writing atomic line ID */
  activeStepId: string | null;
  /** Currently highlighted / actively-writing section header ID */
  activeSectionId: string | null;
  /** Number of figure-construction steps currently drawn */
  constructionRevealed: number;
  problemShown: boolean;
  pickMode: TutorPickMode;
  figureAnchor: { x: number; y: number } | null;
  solutionAnchor: { x: number; y: number } | null;
  followFigure: boolean;
  lockedGrade: CurriculumGrade | null;
  lockedSemester: CurriculumSemester;
  lockedChapterId: string | null;
  lockedLessonId: string | null;
  busy: boolean;
  error: string | null;
  notice: string | null;
  aiConfig: TutorAiConfig;
  visualState: TutorVisualSyncState;
  casioRunning: boolean;
  autoRunning: boolean;
  autoPaused: boolean;
  autoRecording: boolean;
  autoLabel: string;
  speed: number;
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => window.setTimeout(resolve, ms));

function shiftGeoItem(item: GeometryObjectItem, dx: number, dy: number): GeometryObjectItem {
  if (Math.abs(dx) < 0.1 && Math.abs(dy) < 0.1) return item;
  switch (item.kind) {
    case 'point-free':
      return { ...item, x: item.x + dx, y: item.y + dy };
    case 'variation-table':
      return { ...item, x: item.x + dx, y: item.y + dy };
    case 'axes-graph':
      return { ...item, originX: item.originX + dx, originY: item.originY + dy };
    case 'solid-3d':
      return {
        ...item,
        data: { ...item.data, cx: item.data.cx + dx, cy: item.data.cy + dy },
      };
    default:
      return item;
  }
}

/**
 * Computes exact painted bounds of the entire canonical figure BEFORE drawing,
 * including vertex label padding (especially top label for vertex A!).
 */
function computeCanonicalFigureBounds(script: LessonScript): RectBounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const expand = (x0: number, y0: number, x1: number, y1: number) => {
    if (x0 < minX) minX = x0;
    if (y0 < minY) minY = y0;
    if (x1 > maxX) maxX = x1;
    if (y1 > maxY) maxY = y1;
  };

  for (const act of script.geometryActions) {
    if (act.kind === 'point') {
      // Include generous label extent (vertex labels like A sit ~26px above the dot)
      expand(act.x - 28, act.y - 34, act.x + 34, act.y + 24);
    } else if (act.kind === 'variation-table') {
      const x = act.x ?? 56;
      const y = act.y ?? 255;
      expand(x, y, x + (act.width ?? 760), y + (act.height ?? 260));
    } else if (act.kind === 'axes-graph') {
      const ox = act.originX ?? 440;
      const oy = act.originY ?? 760;
      expand(ox - 270, oy - 220, ox + 270, oy + 220);
    } else if (act.kind === 'solid-3d') {
      const cx = act.cx ?? 440;
      const cy = act.cy ?? 640;
      const r = (act.scale ?? 160) * 1.35;
      expand(cx - r, cy - r, cx + r, cy + r);
    }
  }

  // Always include circle radii so inscribed/circumscribed circles NEVER overlap the problem box!
  const circleBounds = extractCircleBounds(script.geometryActions);
  if (circleBounds) {
    expand(
      circleBounds.minX - 16,
      circleBounds.minY - 16,
      circleBounds.maxX + 16,
      circleBounds.maxY + 16,
    );
  }

  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

class LessonTutorStore {
  private snap: TutorStoreSnapshot = {
    script: null,
    level: 'standard',
    figureMode: 'auto',
    textStyle: 'latex',
    revealedCount: 0,
    revealedIds: [],
    revealedSectionIds: [],
    activeStepId: null,
    activeSectionId: null,
    constructionRevealed: 0,
    problemShown: false,
    pickMode: 'none',
    figureAnchor: null,
    solutionAnchor: null,
    followFigure: true,
    lockedGrade: null,
    lockedSemester: 'full',
    lockedChapterId: null,
    lockedLessonId: null,
    busy: false,
    error: null,
    notice: null,
    aiConfig: loadTutorAiConfig(),
    visualState: { ...EMPTY_TUTOR_VISUAL_STATE },
    casioRunning: false,
    autoRunning: false,
    autoPaused: false,
    autoRecording: false,
    autoLabel: '',
    speed: 1,
  };

  private listeners = new Set<() => void>();
  private casioTimers: number[] = [];

  // Figure construction & canonical offset bookkeeping
  private labelMap = new Map<string, string>();
  private constructionGeoIds: string[][] = [];
  private constructionLabels: string[][] = [];
  private canonicalFigBounds: RectBounds | null = null;
  private figureTotalOffset: { x: number; y: number } = { x: 0, y: 0 };
  private figureFollowOffsetY = 0;
  private geoToken = 0;
  private lessonSerial = 0;
  private revealSeq = 0;

  // Ordered reveal history for Back/Prev button (either 'sec:<id>' or 'step:<id>')
  private revealHistory: string[] = [];

  // Auto-run control
  private autoToken = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('gauss:problem-box-changed', () => {
        if (this.snap.script) {
          this.syncStepNodesToBoard(null);
        }
      });
      // Hydrate portable encrypted AI config (travels with GaussBoard-Portable.exe!)
      void this.hydratePortableConfig();
    }
  }

  private async hydratePortableConfig(): Promise<void> {
    try {
      const loader = window.gaussBoard?.loadPortableSettings;
      if (!loader) return;
      const res = await loader();
      const saved = res?.settings?.aiConfig;
      if (saved) {
        const merged: TutorAiConfig = {
          ...this.snap.aiConfig,
          ...saved,
        };
        saveTutorAiConfig(merged);
        this.update({ aiConfig: merged });
      }
    } catch {
      // ignore portable hydration errors
    }
  }

  public subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  public getSnapshot = (): TutorStoreSnapshot => this.snap;

  public getVisualState = (): TutorVisualSyncState => this.snap.visualState;

  private update(patch: Partial<TutorStoreSnapshot>): void {
    this.snap = { ...this.snap, ...patch };
    for (const fn of this.listeners) fn();
  }

  private broadcastVisualState(next: TutorVisualSyncState): void {
    this.update({ visualState: next });
    if (typeof window !== 'undefined' && window.gaussBoard?.getRole?.() === 'teacher') {
      window.gaussBoard.sendSync({ type: 'SYNC_TUTOR_VISUAL', state: next });
    }
  }

  private patchVisual(patch: Partial<TutorVisualSyncState>): void {
    this.broadcastVisualState({
      ...this.snap.visualState,
      active: true,
      textStyle: this.snap.textStyle,
      ...patch,
    });
  }

  /** Student TV window calls this when receiving SYNC_TUTOR_VISUAL via IPC */
  public applyRemoteVisualState = (state: TutorVisualSyncState): void => {
    const now = performance.now();
    const prev = this.snap.visualState;
    const nextStarts: Record<string, number> = {};
    const prevTokens = prev.revealTokens ?? {};
    const nextTokens = state.revealTokens ?? {};
    for (const key of Object.keys(state.revealStarts)) {
      const tokenChanged =
        nextTokens[key] !== undefined && nextTokens[key] !== prevTokens[key];
      nextStarts[key] = !tokenChanged && prev.revealStarts[key] !== undefined
        ? prev.revealStarts[key]!
        : now;
    }
    let pendingGeo = state.pendingGeo ?? null;
    if (pendingGeo) {
      const sameToken = prev.pendingGeo?.token === pendingGeo.token;
      pendingGeo = {
        ...pendingGeo,
        startedAt: sameToken ? prev.pendingGeo!.startedAt : now,
      };
    }
    this.update({
      visualState: {
        ...state,
        revealStarts: nextStarts,
        revealTokens: { ...nextTokens },
        pendingGeo,
      },
    });
  };

  public getActiveSteps(): LessonStep[] {
    if (!this.snap.script) return [];
    return this.snap.script.levels[this.snap.level] ?? [];
  }

  public getActiveSections(): ProofSection[] {
    if (!this.snap.script) return [];
    return this.snap.script.sections?.[this.snap.level] ?? [];
  }

  public getConstructionSteps(): ConstructionStep[] {
    const script = this.snap.script;
    if (!script) return [];
    if (script.constructionSteps && script.constructionSteps.length > 0) {
      return script.constructionSteps;
    }
    return deriveConstructionSteps(script.geometryActions);
  }

  public setAiConfig = (patch: Partial<TutorAiConfig>): void => {
    const next: TutorAiConfig = { ...this.snap.aiConfig, ...patch };
    saveTutorAiConfig(next);
    this.update({ aiConfig: next });
    if (typeof window !== 'undefined' && window.gaussBoard?.savePortableSettings) {
      void window.gaussBoard.savePortableSettings({ aiConfig: next });
    }
  };

  public setFigureMode = (figureMode: TutorFigureMode): void => {
    if (this.snap.figureMode === figureMode) return;
    this.update({ figureMode });
  };

  public setSpeed = (speed: number): void => {
    this.update({ speed: Math.max(0.5, Math.min(2, speed)) });
  };

  // ---------------------------------------------------------------------------
  // Custom Board Anchors (Figure & Solution) + Sticky Figure Follow
  // ---------------------------------------------------------------------------

  public setPickMode = (mode: TutorPickMode): void => {
    this.update({
      pickMode: this.snap.pickMode === mode ? 'none' : mode,
      notice:
        mode === 'figure'
          ? tr(
              'Hãy chấm 1 điểm trên bảng để đặt vị trí vẽ hình.',
              'Click a point on the board to place the figure.',
            )
          : mode === 'solution'
            ? tr(
                'Hãy chấm 1 điểm trên bảng để đặt vị trí bắt đầu lời giải.',
                'Click a point on the board to set where the solution starts.',
              )
            : null,
    });
  };

  public setFollowFigure = (enabled: boolean): void => {
    this.update({ followFigure: enabled });
    if (!enabled && Math.abs(this.figureFollowOffsetY) > 0.5) {
      this.figureFollowOffsetY = 0;
    }
    if (this.snap.script) {
      this.syncStepNodesToBoard(null);
    }
  };

  public applyPickedPoint = (x: number, y: number): boolean => {
    const mode = this.snap.pickMode;
    if (mode === 'none') return false;
    const rx = Math.round(x);
    const ry = Math.round(y);
    if (mode === 'figure') {
      this.update({
        pickMode: 'none',
        figureAnchor: { x: rx, y: ry },
        notice: tr(
          `Đã đặt vị trí vẽ hình tại (${rx}, ${ry}).`,
          `Placed figure anchor at (${rx}, ${ry}).`,
        ),
      });
      if (this.snap.script) this.syncStepNodesToBoard(null);
      return true;
    }
    if (mode === 'solution') {
      this.update({
        pickMode: 'none',
        solutionAnchor: { x: rx, y: ry },
        notice: tr(
          `Đã đặt vị trí bắt đầu lời giải tại (${rx}, ${ry}).`,
          `Placed solution anchor at (${rx}, ${ry}).`,
        ),
      });
      if (this.snap.script) this.syncStepNodesToBoard(null);
      return true;
    }
    return false;
  };

  public resetAnchors = (): void => {
    this.figureFollowOffsetY = 0;
    this.update({
      pickMode: 'none',
      figureAnchor: null,
      solutionAnchor: null,
      notice: tr(
        'Đã đưa vị trí Hình & Lời giải về bố cục chống đè tự động.',
        'Reset Figure & Solution anchors to automatic non-overlapping layout.',
      ),
    });
    if (this.snap.script) {
      this.syncStepNodesToBoard(null);
    }
  };

  private applyTargetFigureOffset(targetX: number, targetY: number): void {
    const dx = targetX - this.figureTotalOffset.x;
    const dy = targetY - this.figureTotalOffset.y;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    this.figureTotalOffset = { x: targetX, y: targetY };
    const ids = new Set(this.constructionGeoIds.flat());
    if (ids.size === 0) return;
    for (const id of ids) {
      boardStore.updateGeometryObject(id, (item) => shiftGeoItem(item, dx, dy));
    }
  }

  // ---------------------------------------------------------------------------
  // KNTT 2026 curriculum lock: Grade -> Chapter -> Lesson
  // ---------------------------------------------------------------------------

  private buildLockedScope(): CurriculumScope | null {
    const { lockedGrade, lockedSemester, lockedChapterId, lockedLessonId } = this.snap;
    if (lockedGrade === null) return null;
    const lessonFound = findLessonById(lockedLessonId ?? undefined);
    const chapter =
      (lockedChapterId ? KNTT_CATALOG.find((c) => c.id === lockedChapterId) : null) ??
      lessonFound?.chapter ??
      null;
    return {
      grade: lockedGrade,
      semester: lessonFound
        ? lessonFound.lesson.semester
        : chapter
          ? chapter.semester
          : lockedSemester,
      chapter: chapter?.title ?? '',
      chapterId: chapter?.id,
      lessonId: lessonFound?.lesson.id,
      lessonTitle: lessonFound?.lesson.title,
      autoDetected: false,
    };
  }

  private reauditScript(): void {
    const script = this.snap.script;
    const scope = this.buildLockedScope();
    if (!script || !scope) return;
    const nextScope: CurriculumScope = {
      ...scope,
      chapter: scope.chapter || script.curriculum.chapter,
    };
    this.update({
      script: {
        ...script,
        curriculum: nextScope,
        violations: validateCurriculumCompliance(script, nextScope),
      },
    });
  }

  public setCurriculumLock = (
    grade: CurriculumGrade | null,
    semester: CurriculumSemester = this.snap.lockedSemester,
  ): void => {
    this.update({
      lockedGrade: grade,
      lockedSemester: semester,
      lockedChapterId: null,
      lockedLessonId: null,
    });
    this.reauditScript();
  };

  public setCurriculumChapter = (chapterId: string | null): void => {
    this.update({ lockedChapterId: chapterId, lockedLessonId: null });
    this.reauditScript();
  };

  public setCurriculumLesson = (lessonId: string | null): void => {
    this.update({ lockedLessonId: lessonId });
    this.reauditScript();
  };

  public setTextStyle = (style: TextPresentationStyle): void => {
    if (this.snap.textStyle === style) return;
    this.update({ textStyle: style });
    if (this.snap.script) {
      this.syncStepNodesToBoard(null);
    }
  };

  public setLevel = (level: TutorLevel): void => {
    if (this.snap.level === level) return;
    const script = this.snap.script;
    const steps = script?.levels[level] ?? [];
    const nextCount = Math.min(this.snap.revealedCount, steps.length);
    const nextIds = steps.slice(0, nextCount).map((s) => s.id);
    const nextSecIds = Array.from(
      new Set(
        steps
          .slice(0, nextCount)
          .map((s) => s.sectionId)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    this.revealHistory = [...nextIds.map((id) => `step:${id}`)];
    this.update({
      level,
      revealedCount: nextIds.length,
      revealedIds: nextIds,
      revealedSectionIds: nextSecIds,
      activeStepId: nextIds[nextIds.length - 1] ?? null,
      activeSectionId: null,
    });
    if (script) {
      this.syncStepNodesToBoard(null);
      // On-demand fast level adaptation (~3-4s) when switching to an unloaded AI level!
      if (
        script.loadedLevels &&
        script.loadedLevels[level] === false &&
        (script.source === 'ai-gemini' ||
          script.source === 'ai-openai' ||
          script.source === 'ai-codex') &&
        (this.snap.aiConfig.provider === 'codex-cli' || this.snap.aiConfig.apiKey.trim())
      ) {
        void this.adaptLevelOnDemand(script, level);
      }
    }
  };

  private async adaptLevelOnDemand(script: LessonScript, level: TutorLevel): Promise<void> {
    const lvLabel =
      level === 'weak'
        ? tr('HS Yếu', 'Foundation')
        : level === 'advanced'
          ? tr('HS Giỏi', 'Advanced')
          : tr('Trung bình', 'Standard');
    this.update({
      busy: true,
      notice: tr(
        `Đang chuyển đổi nhanh sang trình độ ${lvLabel} (~3 giây)...`,
        `Adapting solution to ${lvLabel} level (~3s)...`,
      ),
    });
    try {
      const adaptedSteps = await adaptLessonLevelWithAi({
        config: this.snap.aiConfig,
        script,
        targetLevel: level,
      });
      if (this.snap.script?.id !== script.id) return;
      const updatedRaw: LessonScript = {
        ...this.snap.script,
        levels: { ...this.snap.script.levels, [level]: adaptedSteps },
        loadedLevels: { ...(this.snap.script.loadedLevels ?? {}), [level]: true },
      };
      const normalized = normalizeLessonScript(updatedRaw);
      const { sanitizedScript } = verifyLessonMathematics({
        script: normalized,
        problemText: normalized.problemPlainText || normalized.rawPrompt,
        constraintSteps: normalized.constraintSteps,
        repairRounds: normalized.verification?.repairRounds ?? 0,
      });
      sanitizedScript.violations = validateCurriculumCompliance(
        sanitizedScript,
        sanitizedScript.curriculum,
      );
      this.update({
        script: sanitizedScript,
        busy: false,
        notice: tr(
          'Đã chuyển đổi trình độ & kiểm định lại toán học thành công.',
          'Level adapted & mathematics re-verified successfully.',
        ),
      });
      this.syncStepNodesToBoard(null);
    } catch (err) {
      this.update({
        busy: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  public updateStepLatex = (stepId: string, newLatex: string): void => {
    const script = this.snap.script;
    if (!script) return;
    const level = this.snap.level;
    const steps = [...(script.levels[level] ?? [])];
    const idx = steps.findIndex((s) => s.id === stepId);
    if (idx < 0) return;
    steps[idx] = { ...steps[idx]!, latex: newLatex };
    const nextScript = normalizeLessonScript({
      ...script,
      levels: { ...script.levels, [level]: steps },
    });
    nextScript.violations = validateCurriculumCompliance(nextScript, nextScript.curriculum);
    this.update({ script: nextScript });
    this.syncStepNodesToBoard(null);
  };

  /** Way 2: Build 1-click Copy Prompt for Web ChatGPT Plus / Gemini Pro (0 VND) */
  public getManualCopyPrompt = (rawPrompt: string): string => {
    return buildManualCopyPrompt({
      rawPrompt,
      lockedScope: this.buildLockedScope(),
      targetLevel: this.snap.level,
      figureMode: this.snap.figureMode,
    });
  };

  /** Way 2: Import JSON pasted from Web ChatGPT Plus / Gemini Pro + 100% Math Verification */
  public importManualJson = (
    rawJsonText: string,
    rawPrompt = '',
    clearBoardFirst = true,
  ): boolean => {
    if (!rawJsonText.trim()) {
      this.update({
        error: tr(
          'Vui lòng dán khối JSON từ ChatGPT Plus / Gemini Pro trước.',
          'Please paste the JSON block from ChatGPT Plus / Gemini Pro first.',
        ),
      });
      return false;
    }
    try {
      const script = importManualAiJson({
        rawJsonText,
        rawPrompt,
        config: this.snap.aiConfig,
        lockedScope: this.buildLockedScope(),
        targetLevel: this.snap.level,
      });
      this.activateLesson(script, clearBoardFirst);
      const v = script.verification;
      const errCount = v ? v.issues.filter((i) => i.severity === 'error').length : 0;
      const msg = v
        ? v.passed
          ? tr(
              `✅ Đã nạp bài từ Web AI & kiểm định Toán 100% (${v.passedChecks}/${v.totalChecks} đạt)!`,
              `✅ Imported from Web AI & 100% math verified (${v.passedChecks}/${v.totalChecks} passed)!`,
            )
          : tr(
              `⚠️ Đã nạp bài nhưng bộ kiểm định phát hiện ${errCount} lỗi Toán/Hình (xem chi tiết).`,
              `⚠️ Imported lesson, but verifier detected ${errCount} math/geometry issue(s) (see details).`,
            )
        : tr('Đã nạp bài từ JSON thành công.', 'Lesson imported from JSON successfully.');
      this.update({ error: null, notice: msg });
      return true;
    } catch (err) {
      this.update({
        error: `${tr('JSON không hợp lệ:', 'Invalid JSON:')} ${err instanceof Error ? err.message : String(err)}`,
      });
      return false;
    }
  };

  /** Load an instant 0-VND interactive showcase lesson (preserves existing page by creating a new page if board has content) */
  public loadDemo = (
    demoId: BuiltinDemoId,
    options?: { replaceCurrentPage?: boolean },
  ): void => {
    const script = buildBuiltinDemoLesson(demoId);
    this.activateLesson(script, true, Boolean(options?.replaceCurrentPage));
  };

  // ---------------------------------------------------------------------------
  // "Viết lại đề" — only beautify the problem into a resizable top-left text box
  // ---------------------------------------------------------------------------

  public rewriteProblem = async (options: {
    rawPrompt: string;
    imageDataUrl?: string | null;
    removeImageId?: string | null;
  }): Promise<{ ok: boolean; plainText?: string }> => {
    const raw = options.rawPrompt.trim();
    const image = options.imageDataUrl ?? null;
    if (!raw && !image) {
      this.update({
        error: tr(
          'Vui lòng nhập đề bài hoặc dán ảnh đề trước khi viết lại.',
          'Please enter a problem or paste a problem image first.',
        ),
      });
      return { ok: false };
    }
    this.update({ busy: true, error: null, notice: null });
    try {
      let problemLatex: string;
      let plainSource: string;
      let how: string;
      if (image) {
        const res = await rewriteProblemWithAi({
          config: this.snap.aiConfig,
          rawPrompt: raw,
          imageDataUrl: image,
        });
        // Preserve 100% of AI's pure LaTeX (\sqrt, \frac, ...) as inline `$...$` reflow source!
        const pureAiLatex = enforcePureLatex(res.problemLatex);
        const inlineSource = latexBlockToInlineSource(pureAiLatex) || res.plainText || raw;
        plainSource = inlineSource;
        problemLatex = enforcePureLatex(
          formatProblemForBoxWidth(
            inlineSource,
            PROBLEM_DEFAULT_WIDTH,
            PROBLEM_FONT,
            this.snap.textStyle,
          ),
        );
        how = tr(
          'Đã đọc ảnh bằng AI và viết lại đề 100% thuần LaTeX lên góc bảng (đã điền sẵn vào ô đề để bấm Soạn bài giảng ngay).',
          'Transcribed image with AI and formatted 100% pure LaTeX onto the board (ready to click Generate Lesson).',
        );
      } else {
        problemLatex = enforcePureLatex(
          formatProblemForBoxWidth(raw, PROBLEM_DEFAULT_WIDTH, PROBLEM_FONT, this.snap.textStyle),
        );
        plainSource = latexBlockToInlineSource(problemLatex) || raw;
        how = tr(
          'Đã viết lại đề 100% thuần LaTeX lên góc bảng (0 đồng, kéo cạnh Trái/Phải vẫn giữ nguyên căn thức & phân thức).',
          'Formatted problem in 100% pure LaTeX onto the board offline (drag left/right edges to reflow).',
        );
      }

      if (this.snap.script) this.clearLesson();
      const page = boardStore.getPage();
      const dark = isDarkBackground(page.background);
      const prevProbOnly = page.latexNodes.find((n) => n.tutorTag === 'problem-only');
      const node: LatexItem = {
        id: `tutor-prob-only-${Date.now()}`,
        tex: problemLatex,
        x: prevProbOnly?.x ?? PROBLEM_X,
        y: prevProbOnly?.y ?? PROBLEM_Y,
        fontSize: prevProbOnly?.fontSize ?? PROBLEM_FONT,
        color: prevProbOnly?.color ?? (dark ? '#f8fafc' : '#0f172a'),
        bgMode: 'none',
        renderStyle: this.snap.textStyle,
        tutorTag: 'problem-only',
        rawSourceText: plainSource,
        boxWidth: prevProbOnly?.boxWidth ?? PROBLEM_DEFAULT_WIDTH,
      };
      const keep = page.latexNodes.filter((n) => n.tutorTag !== 'problem-only');
      boardStore.setLatexNodes([...keep, node]);
      if (options.removeImageId) boardStore.removeImage(options.removeImageId);

      await ensureLatexNodeReady(node);
      const writeMs = this.computeNodeWriteMs(node);
      const tok = ++this.revealSeq;
      this.patchVisual({
        cues: [],
        revealStarts: { [node.id]: performance.now() },
        revealTokens: { [node.id]: tok },
        revealDurationMs: writeMs,
        pendingGeo: null,
      });
      this.update({ busy: false, notice: how });
      return { ok: true, plainText: plainSource };
    } catch (err) {
      this.update({ busy: false, error: err instanceof Error ? err.message : String(err) });
      return { ok: false };
    }
  };

  /**
   * 3-Layer Hybrid Generation:
   * Layer 2 (Local Cache, 0đ) -> Layer 1 (Offline Symbolic CAS, 0đ) -> Layer 3 (Gemini/OpenAI API)
   */
  public generateLesson = async (options: {
    rawPrompt: string;
    imageDataUrl?: string | null;
    removeOriginalImage?: boolean;
    forceAi?: boolean;
  }): Promise<boolean> => {
    const rawPrompt = options.rawPrompt.trim();
    const imageDataUrl = options.imageDataUrl ?? null;
    if (!rawPrompt && !imageDataUrl) {
      this.update({
        error: tr(
          'Vui lòng nhập đề bài hoặc dán ảnh đề lên bảng trước.',
          'Please enter a math problem or paste an image onto the board first.',
        ),
      });
      return false;
    }

    const locale = getLocale();
    const lockedScope = this.buildLockedScope();
    const effectiveScope = lockedScope ?? detectCurriculumScope(rawPrompt);
    const cacheKey = hashProblemKey(
      `${rawPrompt}|fig:${this.snap.figureMode}`,
      effectiveScope,
      imageDataUrl ?? '',
      locale,
    );

    this.update({ busy: true, error: null, notice: null });

    try {
      if (!options.forceAi) {
        const cached = getCachedLesson(cacheKey, locale);
        if (cached) {
          this.activateLesson(cached, Boolean(options.removeOriginalImage));
          this.update({
            busy: false,
            notice: tr(
              'Đã tải tức thì từ bộ nhớ đệm trên máy (0 lượt gọi AI API).',
              'Loaded instantly from local cache (0 AI API calls).',
            ),
          });
          return true;
        }
      }

      if (!options.forceAi && !imageDataUrl) {
        const offlineScript = trySolveOfflineSymbolic(rawPrompt, lockedScope);
        if (offlineScript) {
          saveCachedLesson(cacheKey, offlineScript, locale);
          this.activateLesson(offlineScript, false);
          this.update({
            busy: false,
            notice: tr(
              'Đã giải 100% nội bộ trên máy (0 đồng, 0 lượt gọi AI API)!',
              'Solved 100% locally offline (0 API calls)!',
            ),
          });
          return true;
        }
      }

      const aiScript = await generateLessonWithAi({
        config: this.snap.aiConfig,
        rawPrompt,
        imageDataUrl,
        lockedScope,
        targetLevel: this.snap.level,
        figureMode: this.snap.figureMode,
        onStage: (label) => this.update({ notice: label }),
      });
      saveCachedLesson(cacheKey, aiScript, locale);
      this.activateLesson(aiScript, Boolean(options.removeOriginalImage));
      const v = aiScript.verification;
      const errCount = v ? v.issues.filter((i) => i.severity === 'error').length : 0;
      const verifyMsg = v
        ? v.passed
          ? tr(
              `✅ Đã kiểm định Toán & Hình học (${v.passedChecks}/${v.totalChecks} kiểm tra đạt${v.repairRounds > 0 ? `, tự sửa ${v.repairRounds} vòng` : ''}).`,
              `✅ Math & geometry verified (${v.passedChecks}/${v.totalChecks} checks passed${v.repairRounds > 0 ? `, auto-repaired ${v.repairRounds} round(s)` : ''}).`,
            )
          : tr(
              `⚠️ Còn ${errCount} mục cần thầy kiểm tra lại (xem chi tiết trong khung Trợ giảng).`,
              `⚠️ ${errCount} item(s) need teacher review (see details in AI Tutor dock).`,
            )
        : tr(
            'Đã dựng hình giải tích & sinh bài giảng chuẩn đi thi (đã lưu cache trên máy).',
            'Analytic figure & exam-grade lesson generated (cached locally).',
          );
      this.update({
        busy: false,
        notice: verifyMsg,
      });
      return true;
    } catch (err) {
      this.update({
        busy: false,
        error: err instanceof Error ? err.message : String(err),
      });
      return false;
    }
  };

  // ---------------------------------------------------------------------------
  // Lesson activation / reset
  // ---------------------------------------------------------------------------

  private removeTutorGeometry(): void {
    this.geoToken += 1;
    const ids = this.constructionGeoIds.flat();
    if (ids.length > 0) boardStore.removeGeometryObjects(ids);
    this.constructionGeoIds = [];
    this.constructionLabels = [];
    this.labelMap = new Map<string, string>();
    this.figureTotalOffset = { x: 0, y: 0 };
    this.figureFollowOffsetY = 0;
  }

  private removeTutorLatex(): void {
    const page = boardStore.getPage();
    const remaining = page.latexNodes.filter((n) => !n.tutorTag);
    if (remaining.length !== page.latexNodes.length) {
      boardStore.setLatexNodes(remaining);
    }
  }

  private hasExistingUserContent(): boolean {
    const page = boardStore.getPage();
    if (page.strokes.length > 0 || page.images.length > 0) return true;
    const tutorGeoIds = new Set(this.constructionGeoIds.flat());
    if (page.geometryObjects.some((g) => !tutorGeoIds.has(g.id))) return true;
    if (page.latexNodes.some((n) => !n.tutorTag)) return true;
    return false;
  }

  private activateLesson(
    rawScript: LessonScript,
    clearBoardFirst: boolean,
    replaceCurrentPage = false,
  ): void {
    this.stopAuto();
    this.stopCasioMacro();
    this.lessonSerial += 1;
    this.revealHistory = [];

    // Idempotent exam-grade normalization (cleans cached, offline & AI scripts identically!)
    const script = normalizeLessonScript(rawScript);

    let createdNewPageNotice: string | null = null;

    // Safe-by-default data preservation: if current page has user content and caller
    // asked for a clean board, create a new blank page instead of wiping existing work!
    if (clearBoardFirst && !replaceCurrentPage && this.hasExistingUserContent()) {
      boardStore.addPage();
      this.constructionGeoIds = [];
      this.constructionLabels = [];
      this.labelMap = new Map<string, string>();
      this.figureTotalOffset = { x: 0, y: 0 };
      this.figureFollowOffsetY = 0;
      this.geoToken += 1;
      createdNewPageNotice = tr(
        'Đã tự động tạo trang mới cho bài Trợ giảng AI để bảo toàn nội dung trang trước (bấm Trang trước hoặc Ctrl+Z để quay lại).',
        'Created a new page for the AI Tutor lesson to preserve your existing board content (use Previous Page or Ctrl+Z to return).',
      );
    } else if (clearBoardFirst) {
      boardStore.clearPage();
      this.constructionGeoIds = [];
      this.constructionLabels = [];
      this.labelMap = new Map<string, string>();
      this.figureTotalOffset = { x: 0, y: 0 };
      this.figureFollowOffsetY = 0;
      this.geoToken += 1;
    } else {
      this.removeTutorGeometry();
      this.removeTutorLatex();
    }

    // Adopt any existing rewritten problem box ("Viết lại đề") so teacher doesn't lose its layout/color or re-animate it!
    const existingRewrittenProb = !clearBoardFirst
      ? boardStore.getPage().latexNodes.find((n) => n.tutorTag === 'problem-only') ?? null
      : null;

    if (existingRewrittenProb) {
      const adopted: LatexItem = {
        ...existingRewrittenProb,
        id: `tutor-prob-${script.id}`,
        tutorTag: 'problem',
      };
      boardStore.setLatexNodes([...boardStore.getPage().latexNodes, adopted]);
    }

    this.canonicalFigBounds = computeCanonicalFigureBounds(script);

    const vp = boardStore.getViewport();
    if (Math.abs(vp.panY) > 2) {
      boardStore.setViewport({ ...vp, panY: 0 });
    }

    this.update({
      script,
      revealedCount: 0,
      revealedIds: [],
      revealedSectionIds: [],
      activeStepId: null,
      activeSectionId: null,
      constructionRevealed: 0,
      problemShown: true,
      pickMode: 'none',
      error: null,
      ...(createdNewPageNotice ? { notice: createdNewPageNotice } : {}),
    });
    // If problem was already rewritten on board, keep it in place cleanly without redundant re-animation!
    this.syncStepNodesToBoard(existingRewrittenProb ? null : { kind: 'problem' });
  }

  public clearLesson = (): void => {
    this.stopAuto();
    this.stopCasioMacro();
    this.removeTutorGeometry();
    this.removeTutorLatex();
    this.canonicalFigBounds = null;
    this.revealHistory = [];
    this.update({
      script: null,
      revealedCount: 0,
      revealedIds: [],
      revealedSectionIds: [],
      activeStepId: null,
      activeSectionId: null,
      constructionRevealed: 0,
      problemShown: false,
      error: null,
      notice: null,
    });
    this.broadcastVisualState({ ...EMPTY_TUTOR_VISUAL_STATE });
  };

  private resetPresentation(): void {
    this.removeTutorGeometry();
    this.removeTutorLatex();
    this.revealHistory = [];
    this.update({
      revealedCount: 0,
      revealedIds: [],
      revealedSectionIds: [],
      activeStepId: null,
      activeSectionId: null,
      constructionRevealed: 0,
      problemShown: false,
    });
    this.broadcastVisualState({
      ...EMPTY_TUTOR_VISUAL_STATE,
      active: true,
      textStyle: this.snap.textStyle,
    });
  }

  // ---------------------------------------------------------------------------
  // Pixel-Exact Constant-Speed Writing Duration + Measured Zero-Overlap Layout
  // ---------------------------------------------------------------------------

  private computeNodeWriteMs(node: LatexItem, overrideMs?: number): number {
    if (overrideMs && overrideMs > 0) return Math.round(overrideMs);
    const metrics = getLatexInkMetrics(node);
    if (metrics.totalInkWidth > 0) {
      const ms = (metrics.totalInkWidth / (BASE_INK_PX_PER_SEC * this.snap.speed)) * 1000;
      return Math.max(1200, Math.min(13000, Math.round(ms)));
    }
    return Math.round(2400 / this.snap.speed);
  }

  /**
   * Pure measured layout solver:
   * - Preserves teacher's resized/moved Problem box (boxWidth, x, y, fontSize)
   * - Guarantees unpinned Figure top ALWAYS starts >= problemBottom + 44px
   * - Computes conflict-free Solution column (or stacks cleanly below when widened past x=864)
   * - Emits 1 static exam section header per part + pure atomic step lines (0 "Bước 1/2"!)
   */
  private syncStepNodesToBoard(
    reveal:
      | { kind: 'problem' | 'section' | 'step'; sectionId?: string; stepId?: string; durationMs?: number }
      | null,
  ): LatexItem | null {
    const script = this.snap.script;
    if (!script) return null;
    const page = boardStore.getPage();
    const dark = isDarkBackground(page.background);
    const allSteps = this.getActiveSteps();
    const sections = this.getActiveSections();
    const revealedStepSet = new Set(this.snap.revealedIds);
    const revealedSecSet = new Set(this.snap.revealedSectionIds);

    const problemId = `tutor-prob-${script.id}`;
    const existingProb = page.latexNodes.find((n) => n.id === problemId);
    const existingById = new Map(page.latexNodes.map((n) => [n.id, n]));
    const baseNodes = page.latexNodes.filter((n) => !n.tutorTag);
    const nodes: LatexItem[] = [];
    let targetAnimatedNode: LatexItem | null = null;

    // 1) Problem Node (default crisp WHITE on dark board; ALWAYS preserve teacher's custom color/width/position!)
    let problemBounds: RectBounds = {
      minX: PROBLEM_X,
      minY: PROBLEM_Y,
      maxX: PROBLEM_X + PROBLEM_DEFAULT_WIDTH,
      maxY: PROBLEM_Y + 90,
    };

    if (this.snap.problemShown) {
      const rawSource =
        existingProb?.rawSourceText ??
        script.problemPlainText ??
        script.rawPrompt;
      const boxW = existingProb?.boxWidth ?? PROBLEM_DEFAULT_WIDTH;
      const probFont = existingProb?.fontSize ?? PROBLEM_FONT;
      const probTex =
        existingProb && existingProb.renderStyle === this.snap.textStyle
          ? existingProb.tex
          : rawSource
            ? formatProblemForBoxWidth(rawSource, boxW, probFont, this.snap.textStyle)
            : formatProblemToCompactLatex(script.rawPrompt, 46);

      const problemNode: LatexItem = {
        id: problemId,
        tex: probTex,
        x: existingProb?.x ?? PROBLEM_X,
        y: existingProb?.y ?? PROBLEM_Y,
        fontSize: probFont,
        color: existingProb?.color ?? (dark ? '#f8fafc' : '#0f172a'),
        bgMode: 'none',
        renderStyle: this.snap.textStyle,
        tutorTag: 'problem',
        rawSourceText: rawSource,
        boxWidth: boxW,
      };
      nodes.push(problemNode);
      const b = getLatexBounds(problemNode);
      problemBounds = {
        minX: b.x,
        minY: b.y,
        maxX: b.x + b.width,
        maxY: b.y + b.height,
      };
      if (reveal?.kind === 'problem') targetAnimatedNode = problemNode;
    }

    // 2) Solve Figure Placement with Guaranteed >= 44px Clearance Below Problem!
    const hasFigure = this.canonicalFigBounds !== null;
    let figBoundsPlaced: RectBounds | null = null;
    let targetFigOffX = 0;
    let targetFigOffY = 0;

    if (this.canonicalFigBounds) {
      const cf = this.canonicalFigBounds;
      const baseCx = (cf.minX + cf.maxX) / 2;
      const baseCy = (cf.minY + cf.maxY) / 2;

      if (this.snap.figureAnchor) {
        targetFigOffX = this.snap.figureAnchor.x - baseCx;
        targetFigOffY = this.snap.figureAnchor.y - baseCy;
      } else {
        // Keep left margin >= 60px, center roughly under problem box
        const desiredLeft = Math.max(60, Math.min(cf.minX, 140));
        targetFigOffX = desiredLeft - cf.minX;
        const requiredTop = this.snap.problemShown
          ? problemBounds.maxY + FIGURE_CLEARANCE_Y
          : 150;
        targetFigOffY = requiredTop - cf.minY;
      }

      figBoundsPlaced = {
        minX: cf.minX + targetFigOffX,
        minY: cf.minY + targetFigOffY,
        maxX: cf.maxX + targetFigOffX,
        maxY: cf.maxY + targetFigOffY,
      };
    }

    // 3) Solve Conflict-Free Solution Column Coordinates
    let startX = PROBLEM_X;
    let startY = problemBounds.maxY + FIGURE_CLEARANCE_Y;

    if (this.snap.solutionAnchor) {
      startX = this.snap.solutionAnchor.x;
      startY = this.snap.solutionAnchor.y;
    } else if (hasFigure && figBoundsPlaced) {
      const requiredX = Math.max(problemBounds.maxX, figBoundsPlaced.maxX) + COLUMN_GAP_X;
      if (requiredX <= 940) {
        startX = Math.max(760, requiredX);
        startY = 114;
      } else {
        // Wide problem or right-pinned figure -> stack cleanly below both with 0 overlap!
        startX = PROBLEM_X;
        startY = Math.max(problemBounds.maxY, figBoundsPlaced.maxY) + FIGURE_CLEARANCE_Y;
      }
    }

    // 4) Emit Revealed Section Headers (clickable independently!) + Pure Atomic Lines (Measured Y!)
    let curY = startY;
    let activeBottomY = startY;
    const emittedStepIds = new Set<string>();

    // Walk sections in canonical order so clicking section a) shows heading a) BEFORE its lines!
    for (const sec of sections) {
      const secSteps = allSteps.filter((s) => s.sectionId === sec.id && revealedStepSet.has(s.id));
      const secVisible = revealedSecSet.has(sec.id) || secSteps.length > 0;
      if (!secVisible) continue;

      if (sec.headerLatex) {
        const secNodeId = `tutor-sec-${script.id}-${this.snap.level}-${sec.id}`;
        const prevSec = existingById.get(secNodeId);
        const secNode: LatexItem = {
          id: secNodeId,
          tex: sec.headerLatex,
          x: startX,
          y: curY,
          fontSize: prevSec?.fontSize ?? SECTION_HEADER_FONT,
          color: prevSec?.color ?? (dark ? '#fde047' : '#1e3a8a'),
          bgMode: 'none',
          renderStyle: this.snap.textStyle,
          tutorTag: `sec-${sec.id}`,
        };
        nodes.push(secNode);
        const sb = getLatexBounds(secNode);
        curY += sb.height + 10;
        if (this.snap.activeSectionId === sec.id && !this.snap.activeStepId) {
          activeBottomY = curY;
        }
        if (reveal?.kind === 'section' && reveal.sectionId === sec.id) {
          targetAnimatedNode = secNode;
          activeBottomY = curY;
        }
      }

      for (const step of secSteps) {
        emittedStepIds.add(step.id);
        const nodeId = `tutor-step-${script.id}-${this.snap.level}-${step.id}`;
        const isActive = step.id === this.snap.activeStepId;
        const color = isActive
          ? dark
            ? '#7dd3fc'
            : '#1d4ed8'
          : dark
            ? '#f8fafc'
            : '#0f172a';

        const stepNode: LatexItem = {
          id: nodeId,
          tex: step.latex,
          x: startX + 12,
          y: curY,
          fontSize: STEP_FONT,
          color,
          bgMode: 'none',
          renderStyle: this.snap.textStyle,
          tutorTag: `step-${step.id}`,
        };
        nodes.push(stepNode);
        const lb = getLatexBounds(stepNode);
        curY += lb.height + 8;

        if (isActive) activeBottomY = curY;
        if (reveal?.kind === 'step' && reveal.stepId === step.id) {
          targetAnimatedNode = stepNode;
        }
      }
    }

    // Any un-sectioned revealed steps (fallback)
    for (const step of allSteps) {
      if (!revealedStepSet.has(step.id) || emittedStepIds.has(step.id)) continue;
      const nodeId = `tutor-step-${script.id}-${this.snap.level}-${step.id}`;
      const isActive = step.id === this.snap.activeStepId;
      const stepNode: LatexItem = {
        id: nodeId,
        tex: step.latex,
        x: startX + 12,
        y: curY,
        fontSize: STEP_FONT,
        color: isActive ? (dark ? '#7dd3fc' : '#1d4ed8') : dark ? '#f8fafc' : '#0f172a',
        bgMode: 'none',
        renderStyle: this.snap.textStyle,
        tutorTag: `step-${step.id}`,
      };
      nodes.push(stepNode);
      const lb = getLatexBounds(stepNode);
      curY += lb.height + 8;
      if (isActive) activeBottomY = curY;
      if (reveal?.kind === 'step' && reveal.stepId === step.id) {
        targetAnimatedNode = stepNode;
      }
    }

    boardStore.setLatexNodes([...baseNodes, ...nodes]);

    // 5) Smooth Vertical Viewport Scroll + Sticky Figure Follow (never overrides pinned figure!)
    const targetScrollY = Math.max(0, activeBottomY - 940);
    const vp = boardStore.getViewport();
    const desiredPanY = -targetScrollY * vp.zoom;
    if (Math.abs(vp.panY - desiredPanY) > 4) {
      boardStore.setViewport({ ...vp, panY: desiredPanY });
    }
    this.figureFollowOffsetY =
      this.snap.followFigure && !this.snap.figureAnchor ? targetScrollY : 0;

    if (this.canonicalFigBounds) {
      this.applyTargetFigureOffset(
        targetFigOffX,
        targetFigOffY + this.figureFollowOffsetY,
      );
    }

    // 6) Broadcast Active Step Visual Cues & Pixel-Exact Pen Sweep Start!
    const activeStep = allSteps.find((s) => s.id === this.snap.activeStepId);
    const starts: Record<string, number> = {};
    const tokens: Record<string, number> = {};
    let durationMs = this.snap.visualState.revealDurationMs;

    if (targetAnimatedNode) {
      const animNode = targetAnimatedNode;
      durationMs = this.computeNodeWriteMs(animNode, reveal?.durationMs);
      const tok = ++this.revealSeq;
      starts[animNode.id] = performance.now();
      tokens[animNode.id] = tok;

      // Once raster finishes decoding (if not already cached), refine duration by exact ink px!
      const metrics = getLatexInkMetrics(animNode);
      if (!metrics.ready && !reveal?.durationMs) {
        void ensureLatexNodeReady(animNode).then(() => {
          if (this.snap.visualState.revealTokens?.[animNode.id] !== tok) return;
          const exactMs = this.computeNodeWriteMs(animNode);
          this.patchVisual({
            revealStarts: { [animNode.id]: performance.now() },
            revealTokens: { [animNode.id]: tok },
            revealDurationMs: exactMs,
          });
        });
      }
    }

    this.patchVisual({
      cues: activeStep?.visualCues ?? [],
      revealStarts: starts,
      revealTokens: tokens,
      revealDurationMs: durationMs,
    });

    return targetAnimatedNode;
  }

  // ---------------------------------------------------------------------------
  // Progressive Figure Construction (Click-by-Click or Sequential)
  // ---------------------------------------------------------------------------

  private async commitConstructionStep(
    idx: number,
    animate: boolean,
    durationMs: number,
  ): Promise<void> {
    const steps = this.getConstructionSteps();
    const step = steps[idx];
    if (!step) return;
    const dark = isDarkBackground(boardStore.getPage().background);

    // Ensure figure offset is up to date with measured problem bounds before drawing!
    if (this.snap.script && this.constructionRevealedIsZero()) {
      this.syncStepNodesToBoard(null);
    }

    const labelsBefore = new Set(this.labelMap.keys());
    const dx = this.figureTotalOffset.x;
    const dy = this.figureTotalOffset.y;
    const objs = compileConstructionActions(step.actions, this.labelMap, dark).map((o) =>
      shiftGeoItem(o, dx, dy),
    );
    this.constructionLabels[idx] = Array.from(this.labelMap.keys()).filter(
      (l) => !labelsBefore.has(l),
    );
    this.constructionGeoIds[idx] = objs.map((o) => o.id);
    this.update({ constructionRevealed: Math.max(this.snap.constructionRevealed, idx + 1) });

    const twoD = objs.filter(
      (o) =>
        o.kind === 'point-free' ||
        o.kind === 'segment' ||
        o.kind === 'line' ||
        o.kind === 'circle',
    );
    const twoDIds = new Set(twoD.map((o) => o.id));
    const specials = objs.filter((o) => !twoDIds.has(o.id));
    if (specials.length > 0) boardStore.addGeometryObjects(specials);

    if (twoD.length === 0) return;
    if (!animate) {
      boardStore.addGeometryObjects(twoD);
      return;
    }

    const token = ++this.geoToken;
    this.patchVisual({
      pendingGeo: {
        token: `${this.lessonSerial}-${token}`,
        items: twoD,
        durationMs,
        startedAt: performance.now(),
      },
    });
    await sleep(durationMs + 60);
    if (token !== this.geoToken) return;
    boardStore.addGeometryObjects(twoD);
    this.patchVisual({ pendingGeo: null });
  }

  private constructionRevealedIsZero(): boolean {
    return this.snap.constructionRevealed === 0;
  }

  private constructionDurationMs(idx: number): number {
    const step = this.getConstructionSteps()[idx];
    const n = step?.actions.length ?? 1;
    return Math.max(1000, Math.min(4400, Math.round((560 * n) / this.snap.speed)));
  }

  public drawNextConstruction = async (): Promise<void> => {
    const total = this.getConstructionSteps().length;
    const idx = this.snap.constructionRevealed;
    if (idx >= total) return;
    const step = this.getConstructionSteps()[idx]!;
    if (narrationService.getSnapshot().enabled && step.narration) {
      void narrationService.prepare(step.narration).then((p) => narrationService.play(p));
    }
    await this.commitConstructionStep(idx, true, this.constructionDurationMs(idx));
  };

  public drawConstructionTo = async (index: number): Promise<void> => {
    const total = this.getConstructionSteps().length;
    if (index < this.snap.constructionRevealed || index >= total) return;
    for (let i = this.snap.constructionRevealed; i < index; i += 1) {
      await this.commitConstructionStep(i, false, 0);
    }
    const step = this.getConstructionSteps()[index]!;
    if (narrationService.getSnapshot().enabled && step.narration) {
      void narrationService.prepare(step.narration).then((p) => narrationService.play(p));
    }
    await this.commitConstructionStep(index, true, this.constructionDurationMs(index));
  };

  public undoConstruction = (): void => {
    const idx = this.snap.constructionRevealed - 1;
    if (idx < 0) return;
    this.geoToken += 1;
    const ids = this.constructionGeoIds[idx] ?? [];
    if (ids.length > 0) boardStore.removeGeometryObjects(ids);
    for (const label of this.constructionLabels[idx] ?? []) this.labelMap.delete(label);
    this.constructionGeoIds.length = idx;
    this.constructionLabels.length = idx;
    this.update({ constructionRevealed: idx });
    this.patchVisual({ pendingGeo: null });
  };

  public ensureFigureComplete = (): void => {
    const total = this.getConstructionSteps().length;
    for (let i = this.snap.constructionRevealed; i < total; i += 1) {
      void this.commitConstructionStep(i, false, 0);
    }
  };

  // ---------------------------------------------------------------------------
  // 1 Click -> 1 Exact Line Reveal & Replay!
  // ---------------------------------------------------------------------------

  private speakStepManual(step: LessonStep | undefined): void {
    if (!step || !narrationService.getSnapshot().enabled) return;
    const text = step.narration ?? latexToSpeech(step.latex);
    void narrationService.prepare(text).then((p) => narrationService.play(p));
  }

  /**
   * Reveals ONE exam section heading ("a) Chứng minh...") independently BEFORE its lines,
   * OR replays its left-to-right pen sweep if already shown!
   */
  public revealSection = (sectionId: string, durationMs?: number, speak = true): void => {
    const sections = this.getActiveSections();
    const sec = sections.find((s) => s.id === sectionId);
    if (!sec) return;

    this.ensureFigureComplete();
    const secSet = new Set(this.snap.revealedSectionIds);
    if (!secSet.has(sectionId)) {
      secSet.add(sectionId);
      this.revealHistory.push(`sec:${sectionId}`);
    }
    const orderedSecs = sections.filter((s) => secSet.has(s.id)).map((s) => s.id);
    this.update({
      revealedSectionIds: orderedSecs,
      activeSectionId: sectionId,
      activeStepId: null,
    });
    this.syncStepNodesToBoard({ kind: 'section', sectionId, durationMs });
    if (speak && narrationService.getSnapshot().enabled) {
      const spoken = latexToSpeech(sec.headerLatex);
      if (spoken) {
        void narrationService.prepare(spoken).then((p) => narrationService.play(p));
      }
    }
  };

  /**
   * Reveals ONE exact line (ensuring its section header exists above it), OR if already
   * visible on the board, replays its left-to-right pen sweep & geometric cues!
   */
  public revealLine = (stepId: string, durationMs?: number, speak = true): void => {
    const steps = this.getActiveSteps();
    const target = steps.find((s) => s.id === stepId);
    if (!target) return;

    this.ensureFigureComplete();
    const secSet = new Set(this.snap.revealedSectionIds);
    if (target.sectionId && !secSet.has(target.sectionId)) {
      secSet.add(target.sectionId);
    }
    const set = new Set(this.snap.revealedIds);
    if (!set.has(stepId)) {
      set.add(stepId);
      this.revealHistory.push(`step:${stepId}`);
    }
    const orderedSecs = this.getActiveSections()
      .filter((s) => secSet.has(s.id))
      .map((s) => s.id);
    const orderedIds = steps.filter((s) => set.has(s.id)).map((s) => s.id);
    this.update({
      revealedSectionIds: orderedSecs,
      revealedIds: orderedIds,
      revealedCount: orderedIds.length,
      activeStepId: stepId,
      activeSectionId: target.sectionId ?? null,
    });
    this.syncStepNodesToBoard({ kind: 'step', stepId, durationMs });
    if (speak) this.speakStepManual(target);
  };

  /** Click-to-toggle section header: 1st click shows it, 2nd click hides it cleanly! */
  public toggleSection = (sectionId: string): void => {
    if (this.snap.revealedSectionIds.includes(sectionId)) {
      const orderedSecs = this.snap.revealedSectionIds.filter((id) => id !== sectionId);
      this.revealHistory = this.revealHistory.filter((h) => h !== `sec:${sectionId}`);
      this.update({
        revealedSectionIds: orderedSecs,
        activeSectionId: this.snap.activeSectionId === sectionId ? null : this.snap.activeSectionId,
      });
      this.syncStepNodesToBoard(null);
      return;
    }
    this.revealSection(sectionId);
  };

  /** Click-to-toggle solution line: 1st click writes it onto board, 2nd click hides it immediately! */
  public toggleLine = (stepId: string): void => {
    if (this.snap.revealedIds.includes(stepId)) {
      const orderedIds = this.snap.revealedIds.filter((id) => id !== stepId);
      this.revealHistory = this.revealHistory.filter((h) => h !== `step:${stepId}`);
      this.update({
        revealedIds: orderedIds,
        revealedCount: orderedIds.length,
        activeStepId:
          this.snap.activeStepId === stepId
            ? orderedIds[orderedIds.length - 1] ?? null
            : this.snap.activeStepId,
      });
      this.syncStepNodesToBoard(null);
      return;
    }
    this.revealLine(stepId);
  };

  public nextStep = (): void => {
    const steps = this.getActiveSteps();
    const stepSet = new Set(this.snap.revealedIds);
    const secSet = new Set(this.snap.revealedSectionIds);
    const next = steps.find((s) => !stepSet.has(s.id));
    if (!next) return;
    // Pedagogical sequence: ALWAYS present the section heading ("a) Chứng minh...") FIRST before its first line!
    if (next.sectionId && !secSet.has(next.sectionId)) {
      this.revealSection(next.sectionId);
      return;
    }
    this.revealLine(next.id);
  };

  public prevStep = (): void => {
    if (this.snap.revealedIds.length === 0 && this.snap.revealedSectionIds.length === 0) return;
    narrationService.stop();
    const lastEntry = this.revealHistory.pop();
    if (lastEntry?.startsWith('sec:')) {
      const secId = lastEntry.slice(4);
      const nextSecs = this.snap.revealedSectionIds.filter((id) => id !== secId);
      this.update({
        revealedSectionIds: nextSecs,
        activeSectionId: nextSecs[nextSecs.length - 1] ?? null,
        activeStepId: null,
      });
      this.syncStepNodesToBoard(null);
      return;
    }
    const lastStepId = lastEntry?.startsWith('step:')
      ? lastEntry.slice(5)
      : this.snap.revealedIds[this.snap.revealedIds.length - 1];
    if (!lastStepId) return;
    const nextIds = this.snap.revealedIds.filter((id) => id !== lastStepId);
    const nextActive = nextIds[nextIds.length - 1] ?? null;
    this.update({
      revealedIds: nextIds,
      revealedCount: nextIds.length,
      activeStepId: nextActive,
    });
    this.syncStepNodesToBoard(null);
  };

  public goToStep = (count: number): void => {
    const steps = this.getActiveSteps();
    const clamped = Math.max(0, Math.min(steps.length, count));
    const prevCount = this.snap.revealedIds.length;
    if (clamped > 0) this.ensureFigureComplete();
    const nextIds = steps.slice(0, clamped).map((s) => s.id);
    const nextSecs = Array.from(
      new Set(
        steps
          .slice(0, clamped)
          .map((s) => s.sectionId)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    this.revealHistory = [...nextIds.map((id) => `step:${id}`)];
    const newestId = nextIds[nextIds.length - 1] ?? null;
    this.update({
      revealedSectionIds: nextSecs,
      revealedIds: nextIds,
      revealedCount: nextIds.length,
      activeStepId: newestId,
      activeSectionId: null,
    });
    const animate = clamped > prevCount && newestId !== null;
    this.syncStepNodesToBoard(animate ? { kind: 'step', stepId: newestId } : null);
    if (animate) {
      const target = steps.find((s) => s.id === newestId);
      this.speakStepManual(target);
    }
  };

  // ---------------------------------------------------------------------------
  // Auto Presentation (Problem -> Figure -> Every Atomic Line) with Voice
  // ---------------------------------------------------------------------------

  private async wait(ms: number, token: number): Promise<boolean> {
    let remaining = ms / this.snap.speed;
    while (remaining > 0) {
      if (token !== this.autoToken) return false;
      if (this.snap.autoPaused) {
        await sleep(100);
        continue;
      }
      const slice = Math.min(80, remaining);
      await sleep(slice);
      remaining -= slice;
    }
    return token === this.autoToken;
  }

  private async waitExact(ms: number, token: number): Promise<boolean> {
    let remaining = ms;
    while (remaining > 0) {
      if (token !== this.autoToken) return false;
      if (this.snap.autoPaused) {
        await sleep(100);
        continue;
      }
      const slice = Math.min(80, remaining);
      await sleep(slice);
      remaining -= slice;
    }
    return token === this.autoToken;
  }

  public pauseAuto = (): void => {
    if (!this.snap.autoRunning || this.snap.autoPaused) return;
    this.update({ autoPaused: true });
    narrationService.pause();
  };

  public resumeAuto = (): void => {
    if (!this.snap.autoRunning || !this.snap.autoPaused) return;
    this.update({ autoPaused: false });
    narrationService.resume();
  };

  public stopAuto = (): void => {
    if (!this.snap.autoRunning && this.autoToken === 0) return;
    this.autoToken += 1;
    narrationService.stop();
    narrationService.resume();
    if (this.snap.autoRunning) {
      this.update({ autoPaused: false });
    }
  };

  private buildBeatTexts(script: LessonScript): string[] {
    const texts: string[] = [];
    texts.push(script.problemNarration ?? latexToSpeech(script.problemLatex));
    for (const cs of this.getConstructionSteps()) {
      texts.push(cs.narration ?? cs.title);
    }
    for (const step of this.getActiveSteps()) {
      texts.push(step.narration ?? latexToSpeech(step.latex));
    }
    return texts;
  }

  private async runBeat(
    text: string,
    token: number,
    act: (writeMs?: number) => Promise<number | void> | number | void,
    minWriteMs = 1500,
  ): Promise<boolean> {
    const voice = narrationService.getSnapshot().enabled;
    const prepared = voice ? await narrationService.prepare(text) : null;
    if (token !== this.autoToken) return false;
    const audioMs = prepared?.synthesized ? prepared.durationMs : 0;
    const overrideWriteMs = audioMs
      ? Math.max(minWriteMs, Math.min(18000, Math.round(audioMs * 0.94)))
      : undefined;
    const playing = prepared?.synthesized ? narrationService.play(prepared) : Promise.resolve();
    const actedMs = await Promise.resolve(act(overrideWriteMs));
    const effectiveWriteMs =
      overrideWriteMs ?? (typeof actedMs === 'number' && actedMs > 0 ? actedMs : minWriteMs);
    const total = Math.max(audioMs, effectiveWriteMs);
    const ok = await this.waitExact(total, token);
    await Promise.race([playing, sleep(400)]);
    return ok && token === this.autoToken;
  }

  public playConstructionSequence = async (): Promise<void> => {
    if (this.snap.autoRunning || !this.snap.script) return;
    const token = ++this.autoToken;
    this.update({
      autoRunning: true,
      autoPaused: false,
      autoLabel: tr('Đang vẽ hình tuần tự…', 'Drawing figure step-by-step…'),
    });
    try {
      if (narrationService.getSnapshot().enabled) await narrationService.warmUp();
      const steps = this.getConstructionSteps();
      for (let i = this.snap.constructionRevealed; i < steps.length; i += 1) {
        if (token !== this.autoToken) break;
        this.update({
          autoLabel: tr(
            `Vẽ hình: bước ${i + 1}/${steps.length}`,
            `Drawing: step ${i + 1}/${steps.length}`,
          ),
        });
        const ok = await this.runBeat(
          steps[i]!.narration ?? steps[i]!.title,
          token,
          async (ms) => {
            const d = ms
              ? Math.min(ms, this.constructionDurationMs(i) * 1.6)
              : this.constructionDurationMs(i);
            await this.commitConstructionStep(i, true, d);
            return d;
          },
          this.constructionDurationMs(i),
        );
        if (!ok) break;
        if (!(await this.wait(450, token))) break;
      }
    } finally {
      this.update({ autoRunning: false, autoPaused: false, autoLabel: '' });
    }
  };

  public runAuto = async (options: { record?: boolean } = {}): Promise<void> => {
    const script = this.snap.script;
    if (!script || this.snap.autoRunning) return;
    const record = Boolean(options.record);
    const token = ++this.autoToken;
    const voiceOn = narrationService.getSnapshot().enabled;

    this.update({
      autoRunning: true,
      autoPaused: false,
      autoRecording: false,
      autoLabel: voiceOn
        ? tr('Đang nạp giọng đọc Hải Đăng…', 'Loading narration voice…')
        : tr('Chuẩn bị…', 'Preparing…'),
      error: null,
    });

    const micWasEnabled = boardRecorder.getSnapshot().micEnabled;
    let recordingStarted = false;

    try {
      if (voiceOn) {
        await narrationService.warmUp();
        for (const t of this.buildBeatTexts(script)) void narrationService.prepare(t);
      }
      if (token !== this.autoToken) return;

      this.resetPresentation();
      await sleep(250);

      if (record) {
        boardRecorder.setMicEnabled(false);
        const canvas = document.querySelector('canvas');
        if (!canvas) {
          throw new Error(tr('Không tìm thấy bảng để ghi hình.', 'Board canvas not found for recording.'));
        }
        await boardRecorder.start(canvas as HTMLCanvasElement);
        const st = boardRecorder.getSnapshot();
        if (st.status !== 'recording') {
          throw new Error(
            st.error ?? tr('Không thể bắt đầu ghi hình bài giảng.', 'Could not start lesson recording.'),
          );
        }
        recordingStarted = true;
        this.update({ autoRecording: true });
        if (!(await this.waitExact(700, token))) return;
      }

      // 1) Problem statement
      this.update({ autoLabel: tr('Đọc đề bài…', 'Reading problem…'), problemShown: true });
      let ok = await this.runBeat(
        script.problemNarration ?? latexToSpeech(script.problemLatex),
        token,
        (ms) => {
          const n = this.syncStepNodesToBoard({ kind: 'problem', durationMs: ms });
          return n ? this.computeNodeWriteMs(n, ms) : 2500;
        },
        1800,
      );
      if (!ok || !(await this.wait(700, token))) return;

      // 2) Figure construction
      const cSteps = this.getConstructionSteps();
      for (let i = 0; i < cSteps.length; i += 1) {
        this.update({
          autoLabel: tr(
            `Vẽ hình: bước ${i + 1}/${cSteps.length}`,
            `Drawing: step ${i + 1}/${cSteps.length}`,
          ),
        });
        ok = await this.runBeat(
          cSteps[i]!.narration ?? cSteps[i]!.title,
          token,
          async (ms) => {
            const d = ms
              ? Math.min(ms, this.constructionDurationMs(i) * 1.6)
              : this.constructionDurationMs(i);
            await this.commitConstructionStep(i, true, d);
            return d;
          },
          this.constructionDurationMs(i),
        );
        if (!ok || !(await this.wait(450, token))) return;
      }

      // 3) Section headings + Atomic solution lines in exact exam sequence
      const steps = this.getActiveSteps();
      const sections = this.getActiveSections();
      const secById = new Map(sections.map((s) => [s.id, s]));
      const shownAutoSecs = new Set<string>();

      for (let i = 0; i < steps.length; i += 1) {
        const step = steps[i]!;
        if (step.sectionId && !shownAutoSecs.has(step.sectionId)) {
          shownAutoSecs.add(step.sectionId);
          const sec = secById.get(step.sectionId);
          if (sec?.headerLatex) {
            this.update({
              autoLabel: tr(
                `Đề mục ${sec.label || 'câu'}…`,
                `Section ${sec.label || 'part'}…`,
              ),
            });
            ok = await this.runBeat(
              latexToSpeech(sec.headerLatex),
              token,
              (ms) => {
                this.revealSection(sec.id, ms, false);
                return this.snap.visualState.revealDurationMs;
              },
              1400,
            );
            if (!ok || !(await this.wait(500, token))) return;
          }
        }
        this.update({
          autoLabel: tr(
            `Lời giải: dòng ${i + 1}/${steps.length}`,
            `Solution: line ${i + 1}/${steps.length}`,
          ),
        });
        ok = await this.runBeat(
          step.narration ?? latexToSpeech(step.latex),
          token,
          (ms) => {
            this.revealLine(step.id, ms, false);
            return this.snap.visualState.revealDurationMs;
          },
          1600,
        );
        if (!ok || !(await this.wait(650, token))) return;
      }

      this.update({ autoLabel: tr('Hoàn tất bài giảng!', 'Lesson complete!') });
      await this.wait(1600, token);
    } catch (err) {
      this.update({ error: err instanceof Error ? err.message : String(err) });
    } finally {
      narrationService.stop();
      narrationService.resume();
      if (recordingStarted) {
        await sleep(500);
        try {
          await boardRecorder.stopAndSave();
        } catch {
          // Recorder surfaces its own banner
        }
      }
      if (record) boardRecorder.setMicEnabled(micWasEnabled);
      this.update({
        autoRunning: false,
        autoPaused: false,
        autoRecording: false,
        autoLabel: '',
      });
    }
  };

  // ---------------------------------------------------------------------------
  // Casio macro
  // ---------------------------------------------------------------------------

  public stopCasioMacro = (): void => {
    for (const id of this.casioTimers) window.clearTimeout(id);
    this.casioTimers = [];
    if (this.snap.casioRunning) {
      this.update({ casioRunning: false });
    }
  };

  public runCurrentStepCasio = (): void => {
    const steps = this.getActiveSteps();
    const active = steps.find((s) => s.id === this.snap.activeStepId);
    if (!active?.casioKeys?.length) return;

    this.stopCasioMacro();
    calculatorStore.setVisible(true);
    calculatorStore.setShowOnTv(true);
    calculatorStore.clearTrail();
    this.update({ casioRunning: true });

    const keys = active.casioKeys;
    keys.forEach((k, idx) => {
      const tid = window.setTimeout(() => {
        calculatorStore.pressKey(k);
        if (idx === keys.length - 1) {
          this.update({ casioRunning: false });
        }
      }, idx * 320);
      this.casioTimers.push(tid);
    });
  };
}

export const tutorStore = new LessonTutorStore();
