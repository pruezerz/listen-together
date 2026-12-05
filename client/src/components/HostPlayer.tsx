import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Car,
  Loader2,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Shield,
  ShieldOff,
  SkipForward,
  X,
} from 'lucide-react';
import type { PlaybackCommand, RoomState, TrackItem } from '@listen-together/shared';
import { useI18n } from '../i18n';
import { formatDuration } from '../lib/format';
import { getSocket } from '../lib/socket';
import { getAccessToken } from '../lib/supabase';

const audioSrc = (videoId: string): string => {
  const token = getAccessToken();
  return token
    ? `/api/audio/${videoId}?token=${encodeURIComponent(token)}`
    : `/api/audio/${videoId}`;
};

interface HostPlayerProps {
  room: RoomState;
  carModeOpen: boolean;
  onCloseCarMode: () => void;
  onOpenCarMode: () => void;
}

export const HostPlayer: React.FC<HostPlayerProps> = ({
  room,
  carModeOpen,
  onCloseCarMode,
  onOpenCarMode,
}) => {
  const { t } = useI18n();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const currentTrackRef = useRef<TrackItem | null>(room.currentTrack);
  const queueRef = useRef<TrackItem[]>(room.queue);
  const activeVideoIdRef = useRef<string | null>(null);
  const activeTrackIdRef = useRef<string | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const lastSyncSentRef = useRef<number>(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [isBuffering, setIsBuffering] = useState(false);
  const [wakeLockEnabled, setWakeLockEnabled] = useState(true);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [carDimmed, setCarDimmed] = useState(false);
  const wakeLockSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;

  currentTrackRef.current = room.currentTrack;
  queueRef.current = room.queue;

  const emitPlaybackSync = useCallback(
    (force = false) => {
      const now = Date.now();
      if (!force && now - lastSyncSentRef.current < 900) return;
      lastSyncSentRef.current = now;
      const audio = audioRef.current;
      const track = currentTrackRef.current;
      getSocket().emit('playback:sync', {
        code: room.code,
        playback: {
          trackId: track?.id ?? null,
          isPlaying: audio ? !audio.paused && !audio.ended : false,
          currentTime: audio ? audio.currentTime || 0 : 0,
          duration:
            audio && Number.isFinite(audio.duration) && audio.duration > 0
              ? audio.duration
              : track?.durationSeconds || 0,
          updatedAt: now,
        },
      });
    },
    [room.code]
  );

  const safePlay = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      await audio.play();
      setAutoplayBlocked(false);
      setAudioError(null);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        setAutoplayBlocked(true);
      }
    }
  }, []);

  const loadAndPlayTrack = useCallback(
    (track: TrackItem) => {
      const audio = audioRef.current;
      if (!audio) return;
      activeVideoIdRef.current = track.videoId;
      activeTrackIdRef.current = track.id;
      setAudioError(null);
      setIsBuffering(true);
      setCurrentTime(0);
      setDuration(track.durationSeconds || 0);
      audio.src = audioSrc(track.videoId);
      audio.load();
      void safePlay();
    },
    [safePlay]
  );

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const track = room.currentTrack;
    if (!track) {
      activeVideoIdRef.current = null;
      activeTrackIdRef.current = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      setAudioError(null);
      setIsBuffering(false);
      emitPlaybackSync(true);
      return;
    }

    if (activeVideoIdRef.current === track.videoId && activeTrackIdRef.current === track.id) {
      return;
    }
    if (activeVideoIdRef.current === track.videoId) {
      activeTrackIdRef.current = track.id;
      return;
    }
    loadAndPlayTrack(track);
  }, [room.currentTrack, loadAndPlayTrack, emitPlaybackSync]);

  const handleTogglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrackRef.current) return;
    if (audio.paused) void safePlay();
    else audio.pause();
  }, [safePlay]);

  const handleRestart = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrackRef.current) return;
    audio.currentTime = 0;
    void safePlay();
    emitPlaybackSync(true);
  }, [safePlay, emitPlaybackSync]);

  const handleSkip = useCallback(() => {
    if (!currentTrackRef.current) return;
    getSocket().emit('playback:command', {
      code: room.code,
      command: { type: 'skip' },
    });
  }, [room.code]);

  useEffect(() => {
    const socket = getSocket();
    const onExecute = (cmd: PlaybackCommand) => {
      const audio = audioRef.current;
      if (!audio) return;
      if (cmd.type === 'play') void safePlay();
      else if (cmd.type === 'pause') audio.pause();
      else if (cmd.type === 'toggle') handleTogglePlay();
      else if (cmd.type === 'restart') handleRestart();
      else if (cmd.type === 'skip') handleSkip();
      else if (cmd.type === 'seek' && typeof cmd.value === 'number' && Number.isFinite(cmd.value)) {
        audio.currentTime = Math.max(0, cmd.value);
        emitPlaybackSync(true);
      }
    };
    socket.on('playback:execute', onExecute);
    return () => {
      socket.off('playback:execute', onExecute);
    };
  }, [safePlay, handleTogglePlay, handleRestart, handleSkip, emitPlaybackSync]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const track = room.currentTrack;
    if (!track) {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = 'none';
      return;
    }

    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: `${track.channel} · ${track.requestedByName}`,
      album: 'listentogether',
      artwork: [{ src: track.thumbnailUrl, sizes: '480x360', type: 'image/jpeg' }],
    });
    navigator.mediaSession.setActionHandler('play', () => void safePlay());
    navigator.mediaSession.setActionHandler('pause', () => audioRef.current?.pause());
    navigator.mediaSession.setActionHandler('nexttrack', handleSkip);
    navigator.mediaSession.setActionHandler('previoustrack', handleRestart);
    navigator.mediaSession.setActionHandler('seekto', (details) => {
      if (audioRef.current && typeof details.seekTime === 'number') {
        audioRef.current.currentTime = details.seekTime;
        emitPlaybackSync(true);
      }
    });
    navigator.mediaSession.setActionHandler('seekbackward', (details) => {
      if (audioRef.current) {
        audioRef.current.currentTime = Math.max(0, audioRef.current.currentTime - (details.seekOffset || 10));
        emitPlaybackSync(true);
      }
    });
    navigator.mediaSession.setActionHandler('seekforward', (details) => {
      if (audioRef.current) {
        audioRef.current.currentTime += details.seekOffset || 10;
        emitPlaybackSync(true);
      }
    });
  }, [room.currentTrack, safePlay, handleSkip, handleRestart, emitPlaybackSync]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.playbackState = !room.currentTrack
      ? 'none'
      : isPlaying
        ? 'playing'
        : 'paused';
  }, [isPlaying, room.currentTrack]);

  const requestWakeLock = useCallback(async () => {
    if (!wakeLockSupported || !wakeLockEnabled || wakeLockRef.current) return;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
      sentinel.addEventListener('release', () => {
        wakeLockRef.current = null;
        setWakeLockActive(false);
      });
    } catch {
      setWakeLockActive(false);
    }
  }, [wakeLockSupported, wakeLockEnabled]);

  useEffect(() => {
    if (!wakeLockEnabled) {
      void wakeLockRef.current?.release();
      wakeLockRef.current = null;
      setWakeLockActive(false);
      return;
    }
    void requestWakeLock();
    const onVis = () => {
      if (document.visibilityState === 'visible' && wakeLockEnabled) void requestWakeLock();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      void wakeLockRef.current?.release();
      wakeLockRef.current = null;
    };
  }, [wakeLockEnabled, requestWakeLock]);

  const handleEnded = () => {
    const finished = currentTrackRef.current;
    const next = queueRef.current[0];
    const audio = audioRef.current;

    if (next && audio) {
      // Swap src synchronously inside onEnded so iOS/Android keeps background audio alive
      activeVideoIdRef.current = next.videoId;
      activeTrackIdRef.current = next.id;
      setAudioError(null);
      setIsBuffering(true);
      audio.src = audioSrc(next.videoId);
      audio.load();
      void safePlay();
    } else {
      setIsPlaying(false);
    }

    if (finished) {
      getSocket().emit('playback:ended', { code: room.code, trackId: finished.id });
    }
  };

  const track = room.currentTrack;
  const effectiveDuration = duration > 0 ? duration : track?.durationSeconds || 0;
  const pct = effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;

  return (
    <>
      <audio
        ref={audioRef}
        preload="auto"
        playsInline
        onPlay={() => {
          setIsPlaying(true);
          setAutoplayBlocked(false);
          emitPlaybackSync(true);
        }}
        onPause={() => {
          setIsPlaying(false);
          emitPlaybackSync(true);
        }}
        onWaiting={() => setIsBuffering(true)}
        onCanPlay={() => setIsBuffering(false)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
          emitPlaybackSync(true);
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          setCurrentTime(el.currentTime || 0);
          if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
          if ('mediaSession' in navigator && 'setPositionState' in navigator.mediaSession) {
            try {
              if (Number.isFinite(el.duration) && el.duration > 0) {
                navigator.mediaSession.setPositionState({
                  duration: el.duration,
                  playbackRate: el.playbackRate || 1,
                  position: Math.min(el.currentTime || 0, el.duration),
                });
              }
            } catch {
              // ignore Safari position state errors
            }
          }
          emitPlaybackSync(false);
        }}
        onEnded={handleEnded}
        onError={() => {
          setIsBuffering(false);
          setIsPlaying(false);
          setAudioError(t('audioErrorTitle'));
        }}
      />

      {carModeOpen && (
        <div className="fixed inset-0 z-50 bg-[#0B0B0B] text-white flex flex-col justify-between p-5 sm:p-8 select-none">
          {carDimmed && (
            <button
              type="button"
              onClick={() => setCarDimmed(false)}
              className="fixed inset-0 z-50 bg-black/95 flex flex-col items-center justify-center gap-3 text-[#A3A3A3] cursor-pointer"
            >
              <Moon className="w-10 h-10" />
              <span className="text-sm">{t('tapAnywhereUndim')}</span>
            </button>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-[#A3A3A3]">
              {wakeLockActive ? t('wakeLockOn') : t('carModeTitle')}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCarDimmed(true)}
                className="inline-flex items-center gap-1.5 px-4 h-11 rounded-[12px] bg-[#1C1C1C] border border-[#404040] text-sm text-white hover:border-white cursor-pointer"
              >
                <Moon className="w-4 h-4" />
                <span>{t('dimScreen')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCarDimmed(false);
                  onCloseCarMode();
                }}
                className="inline-flex items-center gap-1.5 px-4 h-11 rounded-[12px] bg-[#1C1C1C] border border-[#404040] text-sm text-white hover:border-white cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>{t('exitCarMode')}</span>
              </button>
            </div>
          </div>

          <div className="flex-1 flex flex-col items-center justify-center text-center max-w-lg mx-auto w-full py-6">
            {track ? (
              <>
                <h2 className="text-[28px] sm:text-[34px] font-semibold leading-tight tracking-[-0.02em] text-white line-clamp-2 mb-2">
                  {track.title}
                </h2>
                <p className="text-[#A3A3A3] text-base mb-8">
                  {track.channel} · {track.isAutoPlay ? t('autoPlayBadge') : t('addedByLabel', { name: track.requestedByName })}
                </p>
                <div className="w-full max-w-md mb-10">
                  <div className="h-1 w-full rounded-full bg-[#404040] overflow-hidden">
                    <div
                      className="h-full bg-white transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-sm text-[#A3A3A3] mt-2 tabular-nums">
                    <span>{formatDuration(currentTime)}</span>
                    <span>{formatDuration(effectiveDuration)}</span>
                  </div>
                </div>
                <div className="flex items-center justify-center gap-6 sm:gap-8">
                  <button
                    type="button"
                    onClick={handleRestart}
                    aria-label={t('restart')}
                    className="w-16 h-16 rounded-full bg-[#1C1C1C] border border-[#404040] hover:border-white active:scale-95 flex items-center justify-center text-white cursor-pointer"
                  >
                    <RotateCcw className="w-7 h-7" />
                  </button>
                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    aria-label={isPlaying ? t('pause') : t('play')}
                    className="w-24 h-24 rounded-full bg-white hover:bg-[#E5E5E5] active:scale-95 flex items-center justify-center text-[#0B0B0B] cursor-pointer"
                  >
                    {isPlaying ? (
                      <Pause className="w-10 h-10 fill-current" />
                    ) : (
                      <Play className="w-10 h-10 fill-current ml-1" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleSkip}
                    aria-label={t('skipTrack')}
                    className="w-16 h-16 rounded-full bg-[#1C1C1C] border border-[#404040] hover:border-white active:scale-95 flex items-center justify-center text-white cursor-pointer"
                  >
                    <SkipForward className="w-7 h-7" />
                  </button>
                </div>
              </>
            ) : (
              <div className="text-[#A3A3A3]">
                <p className="text-2xl font-semibold text-white mb-2">{t('nothingPlaying')}</p>
                <p className="text-sm">{t('nothingPlayingHint')}</p>
              </div>
            )}
          </div>

          <div className="rounded-[14px] bg-[#1C1C1C] px-4 py-3.5 max-w-lg mx-auto w-full flex items-center justify-between gap-3">
            <span className="text-sm text-[#A3A3A3] shrink-0">{t('upNext')}</span>
            {room.queue[0] ? (
              <span className="text-sm font-semibold text-white truncate">
                {room.queue[0].title} · <span className="font-normal text-[#A3A3A3]">{room.queue[0].requestedByName}</span>
              </span>
            ) : (
              <span className="text-sm text-[#A3A3A3]">{t('noUpNext')}</span>
            )}
          </div>
        </div>
      )}

      {/* Inverted White Now Playing Card */}
      <section className="rounded-[20px] bg-white text-[#0B0B0B] p-6 flex flex-col gap-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[14px] text-[#525252]">
            <span>{t('nowPlaying')}</span>
            {track && (isBuffering || track.audioStatus === 'loading') && (
              <span className="inline-flex items-center gap-1 text-xs">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {t('loadingAudio')}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {wakeLockSupported && (
              <button
                type="button"
                onClick={() => setWakeLockEnabled((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border transition-colors cursor-pointer ${
                  wakeLockEnabled
                    ? 'bg-[#0B0B0B] border-[#0B0B0B] text-white'
                    : 'bg-transparent border-[#E5E5E5] text-[#525252]'
                }`}
              >
                {wakeLockEnabled ? <Shield className="w-3 h-3" /> : <ShieldOff className="w-3 h-3" />}
                <span>{wakeLockEnabled ? t('wakeLockOn') : t('wakeLockOff')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenCarMode}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#E5E5E5] hover:border-[#0B0B0B] text-xs font-medium text-[#0B0B0B] transition-colors cursor-pointer"
            >
              <Car className="w-3.5 h-3.5" />
              <span>{t('carModeBtn')}</span>
            </button>
          </div>
        </div>

        {autoplayBlocked && track && (
          <button
            type="button"
            onClick={() => void safePlay()}
            className="w-full rounded-[14px] bg-[#0B0B0B] text-white p-4 flex items-center gap-3 text-left cursor-pointer"
          >
            <div className="w-10 h-10 rounded-full bg-white text-[#0B0B0B] flex items-center justify-center shrink-0">
              <Play className="w-5 h-5 fill-current ml-0.5" />
            </div>
            <div>
              <div className="font-semibold text-base">{t('tapToUnlockAudio')}</div>
              <div className="text-xs text-[#A3A3A3]">{t('tapToUnlockHint')}</div>
            </div>
          </button>
        )}

        {audioError && track && (
          <div className="rounded-[14px] bg-[#0B0B0B] text-white p-3.5 flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm">{audioError}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => loadAndPlayTrack(track)}
                className="px-3 py-1.5 rounded-lg bg-[#1C1C1C] border border-[#404040] text-xs font-medium cursor-pointer"
              >
                {t('retryAudio')}
              </button>
              <button
                type="button"
                onClick={handleSkip}
                className="px-3 py-1.5 rounded-lg bg-white text-[#0B0B0B] text-xs font-semibold cursor-pointer"
              >
                {t('skipTrack')}
              </button>
            </div>
          </div>
        )}

        {track ? (
          <>
            <div className="flex flex-col gap-1">
              <h2 className="text-[28px] font-semibold tracking-[-0.02em] leading-[1.2] text-[#0B0B0B] line-clamp-2">
                {track.title}
              </h2>
              <p className="text-[16px] text-[#525252] truncate">
                {track.channel} · {track.isAutoPlay ? t('autoPlayBadge') : t('addedByLabel', { name: track.requestedByName })}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <input
                type="range"
                min={0}
                max={effectiveDuration || 1}
                value={Math.min(currentTime, effectiveDuration || 1)}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setCurrentTime(val);
                  if (audioRef.current) {
                    audioRef.current.currentTime = val;
                    emitPlaybackSync(true);
                  }
                }}
                style={{
                  background: `linear-gradient(to right, #0B0B0B ${pct}%, #E5E5E5 0%)`,
                }}
                className="w-full player-slider rounded-full"
              />
              <div className="flex justify-between text-[14px] text-[#525252] tabular-nums">
                <span>{formatDuration(currentTime)}</span>
                <span>{formatDuration(effectiveDuration)}</span>
              </div>
            </div>

            <div className="flex items-center justify-center gap-5 pt-1">
              <button
                type="button"
                onClick={handleRestart}
                title={t('restart')}
                className="w-14 h-14 rounded-full border-[1.5px] border-[#E5E5E5] hover:border-[#0B0B0B] flex items-center justify-center text-[#0B0B0B] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={handleTogglePlay}
                aria-label={isPlaying ? t('pause') : t('play')}
                className="w-16 h-16 rounded-full bg-[#0B0B0B] hover:opacity-90 active:scale-95 flex items-center justify-center text-white transition-all cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="w-7 h-7 fill-current" />
                ) : (
                  <Play className="w-7 h-7 fill-current ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={handleSkip}
                title={t('skipTrack')}
                className="w-14 h-14 rounded-full border-[1.5px] border-[#E5E5E5] hover:border-[#0B0B0B] flex items-center justify-center text-[#0B0B0B] transition-colors cursor-pointer"
              >
                <SkipForward className="w-5 h-5" />
              </button>
            </div>
          </>
        ) : (
          <div className="py-4">
            <p className="text-[22px] font-semibold text-[#0B0B0B]">{t('nothingPlaying')}</p>
            <p className="text-[14px] text-[#525252] mt-1">{t('nothingPlayingHint')}</p>
          </div>
        )}
      </section>
    </>
  );
};
