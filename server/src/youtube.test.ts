import assert from 'node:assert/strict';
import test from 'node:test';
import { AppError } from './config.js';
import {
  fetchVideoMetadata,
  isTransientYtDlpError,
  parseYouTubeUrl,
  sanitizeYtDlpError,
} from './youtube.js';

test('isTransientYtDlpError distinguishes transient network failures from permanent ones', () => {
  assert.equal(isTransientYtDlpError('yt-dlp timed out'), true);
  assert.equal(isTransientYtDlpError('ERROR: HTTP Error 429: Too Many Requests'), true);
  assert.equal(isTransientYtDlpError('HTTP Error 503: Service Unavailable'), true);
  assert.equal(isTransientYtDlpError('read ECONNRESET'), true);

  assert.equal(isTransientYtDlpError("Sign in to confirm you're not a bot"), false);
  assert.equal(isTransientYtDlpError('Private video. Sign in if you have been granted access'), false);
  assert.equal(isTransientYtDlpError('yt-dlp unavailable'), false);
});

test('sanitizeYtDlpError redacts cookie paths, proxy credentials, collapses whitespace, and truncates', () => {
  const dirty =
    'ERROR:\n  --cookies /tmp/listen-together/yt-cookies.txt --proxy http://user:secret@proxy.example.com:8080 socks5://u:p@1.2.3.4:1080 ' +
    'x'.repeat(400);
  const clean = sanitizeYtDlpError(dirty);
  assert.equal(clean.includes('\n'), false);
  assert.equal(clean.includes('yt-cookies.txt'), false);
  assert.equal(clean.includes('secret'), false);
  assert.equal(clean.includes('u:p'), false);
  assert.equal(clean.includes('--cookies <redacted>'), true);
  assert.equal(clean.includes('--proxy <redacted>'), true);
  assert.equal(clean.length, 300);
});

test('parseYouTubeUrl parses valid YouTube formats and rejects non-YouTube hosts', () => {
  assert.deepEqual(parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), {
    videoId: 'dQw4w9WgXcQ',
    playlistId: undefined,
    isMixPlaylist: false,
  });
  assert.deepEqual(parseYouTubeUrl('https://youtu.be/dQw4w9WgXcQ'), {
    videoId: 'dQw4w9WgXcQ',
    playlistId: undefined,
    isMixPlaylist: false,
  });
  assert.deepEqual(parseYouTubeUrl('https://youtube.com/shorts/dQw4w9WgXcQ'), {
    videoId: 'dQw4w9WgXcQ',
    playlistId: undefined,
    isMixPlaylist: false,
  });
  assert.deepEqual(parseYouTubeUrl('https://www.youtube.com/playlist?list=PL123456'), {
    videoId: undefined,
    playlistId: 'PL123456',
    isMixPlaylist: false,
  });
  assert.throws(
    () => parseYouTubeUrl('https://evil.example/watch?v=dQw4w9WgXcQ'),
    (err: unknown) => err instanceof AppError && err.errorCode === 'INVALID_URL'
  );
});

test('fetchVideoMetadata rejects invalid video IDs immediately', async () => {
  await assert.rejects(
    () => fetchVideoMetadata('bad-id'),
    (err: unknown) => err instanceof AppError && err.errorCode === 'INVALID_URL'
  );
});
