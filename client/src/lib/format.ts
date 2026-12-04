export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '0:00';
  const s = Math.floor(totalSeconds);
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function extractRoomCodeInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/\/room\/([A-Za-z0-9]{4,8})/i);
  if (match?.[1]) {
    return match[1].toUpperCase();
  }
  return trimmed.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6);
}

export interface InspectUrlResult {
  valid: boolean;
  hasVideo: boolean;
  hasPlaylist: boolean;
  isMixPlaylist: boolean;
}

const YT_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
]);

export function inspectYouTubeUrl(rawUrl: string): InspectUrlResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, hasVideo: false, hasPlaylist: false, isMixPlaylist: false };
  }
  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.toLowerCase();
    if (!YT_HOSTS.has(host)) {
      return { valid: false, hasVideo: false, hasPlaylist: false, isMixPlaylist: false };
    }
    let hasVideo = false;
    if (host === 'youtu.be' || host === 'www.youtu.be') {
      const seg = parsed.pathname.split('/').filter(Boolean)[0];
      hasVideo = Boolean(seg && /^[a-zA-Z0-9_-]{11}$/.test(seg));
    } else {
      const v = parsed.searchParams.get('v');
      const parts = parsed.pathname.split('/').filter(Boolean);
      hasVideo = Boolean(
        (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) ||
          (parts.length >= 2 &&
            (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') &&
            /^[a-zA-Z0-9_-]{11}$/.test(parts[1]))
      );
    }

    const list = parsed.searchParams.get('list');
    const hasPlaylist = Boolean(list && /^[a-zA-Z0-9_-]+$/.test(list));
    const isMixPlaylist = Boolean(list && list.startsWith('RD'));

    return {
      valid: hasVideo || hasPlaylist,
      hasVideo,
      hasPlaylist,
      isMixPlaylist,
    };
  } catch {
    return { valid: false, hasVideo: false, hasPlaylist: false, isMixPlaylist: false };
  }
}

export function getInitial(name: string): string {
  const clean = name.trim();
  if (!clean) return '?';
  const match = clean.match(/[ก-ฮA-Za-z0-9]/);
  return (match?.[0] || clean[0]).toUpperCase();
}
