import type { Server, Socket } from 'socket.io';
import type {
  Ack,
  ClientToServerEvents,
  ErrorCode,
  RoomState,
  ServerToClientEvents,
  UserProfile,
} from '@listen-together/shared';
import { audioCache } from './audioCache.js';
import { AppError } from './config.js';
import { roomStore } from './roomStore.js';
import { verifyHostAccess, verifyUserAccess } from './supabase.js';
import {
  fetchPlaylistMetadata,
  fetchRelatedTracks,
  fetchVideoMetadata,
  parseYouTubeUrl,
  sanitizeYtDlpError,
} from './youtube.js';

export interface SocketData {
  user: UserProfile;
  accessToken: string;
}

type TypedIO = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

interface SocketSession {
  code: string;
  clientId: string;
}

const socketSessions = new Map<string, SocketSession>();
const autoPlayInFlight = new Set<string>();

function ensureAutoPlayQueued(io: TypedIO, room: RoomState): void {
  if (!room.settings.autoPlayRelated || !room.currentTrack || room.queue.length > 0) return;
  if (autoPlayInFlight.has(room.code)) return;

  const seedVideoId = room.currentTrack.videoId;
  autoPlayInFlight.add(room.code);
  void fetchRelatedTracks(seedVideoId, 10)
    .then((candidates) => {
      const recentIds = roomStore.getRecentVideoIds(room.code);
      const pick = candidates.find((c) => !recentIds.has(c.videoId)) || candidates[0];
      if (!pick) return;
      const updated = roomStore.addAutoPlayTrack(room.code, pick, (vid) =>
        audioCache.getStatus(vid)
      );
      if (updated) {
        io.to(room.code).emit('room:state', updated);
        prefetchRoomAudio(io, updated);
      }
    })
    .catch(() => {
      // ignore background autoplay lookup errors
    })
    .finally(() => {
      autoPlayInFlight.delete(room.code);
    });
}

function toError(err: unknown): { errorCode: ErrorCode; message: string } {
  if (err instanceof AppError && err.errorCode !== 'EXTRACTION_FAILED') {
    return { errorCode: err.errorCode, message: err.message };
  }
  const raw = err instanceof Error ? err.message : String(err);
  console.error('[socket] error:', sanitizeYtDlpError(raw));
  return {
    errorCode: 'EXTRACTION_FAILED',
    message: 'Extraction failed',
  };
}

function prefetchRoomAudio(io: TypedIO, room: RoomState): void {
  for (const track of [room.currentTrack, room.queue[0]]) {
    if (!track) continue;
    const status = audioCache.getStatus(track.videoId);
    const updated = roomStore.setTrackAudioStatus(
      room.code,
      track.videoId,
      status === 'idle' ? 'loading' : status
    );
    if (updated) io.to(room.code).emit('room:state', updated);
    if (status !== 'idle') continue;

    void audioCache
      .ensureCached(track.videoId, roomStore.getProtectedVideoIds())
      .then(() => {
        const ready = roomStore.setTrackAudioStatus(room.code, track.videoId, 'ready');
        if (ready) io.to(room.code).emit('room:state', ready);
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : 'Audio fetch failed';
        console.error(`[socket] prefetch failed for ${track.videoId}:`, sanitizeYtDlpError(msg));
        const failed = roomStore.setTrackAudioStatus(
          room.code,
          track.videoId,
          'error',
          'Audio fetch failed'
        );
        if (failed) io.to(room.code).emit('room:state', failed);
      });
  }
}

function findHostSocketId(io: TypedIO, roomCode: string, hostClientId: string): string | null {
  const roomSockets = io.sockets.adapter.rooms.get(roomCode);
  if (!roomSockets) return null;
  for (const sockId of roomSockets) {
    const s = socketSessions.get(sockId);
    if (s && s.code === roomCode && s.clientId === hostClientId) return sockId;
  }
  return null;
}

function leaveCurrentRoom(io: TypedIO, socket: TypedSocket): void {
  const existing = socketSessions.get(socket.id);
  if (!existing) return;
  socket.leave(existing.code);
  socketSessions.delete(socket.id);

  const stillConnected = Array.from(socketSessions.values()).some(
    (s) => s.code === existing.code && s.clientId === existing.clientId
  );
  if (!stillConnected) {
    const updated = roomStore.handleDisconnect(existing.code, existing.clientId);
    if (updated) io.to(existing.code).emit('room:state', updated);
  }
}

function withSession<P extends { code: string }, R>(
  socket: TypedSocket,
  payload: P,
  ack: ((res: Ack<R>) => void) | undefined,
  fn: (session: SocketSession) => Promise<R> | R
): void {
  const session = socketSessions.get(socket.id);
  const code = (payload.code || '').trim().toUpperCase();
  if (!session || session.code !== code) {
    ack?.({ ok: false, errorCode: 'ROOM_NOT_FOUND', message: 'Join room first' });
    return;
  }
  Promise.resolve()
    .then(() => fn(session))
    .then((data) => ack?.({ ok: true, data }))
    .catch((err) => ack?.({ ok: false, ...toError(err) }));
}

export function registerSocketHandlers(io: TypedIO): void {
  io.use(async (socket, next) => {
    try {
      const token =
        typeof socket.handshake.auth?.token === 'string'
          ? socket.handshake.auth.token
          : undefined;
      const profile = await verifyUserAccess(token);
      socket.data.user = profile;
      socket.data.accessToken = token!;
      next();
    } catch (err) {
      next(new Error(err instanceof AppError ? err.errorCode : 'AUTH_REQUIRED'));
    }
  });

  io.on('connection', (socket) => {
    socket.on('room:create', async (payload, ack) => {
      try {
        const token = payload.accessToken || socket.data.accessToken;
        const profile = await verifyHostAccess(token);
        socket.data.user = profile;
        if (token) socket.data.accessToken = token;
        leaveCurrentRoom(io, socket);
        const { room, hostToken } = roomStore.createRoom(payload.clientId, payload.nickname);
        socketSessions.set(socket.id, { code: room.code, clientId: payload.clientId });
        socket.join(room.code);
        ack({ ok: true, data: { room, hostToken } });
      } catch (err) {
        ack({ ok: false, ...toError(err) });
      }
    });

    socket.on('room:join', async (payload, ack) => {
      try {
        const token = payload.accessToken || socket.data.accessToken;
        const profile = await verifyUserAccess(token);
        socket.data.user = profile;
        if (token) socket.data.accessToken = token;
        leaveCurrentRoom(io, socket);
        const { room, isHost } = roomStore.joinRoom(
          payload.code,
          payload.clientId,
          payload.nickname,
          payload.hostToken
        );
        socketSessions.set(socket.id, { code: room.code, clientId: payload.clientId });
        socket.join(room.code);
        ack({ ok: true, data: { room, isHost } });
        socket.to(room.code).emit('room:state', room);
        prefetchRoomAudio(io, room);
      } catch (err) {
        ack({ ok: false, ...toError(err) });
      }
    });

    socket.on('room:leave', () => leaveCurrentRoom(io, socket));

    socket.on('track:add', (payload, ack) =>
      withSession(socket, payload, ack, async (session) => {
        const parsed = parseYouTubeUrl(payload.url);
        const isPlaylist =
          Boolean(parsed.playlistId) && (payload.mode === 'playlist' || !parsed.videoId);
        const tracks =
          isPlaylist && parsed.playlistId
            ? await fetchPlaylistMetadata(parsed.playlistId)
            : [await fetchVideoMetadata(parsed.videoId!)];

        const { room, addedTracks, skippedCount } = roomStore.addTracks(
          session.code,
          session.clientId,
          tracks,
          isPlaylist,
          (vid) => audioCache.getStatus(vid)
        );
        io.to(session.code).emit('room:state', room);
        prefetchRoomAudio(io, room);
        ensureAutoPlayQueued(io, room);
        return { addedCount: addedTracks.length, skippedCount, addedTracks };
      })
    );

    socket.on('track:remove', (payload, ack) =>
      withSession(socket, payload, ack, (session) => {
        const room = roomStore.removeTrack(session.code, session.clientId, payload.trackId);
        io.to(session.code).emit('room:state', room);
        prefetchRoomAudio(io, room);
        ensureAutoPlayQueued(io, room);
        return { removedId: payload.trackId };
      })
    );

    socket.on('track:reorder', (payload, ack) =>
      withSession(socket, payload, ack, (session) => {
        const room = roomStore.reorderTrack(
          session.code,
          session.clientId,
          payload.trackId,
          payload.action
        );
        io.to(session.code).emit('room:state', room);
        prefetchRoomAudio(io, room);
        return { reordered: true };
      })
    );

    socket.on('track:readd_history', (payload, ack) =>
      withSession(socket, payload, ack, (session) => {
        const found = roomStore.findHistoryTrack(session.code, payload.historyTrackId);
        if (!found) throw new AppError('INVALID_URL', 'Track not found in history');

        const { room, addedTracks, skippedCount } = roomStore.addTracks(
          session.code,
          session.clientId,
          [
            {
              videoId: found.videoId,
              title: found.title,
              channel: found.channel,
              durationSeconds: found.durationSeconds,
              thumbnailUrl: found.thumbnailUrl,
              url: found.url,
            },
          ],
          false,
          (vid) => audioCache.getStatus(vid)
        );
        io.to(session.code).emit('room:state', room);
        prefetchRoomAudio(io, room);
        ensureAutoPlayQueued(io, room);
        return { addedCount: addedTracks.length, skippedCount, addedTracks };
      })
    );

    socket.on('playback:sync', (payload) => {
      const session = socketSessions.get(socket.id);
      if (!session || session.code !== payload.code.toUpperCase()) return;
      const updated = roomStore.updatePlayback(session.code, session.clientId, payload.playback);
      if (updated) socket.to(session.code).emit('playback:updated', updated);
    });

    socket.on('playback:ended', (payload) => {
      const session = socketSessions.get(socket.id);
      if (!session || session.code !== payload.code.toUpperCase()) return;
      const current = roomStore.getPublicRoom(session.code);
      if (!current || current.hostClientId !== session.clientId) return;
      const { room, advanced } = roomStore.advanceTrack(session.code, payload.trackId);
      if (advanced) {
        io.to(session.code).emit('room:state', room);
        prefetchRoomAudio(io, room);
        ensureAutoPlayQueued(io, room);
      }
    });

    socket.on('playback:command', (payload, ack) =>
      withSession(socket, payload, ack, (session) => {
        if (!roomStore.canControlPlayback(session.code, session.clientId)) {
          throw new AppError('FORBIDDEN', 'Host control only');
        }
        const room = roomStore.getPublicRoom(session.code);
        if (!room) throw new AppError('ROOM_NOT_FOUND', 'Room not found');

        if (payload.command.type === 'skip') {
          const { room: nextRoom, advanced } = roomStore.advanceTrack(
            session.code,
            room.currentTrack?.id
          );
          if (advanced) {
            io.to(session.code).emit('room:state', nextRoom);
            prefetchRoomAudio(io, nextRoom);
            ensureAutoPlayQueued(io, nextRoom);
          }
          return { executed: true };
        }

        const hostSocketId = findHostSocketId(io, session.code, room.hostClientId);
        if (hostSocketId) io.to(hostSocketId).emit('playback:execute', payload.command);
        return { executed: Boolean(hostSocketId) };
      })
    );

    socket.on('settings:update', (payload, ack) =>
      withSession(socket, payload, ack, (session) => {
        const room = roomStore.updateSettings(session.code, session.clientId, {
          openControl: payload.openControl,
          autoPlayRelated: payload.autoPlayRelated,
        });
        io.to(session.code).emit('room:state', room);
        ensureAutoPlayQueued(io, room);
        return room.settings;
      })
    );

    socket.on('member:nickname', (payload, ack) =>
      withSession(socket, payload, ack, (session) => {
        const { room, nickname } = roomStore.updateNickname(
          session.code,
          session.clientId,
          payload.nickname
        );
        io.to(session.code).emit('room:state', room);
        return { nickname };
      })
    );

    socket.on('host:transfer', (payload, ack) =>
      withSession(socket, payload, ack, (session) => {
        const { room, newHostToken, targetClientId } = roomStore.transferHost(
          session.code,
          session.clientId,
          payload.targetClientId
        );
        for (const [sockId, sess] of socketSessions.entries()) {
          if (sess.code === session.code && sess.clientId === targetClientId) {
            io.to(sockId).emit('host:promoted', { hostToken: newHostToken, roomCode: session.code });
          }
        }
        io.to(session.code).emit('room:state', room);
        return { hostClientId: targetClientId };
      })
    );

    socket.on('host:takeover', (payload, ack) =>
      withSession(socket, payload, ack, (session) => {
        const { room, newHostToken } = roomStore.transferHost(
          session.code,
          session.clientId,
          session.clientId
        );
        io.to(session.code).emit('room:state', room);
        return { hostToken: newHostToken, roomCode: session.code };
      })
    );

    socket.on('disconnect', () => leaveCurrentRoom(io, socket));
  });
}
