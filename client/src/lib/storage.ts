const CLIENT_ID_KEY = 'lt_client_id';
const NICKNAME_KEY = 'lt_nickname';
const HOST_TOKENS_KEY = 'lt_host_tokens';
const RECENT_ROOM_KEY = 'lt_recent_room';

function randomId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getOrCreateClientId(): string {
  let id = localStorage.getItem(CLIENT_ID_KEY);
  if (!id) {
    id = randomId();
    localStorage.setItem(CLIENT_ID_KEY, id);
  }
  return id;
}

export function getSavedNickname(): string {
  const saved = localStorage.getItem(NICKNAME_KEY);
  if (saved && saved.trim()) return saved.trim();
  const generated = `Listener-${Math.floor(100 + Math.random() * 900)}`;
  localStorage.setItem(NICKNAME_KEY, generated);
  return generated;
}

export function saveNickname(nickname: string): void {
  const clean = nickname.trim().slice(0, 24);
  if (clean) {
    localStorage.setItem(NICKNAME_KEY, clean);
  }
}

export function getHostToken(roomCode: string): string | undefined {
  try {
    const raw = localStorage.getItem(HOST_TOKENS_KEY);
    if (!raw) return undefined;
    const map = JSON.parse(raw) as Record<string, string>;
    return map[roomCode.toUpperCase()];
  } catch {
    return undefined;
  }
}

export function saveHostToken(roomCode: string, token: string): void {
  try {
    const raw = localStorage.getItem(HOST_TOKENS_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[roomCode.toUpperCase()] = token;
    localStorage.setItem(HOST_TOKENS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getRecentRoom(): string | null {
  return localStorage.getItem(RECENT_ROOM_KEY);
}

export function saveRecentRoom(code: string): void {
  localStorage.setItem(RECENT_ROOM_KEY, code.toUpperCase());
}
