export type TrackAudioStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface SearchResultItem {
  videoId: string;
  title: string;
  channel: string;
  durationSeconds: number;
  thumbnailUrl: string;
  url: string;
}

export interface TrackItem {
  id: string;
  videoId: string;
  title: string;
  channel: string;
  durationSeconds: number;
  thumbnailUrl: string;
  url: string;
  requestedByClientId: string;
  requestedByName: string;
  addedAt: number;
  audioStatus: TrackAudioStatus;
  audioError?: string;
  isAutoPlay?: boolean;
}

export interface MemberInfo {
  clientId: string;
  nickname: string;
  isHost: boolean;
  connected: boolean;
}

export interface PlaybackSnapshot {
  trackId: string | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  updatedAt: number;
}

export interface RoomState {
  code: string;
  hostClientId: string;
  hostConnected: boolean;
  hostDisconnectedAt: number | null;
  settings: { openControl: boolean; autoPlayRelated: boolean };
  currentTrack: TrackItem | null;
  queue: TrackItem[];
  history: TrackItem[];
  members: MemberInfo[];
  playback: PlaybackSnapshot;
  createdAt: number;
}

export interface PlaybackCommand {
  type: 'play' | 'pause' | 'toggle' | 'skip' | 'restart' | 'seek';
  value?: number;
}

export type ReorderAction = 'up' | 'down' | 'top';

export type ErrorCode =
  | 'ROOM_NOT_FOUND'
  | 'FORBIDDEN'
  | 'AUTH_REQUIRED'
  | 'ACCESS_DENIED'
  | 'INVALID_URL'
  | 'DUPLICATE_TRACK'
  | 'LIVESTREAM_NOT_SUPPORTED'
  | 'TRACK_TOO_LONG'
  | 'EXTRACTION_FAILED'
  | 'PLAYLIST_EMPTY'
  | 'MEMBER_NOT_FOUND';

export interface UserProfile {
  id: string;
  email: string;
  display_name: string;
  role: 'user' | 'admin';
  access_status: 'pending' | 'active' | 'suspended';
  plan: 'free' | 'pro';
  plan_expires_at: string | null;
}

export type Ack<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; errorCode: ErrorCode; message?: string };

export interface AddTrackResult {
  addedCount: number;
  skippedCount: number;
  addedTracks: TrackItem[];
}

export interface HostTokenNotice {
  hostToken: string;
  roomCode: string;
}

export interface ClientToServerEvents {
  'room:create': (
    payload: { clientId: string; nickname: string; accessToken?: string },
    ack: (res: Ack<{ room: RoomState; hostToken: string }>) => void
  ) => void;
  'room:join': (
    payload: {
      code: string;
      clientId: string;
      nickname: string;
      hostToken?: string;
      accessToken?: string;
    },
    ack: (res: Ack<{ room: RoomState; isHost: boolean }>) => void
  ) => void;
  'room:leave': (payload: { code: string }) => void;
  'track:add': (
    payload: { code: string; url: string; mode: 'single' | 'playlist' },
    ack: (res: Ack<AddTrackResult>) => void
  ) => void;
  'track:remove': (
    payload: { code: string; trackId: string },
    ack: (res: Ack<{ removedId: string }>) => void
  ) => void;
  'track:reorder': (
    payload: { code: string; trackId: string; action: ReorderAction },
    ack: (res: Ack<{ reordered: boolean }>) => void
  ) => void;
  'track:readd_history': (
    payload: { code: string; historyTrackId: string },
    ack: (res: Ack<AddTrackResult>) => void
  ) => void;
  'playback:sync': (payload: { code: string; playback: PlaybackSnapshot }) => void;
  'playback:ended': (payload: { code: string; trackId: string }) => void;
  'playback:command': (
    payload: { code: string; command: PlaybackCommand },
    ack?: (res: Ack<{ executed: boolean }>) => void
  ) => void;
  'settings:update': (
    payload: { code: string; openControl?: boolean; autoPlayRelated?: boolean },
    ack: (res: Ack<{ openControl: boolean; autoPlayRelated: boolean }>) => void
  ) => void;
  'member:nickname': (
    payload: { code: string; nickname: string },
    ack: (res: Ack<{ nickname: string }>) => void
  ) => void;
  'host:transfer': (
    payload: { code: string; targetClientId: string },
    ack: (res: Ack<{ hostClientId: string }>) => void
  ) => void;
  'host:takeover': (
    payload: { code: string },
    ack: (res: Ack<HostTokenNotice>) => void
  ) => void;
}

export interface ServerToClientEvents {
  'room:state': (room: RoomState) => void;
  'playback:updated': (playback: PlaybackSnapshot) => void;
  'playback:execute': (command: PlaybackCommand) => void;
  'host:promoted': (notice: HostTokenNotice) => void;
}
