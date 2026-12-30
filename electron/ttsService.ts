import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import * as readline from 'node:readline';

// =============================================================================
// Persistent VieNeu TTS worker manager (voice "Hải Đăng").
// Auto-discovers voice_env across portable folders, user profiles, and custom
// user-selected python.exe so it works seamlessly on ANY Windows PC!
// =============================================================================

function buildDefaultPythonCandidates(): string[] {
  const home = os.homedir();
  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR?.trim();
  const execDir = path.dirname(process.execPath);
  const list: string[] = [];

  if (portableDir) {
    list.push(
      path.join(portableDir, 'voice_env', 'Scripts', 'python.exe'),
      path.join(portableDir, 'tts', 'voice_env', 'Scripts', 'python.exe'),
      path.join(portableDir, 'vieneu_env', 'Scripts', 'python.exe'),
    );
  }
  list.push(
    path.join(execDir, 'voice_env', 'Scripts', 'python.exe'),
    path.join(home, 'voice_env', 'Scripts', 'python.exe'),
    path.join(home, 'vieneu_env', 'Scripts', 'python.exe'),
    path.join(home, 'Documents', 'voice_env', 'Scripts', 'python.exe'),
    path.join(
      home,
      'Documents',
      'ChatGPT',
      'tạo video manim up fanpage',
      'episode_ham_so_bac_hai',
      'remake_20261110',
      'voice_env',
      'Scripts',
      'python.exe',
    ),
    'C:\\voice_env\\Scripts\\python.exe',
    'D:\\voice_env\\Scripts\\python.exe',
    'F:\\voice_env\\Scripts\\python.exe',
  );
  return list;
}

export interface TtsStatus {
  available: boolean;
  ready: boolean;
  python: string | null;
  voices: string[];
  error?: string;
}

export interface TtsResult {
  ok: boolean;
  data?: Uint8Array;
  durationMs?: number;
  cached?: boolean;
  error?: string;
}

interface Pending {
  resolve: (value: { ok: boolean; duration?: number; error?: string }) => void;
}

export class VieNeuTtsService {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private starting: Promise<void> | null = null;
  private ready = false;
  private voices: string[] = [];
  private pending = new Map<string, Pending>();
  private queue: Promise<unknown> = Promise.resolve();
  private lastError: string | undefined;
  private customPythonPath: string | null = null;

  constructor(
    private readonly cacheDir: string,
    private readonly scriptPath: string,
    initialPythonPath?: string | null,
  ) {
    if (initialPythonPath && initialPythonPath.trim()) {
      this.customPythonPath = initialPythonPath.trim();
    }
  }

  public setCustomPythonPath(pythonPath: string | null): void {
    const cleaned = pythonPath?.trim() || null;
    if (cleaned === this.customPythonPath) return;
    this.customPythonPath = cleaned;
    this.lastError = undefined;
    // Restart worker cleanly on next synthesis if path changed
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
      this.ready = false;
      this.starting = null;
    }
  }

  public resolvePython(): string | null {
    const envPath = process.env.GAUSS_TTS_PYTHON?.trim();
    const all = [
      this.customPythonPath,
      envPath,
      ...buildDefaultPythonCandidates(),
    ].filter((p): p is string => Boolean(p));
    for (const candidate of all) {
      if (fsSync.existsSync(candidate)) return candidate;
    }
    return null;
  }

  public getStatus(): TtsStatus {
    const python = this.resolvePython();
    return {
      available: Boolean(python) && fsSync.existsSync(this.scriptPath),
      ready: this.ready,
      python,
      voices: this.voices,
      error: this.lastError,
    };
  }

  private async ensureStarted(): Promise<void> {
    if (this.proc && this.ready) return;
    if (this.starting) return this.starting;

    this.starting = new Promise<void>((resolve, reject) => {
      const python = this.resolvePython();
      if (!python) {
        reject(new Error('Không tìm thấy Python VieNeu (voice_env).'));
        return;
      }
      if (!fsSync.existsSync(this.scriptPath)) {
        reject(new Error(`Thiếu file ${this.scriptPath}`));
        return;
      }

      const child = spawn(python, ['-u', this.scriptPath], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
        windowsHide: true,
      });
      this.proc = child;
      this.ready = false;

      const rl = readline.createInterface({ input: child.stdout });
      rl.on('line', (line) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(line) as Record<string, unknown>;
        } catch {
          return;
        }
        if (msg.ready === true) {
          this.ready = true;
          this.voices = Array.isArray(msg.voices) ? (msg.voices as string[]) : [];
          this.lastError = undefined;
          resolve();
          return;
        }
        const id = typeof msg.id === 'string' ? msg.id : '';
        const waiter = this.pending.get(id);
        if (waiter) {
          this.pending.delete(id);
          waiter.resolve({
            ok: msg.ok === true,
            duration: typeof msg.duration === 'number' ? msg.duration : undefined,
            error: typeof msg.error === 'string' ? msg.error : undefined,
          });
        }
      });

      let stderrTail = '';
      child.stderr.on('data', (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-1200);
      });

      child.on('exit', () => {
        const wasReady = this.ready;
        this.ready = false;
        this.proc = null;
        this.starting = null;
        for (const [, waiter] of this.pending) {
          waiter.resolve({ ok: false, error: 'TTS worker đã dừng.' });
        }
        this.pending.clear();
        if (!wasReady) {
          this.lastError = stderrTail.trim().slice(-300) || 'TTS worker thoát sớm.';
          reject(new Error(this.lastError));
        }
      });

      child.on('error', (err) => {
        this.lastError = err.message;
        reject(err);
      });
    });

    try {
      await this.starting;
    } finally {
      this.starting = null;
    }
  }

  public async warmUp(): Promise<TtsStatus> {
    try {
      await this.ensureStarted();
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
    }
    return this.getStatus();
  }

  private async synthesizeEnglishSapi(clean: string, outPath: string): Promise<TtsResult> {
    if (process.platform === 'darwin') {
      // Native macOS offline speech synthesis -> PCM WAV via `say`
      try {
        await new Promise<void>((resolve, reject) => {
          const child = spawn(
            'say',
            ['-o', outPath, '--data-format=LEI16@22050', clean],
            { stdio: ['ignore', 'ignore', 'pipe'] },
          );
          let errText = '';
          child.stderr.on('data', (d: Buffer) => {
            errText = (errText + d.toString('utf8')).slice(-400);
          });
          child.on('error', reject);
          child.on('exit', (code) => {
            if (code === 0) resolve();
            else reject(new Error(errText.trim() || `macOS say exited ${code}`));
          });
        });
        const data = new Uint8Array(await fs.readFile(outPath));
        return { ok: true, data, durationMs: Math.max(800, clean.length * 60), cached: false };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'macOS offline speech unavailable.',
        };
      }
    }
    if (process.platform !== 'win32') {
      return { ok: false, error: 'Offline system speech uses browser Web Speech fallback on Linux.' };
    }
    const textB64 = Buffer.from(clean, 'utf8').toString('base64');
    const outB64 = Buffer.from(outPath, 'utf8').toString('base64');
    const psScript = [
      'Add-Type -AssemblyName System.Speech;',
      '$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
      '$enVoice = $synth.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq "en" } | Select-Object -First 1;',
      'if ($enVoice) { $synth.SelectVoice($enVoice.VoiceInfo.Name) }',
      '$synth.Rate = 0;',
      `$out = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${outB64}'));`,
      `$txt = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${textB64}'));`,
      '$synth.SetOutputToWaveFile($out);',
      '$synth.Speak($txt);',
      '$synth.Dispose();',
    ].join(' ');

    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
        { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true },
      );
      let errText = '';
      child.stderr.on('data', (d: Buffer) => {
        errText = (errText + d.toString('utf8')).slice(-600);
      });
      child.on('error', reject);
      child.on('exit', (code) => {
        if (code === 0) resolve();
        else reject(new Error(errText.trim() || `SAPI exited with code ${code}`));
      });
    });

    if (!fsSync.existsSync(outPath)) {
      return { ok: false, error: 'Failed to generate English WAV audio.' };
    }
    const buf = await fs.readFile(outPath);
    return {
      ok: true,
      data: new Uint8Array(buf),
      durationMs: Math.max(0, ((buf.length - 44) / 2 / 22050) * 1000),
      cached: false,
    };
  }

  public synthesize(
    text: string,
    voice: string,
    lang: 'vi' | 'en' = 'vi',
  ): Promise<TtsResult> {
    const run = async (): Promise<TtsResult> => {
      const clean = text.replace(/\s+/g, ' ').trim();
      if (!clean) return { ok: false, error: lang === 'en' ? 'Empty text.' : 'Văn bản rỗng.' };

      await fs.mkdir(this.cacheDir, { recursive: true });
      const cachePrefix = lang === 'en' ? 'en-sapi-v1' : `vi-${voice}`;
      const hash = crypto.createHash('sha1').update(`${cachePrefix}|${clean}`).digest('hex');
      const outPath = path.join(this.cacheDir, `${hash}.wav`);

      if (fsSync.existsSync(outPath)) {
        const buf = await fs.readFile(outPath);
        const sampleRate = lang === 'en' ? 22050 : 24000;
        return {
          ok: true,
          data: new Uint8Array(buf),
          durationMs: Math.max(0, ((buf.length - 44) / 2 / sampleRate) * 1000),
          cached: true,
        };
      }

      if (lang === 'en') {
        try {
          return await this.synthesizeEnglishSapi(clean, outPath);
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : String(err) };
        }
      }

      try {
        await this.ensureStarted();
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
      const proc = this.proc;
      if (!proc) return { ok: false, error: 'TTS worker chưa sẵn sàng.' };

      const id = crypto.randomUUID();
      const reply = await new Promise<{ ok: boolean; duration?: number; error?: string }>(
        (resolve) => {
          this.pending.set(id, { resolve });
          proc.stdin.write(
            `${JSON.stringify({ id, text: clean, voice, out: outPath })}\n`,
          );
        },
      );

      if (!reply.ok) return { ok: false, error: reply.error ?? 'Tổng hợp giọng thất bại.' };
      const buf = await fs.readFile(outPath);
      return {
        ok: true,
        data: new Uint8Array(buf),
        durationMs: (reply.duration ?? 0) * 1000,
        cached: false,
      };
    };

    // Serialize requests: a single CPU worker processes one sentence at a time.
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  public stop(): void {
    try {
      this.proc?.stdin.write(`${JSON.stringify({ cmd: 'quit' })}\n`);
      this.proc?.kill();
    } catch {
      // ignore
    }
    this.proc = null;
    this.ready = false;
  }
}
