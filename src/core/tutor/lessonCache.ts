import { getLocale, type Locale } from '../i18n';
import type { CurriculumScope, LessonScript, TutorAiConfig } from './types';

// =============================================================================
// Layer 2: Persistent Local Lesson Cache & API Config Storage (0 VND Re-teaching!)
// Re-opening or re-teaching any solved problem across 10 classes costs 0 API calls.
// =============================================================================

const CACHE_STORAGE_KEY = 'gauss_tutor_lesson_cache_v2';
const AI_CONFIG_STORAGE_KEY = 'gauss_tutor_ai_config_v1';
const MAX_CACHED_LESSONS = 40;

type CachedLessonEntry = LessonScript & { locale?: Locale };

export function hashProblemKey(
  rawPrompt: string,
  scope: CurriculumScope,
  imageFingerprint = '',
  locale: Locale = getLocale(),
): string {
  const baseNormalized = `${rawPrompt.trim().toLowerCase().replace(/\s+/g, ' ')}|g${scope.grade}|s${scope.semester}|l${scope.lessonId ?? ''}|c${scope.chapterId ?? ''}|${imageFingerprint.slice(0, 120)}`;
  // Keep legacy untagged key format for 'vi' so existing cached Vietnamese lessons stay valid,
  // while tagging 'en' separately so VI and EN lessons never collide!
  const normalized = locale === 'en' ? `${baseNormalized}|loc:en` : baseNormalized;
  let h = 2166136261;
  for (let i = 0; i < normalized.length; i += 1) {
    h ^= normalized.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return locale === 'en' ? `lsn_en_${(h >>> 0).toString(36)}` : `lsn_${(h >>> 0).toString(36)}`;
}

function readCacheMap(): Record<string, CachedLessonEntry> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CachedLessonEntry>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeCacheMap(map: Record<string, CachedLessonEntry>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const entries = Object.entries(map).sort(
      (a, b) => (b[1].createdAt ?? 0) - (a[1].createdAt ?? 0),
    );
    const trimmed = Object.fromEntries(entries.slice(0, MAX_CACHED_LESSONS));
    localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore quota errors gracefully
  }
}

export function getCachedLesson(key: string, locale: Locale = getLocale()): LessonScript | null {
  const map = readCacheMap();
  const found = map[key];
  if (!found) return null;
  // Treat legacy untagged entries as 'vi'
  const entryLocale: Locale = found.locale ?? 'vi';
  if (entryLocale !== locale) return null;
  return {
    ...structuredClone(found),
    source: 'local-cache',
  };
}

export function saveCachedLesson(
  key: string,
  script: LessonScript,
  locale: Locale = getLocale(),
): void {
  const map = readCacheMap();
  const clone: CachedLessonEntry = {
    ...structuredClone(script),
    locale,
  };
  map[key] = clone;
  writeCacheMap(map);
}

export function listCachedLessons(): LessonScript[] {
  return Object.values(readCacheMap()).sort(
    (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0),
  );
}

export const DEFAULT_GEMINI_MODEL = 'gemini-flash-latest';
export const DEEP_GEMINI_MODEL = 'gemini-pro-latest';
export const DEFAULT_OPENAI_MODEL = 'gpt-4.1';
export const DEEP_OPENAI_MODEL = 'o4-mini';

export function loadTutorAiConfig(): TutorAiConfig {
  const defaults: TutorAiConfig = {
    provider: 'gemini',
    apiKey: '',
    model: DEFAULT_GEMINI_MODEL,
    reasoningMode: 'fast',
  };
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(AI_CONFIG_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<TutorAiConfig>;
    const provider: TutorAiConfig['provider'] =
      parsed.provider === 'openai'
        ? 'openai'
        : parsed.provider === 'codex-cli'
          ? 'codex-cli'
          : 'gemini';
    const reasoningMode = parsed.reasoningMode === 'deep' ? 'deep' : 'fast';
    let model =
      typeof parsed.model === 'string' && parsed.model.trim()
        ? parsed.model.trim()
        : provider === 'codex-cli'
          ? 'chatgpt-plus-codex'
          : provider === 'openai'
            ? reasoningMode === 'deep'
              ? DEEP_OPENAI_MODEL
              : DEFAULT_OPENAI_MODEL
            : reasoningMode === 'deep'
              ? DEEP_GEMINI_MODEL
              : DEFAULT_GEMINI_MODEL;
    // Auto-migrate deprecated Gemini 2.0 / 2.5 models (404 on new Google AI Studio keys!)
    if (provider === 'gemini' && /^gemini-2\./i.test(model)) {
      model = reasoningMode === 'deep' ? DEEP_GEMINI_MODEL : DEFAULT_GEMINI_MODEL;
    }
    if (provider === 'openai' && model === 'gpt-4o-mini') {
      model = reasoningMode === 'deep' ? DEEP_OPENAI_MODEL : DEFAULT_OPENAI_MODEL;
    }
    return {
      provider,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      model,
      baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl.trim() : '',
      reasoningMode,
    };
  } catch {
    return defaults;
  }
}

export function saveTutorAiConfig(config: TutorAiConfig): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(AI_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage errors
  }
}
