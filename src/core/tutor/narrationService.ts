import { getLocale, tr, type Locale } from '../i18n';
import { latexToEnglishSpeech } from './mathSpeechEN';
import { latexToVietnameseSpeech } from './mathSpeechVN';

// =============================================================================
// Narration Service — Bilingual TTS (VI: VieNeu · "Hải Đăng" | EN: WAV + Web Speech fallback)
// - Synthesis runs in the Electron main process (persistent Python/OS worker + disk cache).
// - Playback goes through ONE AudioContext that feeds BOTH the speakers AND a
//   MediaStreamDestination so the Pro Recorder can mix the voice into the 1080p video.
// =============================================================================

export const DEFAULT_TTS_VOICE = 'Hải Đăng';

export interface PreparedNarration {
  text: string;
  lang: Locale;
  buffer: AudioBuffer | null;
  /** Real audio length when TTS is available, otherwise an estimate for silent pacing */
  durationMs: number;
  synthesized: boolean;
  /** Listen-only Web Speech API fallback when English WAV synthesis is unavailable */
  webSpeechFallback?: boolean;
}

export interface NarrationSnapshot {
  enabled: boolean;
  voice: string;
  available: boolean;
  warming: boolean;
  speaking: boolean;
  error: string | null;
}

class NarrationService {
  private snap: NarrationSnapshot = {
    enabled: true,
    voice: DEFAULT_TTS_VOICE,
    available: false,
    warming: false,
    speaking: false,
    error: null,
  };

  private listeners = new Set<() => void>();
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;
  private currentSource: AudioBufferSourceNode | null = null;
  private currentResolve: (() => void) | null = null;
  private memo = new Map<string, Promise<PreparedNarration>>();
  private statusChecked = false;

  public subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  public getSnapshot = (): NarrationSnapshot => this.snap;

  private update(patch: Partial<NarrationSnapshot>): void {
    this.snap = { ...this.snap, ...patch };
    for (const fn of this.listeners) fn();
  }

  public setEnabled = (enabled: boolean): void => {
    this.update({ enabled });
    if (enabled) void this.refreshStatus();
    else this.stop();
  };

  public setVoice = (voice: string): void => {
    this.memo.clear();
    this.update({ voice });
  };

  public refreshStatus = async (warm = false): Promise<void> => {
    const api = window.gaussBoard;
    if (!api?.ttsStatus) {
      this.update({
        available: false,
        error: tr(
          'Không có cầu nối TTS (chỉ chạy trong ứng dụng Gauss Board).',
          'TTS bridge unavailable (desktop Gauss Board app only).',
        ),
      });
      return;
    }
    try {
      if (warm && api.ttsWarmUp) {
        this.update({ warming: true });
        const st = await api.ttsWarmUp();
        this.update({ available: st.available && st.ready, warming: false, error: st.error ?? null });
      } else {
        const st = await api.ttsStatus();
        this.update({ available: st.available, error: st.error ?? null });
      }
      this.statusChecked = true;
    } catch (err) {
      this.update({
        warming: false,
        available: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  /** Loads the TTS model in the background so the first spoken sentence is not delayed */
  public warmUp = (): Promise<void> => this.refreshStatus(true);

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.gain = this.ctx.createGain();
      this.gain.gain.value = 1;
      this.recordDest = this.ctx.createMediaStreamDestination();
      this.gain.connect(this.ctx.destination);
      this.gain.connect(this.recordDest);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  /** Stream carrying ONLY the narration voice — mixed into the lesson video by the Recorder */
  public getRecordStream = (): MediaStream => {
    this.ensureContext();
    return this.recordDest!.stream;
  };

  public estimateDurationMs(text: string): number {
    const chars = text.replace(/\s+/g, ' ').trim().length;
    return Math.max(900, Math.round(chars * 62));
  }

  public prepare = (rawText: string): Promise<PreparedNarration> => {
    const locale: Locale = getLocale();
    const text =
      (locale === 'en' ? latexToEnglishSpeech(rawText) : latexToVietnameseSpeech(rawText)) ||
      rawText.trim();
    const key = `${locale}|${this.snap.voice}|${text}`;
    const cached = this.memo.get(key);
    if (cached) return cached;

    const task = (async (): Promise<PreparedNarration> => {
      const canWebSpeech =
        locale === 'en' && typeof window !== 'undefined' && 'speechSynthesis' in window;
      const fallback: PreparedNarration = {
        text,
        lang: locale,
        buffer: null,
        durationMs: this.estimateDurationMs(text),
        synthesized: false,
        webSpeechFallback: canWebSpeech,
      };
      if (!text || !this.snap.enabled) return fallback;
      const api = window.gaussBoard;
      if (!api?.ttsSynthesize) return fallback;
      if (!this.statusChecked) await this.refreshStatus();
      if (!this.snap.available && this.snap.error) {
        // Still try once: the worker may simply not have been started yet
      }
      try {
        const res = await api.ttsSynthesize({ text, voice: this.snap.voice, lang: locale });
        if (!res.ok || !res.data) {
          this.update({ error: res.error ?? tr('TTS lỗi', 'TTS error') });
          return fallback;
        }
        const ctx = this.ensureContext();
        const copy = res.data.buffer.slice(
          res.data.byteOffset,
          res.data.byteOffset + res.data.byteLength,
        ) as ArrayBuffer;
        const buffer = await ctx.decodeAudioData(copy);
        this.update({ available: true, error: null });
        return {
          text,
          lang: locale,
          buffer,
          durationMs: buffer.duration * 1000,
          synthesized: true,
        };
      } catch (err) {
        this.update({ error: err instanceof Error ? err.message : String(err) });
        return fallback;
      }
    })();

    this.memo.set(key, task);
    if (this.memo.size > 160) {
      const first = this.memo.keys().next();
      if (!first.done) this.memo.delete(first.value);
    }
    return task;
  };

  /** Plays a prepared narration; resolves when the audio finished (or was stopped) */
  public play = (prepared: PreparedNarration): Promise<void> => {
    this.stop();
    if (!this.snap.enabled) return Promise.resolve();
    if (!prepared.buffer) {
      // Listen-only Web Speech en-US fallback when English WAV synthesis is unavailable
      if (
        prepared.webSpeechFallback &&
        prepared.lang === 'en' &&
        prepared.text &&
        typeof window !== 'undefined' &&
        'speechSynthesis' in window
      ) {
        return new Promise<void>((resolve) => {
          try {
            window.speechSynthesis.cancel();
            const utter = new SpeechSynthesisUtterance(prepared.text);
            utter.lang = 'en-US';
            utter.rate = 0.98;
            this.currentResolve = resolve;
            this.update({ speaking: true });
            const finish = () => {
              if (this.currentResolve === resolve) {
                this.currentResolve = null;
                this.update({ speaking: false });
              }
              resolve();
            };
            utter.onend = finish;
            utter.onerror = finish;
            window.speechSynthesis.speak(utter);
          } catch {
            this.update({ speaking: false });
            resolve();
          }
        });
      }
      return Promise.resolve();
    }
    const ctx = this.ensureContext();
    const src = ctx.createBufferSource();
    src.buffer = prepared.buffer;
    src.connect(this.gain!);
    this.currentSource = src;
    this.update({ speaking: true });
    return new Promise<void>((resolve) => {
      this.currentResolve = resolve;
      src.onended = () => {
        if (this.currentSource === src) {
          this.currentSource = null;
          this.currentResolve = null;
          this.update({ speaking: false });
        }
        resolve();
      };
      src.start();
    });
  };

  public pause = (): void => {
    void this.ctx?.suspend().catch(() => undefined);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.pause();
      } catch {
        // ignore
      }
    }
  };

  public resume = (): void => {
    void this.ctx?.resume().catch(() => undefined);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.resume();
      } catch {
        // ignore
      }
    }
  };

  public stop = (): void => {
    const src = this.currentSource;
    const res = this.currentResolve;
    this.currentSource = null;
    this.currentResolve = null;
    if (src) {
      try {
        src.onended = null;
        src.stop();
      } catch {
        // already stopped
      }
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    if (this.snap.speaking) this.update({ speaking: false });
    res?.();
  };
}

export const narrationService = new NarrationService();
