import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { Server } from 'socket.io';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  UserProfile,
} from '@listen-together/shared';
import { audioCache } from './audioCache.js';
import { AppError, config, getYtDlpCommand, hasFfmpeg, initRuntimeConfig } from './config.js';
import { roomStore } from './roomStore.js';
import { registerSocketHandlers, type SocketData } from './socket.js';
import { extractBearerToken, isAuthEnabled, verifyUserAccess } from './supabase.js';
import { sanitizeYtDlpError, searchYouTube } from './youtube.js';

interface AuthedRequest extends express.Request {
  user?: UserProfile;
}

function requireAuth(allowQueryToken = false): express.RequestHandler {
  return async (req, res, next) => {
    try {
      const token = extractBearerToken(
        req.headers.authorization,
        allowQueryToken ? req.query.token : undefined
      );
      (req as AuthedRequest).user = await verifyUserAccess(token);
      next();
    } catch (err) {
      const status = err instanceof AppError && err.errorCode === 'ACCESS_DENIED' ? 403 : 401;
      const errorCode = err instanceof AppError ? err.errorCode : 'AUTH_REQUIRED';
      res.status(status).json({
        errorCode,
        error: err instanceof Error ? err.message : 'Unauthorized',
      });
    }
  };
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

async function bootstrap(): Promise<void> {
  const ytDlp = await initRuntimeConfig();
  audioCache.init();
  roomStore.startCleanupInterval();

  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    const cmd = getYtDlpCommand();
    res.json({
      ok: true,
      ytDlp: {
        available: cmd.available,
        version: cmd.version,
        supportsJsRuntimes: cmd.supportsJsRuntimes,
        ffmpegAvailable: hasFfmpeg(),
        proxyConfigured: Boolean(config.ytDlpProxy),
      },
      roomsCount: roomStore.getRoomCount(),
      cacheSizeMb: audioCache.getCacheSizeMb(),
    });
  });

  app.get('/api/auth-config', (_req, res) => {
    res.json({
      enabled: isAuthEnabled(),
      supabaseUrl: config.supabaseUrl,
      supabasePublishableKey: config.supabasePublishableKey,
    });
  });

  app.get('/api/rooms/:code', requireAuth(), (req, res) => {
    const code = typeof req.params.code === 'string' ? req.params.code : '';
    const summary = roomStore.getRoomSummary(code);
    if (!summary.exists) {
      res.status(404).json(summary);
      return;
    }
    res.json(summary);
  });

  app.get('/api/search', requireAuth(), async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.status(400).json({ error: 'Missing query' });
      return;
    }
    try {
      const results = await searchYouTube(q, 8);
      res.json({ results });
    } catch (err) {
      const message = err instanceof Error ? sanitizeYtDlpError(err.message) : 'Search failed';
      console.error('[api/search] error:', message);
      res.status(502).json({ error: 'Search failed' });
    }
  });

  // shortcut: query token for <audio> tag since HTMLMediaElement cannot send Authorization headers; upgrade to HttpOnly cookie if proxy URL logging is a concern
  app.get('/api/audio/:videoId', requireAuth(true), async (req, res) => {
    const videoId = typeof req.params.videoId === 'string' ? req.params.videoId : '';
    if (!VIDEO_ID_REGEX.test(videoId)) {
      res.status(400).json({ error: 'Invalid videoId' });
      return;
    }

    try {
      const entry = await audioCache.ensureCached(
        videoId,
        roomStore.getProtectedVideoIds()
      );
      res.setHeader('Content-Type', entry.mimeType);
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.sendFile(entry.filePath);
    } catch (err) {
      const message =
        err instanceof Error ? sanitizeYtDlpError(err.message) : 'Audio extraction failed';
      console.error('[api/audio] error:', message);
      res.status(502).json({ error: 'Audio extraction failed' });
    }
  });

  // Serve built client static assets when present
  const clientDistDir = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io/')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const io = new Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>(httpServer, {
    cors: { origin: '*' },
    pingInterval: 20000,
    pingTimeout: 25000,
  });

  registerSocketHandlers(io);

  httpServer.listen(config.port, '0.0.0.0', () => {
    console.log(
      `[ListenTogether] Server listening on http://0.0.0.0:${config.port} | yt-dlp=${ytDlp.available ? ytDlp.version : 'MISSING'} | cache=${config.audioCacheDir}`
    );
  });
}

bootstrap().catch((err) => {
  console.error('[ListenTogether] Fatal startup error:', err);
  process.exit(1);
});
