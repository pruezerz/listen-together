import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Share2, Users, X } from 'lucide-react';
import type { RoomState } from '@listen-together/shared';
import { useI18n } from '../i18n';
import { getSocket } from '../lib/socket';
import { getSavedNickname, saveNickname } from '../lib/storage';

interface ShareModalProps {
  roomCode: string;
  onClose: () => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({ roomCode, onClose }) => {
  const { t } = useI18n();
  const [qrUrl, setQrUrl] = useState('');
  const [copied, setCopied] = useState<'link' | 'code' | null>(null);
  const inviteUrl = `${window.location.origin}/room/${roomCode}`;

  useEffect(() => {
    void QRCode.toDataURL(inviteUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#0B0B0B', light: '#FFFFFF' },
    }).then(setQrUrl);
  }, [inviteUrl]);

  const copyText = async (text: string, type: 'link' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(type);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-[20px] bg-[#1C1C1C] border border-[#404040] p-6">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-[20px] font-semibold text-white">{t('shareTitle')}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('closeSearch')}
            className="p-2 rounded-full text-[#A3A3A3] hover:text-white hover:bg-[#404040] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="text-[14px] text-[#A3A3A3] mb-5">{t('shareSubtitle')}</p>

        {qrUrl && (
          <div className="bg-white rounded-[16px] p-3 w-48 h-48 mx-auto mb-5 flex items-center justify-center">
            <img src={qrUrl} alt={roomCode} className="w-full h-full rounded-lg" />
          </div>
        )}

        <div className="rounded-[14px] bg-[#0B0B0B] border border-[#404040] px-4 py-3 flex items-center justify-between mb-3">
          <span className="font-mono text-2xl font-semibold tracking-[0.25em] text-white">
            {roomCode}
          </span>
          <button
            type="button"
            onClick={() => void copyText(roomCode, 'code')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C1C1C] border border-[#404040] hover:border-white text-xs font-medium text-white cursor-pointer"
          >
            {copied === 'code' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied === 'code' ? t('copiedCode') : t('copyCode')}</span>
          </button>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void copyText(inviteUrl, 'link')}
            className="flex-1 h-14 px-4 rounded-[14px] bg-white hover:bg-[#E5E5E5] text-[#0B0B0B] font-semibold text-[16px] flex items-center justify-center gap-2 cursor-pointer"
          >
            {copied === 'link' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied === 'link' ? t('copiedLink') : t('copyLink')}</span>
          </button>
          {typeof navigator.share === 'function' && (
            <button
              type="button"
              onClick={() => void navigator.share({ title: t('appName'), url: inviteUrl }).catch(() => {})}
              title={t('nativeShare')}
              className="h-14 px-4 rounded-[14px] border-[1.5px] border-white text-white hover:bg-white/10 cursor-pointer"
            >
              <Share2 className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

interface SettingsModalProps {
  room: RoomState;
  clientId: string;
  isHost: boolean;
  userEmail?: string;
  onSignOut?: () => Promise<void>;
  onClose: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  room,
  clientId,
  isHost,
  userEmail,
  onSignOut,
  onClose,
  onToast,
}) => {
  const { t, tError } = useI18n();
  const [nickname, setNickname] = useState(() => {
    return room.members.find((m) => m.clientId === clientId)?.nickname || getSavedNickname();
  });

  const handleSaveNickname = () => {
    const clean = nickname.trim();
    if (!clean) return;
    saveNickname(clean);
    getSocket().emit('member:nickname', { code: room.code, nickname: clean }, (res) => {
      if (!res.ok) onToast(tError(res.errorCode, res.message), true);
      else onToast(t('nicknameSaved'));
    });
  };

  const handleToggleSetting = (patch: { openControl?: boolean; autoPlayRelated?: boolean }) => {
    getSocket().emit('settings:update', { code: room.code, ...patch }, (res) => {
      if (!res.ok) onToast(tError(res.errorCode, res.message), true);
    });
  };

  const handleTransferHost = (targetClientId: string) => {
    getSocket().emit('host:transfer', { code: room.code, targetClientId }, (res) => {
      if (!res.ok) onToast(tError(res.errorCode, res.message), true);
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-[20px] bg-[#1C1C1C] border border-[#404040] p-6 max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between mb-5">
          <h3 className="text-[20px] font-semibold text-white">{t('settingsTitle')}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('closeSearch')}
            className="p-2 rounded-full text-[#A3A3A3] hover:text-white hover:bg-[#404040] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto space-y-5 pr-1">
          <div>
            <label className="block text-[14px] text-[#A3A3A3] mb-2">
              {t('nicknameLabel')}
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                maxLength={24}
                className="flex-1 h-12 rounded-[12px] bg-[#0B0B0B] border border-[#404040] px-3.5 text-sm text-white focus:outline-none focus:border-white"
              />
              <button
                type="button"
                onClick={handleSaveNickname}
                className="px-4 h-12 rounded-[12px] bg-white hover:bg-[#E5E5E5] text-[#0B0B0B] font-semibold text-sm cursor-pointer"
              >
                {t('updateNickname')}
              </button>
            </div>
          </div>

          {isHost && (
            <div className="space-y-2.5">
              <div className="rounded-[14px] bg-[#0B0B0B] border border-[#404040] p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-white">{t('openControlTitle')}</div>
                  <div className="text-xs text-[#A3A3A3] mt-0.5">{t('openControlDesc')}</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={room.settings.openControl}
                  aria-label={t('openControlTitle')}
                  onClick={() => handleToggleSetting({ openControl: !room.settings.openControl })}
                  className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 cursor-pointer ${
                    room.settings.openControl ? 'bg-white' : 'bg-[#404040]'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full transition-transform ${
                      room.settings.openControl ? 'translate-x-5 bg-[#0B0B0B]' : 'translate-x-0 bg-white'
                    }`}
                  />
                </button>
              </div>
              <div className="rounded-[14px] bg-[#0B0B0B] border border-[#404040] p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-white">{t('autoPlayTitle')}</div>
                  <div className="text-xs text-[#A3A3A3] mt-0.5">{t('autoPlayDesc')}</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={room.settings.autoPlayRelated}
                  aria-label={t('autoPlayTitle')}
                  onClick={() => handleToggleSetting({ autoPlayRelated: !room.settings.autoPlayRelated })}
                  className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 cursor-pointer ${
                    room.settings.autoPlayRelated ? 'bg-white' : 'bg-[#404040]'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full transition-transform ${
                      room.settings.autoPlayRelated ? 'translate-x-5 bg-[#0B0B0B]' : 'translate-x-0 bg-white'
                    }`}
                  />
                </button>
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-[#A3A3A3] mb-2.5">
              <Users className="w-3.5 h-3.5" />
              <span>
                {t('membersTitle')} ({room.members.length})
              </span>
            </div>
            <div className="space-y-2">
              {room.members.map((m) => (
                <div
                  key={m.clientId}
                  className="rounded-[14px] bg-[#0B0B0B] px-3.5 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        m.connected ? 'bg-white' : 'bg-[#404040]'
                      }`}
                    />
                    <span className="text-sm font-medium text-white truncate">
                      {m.nickname}
                    </span>
                    {m.clientId === clientId && (
                      <span className="text-xs text-[#A3A3A3]">({t('youLabel')})</span>
                    )}
                    {m.isHost && (
                      <span className="px-2 py-0.5 rounded-full bg-white text-[#0B0B0B] text-[11px] font-semibold">
                        Host
                      </span>
                    )}
                  </div>
                  {isHost && !m.isHost && m.connected && (
                    <button
                      type="button"
                      onClick={() => handleTransferHost(m.clientId)}
                      className="px-2.5 py-1 rounded-lg border border-[#404040] hover:border-white text-xs text-white shrink-0 cursor-pointer"
                    >
                      {t('makeHost')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {userEmail && onSignOut && (
            <div className="pt-2 border-t border-[#404040]/60 flex items-center justify-between gap-2 text-xs">
              <span className="text-[#A3A3A3] truncate">
                {t('accountLabel')}: <span className="text-white">{userEmail}</span>
              </span>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="px-3 py-1.5 rounded-lg border border-[#404040] hover:border-white text-white shrink-0 cursor-pointer"
              >
                {t('signOutBtn')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
