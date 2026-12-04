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
} from '@listen-together/shared';
import { audioCache } from './audioCache.js';
import { config, getYtDlpCommand, initRuntimeConfig } from './config.js';
import { roomStore } from './roomStore.js';
import { registerSocketHandlers } from './socket.js';
import { isAuthEnabled } from './supabase.js';
import { searchYouTube } from './youtube.js';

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

  app.get('/api/rooms/:code', (req, res) => {
    const summary = roomStore.getRoomSummary(req.params.code);
    if (!summary.exists) {
      res.status(404).json(summary);
      return;
    }
    res.json(summary);
  });

  app.get('/api/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.status(400).json({ error: 'Missing query' });
      return;
    }
    try {
      const results = await searchYouTube(q, 8);
      res.json({ results });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Search failed';
      res.status(502).json({ error: message });
    }
  });

  app.get('/api/audio/:videoId', async (req, res) => {
    const { videoId } = req.params;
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
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.sendFile(entry.filePath);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Audio extraction failed';
      res.status(502).json({ error: message });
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
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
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
