import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { tr } from '../src/core/i18n';

export interface CodexStatusInfo {
  available: boolean;
  codexPath: string | null;
  error?: string;
}

export interface CodexRunResult {
  ok: boolean;
  text?: string;
  error?: string;
}

let cachedCodexPath: string | null | undefined;

export function findCodexExecutable(forceRescan = false): string | null {
  if (!forceRescan && cachedCodexPath !== undefined) return cachedCodexPath;

  const envPath = process.env.CODEX_CLI_PATH?.trim();
  if (envPath && fs.existsSync(envPath)) {
    cachedCodexPath = envPath;
    return envPath;
  }

  // 1) Scan VS Code OpenAI Codex extension folder (latest version first)
  try {
    const extRoot = path.join(os.homedir(), '.vscode', 'extensions');
    if (fs.existsSync(extRoot)) {
      const dirs = fs
        .readdirSync(extRoot)
        .filter((d) => d.toLowerCase().startsWith('openai.chatgpt-'))
        .sort()
        .reverse();
      for (const dir of dirs) {
        const candidates = [
          path.join(extRoot, dir, 'bin', 'windows-x86_64', 'codex.exe'),
          path.join(extRoot, dir, 'bin', 'windows-arm64', 'codex.exe'),
          path.join(extRoot, dir, 'bin', 'codex.exe'),
        ];
        for (const cand of candidates) {
          if (fs.existsSync(cand)) {
            cachedCodexPath = cand;
            return cand;
          }
        }
      }
    }
  } catch {
    // ignore scan errors
  }

  // 2) Scan PATH entries for codex.exe / codex.cmd
  const pathEnv = process.env.PATH ?? '';
  for (const seg of pathEnv.split(path.delimiter)) {
    if (!seg.trim()) continue;
    for (const exe of ['codex.exe', 'codex.cmd', 'codex']) {
      const full = path.join(seg.trim(), exe);
      if (fs.existsSync(full)) {
        cachedCodexPath = full;
        return full;
      }
    }
  }

  cachedCodexPath = null;
  return null;
}

export function getCodexStatus(): CodexStatusInfo {
  const codexPath = findCodexExecutable(true);
  if (!codexPath) {
    return {
      available: false,
      codexPath: null,
      error: tr(
        'Không tìm thấy Codex CLI (codex.exe) trên máy. Hãy cài extension OpenAI ChatGPT/Codex trong VS Code và đăng nhập tài khoản ChatGPT Plus.',
        'Codex CLI (codex.exe) not found. Install the OpenAI ChatGPT/Codex extension in VS Code and sign in with ChatGPT Plus.',
      ),
    };
  }
  return { available: true, codexPath };
}

export async function runCodexPrompt(options: {
  prompt: string;
  imageDataUrl?: string | null;
  reasoningEffort?: 'low' | 'medium' | 'high';
}): Promise<CodexRunResult> {
  const codexPath = findCodexExecutable(false);
  if (!codexPath) {
    return {
      ok: false,
      error: tr(
        'Không tìm thấy codex.exe trên máy. Vui lòng cài OpenAI Codex (VS Code) và đăng nhập ChatGPT Plus.',
        'codex.exe not found. Please install OpenAI Codex (VS Code) and sign in with ChatGPT Plus.',
      ),
    };
  }

  const runId = crypto.randomUUID().slice(0, 12);
  const tmpDir = os.tmpdir();
  const outPath = path.join(tmpDir, `gauss_codex_out_${runId}.txt`);
  let imgPath: string | null = null;

  try {
    if (options.imageDataUrl) {
      const m = options.imageDataUrl.match(/^data:image\/([a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (m) {
        const ext = m[1] === 'png' ? 'png' : 'jpg';
        imgPath = path.join(tmpDir, `gauss_codex_img_${runId}.${ext}`);
        fs.writeFileSync(imgPath, Buffer.from(m[2]!, 'base64'));
      }
    }

    const effort = options.reasoningEffort ?? 'medium';
    const args: string[] = [
      'exec',
      '-s',
      'read-only',
      '--ephemeral',
      '--skip-git-repo-check',
      '-c',
      `model_reasoning_effort="${effort}"`,
    ];
    if (imgPath) {
      args.push('-i', imgPath);
    }
    args.push('-o', outPath, '-');

    const result = await new Promise<CodexRunResult>((resolve) => {
      const child = spawn(codexPath, args, {
        cwd: tmpDir,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      let stderr = '';
      let stdout = '';
      let finished = false;

      const timer = setTimeout(() => {
        if (finished) return;
        finished = true;
        try {
          child.kill();
        } catch {
          // ignore
        }
        resolve({
          ok: false,
          error: tr(
            'Codex CLI phản hồi quá lâu (> 180s). Vui lòng thử lại.',
            'Codex CLI timed out (> 180s). Please try again.',
          ),
        });
      }, 180_000);

      child.stdout?.on('data', (d) => {
        stdout += String(d);
      });
      child.stderr?.on('data', (d) => {
        stderr += String(d);
      });
      child.on('error', (err) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        resolve({
          ok: false,
          error: tr(`Lỗi chạy Codex CLI: ${err.message}`, `Codex CLI execution error: ${err.message}`),
        });
      });
      child.on('close', (code) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (fs.existsSync(outPath)) {
          const text = fs.readFileSync(outPath, 'utf8').trim();
          if (text) {
            resolve({ ok: true, text });
            return;
          }
        }
        if (code === 0 && stdout.trim()) {
          resolve({ ok: true, text: stdout.trim() });
          return;
        }
        resolve({
          ok: false,
          error: tr(
            `Codex CLI kết thúc với mã ${code}: ${(stderr || stdout).slice(0, 260)}`,
            `Codex CLI exited with code ${code}: ${(stderr || stdout).slice(0, 260)}`,
          ),
        });
      });

      child.stdin?.write(options.prompt, 'utf8');
      child.stdin?.end();
    });

    return result;
  } finally {
    try {
      if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
    } catch {
      // ignore
    }
    try {
      if (imgPath && fs.existsSync(imgPath)) fs.unlinkSync(imgPath);
    } catch {
      // ignore
    }
  }
}
