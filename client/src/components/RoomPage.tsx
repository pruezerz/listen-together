import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpToLine,
  ClipboardPaste,
  Loader2,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ReorderAction,
  RoomState,
  SearchResultItem,
  UserProfile,
} from '@listen-together/shared';
import { BrandLogo, LanguageToggle, useI18n } from '../i18n';
import { formatDuration, getInitial, inspectYouTubeUrl } from '../lib/format';
import { getSocket } from '../lib/socket';
import {
  getHostToken,
  getOrCreateClientId,
  getSavedNickname,
  saveHostToken,
  saveRecentRoom,
} from '../lib/storage';
import { getAccessToken } from '../lib/supabase';
import { GuestNowPlaying } from './GuestNowPlaying';
import { HostPlayer } from './HostPlayer';
import { SettingsModal, ShareModal } from './RoomModals';

interface RoomPageProps {
  roomCode: string;
  profile: UserProfile;
  onLeave: () => void;
  onSignOut: () => Promise<void>;
}

export const RoomPage: React.FC<RoomPageProps> = ({
  roomCode,
  profile,
  onLeave,
  onSignOut,
}) => {
  const { t, tError } = useI18n();
  const clientId = getOrCreateClientId();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [room, setRoom] = useState<RoomState | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [connected, setConnected] = useState(() => getSocket().connected);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [adding, setAdding] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResultItem[] | null>(null);
  const [pendingPlaylistChoice, setPendingPlaylistChoice] = useState<{
    url: string;
    isMix: boolean;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<'queue' | 'history'>('queue');
  const [shareOpen, setShareOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [carModeOpen, setCarModeOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; isError: boolean } | null>(null);

  const showToast = useCallback((text: string, isError = false) => {
    setToast({ text, isError });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  }, []);

  const joinRoom = useCallback(() => {
    const nickname =
      localStorage.getItem('lt_nickname')?.trim() ||
      profile.display_name ||
      getSavedNickname();
    getSocket().emit(
      'room:join',
      {
        code: roomCode,
        clientId,
        nickname,
        hostToken: getHostToken(roomCode),
        accessToken: getAccessToken() || undefined,
      },
      (res) => {
        if (!res.ok) {
          setJoinError(tError(res.errorCode, res.message));
          return;
        }
        setJoinError(null);
        setRoom(res.data.room);
        saveRecentRoom(res.data.room.code);
      }
    );
  }, [roomCode, clientId, profile.display_name, tError]);

  useEffect(() => {
    const socket = getSocket();
    const onConnect = () => {
      setConnected(true);
      joinRoom();
    };
    const onDisconnect = () => setConnected(false);
    const onConnectError = (err: Error) => {
      if (err.message === 'ACCESS_DENIED') {
        setJoinError(tError('ACCESS_DENIED'));
      }
    };
    const onRoomState = (next: RoomState) => {
      if (next.code === roomCode.toUpperCase()) setRoom(next);
    };
    const onHostPromoted = (notice: { hostToken: string; roomCode: string }) => {
      saveHostToken(notice.roomCode, notice.hostToken);
      showToast(t('hostPromotedToast'));
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);
    socket.on('room:state', onRoomState);
    socket.on('host:promoted', onHostPromoted);

    if (socket.connected) joinRoom();

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
      socket.off('room:state', onRoomState);
      socket.off('host:promoted', onHostPromoted);
      socket.emit('room:leave', { code: roomCode });
    };
  }, [roomCode, joinRoom, showToast, t, tError]);

  useEffect(() => {
    if (addModalOpen) {
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [addModalOpen]);

  const submitAddTrack = (url: string, mode: 'single' | 'playlist') => {
    setPendingPlaylistChoice(null);
    setAdding(true);
    getSocket().emit('track:add', { code: roomCode, url, mode }, (res) => {
      setAdding(false);
      if (!res.ok) {
        showToast(tError(res.errorCode, res.message), true);
        return;
      }
      setUrlInput('');
      setSearchResults(null);
      setAddModalOpen(false);
      if (mode === 'playlist' || res.data.addedCount > 1) {
        let msg = t('addedPlaylistSuccess', { added: res.data.addedCount });
        if (res.data.skippedCount > 0) {
          msg += t('skippedDuplicatesSuffix', { skipped: res.data.skippedCount });
        }
        showToast(msg);
      } else if (res.data.addedTracks[0]) {
        showToast(`${t('addedOneSuccess')} ${res.data.addedTracks[0].title}`);
      }
    });
  };

  const handleAddOrSearch = async () => {
    const trimmed = urlInput.trim();
    if (!trimmed || adding || searching) return;
    const info = inspectYouTubeUrl(trimmed);
    if (info.valid) {
      setSearchResults(null);
      if (info.hasVideo && info.hasPlaylist) {
        setPendingPlaylistChoice({ url: trimmed, isMix: info.isMixPlaylist });
        return;
      }
      submitAddTrack(trimmed, info.hasPlaylist && !info.hasVideo ? 'playlist' : 'single');
      return;
    }

    if (/^https?:\/\//i.test(trimmed)) {
      showToast(t('error_INVALID_URL'), true);
      return;
    }

    setSearching(true);
    try {
      const token = getAccessToken();
      const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (res.status === 401) {
        showToast(tError('AUTH_REQUIRED'), true);
        return;
      }
      if (res.status === 403) {
        showToast(tError('ACCESS_DENIED'), true);
        return;
      }
      if (!res.ok) throw new Error('Search failed');
      const data = (await res.json()) as { results: SearchResultItem[] };
      setSearchResults(data.results || []);
    } catch {
      showToast(t('error_EXTRACTION_FAILED'), true);
    } finally {
      setSearching(false);
    }
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setUrlInput(text.trim());
    } catch {
      showToast(t('clipboardError'), true);
    }
  };

  const handleReorder = (trackId: string, action: ReorderAction) => {
    getSocket().emit('track:reorder', { code: roomCode, trackId, action }, (res) => {
      if (!res.ok) showToast(tError(res.errorCode, res.message), true);
    });
  };

  const handleRemove = (trackId: string) => {
    getSocket().emit('track:remove', { code: roomCode, trackId }, (res) => {
      if (!res.ok) showToast(tError(res.errorCode, res.message), true);
    });
  };

  const handleReaddHistory = (historyTrackId: string) => {
    getSocket().emit('track:readd_history', { code: roomCode, historyTrackId }, (res) => {
      if (!res.ok) showToast(tError(res.errorCode, res.message), true);
      else if (res.data.addedTracks[0]) {
        showToast(`${t('addedOneSuccess')} ${res.data.addedTracks[0].title}`);
      }
    });
  };

  const handleTakeoverHost = () => {
    getSocket().emit('host:takeover', { code: roomCode }, (res) => {
      if (!res.ok) {
        showToast(tError(res.errorCode, res.message), true);
        return;
      }
      saveHostToken(res.data.roomCode, res.data.hostToken);
      showToast(t('hostPromotedToast'));
    });
  };

  if (joinError) {
    return (
      <div className="min-h-screen bg-[#0B0B0B] text-white flex items-center justify-center p-4">
        <div className="max-w-sm w-full rounded-[20px] bg-[#1C1C1C] border border-[#404040] p-6 text-center">
          <h2 className="text-[20px] font-semibold mb-2">{t('roomNotFoundTitle')}</h2>
          <p className="text-[14px] text-[#A3A3A3] mb-6">{joinError || t('roomNotFoundDesc')}</p>
          <button
            type="button"
            onClick={onLeave}
            className="w-full h-14 rounded-[14px] bg-white hover:bg-[#E5E5E5] text-[#0B0B0B] font-semibold text-[16px] cursor-pointer"
          >
            {t('backHome')}
          </button>
        </div>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="min-h-screen bg-[#0B0B0B] text-[#A3A3A3] flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-6 h-6 animate-spin text-white" />
        <span className="text-sm">{t('connecting')}</span>
      </div>
    );
  }

  const isHost = room.hostClientId === clientId;
  const canManageQueue = isHost || room.settings.openControl;
  const onlineCount = room.members.filter((m) => m.connected).length;
  const urlIsValid = inspectYouTubeUrl(urlInput).valid;

  return (
    <div className="min-h-screen bg-[#0B0B0B] text-white flex flex-col">
      {/* Header matching brand direction */}
      <header className="sticky top-0 z-30 bg-[#0B0B0B]/90 backdrop-blur-md">
        <div className="max-w-lg mx-auto px-4 sm:px-5 pt-4 sm:pt-5 pb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onLeave}
              aria-label={t('leaveRoom')}
              title={t('leaveRoom')}
              className="p-1.5 -ml-1.5 rounded-lg text-[#A3A3A3] hover:text-white cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <BrandLogo width={30} height={20} />
            <span className="text-[15px] sm:text-[16px] font-semibold tracking-[-0.02em] whitespace-nowrap">
              {t('appName')}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              aria-label={t('shareBtn')}
              title={t('shareBtn')}
              className="inline-flex items-center gap-1 text-[13px] sm:text-[14px] text-[#A3A3A3] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              <span className="hidden sm:inline">
                {t('roomHeaderInfo', { code: room.code, count: onlineCount })}
              </span>
              <span className="sm:hidden font-mono text-xs text-white">
                {room.code} · {onlineCount}
              </span>
              <QrCode className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label={t('settingsBtn')}
              title={t('settingsBtn')}
              className="p-1.5 rounded-lg text-[#A3A3A3] hover:text-white cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>
            <LanguageToggle />
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-lg mx-auto px-5 pt-2 pb-28 flex flex-col gap-6">
        {!connected && (
          <div className="rounded-[14px] bg-[#1C1C1C] border border-[#404040] px-4 py-3 text-xs text-white">
            {t('reconnectingBanner')}
          </div>
        )}

        {!isHost && !room.hostConnected && (
          <div className="rounded-[14px] bg-[#1C1C1C] border border-white/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-white">{t('hostOfflineBanner')}</span>
            <button
              type="button"
              onClick={handleTakeoverHost}
              className="px-3.5 py-2 rounded-lg bg-white text-[#0B0B0B] font-semibold text-xs cursor-pointer"
            >
              {t('takeoverHostBtn')}
            </button>
          </div>
        )}

        {isHost ? (
          <HostPlayer
            room={room}
            carModeOpen={carModeOpen}
            onOpenCarMode={() => setCarModeOpen(true)}
            onCloseCarMode={() => setCarModeOpen(false)}
          />
        ) : (
          <GuestNowPlaying room={room} onErrorToast={(m) => showToast(m, true)} />
        )}

        {/* Queue / History Section */}
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-[#404040]/60 pb-2">
            <div className="flex items-center gap-5">
              <button
                type="button"
                onClick={() => setActiveTab('queue')}
                className={`text-[14px] transition-colors cursor-pointer ${
                  activeTab === 'queue'
                    ? 'text-white font-semibold'
                    : 'text-[#A3A3A3] hover:text-white'
                }`}
              >
                {t('queueTab')} ({room.queue.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className={`text-[14px] transition-colors cursor-pointer ${
                  activeTab === 'history'
                    ? 'text-white font-semibold'
                    : 'text-[#A3A3A3] hover:text-white'
                }`}
              >
                {t('historyTab')} ({room.history.length})
              </button>
            </div>
            <span className="text-xs text-[#A3A3A3]">
              {isHost ? t('hostBadge') : t('guestBadge')}
              {room.settings.openControl ? ` · ${t('openControlBadge')}` : ''}
            </span>
          </div>

          {activeTab === 'queue' ? (
            room.queue.length === 0 ? (
              <div className="rounded-[14px] bg-[#1C1C1C] px-4 py-8 text-center">
                <p className="text-sm font-semibold text-white">{t('emptyQueue')}</p>
                <p className="text-xs text-[#A3A3A3] mt-1">{t('emptyQueueHint')}</p>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {room.queue.map((item, idx) => {
                  const canRemove =
                    canManageQueue || item.requestedByClientId === clientId;
                  return (
                    <div
                      key={item.id}
                      className="rounded-[14px] bg-[#1C1C1C] px-4 py-3 flex items-center gap-3.5"
                    >
                      <div className="w-10 h-10 rounded-full bg-[#404040] text-white flex items-center justify-center text-[14px] font-semibold shrink-0">
                        {item.isAutoPlay ? '✦' : getInitial(item.requestedByName)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="text-[16px] font-semibold text-white truncate">
                            {item.title}
                          </p>
                          {idx === 0 && item.audioStatus === 'loading' && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#A3A3A3] shrink-0" />
                          )}
                        </div>
                        <p className="text-[14px] text-[#A3A3A3] truncate">
                          {item.isAutoPlay
                            ? t('autoPlayBadge')
                            : t('addedByLabel', { name: item.requestedByName })}
                        </p>
                      </div>
                      <span className="text-[14px] text-[#A3A3A3] tabular-nums shrink-0">
                        {formatDuration(item.durationSeconds)}
                      </span>

                      {(canManageQueue || canRemove) && (
                        <div className="flex items-center gap-0.5 shrink-0">
                          {canManageQueue && idx > 0 && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleReorder(item.id, 'top')}
                                title={t('moveTop')}
                                className="p-1.5 rounded-lg text-[#A3A3A3] hover:text-white hover:bg-[#404040] cursor-pointer"
                              >
                                <ArrowUpToLine className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReorder(item.id, 'up')}
                                title={t('moveUp')}
                                className="p-1.5 rounded-lg text-[#A3A3A3] hover:text-white hover:bg-[#404040] cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          {canManageQueue && idx < room.queue.length - 1 && (
                            <button
                              type="button"
                              onClick={() => handleReorder(item.id, 'down')}
                              title={t('moveDown')}
                              className="p-1.5 rounded-lg text-[#A3A3A3] hover:text-white hover:bg-[#404040] cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canRemove && (
                            <button
                              type="button"
                              onClick={() => handleRemove(item.id)}
                              aria-label={t('removeTrack')}
                              title={t('removeTrack')}
                              className="p-1.5 rounded-lg text-[#A3A3A3] hover:text-white hover:bg-[#404040] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : room.history.length === 0 ? (
            <div className="rounded-[14px] bg-[#1C1C1C] px-4 py-8 text-center text-sm text-[#A3A3A3]">
              {t('emptyHistory')}
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {room.history.map((item) => (
                <div
                  key={item.id}
                  className="rounded-[14px] bg-[#1C1C1C] px-4 py-3 flex items-center gap-3.5"
                >
                  <div className="w-10 h-10 rounded-full bg-[#404040] text-white flex items-center justify-center text-[14px] font-semibold shrink-0">
                    {getInitial(item.requestedByName)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[16px] font-semibold text-white truncate">{item.title}</p>
                    <p className="text-[14px] text-[#A3A3A3] truncate">
                      {t('addedByLabel', { name: item.requestedByName })} · {formatDuration(item.durationSeconds)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleReaddHistory(item.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#404040] hover:border-white text-xs font-medium text-white shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t('addAgain')}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Sticky Bottom Primary CTA */}
      <div className="fixed bottom-0 inset-x-0 z-20 bg-gradient-to-t from-[#0B0B0B] via-[#0B0B0B]/95 to-transparent pt-4 pb-5 px-5">
        <div className="max-w-lg mx-auto">
          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="w-full h-[60px] rounded-[16px] bg-white hover:bg-[#E5E5E5] active:scale-[0.99] text-[#0B0B0B] font-semibold text-[18px] flex items-center justify-center gap-2.5 shadow-2xl transition-all cursor-pointer"
          >
            <Plus className="w-5 h-5 stroke-[2.2]" />
            <span>{t('addSongCta')}</span>
          </button>
        </div>
      </div>

      {/* Add / Search Sheet Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg rounded-t-[24px] sm:rounded-[20px] bg-[#1C1C1C] border-t sm:border border-[#404040] p-5 sm:p-6 max-h-[88vh] flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[20px] font-semibold text-white">{t('addModalTitle')}</h3>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                aria-label={t('closeSearch')}
                className="p-2 rounded-full text-[#A3A3A3] hover:text-white hover:bg-[#404040] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex gap-2">
              <input
                ref={inputRef}
                type="text"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  setPendingPlaylistChoice(null);
                  if (!e.target.value.trim()) setSearchResults(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleAddOrSearch();
                }}
                placeholder={t('pasteUrlPlaceholder')}
                className="flex-1 min-w-0 h-14 rounded-[14px] bg-[#0B0B0B] border border-[#404040] px-4 text-base text-white placeholder:text-[#737373] focus:outline-none focus:border-white"
              />
              <button
                type="button"
                onClick={() => void handlePaste()}
                title={t('pasteBtn')}
                className="h-14 px-3.5 rounded-[14px] bg-[#0B0B0B] border border-[#404040] hover:border-white text-white flex items-center gap-1.5 text-sm shrink-0 cursor-pointer"
              >
                <ClipboardPaste className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void handleAddOrSearch()}
                disabled={adding || searching || !urlInput.trim()}
                className="h-14 px-5 rounded-[14px] bg-white hover:bg-[#E5E5E5] disabled:opacity-40 text-[#0B0B0B] font-semibold text-[16px] flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                {adding || searching ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : urlIsValid ? (
                  <Plus className="w-4 h-4" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
                <span>
                  {adding || searching
                    ? t('addingBtn')
                    : urlIsValid
                      ? t('addBtn')
                      : t('searchActionBtn')}
                </span>
              </button>
            </div>

            {pendingPlaylistChoice && (
              <div className="rounded-[14px] bg-[#0B0B0B] border border-[#404040] p-4 flex flex-col gap-3">
                <span className="text-sm text-[#A3A3A3]">
                  {pendingPlaylistChoice.isMix ? t('mixPlaylistHint') : t('bothDetectedTitle')}
                </span>
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => submitAddTrack(pendingPlaylistChoice.url, 'single')}
                    className="flex-1 h-12 rounded-[12px] bg-white hover:bg-[#E5E5E5] text-[#0B0B0B] font-semibold text-sm cursor-pointer"
                  >
                    {t('addSingleSong')}
                  </button>
                  <button
                    type="button"
                    onClick={() => submitAddTrack(pendingPlaylistChoice.url, 'playlist')}
                    className="flex-1 h-12 rounded-[12px] border border-white text-white hover:bg-white/10 font-medium text-sm cursor-pointer"
                  >
                    {t('importPlaylist')}
                  </button>
                </div>
              </div>
            )}

            {searchResults !== null && (
              <div className="rounded-[14px] bg-[#0B0B0B] border border-[#404040] overflow-hidden flex flex-col min-h-0">
                <div className="px-4 py-2.5 border-b border-[#404040]/60 flex items-center justify-between text-xs text-[#A3A3A3]">
                  <span>{t('searchResultsTitle')}</span>
                  <button
                    type="button"
                    onClick={() => setSearchResults(null)}
                    className="hover:text-white cursor-pointer"
                  >
                    {t('closeSearch')}
                  </button>
                </div>
                {searchResults.length === 0 ? (
                  <div className="p-6 text-center text-sm text-[#A3A3A3]">
                    {t('searchNoResults')}
                  </div>
                ) : (
                  <div className="divide-y divide-[#404040]/50 overflow-y-auto max-h-72">
                    {searchResults.map((item) => (
                      <button
                        key={item.videoId}
                        type="button"
                        disabled={adding}
                        onClick={() => submitAddTrack(item.url, 'single')}
                        className="w-full p-3 px-4 flex items-center gap-3 text-left hover:bg-[#1C1C1C] disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        <img
                          src={item.thumbnailUrl}
                          alt={item.title}
                          className="w-12 h-9 rounded-lg object-cover bg-[#1C1C1C] shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-white truncate">{item.title}</p>
                          <p className="text-xs text-[#A3A3A3] truncate">
                            {item.channel} · {formatDuration(item.durationSeconds)}
                          </p>
                        </div>
                        <div className="w-9 h-9 rounded-full bg-white text-[#0B0B0B] flex items-center justify-center shrink-0">
                          <Plus className="w-4 h-4" />
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {shareOpen && <ShareModal roomCode={room.code} onClose={() => setShareOpen(false)} />}

      {settingsOpen && (
        <SettingsModal
          room={room}
          clientId={clientId}
          isHost={isHost}
          userEmail={profile.email}
          onSignOut={onSignOut}
          onClose={() => setSettingsOpen(false)}
          onToast={showToast}
        />
      )}

      {toast && (
        <div
          className={`fixed bottom-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full border text-sm font-medium max-w-[90vw] truncate shadow-xl ${
            toast.isError
              ? 'bg-[#0B0B0B] border-white text-white'
              : 'bg-white border-white text-[#0B0B0B]'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
};
