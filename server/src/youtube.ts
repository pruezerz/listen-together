import { spawn } from 'node:child_process';
import { AppError, config, getYtDlpBaseArgs, getYtDlpCommand } from './config.js';

export interface VideoMetadata {
  videoId: string;
  title: string;
  channel: string;
  durationSeconds: number;
  thumbnailUrl: string;
  url: string;
}

const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const METADATA_TTL_MS = 15 * 60 * 1000;
const METADATA_MAX_ENTRIES = 500;
const SEARCH_TTL_MS = 5 * 60 * 1000;
const SEARCH_MAX_ENTRIES = 100;
const TRANSIENT_ERROR_REGEX =
  /timed out|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|HTTP Error (429|5\d\d)|Temporary failure|Unable to download webpage|Connection reset/i;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const metadataCache = new Map<string, CacheEntry<VideoMetadata>>();
const searchCache = new Map<string, CacheEntry<VideoMetadata[]>>();

function getCached<T>(cache: Map<string, CacheEntry<T>>, key: string): T | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return undefined;
  }
  return entry.value;
}

function setCached<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  value: T,
  ttlMs: number,
  maxEntries: number
): void {
  if (!cache.has(key) && cache.size >= maxEntries) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function sanitizeYtDlpError(raw: string): string {
  return raw
    .replace(/--cookies\s+\S+/gi, '--cookies <redacted>')
    .replace(/--proxy\s+\S+/gi, '--proxy <redacted>')
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^@\s/]+@/gi, '$1<redacted>@')
    .replace(/(?:[A-Za-z]:\\|\/(?:tmp|app|var|home|Users)\/)[^\s'"]+/g, '<path>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

export function isTransientYtDlpError(message: string): boolean {
  return TRANSIENT_ERROR_REGEX.test(message);
}

const ALLOWED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
]);

export function parseYouTubeUrl(rawUrl: string): {
  videoId?: string;
  playlistId?: string;
  isMixPlaylist: boolean;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) throw new AppError('INVALID_URL', 'Empty URL');

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    throw new AppError('INVALID_URL', 'Malformed URL');
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) {
    throw new AppError('INVALID_URL', 'Not a YouTube URL');
  }

  let videoId: string | undefined;
  const parts = parsed.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be' || host === 'www.youtu.be') {
    if (parts[0] && VIDEO_ID_REGEX.test(parts[0])) videoId = parts[0];
  } else {
    const v = parsed.searchParams.get('v');
    if (v && VIDEO_ID_REGEX.test(v)) {
      videoId = v;
    } else if (
      parts.length >= 2 &&
      (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') &&
      VIDEO_ID_REGEX.test(parts[1])
    ) {
      videoId = parts[1];
    }
  }

  const list = parsed.searchParams.get('list')?.trim();
  const playlistId = list && /^[a-zA-Z0-9_-]+$/.test(list) ? list : undefined;
  if (!videoId && !playlistId) {
    throw new AppError('INVALID_URL', 'No video or playlist ID found');
  }

  return { videoId, playlistId, isMixPlaylist: Boolean(playlistId?.startsWith('RD')) };
}

function runYtDlpOnce(args: string[], timeoutMs: number): Promise<string> {
  const cmd = getYtDlpCommand();
  if (!cmd.available) {
    return Promise.reject(new AppError('EXTRACTION_FAILED', 'yt-dlp unavailable'));
  }

  return new Promise((resolve, reject) => {
    const child = spawn(cmd.bin, [...getYtDlpBaseArgs(), ...args], {
      shell: false,
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      reject(new AppError('EXTRACTION_FAILED', 'yt-dlp timed out'));
    }, timeoutMs);

    child.stdout.on('data', (c: Buffer) => (stdout += c.toString('utf8')));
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
      if (code === 0) resolve(stdout);
      else reject(new AppError('EXTRACTION_FAILED', stderr.trim() || `yt-dlp exit ${code}`));
    });
  });
}

async function runYtDlp(args: string[], timeoutMs = 45000, retries = 1): Promise<string> {
  for (let attempt = 1; attempt <= retries + 1; attempt++) {
    try {
      return await runYtDlpOnce(args, timeoutMs);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[yt-dlp] failed (attempt ${attempt}/${retries + 1}): ${sanitizeYtDlpError(msg)}`);
      if (attempt <= retries && isTransientYtDlpError(msg)) {
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }
      throw err;
    }
  }
  throw new AppError('EXTRACTION_FAILED', 'yt-dlp failed');
}

interface RawEntry {
  id?: string;
  title?: string;
  uploader?: string;
  channel?: string;
  duration?: number | null;
  thumbnail?: string;
  thumbnails?: Array<{ url?: string }>;
  is_live?: boolean | null;
  live_status?: string | null;
  availability?: string | null;
}

const toMeta = (raw: RawEntry, videoId: string): VideoMetadata => ({
  videoId,
  title: raw.title?.trim() || `YouTube (${videoId})`,
  channel: raw.channel?.trim() || raw.uploader?.trim() || 'YouTube',
  durationSeconds:
    typeof raw.duration === 'number' && Number.isFinite(raw.duration)
      ? Math.max(0, Math.round(raw.duration))
      : 0,
  thumbnailUrl:
    raw.thumbnail ||
    raw.thumbnails?.at(-1)?.url ||
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  url: `https://www.youtube.com/watch?v=${videoId}`,
});

export async function fetchVideoMetadata(videoId: string): Promise<VideoMetadata> {
  if (!VIDEO_ID_REGEX.test(videoId)) {
    throw new AppError('INVALID_URL', 'Invalid video ID');
  }
  const cached = getCached(metadataCache, videoId);
  if (cached) return cached;

  const raw = await runYtDlp(
    ['--dump-single-json', '--no-playlist', '--skip-download', `https://www.youtube.com/watch?v=${videoId}`],
    30000
  );
  let data: RawEntry;
  try {
    data = JSON.parse(raw) as RawEntry;
  } catch {
    throw new AppError('EXTRACTION_FAILED', 'Invalid yt-dlp JSON');
  }

  if (data.is_live === true || data.live_status === 'is_live') {
    throw new AppError('LIVESTREAM_NOT_SUPPORTED', 'Livestreams are not supported');
  }
  const meta = toMeta(data, videoId);
  if (meta.durationSeconds > config.maxTrackDurationSeconds) {
    throw new AppError('TRACK_TOO_LONG', 'Track exceeds max duration');
  }
  setCached(metadataCache, videoId, meta, METADATA_TTL_MS, METADATA_MAX_ENTRIES);
  return meta;
}

function extractEntries(rawJson: string): VideoMetadata[] {
  let data: { entries?: Array<RawEntry | null> };
  try {
    data = JSON.parse(rawJson) as { entries?: Array<RawEntry | null> };
  } catch {
    throw new AppError('EXTRACTION_FAILED', 'Invalid yt-dlp entries JSON');
  }

  const results: VideoMetadata[] = [];
  const seen = new Set<string>();
  for (const entry of data.entries || []) {
    if (!entry?.id || !VIDEO_ID_REGEX.test(entry.id) || seen.has(entry.id)) continue;
    if (entry.is_live === true || entry.live_status === 'is_live') continue;
    const titleLower = (entry.title || '').toLowerCase();
    if (
      titleLower === '[deleted video]' ||
      titleLower === '[private video]' ||
      entry.availability === 'private'
    ) {
      continue;
    }
    const meta = toMeta(entry, entry.id);
    if (meta.durationSeconds > config.maxTrackDurationSeconds) continue;
    seen.add(entry.id);
    results.push(meta);
  }
  return results;
}

export async function fetchPlaylistMetadata(playlistId: string): Promise<VideoMetadata[]> {
  const raw = await runYtDlp(
    [
      '--dump-single-json',
      '--flat-playlist',
      '--playlist-end',
      String(config.maxPlaylistItems),
      `https://www.youtube.com/playlist?list=${playlistId}`,
    ],
    45000
  );
  const results = extractEntries(raw);
  if (results.length === 0) {
    throw new AppError('PLAYLIST_EMPTY', 'No playable tracks found in playlist');
  }
  return results;
}

export async function searchYouTube(query: string, limit = 8): Promise<VideoMetadata[]> {
  const clean = query.trim().slice(0, 120);
  if (!clean) return [];
  const cacheKey = `${limit}:${clean.toLowerCase()}`;
  const cached = getCached(searchCache, cacheKey);
  if (cached) return cached;

  const raw = await runYtDlp(
    ['--dump-single-json', '--flat-playlist', `ytsearch${limit}:${clean}`],
    25000
  );
  const results = extractEntries(raw);
  setCached(searchCache, cacheKey, results, SEARCH_TTL_MS, SEARCH_MAX_ENTRIES);
  for (const item of results) {
    if (item.durationSeconds > 0 && item.durationSeconds <= config.maxTrackDurationSeconds) {
      setCached(metadataCache, item.videoId, item, METADATA_TTL_MS, METADATA_MAX_ENTRIES);
    }
  }
  return results;
}

export async function fetchRelatedTracks(
  videoId: string,
  limit = 10
): Promise<VideoMetadata[]> {
  if (!VIDEO_ID_REGEX.test(videoId)) return [];
  const raw = await runYtDlp(
    [
      '--dump-single-json',
      '--flat-playlist',
      '--yes-playlist',
      '--playlist-end',
      String(limit),
      `https://www.youtube.com/watch?v=${videoId}&list=RD${videoId}`,
    ],
    25000
  );
  return extractEntries(raw).filter((e) => e.videoId !== videoId);
}
