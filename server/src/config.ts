import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ErrorCode } from '@listen-together/shared';

try {
  process.loadEnvFile?.();
} catch {
  // .env is optional; cloud environments inject env vars directly
}

const execFileAsync = promisify(execFile);

export class AppError extends Error {
  constructor(
    public readonly errorCode: ErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export interface YtDlpCommand {
  bin: string;
  prefixArgs: string[];
  available: boolean;
  version: string | null;
  supportsJsRuntimes: boolean;
}

const posInt = (raw: string | undefined, fallback: number): number => {
  const n = Number.parseInt(raw || '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export const config = {
  port: posInt(process.env.PORT, 3001),
  supabaseUrl: process.env.SUPABASE_URL?.trim() || '',
  supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY?.trim() || '',
  ytDlpProxy: process.env.YT_DLP_PROXY?.trim() || '',
  audioCacheDir: path.resolve(
    process.env.AUDIO_CACHE_DIR?.trim() || path.join(os.tmpdir(), 'listen-together-cache')
  ),
  audioCacheMaxMb: posInt(process.env.AUDIO_CACHE_MAX_MB, 500),
  maxPlaylistItems: posInt(process.env.MAX_PLAYLIST_ITEMS, 50),
  maxTrackDurationSeconds: posInt(process.env.MAX_TRACK_DURATION_SECONDS, 7200),
  roomTtlHours: posInt(process.env.ROOM_TTL_HOURS, 6),
};

let ytDlpCmd: YtDlpCommand = {
  bin: 'yt-dlp',
  prefixArgs: [],
  available: false,
  version: null,
  supportsJsRuntimes: false,
};
let cookiesFilePath: string | null = null;
let ffmpegAvailable = false;

export const hasFfmpeg = (): boolean => ffmpegAvailable;

async function probe(bin: string, prefixArgs: string[]): Promise<YtDlpCommand | null> {
  try {
    const { stdout } = await execFileAsync(bin, [...prefixArgs, '--version'], {
      timeout: 8000,
      windowsHide: true,
    });
    const version = stdout.trim();
    if (!version) return null;
    let supportsJsRuntimes = false;
    try {
      const help = await execFileAsync(bin, [...prefixArgs, '--help'], {
        timeout: 8000,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      });
      supportsJsRuntimes = help.stdout.includes('--js-runtimes');
    } catch {
      supportsJsRuntimes = false;
    }
    return { bin, prefixArgs, available: true, version, supportsJsRuntimes };
  } catch {
    return null;
  }
}

export async function initRuntimeConfig(): Promise<YtDlpCommand> {
  fs.mkdirSync(config.audioCacheDir, { recursive: true });

  const b64 = process.env.YT_DLP_COOKIES_B64?.trim();
  const cookiePathEnv = process.env.YT_DLP_COOKIES_PATH?.trim();
  if (b64) {
    const dest = path.join(config.audioCacheDir, 'yt-cookies.txt');
    fs.writeFileSync(dest, Buffer.from(b64, 'base64').toString('utf8'), { mode: 0o600 });
    cookiesFilePath = dest;
  } else if (cookiePathEnv && fs.existsSync(cookiePathEnv)) {
    cookiesFilePath = path.resolve(cookiePathEnv);
  }

  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 5000, windowsHide: true });
    ffmpegAvailable = true;
  } catch {
    ffmpegAvailable = false;
  }

  const customBin = process.env.YT_DLP_PATH?.trim();
  const candidates = customBin
    ? [{ bin: customBin, prefixArgs: [] }]
    : [
        { bin: 'yt-dlp', prefixArgs: [] },
        { bin: 'python', prefixArgs: ['-m', 'yt_dlp'] },
        { bin: 'python3', prefixArgs: ['-m', 'yt_dlp'] },
      ];

  for (const c of candidates) {
    const hit = await probe(c.bin, c.prefixArgs);
    if (hit) {
      ytDlpCmd = hit;
      return hit;
    }
  }
  return ytDlpCmd;
}

export const getYtDlpCommand = (): YtDlpCommand => ytDlpCmd;

export function getYtDlpBaseArgs(): string[] {
  const args = [...ytDlpCmd.prefixArgs, '--no-warnings'];
  if (ytDlpCmd.supportsJsRuntimes) args.push('--js-runtimes', 'node');
  if (cookiesFilePath) args.push('--cookies', cookiesFilePath);
  if (config.ytDlpProxy) args.push('--proxy', config.ytDlpProxy);
  return args;
}
