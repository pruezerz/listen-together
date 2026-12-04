import React, { useEffect, useState } from 'react';
import { Loader2, Pause, Play, RotateCcw, SkipForward } from 'lucide-react';
import type { PlaybackCommand, RoomState } from '@listen-together/shared';
import { useI18n } from '../i18n';
import { formatDuration } from '../lib/format';
import { getSocket } from '../lib/socket';

interface GuestNowPlayingProps {
  room: RoomState;
  onErrorToast: (msg: string) => void;
}

export const GuestNowPlaying: React.FC<GuestNowPlayingProps> = ({
  room,
  onErrorToast,
}) => {
  const { t, tError } = useI18n();
  const [displayTime, setDisplayTime] = useState(room.playback.currentTime);

  useEffect(() => {
    setDisplayTime(room.playback.currentTime);
    if (!room.playback.isPlaying) return;

    const timer = setInterval(() => {
      const elapsed = (Date.now() - room.playback.updatedAt) / 1000;
      const estimated = room.playback.currentTime + Math.max(0, elapsed);
      const maxDur = room.playback.duration || room.currentTrack?.durationSeconds || 0;
      setDisplayTime(maxDur > 0 ? Math.min(maxDur, estimated) : estimated);
    }, 500);

    return () => clearInterval(timer);
  }, [room.playback, room.currentTrack?.durationSeconds]);

  const sendCommand = (command: PlaybackCommand) => {
    getSocket().emit('playback:command', { code: room.code, command }, (res) => {
      if (!res.ok) onErrorToast(tError(res.errorCode, res.message));
    });
  };

  const track = room.currentTrack;
  const duration = room.playback.duration || track?.durationSeconds || 0;
  const pct = duration > 0 ? Math.min(100, Math.max(0, (displayTime / duration) * 100)) : 0;

  return (
    <section className="rounded-[20px] bg-white text-[#0B0B0B] p-6 flex flex-col gap-5">
      <div className="flex items-center justify-between gap-2 text-[14px] text-[#525252]">
        <div className="flex items-center gap-2">
          <span>{t('nowPlaying')}</span>
          {track && track.audioStatus === 'loading' && (
            <span className="inline-flex items-center gap-1 text-xs">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              {t('loadingAudio')}
            </span>
          )}
        </div>
        <span className="text-xs">
          {room.settings.openControl ? t('openControlActiveNotice') : t('hostControlsNotice')}
        </span>
      </div>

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
            <div className="h-1 w-full rounded-full bg-[#E5E5E5] overflow-hidden">
              <div
                className="h-full bg-[#0B0B0B] transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className="flex justify-between text-[14px] text-[#525252] tabular-nums">
              <span>{formatDuration(displayTime)}</span>
              <span>{formatDuration(duration)}</span>
            </div>
          </div>

          {room.settings.openControl && (
            <div className="flex items-center justify-center gap-5 pt-1">
              <button
                type="button"
                onClick={() => sendCommand({ type: 'restart' })}
                title={t('restart')}
                className="w-14 h-14 rounded-full border-[1.5px] border-[#E5E5E5] hover:border-[#0B0B0B] flex items-center justify-center text-[#0B0B0B] cursor-pointer"
              >
                <RotateCcw className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => sendCommand({ type: 'toggle' })}
                aria-label={room.playback.isPlaying ? t('pause') : t('play')}
                className="w-16 h-16 rounded-full bg-[#0B0B0B] hover:opacity-90 active:scale-95 flex items-center justify-center text-white cursor-pointer"
              >
                {room.playback.isPlaying ? (
                  <Pause className="w-7 h-7 fill-current" />
                ) : (
                  <Play className="w-7 h-7 fill-current ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => sendCommand({ type: 'skip' })}
                title={t('skipTrack')}
                className="w-14 h-14 rounded-full border-[1.5px] border-[#E5E5E5] hover:border-[#0B0B0B] flex items-center justify-center text-[#0B0B0B] cursor-pointer"
              >
                <SkipForward className="w-5 h-5" />
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="py-4">
          <p className="text-[22px] font-semibold text-[#0B0B0B]">{t('nothingPlaying')}</p>
          <p className="text-[14px] text-[#525252] mt-1">{t('nothingPlayingHint')}</p>
        </div>
      )}
    </section>
  );
};
