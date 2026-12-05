import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { TrackAudioStatus } from '@listen-together/shared';
import { AppError, config, getYtDlpBaseArgs, getYtDlpCommand, hasFfmpeg } from './config.js';
import { isTransientYtDlpError, sanitizeYtDlpError } from './youtube.js';

export interface CachedAudioEntry {
  videoId: string;
  filePath: string;
  mimeType: string;
  sizeBytes: number;
  lastAccessedAt: number;
}

const MIME_BY_EXT: Record<string, string> = {
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.webm': 'audio/webm',
  '.opus': 'audio/ogg',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.aac': 'audio/aac',
};

const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

class AudioCacheManager {
  private entries = new Map<string, CachedAudioEntry>();
  private inFlight = new Map<string, Promise<CachedAudioEntry>>();

  init(): void {
    fs.mkdirSync(config.audioCacheDir, { recursive: true });
    for (const file of fs.readdirSync(config.audioCacheDir)) {
      const fullPath = path.join(config.audioCacheDir, file);
      if (file.endsWith('.part') || file.endsWith('.ytdl')) {
        try { fs.unlinkSync(fullPath); } catch { /* ignore */ }
        continue;
      }
      const ext = path.extname(file).toLowerCase();
      const base = path.basename(file, ext);
      if (VIDEO_ID_REGEX.test(base) && MIME_BY_EXT[ext]) {
        try {
          const stat = fs.statSync(fullPath);
          if (stat.isFile() && stat.size > 0) {
            this.entries.set(base, {
              videoId: base,
              filePath: fullPath,
              mimeType: MIME_BY_EXT[ext],
              sizeBytes: stat.size,
              lastAccessedAt: stat.mtimeMs || Date.now(),
            });
          }
        } catch { /* ignore */ }
      }
    }
  }

  getStatus(videoId: string): TrackAudioStatus {
    const existing = this.entries.get(videoId);
    if (existing && fs.existsSync(existing.filePath)) return 'ready';
    if (this.inFlight.has(videoId)) return 'loading';
    return 'idle';
  }

  getCacheSizeMb(): number {
    let total = 0;
    for (const entry of this.entries.values()) total += entry.sizeBytes;
    return Math.round((total / (1024 * 1024)) * 10) / 10;
  }

  async ensureCached(
    videoId: string,
    protectedVideoIds: Set<string> = new Set()
  ): Promise<CachedAudioEntry> {
    if (!VIDEO_ID_REGEX.test(videoId)) {
      throw new AppError('INVALID_URL', 'Invalid video ID');
    }

    const existing = this.entries.get(videoId);
    if (existing && fs.existsSync(existing.filePath)) {
      existing.lastAccessedAt = Date.now();
      return existing;
    }
    this.entries.delete(videoId);

    const ongoing = this.inFlight.get(videoId);
    if (ongoing) return ongoing;

    const promise = this.downloadAudio(videoId, protectedVideoIds).finally(() => {
      this.inFlight.delete(videoId);
    });
    this.inFlight.set(videoId, promise);
    return promise;
  }

  private async downloadAudio(
    videoId: string,
    protectedVideoIds: Set<string>
  ): Promise<CachedAudioEntry> {
    const cmd = getYtDlpCommand();
    if (!cmd.available) {
      throw new AppError('EXTRACTION_FAILED', 'yt-dlp is not available');
    }

    const args = [
      ...getYtDlpBaseArgs(),
      '-f',
      'bestaudio[ext=m4a]/bestaudio[acodec^=mp4a]/bestaudio[ext=mp4]/bestaudio',
      ...(hasFfmpeg() ? ['--extract-audio', '--audio-format', 'm4a'] : []),
      '--no-playlist',
      '--no-part',
      '--force-overwrites',
      '--concurrent-fragments',
      '4',
      '-o',
      path.join(config.audioCacheDir, `${videoId}.%(ext)s`),
      `https://www.youtube.com/watch?v=${videoId}`,
    ];

    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await new Promise<void>((resolve, reject) => {
          const child = spawn(cmd.bin, args, { shell: false, windowsHide: true });
          let stderr = '';
          let settled = false;

          const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            child.kill('SIGKILL');
            reject(new AppError('EXTRACTION_FAILED', 'Audio download timed out'));
          }, 120000);

          child.stderr.on('data', (c: Buffer) => (stderr += c.toString('utf8')));
          child.on('error', (err) => {
            clearTimeout(timer);
            if (!settled) {
              settled = true;
              reject(new AppError('EXTRACTION_FAILED', err.message));
            }
          });
          child.on('close', (code) => {
            clearTimeout(timer);
            if (settled) return;
            settled = true;
            if (code === 0) resolve();
            else reject(new AppError('EXTRACTION_FAILED', stderr.trim() || `yt-dlp audio exit ${code}`));
          });
        });
        break;
      } catch (err) {
        this.cleanupVideoFiles(videoId);
        const msg = err instanceof Error ? err.message : String(err);
        console.error(
          `[audioCache] yt-dlp failed for ${videoId} (attempt ${attempt}/2): ${sanitizeYtDlpError(msg)}`
        );
        if (attempt === 1 && isTransientYtDlpError(msg)) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        throw err;
      }
    }

    const matched = fs.readdirSync(config.audioCacheDir).find((f) => {
      const ext = path.extname(f).toLowerCase();
      return path.basename(f, ext) === videoId && Boolean(MIME_BY_EXT[ext]);
    });
    if (!matched) {
      throw new AppError('EXTRACTION_FAILED', 'Downloaded audio file not found');
    }

    const filePath = path.join(config.audioCacheDir, matched);
    const ext = path.extname(matched).toLowerCase();
    const entry: CachedAudioEntry = {
      videoId,
      filePath,
      mimeType: MIME_BY_EXT[ext] || 'audio/mp4',
      sizeBytes: fs.statSync(filePath).size,
      lastAccessedAt: Date.now(),
    };
    this.entries.set(videoId, entry);
    this.evictIfNeeded(protectedVideoIds, videoId);
    return entry;
  }

  private cleanupVideoFiles(videoId: string): void {
    try {
      for (const file of fs.readdirSync(config.audioCacheDir)) {
        const ext = path.extname(file);
        if (path.basename(file, ext) === videoId) {
          fs.unlinkSync(path.join(config.audioCacheDir, file));
        }
      }
    } catch {
      // ignore cleanup errors
    }
  }

  private evictIfNeeded(protectedVideoIds: Set<string>, justAddedId: string): void {
    const maxBytes = config.audioCacheMaxMb * 1024 * 1024;
    let totalBytes = 0;
    for (const e of this.entries.values()) totalBytes += e.sizeBytes;
    if (totalBytes <= maxBytes) return;

    const candidates = Array.from(this.entries.values())
      .filter((e) => e.videoId !== justAddedId && !protectedVideoIds.has(e.videoId))
      .sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);

    for (const victim of candidates) {
      if (totalBytes <= maxBytes) break;
      try {
        if (fs.existsSync(victim.filePath)) fs.unlinkSync(victim.filePath);
      } catch { /* ignore */ }
      this.entries.delete(victim.videoId);
      totalBytes -= victim.sizeBytes;
    }
  }
}

export const audioCache = new AudioCacheManager();
