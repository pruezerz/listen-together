import { nanoid } from 'nanoid';
import type {
  PlaybackSnapshot,
  ReorderAction,
  RoomState,
  TrackAudioStatus,
  TrackItem,
} from '@listen-together/shared';
import { AppError, config } from './config.js';
import type { VideoMetadata } from './youtube.js';

interface InternalRoom extends RoomState {
  hostToken: string;
  lastActivityAt: number;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const HISTORY_LIMIT = 50;

const sanitizeNick = (raw: string, fallback = 'Guest') =>
  raw.trim().slice(0, 24) || fallback;

const emptyPlayback = (): PlaybackSnapshot => ({
  trackId: null,
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  updatedAt: Date.now(),
});

const toPublicRoom = (r: InternalRoom): RoomState => ({
  code: r.code,
  hostClientId: r.hostClientId,
  hostConnected: r.hostConnected,
  hostDisconnectedAt: r.hostDisconnectedAt,
  settings: { ...r.settings },
  currentTrack: r.currentTrack ? { ...r.currentTrack } : null,
  queue: r.queue.map((t) => ({ ...t })),
  history: r.history.map((t) => ({ ...t })),
  members: r.members.map((m) => ({ ...m })),
  playback: { ...r.playback },
  createdAt: r.createdAt,
});

class RoomStore {
  private rooms = new Map<string, InternalRoom>();
  private cleanupTimer: NodeJS.Timeout | null = null;

  startCleanupInterval(): void {
    if (this.cleanupTimer) return;
    this.cleanupTimer = setInterval(() => {
      const ttlMs = config.roomTtlHours * 3600_000;
      const now = Date.now();
      for (const [code, room] of this.rooms.entries()) {
        if (!room.members.some((m) => m.connected) && now - room.lastActivityAt > ttlMs) {
          this.rooms.delete(code);
        }
      }
    }, 15 * 60 * 1000);
    this.cleanupTimer.unref();
  }

  getRoomCount = () => this.rooms.size;

  getRoomSummary(code: string) {
    const room = this.rooms.get(code.trim().toUpperCase());
    return room
      ? { exists: true, memberCount: room.members.filter((m) => m.connected).length }
      : { exists: false, memberCount: 0 };
  }

  getPublicRoom(code: string): RoomState | null {
    const room = this.rooms.get(code.trim().toUpperCase());
    return room ? toPublicRoom(room) : null;
  }

  getProtectedVideoIds(): Set<string> {
    const ids = new Set<string>();
    for (const room of this.rooms.values()) {
      if (room.currentTrack) ids.add(room.currentTrack.videoId);
      for (const t of room.queue) ids.add(t.videoId);
    }
    return ids;
  }

  createRoom(clientId: string, rawNickname: string) {
    let code = '';
    do {
      code = Array.from({ length: 6 }, () =>
        CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]
      ).join('');
    } while (this.rooms.has(code));

    const hostToken = nanoid(24);
    const now = Date.now();
    const room: InternalRoom = {
      code,
      hostToken,
      hostClientId: clientId,
      hostConnected: true,
      hostDisconnectedAt: null,
      settings: { openControl: false, autoPlayRelated: true },
      currentTrack: null,
      queue: [],
      history: [],
      members: [{ clientId, nickname: sanitizeNick(rawNickname, 'Host'), isHost: true, connected: true }],
      playback: emptyPlayback(),
      createdAt: now,
      lastActivityAt: now,
    };
    this.rooms.set(code, room);
    return { room: toPublicRoom(room), hostToken };
  }

  joinRoom(rawCode: string, clientId: string, rawNickname: string, hostToken?: string) {
    const room = this.requireRoom(rawCode);
    room.lastActivityAt = Date.now();

    if (hostToken && hostToken === room.hostToken) {
      room.hostClientId = clientId;
      for (const m of room.members) m.isHost = m.clientId === clientId;
    }

    const isHost = room.hostClientId === clientId;
    if (isHost) {
      room.hostConnected = true;
      room.hostDisconnectedAt = null;
    }

    const nickname = sanitizeNick(rawNickname, isHost ? 'Host' : 'Guest');
    const existing = room.members.find((m) => m.clientId === clientId);
    if (existing) {
      existing.nickname = nickname;
      existing.isHost = isHost;
      existing.connected = true;
    } else {
      room.members.push({ clientId, nickname, isHost, connected: true });
    }
    return { room: toPublicRoom(room), isHost };
  }

  handleDisconnect(code: string, clientId: string): RoomState | null {
    const room = this.rooms.get(code);
    if (!room) return null;
    const member = room.members.find((m) => m.clientId === clientId);
    if (member) member.connected = false;
    if (room.hostClientId === clientId) {
      room.hostConnected = false;
      room.hostDisconnectedAt = Date.now();
    }
    room.lastActivityAt = Date.now();
    return toPublicRoom(room);
  }

  updateNickname(code: string, clientId: string, rawNickname: string) {
    const room = this.requireRoom(code);
    const member = room.members.find((m) => m.clientId === clientId);
    if (!member) throw new AppError('MEMBER_NOT_FOUND', 'Member not in room');
    member.nickname = sanitizeNick(rawNickname, member.nickname);
    room.lastActivityAt = Date.now();
    return { room: toPublicRoom(room), nickname: member.nickname };
  }

  addTracks(
    code: string,
    clientId: string,
    tracks: VideoMetadata[],
    isPlaylist: boolean,
    getStatus: (videoId: string) => TrackAudioStatus
  ) {
    const room = this.requireRoom(code);
    // Human requests always replace any queued Autoplay placeholder
    room.queue = room.queue.filter((q) => !q.isAutoPlay);
    const requesterName = room.members.find((m) => m.clientId === clientId)?.nickname || 'Guest';
    const existingIds = new Set<string>([
      ...(room.currentTrack ? [room.currentTrack.videoId] : []),
      ...room.queue.map((q) => q.videoId),
    ]);

    const addedTracks: TrackItem[] = [];
    let skippedCount = 0;
    const now = Date.now();

    for (const meta of tracks) {
      if (existingIds.has(meta.videoId)) {
        if (!isPlaylist) throw new AppError('DUPLICATE_TRACK', 'Track already playing or queued');
        skippedCount++;
        continue;
      }
      existingIds.add(meta.videoId);
      const item: TrackItem = {
        ...meta,
        id: nanoid(12),
        requestedByClientId: clientId,
        requestedByName: requesterName,
        addedAt: now,
        audioStatus: getStatus(meta.videoId),
      };
      if (!room.currentTrack) {
        room.currentTrack = item;
        room.playback = {
          trackId: item.id,
          isPlaying: true,
          currentTime: 0,
          duration: item.durationSeconds,
          updatedAt: now,
        };
      } else {
        room.queue.push(item);
      }
      addedTracks.push(item);
    }

    if (isPlaylist && addedTracks.length === 0) {
      throw new AppError('DUPLICATE_TRACK', 'All playlist tracks are already queued');
    }
    room.lastActivityAt = now;
    return { room: toPublicRoom(room), addedTracks, skippedCount };
  }

  addAutoPlayTrack(
    code: string,
    meta: VideoMetadata,
    getStatus: (videoId: string) => TrackAudioStatus
  ): RoomState | null {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room || !room.settings.autoPlayRelated || !room.currentTrack || room.queue.length > 0) {
      return null;
    }
    if (room.currentTrack.videoId === meta.videoId) return null;
    room.queue.push({
      ...meta,
      id: nanoid(12),
      requestedByClientId: 'autoplay',
      requestedByName: 'Autoplay',
      addedAt: Date.now(),
      audioStatus: getStatus(meta.videoId),
      isAutoPlay: true,
    });
    return toPublicRoom(room);
  }

  getRecentVideoIds(code: string): Set<string> {
    const room = this.rooms.get(code.trim().toUpperCase());
    const ids = new Set<string>();
    if (!room) return ids;
    if (room.currentTrack) ids.add(room.currentTrack.videoId);
    for (const q of room.queue) ids.add(q.videoId);
    for (const h of room.history.slice(0, 20)) ids.add(h.videoId);
    return ids;
  }

  removeTrack(code: string, clientId: string, trackId: string): RoomState {
    const room = this.requireRoom(code);
    const idx = room.queue.findIndex((t) => t.id === trackId);
    if (idx === -1) return toPublicRoom(room);

    const track = room.queue[idx];
    const allowed =
      room.hostClientId === clientId ||
      room.settings.openControl ||
      track.requestedByClientId === clientId;
    if (!allowed) throw new AppError('FORBIDDEN', 'Not permitted to remove this track');

    room.queue.splice(idx, 1);
    room.lastActivityAt = Date.now();
    return toPublicRoom(room);
  }

  reorderTrack(code: string, clientId: string, trackId: string, action: ReorderAction): RoomState {
    const room = this.requireRoom(code);
    if (room.hostClientId !== clientId && !room.settings.openControl) {
      throw new AppError('FORBIDDEN', 'Only host can reorder queue');
    }
    const idx = room.queue.findIndex((t) => t.id === trackId);
    if (idx === -1) return toPublicRoom(room);

    const [item] = room.queue.splice(idx, 1);
    const target =
      action === 'top' ? 0 : action === 'up' ? Math.max(0, idx - 1) : Math.min(room.queue.length, idx + 1);
    room.queue.splice(target, 0, item);
    room.lastActivityAt = Date.now();
    return toPublicRoom(room);
  }

  advanceTrack(code: string, expectedCurrentTrackId?: string) {
    const room = this.requireRoom(code);
    if (!room.currentTrack) return { room: toPublicRoom(room), advanced: false };
    if (expectedCurrentTrackId && room.currentTrack.id !== expectedCurrentTrackId) {
      return { room: toPublicRoom(room), advanced: false };
    }

    const finished = room.currentTrack;
    room.history = [finished, ...room.history.filter((h) => h.videoId !== finished.videoId)].slice(
      0,
      HISTORY_LIMIT
    );
    const next = room.queue.shift() || null;
    room.currentTrack = next;
    const now = Date.now();
    room.playback = next
      ? { trackId: next.id, isPlaying: true, currentTime: 0, duration: next.durationSeconds, updatedAt: now }
      : emptyPlayback();
    room.lastActivityAt = now;
    return { room: toPublicRoom(room), advanced: true };
  }

  findHistoryTrack = (code: string, historyTrackId: string) =>
    this.rooms.get(code.trim().toUpperCase())?.history.find((h) => h.id === historyTrackId) || null;

  setTrackAudioStatus(
    code: string,
    videoId: string,
    status: TrackAudioStatus,
    errorMessage?: string
  ): RoomState | null {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) return null;
    let changed = false;
    for (const item of [room.currentTrack, ...room.queue]) {
      if (item && item.videoId === videoId && (item.audioStatus !== status || item.audioError !== errorMessage)) {
        item.audioStatus = status;
        item.audioError = errorMessage;
        changed = true;
      }
    }
    return changed ? toPublicRoom(room) : null;
  }

  updatePlayback(code: string, clientId: string, snapshot: PlaybackSnapshot) {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room || room.hostClientId !== clientId) return null;
    room.playback = { ...snapshot, updatedAt: Date.now() };
    room.lastActivityAt = Date.now();
    return { ...room.playback };
  }

  canControlPlayback(code: string, clientId: string): boolean {
    const room = this.requireRoom(code);
    return room.hostClientId === clientId || room.settings.openControl;
  }

  updateSettings(
    code: string,
    clientId: string,
    patch: { openControl?: boolean; autoPlayRelated?: boolean }
  ): RoomState {
    const room = this.requireRoom(code);
    if (room.hostClientId !== clientId) throw new AppError('FORBIDDEN', 'Only host can change settings');
    if (typeof patch.openControl === 'boolean') room.settings.openControl = patch.openControl;
    if (typeof patch.autoPlayRelated === 'boolean') {
      room.settings.autoPlayRelated = patch.autoPlayRelated;
      if (!patch.autoPlayRelated) {
        room.queue = room.queue.filter((q) => !q.isAutoPlay);
      }
    }
    room.lastActivityAt = Date.now();
    return toPublicRoom(room);
  }

  transferHost(code: string, requesterClientId: string, targetClientId: string) {
    const room = this.requireRoom(code);
    const allowed =
      room.hostClientId === requesterClientId ||
      (!room.hostConnected && targetClientId === requesterClientId);
    if (!allowed) throw new AppError('FORBIDDEN', 'Cannot transfer host right now');

    const target = room.members.find((m) => m.clientId === targetClientId);
    if (!target) throw new AppError('MEMBER_NOT_FOUND', 'Target member not found');

    const newHostToken = nanoid(24);
    room.hostToken = newHostToken;
    room.hostClientId = targetClientId;
    room.hostConnected = target.connected;
    room.hostDisconnectedAt = target.connected ? null : Date.now();
    for (const m of room.members) m.isHost = m.clientId === targetClientId;
    room.lastActivityAt = Date.now();
    return { room: toPublicRoom(room), newHostToken, targetClientId };
  }

  private requireRoom(code: string): InternalRoom {
    const room = this.rooms.get(code.trim().toUpperCase());
    if (!room) throw new AppError('ROOM_NOT_FOUND', 'Room not found');
    return room;
  }
}

export const roomStore = new RoomStore();
