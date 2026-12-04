import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldCheck, X } from 'lucide-react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import type { UserProfile } from '@listen-together/shared';
import { BrandLogo, LanguageToggle, useI18n } from '../i18n';
import { extractRoomCodeInput } from '../lib/format';
import { getSocket } from '../lib/socket';
import {
  getOrCreateClientId,
  getRecentRoom,
  getSavedNickname,
  saveHostToken,
  saveNickname,
  saveRecentRoom,
} from '../lib/storage';
import {
  adminSetUserAccess,
  fetchAllProfiles,
  fetchMyProfile,
  getSupabaseClient,
  isProfileAllowed,
} from '../lib/supabase';

interface HomePageProps {
  onEnterRoom: (code: string, initialRoomData?: { isHost: boolean }) => void;
}

export const HomePage: React.FC<HomePageProps> = ({ onEnterRoom }) => {
  const { t, tError } = useI18n();
  const [nickname, setNickname] = useState<string>(() => getSavedNickname());
  const [roomCode, setRoomCode] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminUsers, setAdminUsers] = useState<UserProfile[]>([]);
  const [adminBusyId, setAdminBusyId] = useState<string | null>(null);

  const recentRoom = getRecentRoom();

  const loadProfile = useCallback(async (client: SupabaseClient, sess: Session | null) => {
    if (!sess?.user) {
      setProfile(null);
      return;
    }
    const p = await fetchMyProfile(client, sess.user.id);
    setProfile(p);
  }, []);

  useEffect(() => {
    let sub: { unsubscribe: () => void } | null = null;
    void getSupabaseClient().then(async (client) => {
      setSupabase(client);
      if (!client) {
        setAuthReady(true);
        return;
      }
      const { data } = await client.auth.getSession();
      setSession(data.session);
      await loadProfile(client, data.session);
      setAuthReady(true);
      const listener = client.auth.onAuthStateChange((_evt, nextSession) => {
        setSession(nextSession);
        void loadProfile(client, nextSession);
      });
      sub = listener.data.subscription;
    });
    return () => sub?.unsubscribe();
  }, [loadProfile]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || authBusy) return;
    setError(null);
    setInfoNotice(null);
    setAuthBusy(true);

    try {
      if (authMode === 'signin') {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInErr) setError(signInErr.message);
      } else {
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { display_name: nickname.trim() || email.split('@')[0] } },
        });
        if (signUpErr) {
          setError(signUpErr.message);
        } else if (!data.session) {
          setInfoNotice(t('checkEmailConfirm'));
          setAuthMode('signin');
        }
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setProfile(null);
    setAdminOpen(false);
    setInfoNotice(null);
    setError(null);
  };

  const loadAdminUsers = async () => {
    if (!supabase) return;
    setAdminUsers(await fetchAllProfiles(supabase));
  };

  const handleOpenAdmin = () => {
    setAdminOpen(true);
    void loadAdminUsers();
  };

  const handleAdminAction = async (
    targetId: string,
    status: 'active' | 'suspended',
    plan: 'free' | 'pro',
    days?: number
  ) => {
    if (!supabase) return;
    setAdminBusyId(targetId);
    const err = await adminSetUserAccess(supabase, targetId, status, plan, days);
    setAdminBusyId(null);
    if (err) {
      setError(err);
      return;
    }
    setInfoNotice(t('adminUpdatedToast'));
    await loadAdminUsers();
  };

  const handleCreate = () => {
    if (creating || joining) return;
    setError(null);
    setCreating(true);
    const cleanNick = nickname.trim() || profile?.display_name || 'Host';
    saveNickname(cleanNick);
    const clientId = getOrCreateClientId();

    getSocket().emit(
      'room:create',
      { clientId, nickname: cleanNick, accessToken: session?.access_token },
      (res) => {
        setCreating(false);
        if (!res.ok) {
          setError(tError(res.errorCode, res.message));
          return;
        }
        saveHostToken(res.data.room.code, res.data.hostToken);
        saveRecentRoom(res.data.room.code);
        onEnterRoom(res.data.room.code, { isHost: true });
      }
    );
  };

  const handleJoin = (targetCode?: string) => {
    if (creating || joining) return;
    const code = extractRoomCodeInput(targetCode ?? roomCode);
    if (code.length < 4) {
      setError(t('roomCodeRequired'));
      return;
    }
    setError(null);
    setJoining(true);
    saveNickname(nickname.trim() || getSavedNickname());
    saveRecentRoom(code);
    onEnterRoom(code);
  };

  const authEnabled = Boolean(supabase);
  const hostAllowed = !authEnabled || isProfileAllowed(profile);

  return (
    <div className="min-h-screen bg-[#0B0B0B] text-white flex flex-col">
      <header className="w-full max-w-2xl mx-auto px-5 pt-6 flex items-center justify-between">
        <div className="flex items-center gap-3 text-white">
          <BrandLogo width={42} height={28} />
          <span className="text-[20px] font-semibold tracking-[-0.02em]">
            {t('appName')}
          </span>
        </div>
        <LanguageToggle />
      </header>

      <main className="flex-1 w-full max-w-2xl mx-auto px-5 py-6 sm:py-10 flex flex-col justify-center">
        <div className="mb-5 sm:mb-8">
          <p className="text-[18px] sm:text-[24px] font-light text-[#D4D4D4] leading-snug max-w-md">
            {t('tagline')}
          </p>
        </div>

        {/* Nickname */}
        <div className="mb-4 sm:mb-6">
          <label className="block text-[14px] text-[#A3A3A3] mb-1.5">
            {t('nicknameLabel')}
          </label>
          <input
            type="text"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            maxLength={24}
            placeholder={t('nicknamePlaceholder')}
            className="w-full h-12 sm:h-14 rounded-[14px] bg-[#1C1C1C] border border-[#404040] px-4 text-base text-white placeholder:text-[#737373] focus:outline-none focus:border-white transition-colors"
          />
        </div>

        {error && (
          <div className="mb-4 rounded-[14px] bg-[#1C1C1C] border border-white/40 px-4 py-3 text-sm text-white">
            {error}
          </div>
        )}
        {infoNotice && (
          <div className="mb-4 rounded-[14px] bg-[#1C1C1C] border border-[#404040] px-4 py-3 text-sm text-[#D4D4D4]">
            {infoNotice}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
          {/* Create Room (Auth + Permission Gated when Supabase configured) */}
          <section className="rounded-[20px] bg-[#1C1C1C] p-5 sm:p-6 flex flex-col justify-between gap-4">
            <div>
              <h2 className="text-[18px] sm:text-[20px] font-semibold text-white mb-1.5">
                {t('createCardTitle')}
              </h2>
              <p className="text-[14px] text-[#A3A3A3] leading-relaxed">
                {t('createCardDesc')}
              </p>
            </div>

            {!authReady ? (
              <div className="h-14 rounded-[14px] bg-[#0B0B0B] animate-pulse" />
            ) : authEnabled && !session ? (
              <form onSubmit={(e) => void handleAuthSubmit(e)} className="flex flex-col gap-2.5">
                <div className="grid grid-cols-2 rounded-[12px] bg-[#0B0B0B] p-1 border border-[#404040] text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => { setAuthMode('signin'); setError(null); }}
                    className={`h-8 rounded-lg transition-colors cursor-pointer ${
                      authMode === 'signin' ? 'bg-white text-[#0B0B0B] font-semibold' : 'text-[#A3A3A3]'
                    }`}
                  >
                    {t('signInTab')}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setAuthMode('signup'); setError(null); }}
                    className={`h-8 rounded-lg transition-colors cursor-pointer ${
                      authMode === 'signup' ? 'bg-white text-[#0B0B0B] font-semibold' : 'text-[#A3A3A3]'
                    }`}
                  >
                    {t('signUpTab')}
                  </button>
                </div>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t('emailPlaceholder')}
                  className="w-full h-12 rounded-[12px] bg-[#0B0B0B] border border-[#404040] px-3.5 text-sm text-white placeholder:text-[#737373] focus:outline-none focus:border-white"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t('passwordPlaceholder')}
                  className="w-full h-12 rounded-[12px] bg-[#0B0B0B] border border-[#404040] px-3.5 text-sm text-white placeholder:text-[#737373] focus:outline-none focus:border-white"
                />
                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full h-14 rounded-[14px] bg-white hover:bg-[#E5E5E5] disabled:opacity-50 text-[#0B0B0B] font-semibold text-[16px] transition-all cursor-pointer"
                >
                  {authBusy
                    ? t('signingIn')
                    : authMode === 'signin'
                      ? t('signInBtn')
                      : t('signUpBtn')}
                </button>
              </form>
            ) : authEnabled && !hostAllowed ? (
              <div className="flex flex-col gap-3">
                <div className="rounded-[14px] bg-[#0B0B0B] border border-[#404040] p-3.5">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs text-[#A3A3A3] truncate">{session?.user?.email}</span>
                    <span className="px-2 py-0.5 rounded-full border border-[#404040] text-[11px] text-white shrink-0">
                      {profile?.access_status === 'suspended' ? t('suspendedTitle') : t('pendingApprovalTitle')}
                    </span>
                  </div>
                  <p className="text-xs text-[#A3A3A3]">{t('pendingApprovalDesc')}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => supabase && void loadProfile(supabase, session)}
                    className="flex-1 h-12 rounded-[12px] border-[1.5px] border-white text-white hover:bg-white/10 text-sm font-medium cursor-pointer"
                  >
                    {t('refreshStatusBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="px-4 h-12 rounded-[12px] border border-[#404040] text-[#A3A3A3] hover:text-white text-sm cursor-pointer"
                  >
                    {t('signOutBtn')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {authEnabled && session && (
                  <div className="flex items-center justify-between gap-2 text-xs text-[#A3A3A3]">
                    <span className="truncate">
                      {session.user.email} ·{' '}
                      <strong className="text-white">
                        {profile?.role === 'admin' ? t('statusAdmin') : t('statusActive')}
                      </strong>
                    </span>
                    <div className="flex items-center gap-3 shrink-0">
                      {profile?.role === 'admin' && (
                        <button
                          type="button"
                          onClick={handleOpenAdmin}
                          className="inline-flex items-center gap-1 text-white underline underline-offset-2 cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{t('adminPanelBtn')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleSignOut()}
                        className="text-white underline underline-offset-2 cursor-pointer"
                      >
                        {t('signOutBtn')}
                      </button>
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleCreate}
                  disabled={creating || joining}
                  className="w-full h-14 rounded-[14px] bg-white hover:bg-[#E5E5E5] active:scale-[0.99] disabled:opacity-50 text-[#0B0B0B] font-semibold text-[18px] transition-all cursor-pointer"
                >
                  {creating ? t('creatingRoom') : t('createRoomBtn')}
                </button>
              </div>
            )}
          </section>

          {/* Join Room (Open for Guests) */}
          <section className="rounded-[20px] bg-[#1C1C1C] p-5 sm:p-6 flex flex-col justify-between gap-3.5 sm:gap-4">
            <div>
              <h2 className="text-[18px] sm:text-[20px] font-semibold text-white mb-1.5 sm:mb-2">
                {t('joinCardTitle')}
              </h2>
              <p className="text-[14px] text-[#A3A3A3] leading-relaxed mb-3 sm:mb-4">
                {t('joinCardDesc')}
              </p>
              <label className="block text-[14px] text-[#A3A3A3] mb-1.5">
                {t('roomCodeLabel')}
              </label>
              <input
                type="text"
                value={roomCode}
                onChange={(e) => setRoomCode(extractRoomCodeInput(e.target.value))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleJoin();
                }}
                placeholder={t('roomCodePlaceholder')}
                className="w-full h-12 sm:h-14 rounded-[14px] bg-[#0B0B0B] border border-[#404040] px-4 text-center text-lg font-mono tracking-[0.25em] uppercase text-white placeholder:text-[#737373] placeholder:tracking-normal placeholder:font-sans placeholder:text-sm focus:outline-none focus:border-white"
              />
            </div>
            <button
              type="button"
              onClick={() => handleJoin()}
              disabled={creating || joining}
              className="w-full h-14 rounded-[14px] bg-transparent border-[1.5px] border-white hover:bg-white/10 active:scale-[0.99] disabled:opacity-50 text-white font-medium text-[18px] transition-all cursor-pointer"
            >
              {joining ? t('joiningRoom') : t('joinRoomBtn')}
            </button>
          </section>
        </div>

        {recentRoom && (
          <div className="mt-4 sm:mt-6 flex justify-center">
            <button
              type="button"
              onClick={() => handleJoin(recentRoom)}
              className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-full bg-[#1C1C1C] border border-[#404040] hover:border-white text-sm text-[#A3A3A3] transition-colors cursor-pointer"
            >
              <span>{t('recentRoomLabel')}</span>
              <span className="font-mono font-semibold text-white">{recentRoom}</span>
              <span className="text-white font-medium">· {t('rejoinBtn')} →</span>
            </button>
          </div>
        )}
      </main>

      {adminOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-[20px] bg-[#1C1C1C] border border-[#404040] p-6 max-h-[85vh] flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[20px] font-semibold text-white">{t('adminPanelTitle')}</h3>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void loadAdminUsers()}
                  aria-label={t('refreshStatusBtn')}
                  className="p-2 rounded-full text-[#A3A3A3] hover:text-white hover:bg-[#404040] cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setAdminOpen(false)}
                  aria-label={t('closeSearch')}
                  className="p-2 rounded-full text-[#A3A3A3] hover:text-white hover:bg-[#404040] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto space-y-2.5 pr-1">
              {adminUsers.length === 0 ? (
                <p className="text-sm text-[#A3A3A3] py-6 text-center">{t('noUsersYet')}</p>
              ) : (
                adminUsers.map((u) => {
                  const isSelf = u.id === profile?.id;
                  const active = isProfileAllowed(u);
                  return (
                    <div
                      key={u.id}
                      className="rounded-[14px] bg-[#0B0B0B] border border-[#404040] p-3.5 flex flex-col gap-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white truncate">
                            {u.email}
                          </div>
                          <div className="text-xs text-[#A3A3A3]">
                            {u.role} · {u.access_status} · {u.plan}
                            {u.plan_expires_at
                              ? ` · ${t('expiresLabel')}: ${new Date(u.plan_expires_at).toLocaleDateString()}`
                              : ''}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                            active
                              ? 'bg-white text-[#0B0B0B]'
                              : 'border border-[#404040] text-[#A3A3A3]'
                          }`}
                        >
                          {u.role === 'admin' ? t('statusAdmin') : active ? t('statusActive') : u.access_status}
                        </span>
                      </div>

                      {!isSelf && (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={adminBusyId === u.id}
                            onClick={() => void handleAdminAction(u.id, 'active', 'pro')}
                            className="px-3 py-1.5 rounded-lg bg-white hover:bg-[#E5E5E5] text-[#0B0B0B] text-xs font-semibold disabled:opacity-50 cursor-pointer"
                          >
                            {t('approveForeverBtn')}
                          </button>
                          <button
                            type="button"
                            disabled={adminBusyId === u.id}
                            onClick={() => void handleAdminAction(u.id, 'active', 'pro', 30)}
                            className="px-3 py-1.5 rounded-lg border border-white text-white hover:bg-white/10 text-xs font-medium disabled:opacity-50 cursor-pointer"
                          >
                            {t('approve30DaysBtn')}
                          </button>
                          <button
                            type="button"
                            disabled={adminBusyId === u.id}
                            onClick={() => void handleAdminAction(u.id, 'suspended', 'free')}
                            className="px-3 py-1.5 rounded-lg border border-[#404040] text-[#A3A3A3] hover:text-white text-xs disabled:opacity-50 cursor-pointer"
                          >
                            {t('suspendBtn')}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
