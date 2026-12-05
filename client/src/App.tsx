import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import type { UserProfile } from '@listen-together/shared';
import { BrandLogo, I18nProvider, LanguageToggle, useI18n } from './i18n';
import { HomePage } from './components/HomePage';
import { LoginPage } from './components/LoginPage';
import { RoomPage } from './components/RoomPage';
import { getSocket, syncSocketAuth } from './lib/socket';
import {
  fetchMyProfile,
  getSupabaseClient,
  isProfileSuspended,
  setAccessToken,
} from './lib/supabase';

function parseRouteCode(pathname: string): string | null {
  const match = pathname.match(/^\/room\/([A-Za-z0-9]{4,8})\/?$/i);
  return match?.[1] ? match[1].toUpperCase() : null;
}

type AuthCallbackNotice =
  | { status: 'confirmed' }
  | { status: 'error'; detail?: string };

function parseAuthCallback(): AuthCallbackNotice | null {
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const searchParams = new URLSearchParams(window.location.search);
  const err =
    hashParams.get('error_description') ||
    searchParams.get('error_description') ||
    hashParams.get('error') ||
    searchParams.get('error');
  if (err) return { status: 'error', detail: err.replace(/\+/g, ' ') };
  const type = hashParams.get('type') || searchParams.get('type');
  if (type === 'signup' || type === 'email' || searchParams.has('code')) {
    return { status: 'confirmed' };
  }
  return null;
}

function hasAuthCallbackParams(): boolean {
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const searchParams = new URLSearchParams(window.location.search);
  const keys = ['access_token', 'code', 'error', 'error_description', 'type'];
  return keys.some((k) => hashParams.has(k) || searchParams.has(k));
}

const AppContent: React.FC = () => {
  const { t } = useI18n();
  const [roomCode, setRoomCode] = useState<string | null>(() =>
    parseRouteCode(window.location.pathname)
  );
  const [authCallback, setAuthCallback] = useState<AuthCallbackNotice | null>(() =>
    parseAuthCallback()
  );
  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);

  const currentUserIdRef = useRef<string | null>(null);
  const profileLoadedRef = useRef(false);
  const lastRefreshRef = useRef(0);

  const loadProfile = useCallback(async (client: SupabaseClient, sess: Session | null) => {
    if (!sess?.user) {
      setProfile(null);
      profileLoadedRef.current = false;
      setProfileLoaded(false);
      return;
    }
    const p = await fetchMyProfile(client, sess.user.id);
    setProfile(p);
    profileLoadedRef.current = true;
    setProfileLoaded(true);
  }, []);

  useEffect(() => {
    const onPopState = () => setRoomCode(parseRouteCode(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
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
      if (hasAuthCallbackParams()) {
        window.history.replaceState(null, '', window.location.pathname);
      }
      setAccessToken(data.session?.access_token ?? null);
      currentUserIdRef.current = data.session?.user?.id ?? null;
      setSession(data.session);
      if (data.session) {
        await loadProfile(client, data.session);
      } else {
        profileLoadedRef.current = true;
        setProfileLoaded(true);
      }
      setAuthReady(true);

      const listener = client.auth.onAuthStateChange((_evt, nextSession) => {
        setAccessToken(nextSession?.access_token ?? null);
        const prevUserId = currentUserIdRef.current;
        const nextUserId = nextSession?.user?.id ?? null;
        currentUserIdRef.current = nextUserId;
        setSession(nextSession);

        if (nextSession?.user) {
          if (prevUserId !== nextUserId || !profileLoadedRef.current) {
            profileLoadedRef.current = false;
            setProfileLoaded(false);
            void loadProfile(client, nextSession);
          }
        } else {
          setProfile(null);
          profileLoadedRef.current = false;
          setProfileLoaded(false);
          syncSocketAuth(null, null);
        }
      });
      sub = listener.data.subscription;
    });

    return () => sub?.unsubscribe();
  }, [loadProfile]);

  useEffect(() => {
    if (session && profileLoaded && profile && !isProfileSuspended(profile)) {
      syncSocketAuth(session.access_token, session.user.id);
    } else {
      syncSocketAuth(null, null);
    }
  }, [session, profile, profileLoaded]);

  useEffect(() => {
    if (!supabase || !session) return;
    const socket = getSocket();
    const onConnectError = (err: Error) => {
      if (err.message === 'AUTH_REQUIRED') {
        const now = Date.now();
        if (now - lastRefreshRef.current >= 10_000) {
          lastRefreshRef.current = now;
          void supabase.auth.refreshSession();
        }
      } else if (err.message === 'ACCESS_DENIED') {
        void loadProfile(supabase, session);
      }
    };
    socket.on('connect_error', onConnectError);
    return () => {
      socket.off('connect_error', onConnectError);
    };
  }, [supabase, session, loadProfile]);

  const navigateToRoom = (code: string) => {
    const upper = code.toUpperCase();
    window.history.pushState(null, '', `/room/${upper}`);
    setRoomCode(upper);
  };

  const navigateHome = () => {
    window.history.pushState(null, '', '/');
    setRoomCode(null);
  };

  const handleSignOut = async () => {
    await supabase?.auth.signOut();
    setAccessToken(null);
    syncSocketAuth(null, null);
    navigateHome();
  };

  const handleRefreshProfile = async () => {
    if (supabase && session) {
      await loadProfile(supabase, session);
    }
  };

  if (!authReady || (session && !profileLoaded)) {
    return (
      <div className="min-h-screen bg-[#0B0B0B] text-[#A3A3A3] flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-6 h-6 animate-spin text-white" />
      </div>
    );
  }

  if (!supabase) {
    return (
      <div className="min-h-screen bg-[#0B0B0B] text-white flex items-center justify-center p-4">
        <div className="max-w-sm w-full rounded-[20px] bg-[#1C1C1C] border border-[#404040] p-6 text-center">
          <h2 className="text-[20px] font-semibold mb-2">{t('authNotConfiguredTitle')}</h2>
          <p className="text-sm text-[#A3A3A3]">{t('authNotConfiguredDesc')}</p>
        </div>
      </div>
    );
  }

  const renderNoticeScreen = (
    icon: React.ReactNode,
    title: string,
    desc: string,
    ctaLabel: string,
    onCta: () => void,
    emailPill?: string
  ) => (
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
      <main className="flex-1 w-full max-w-md mx-auto px-5 py-8 flex flex-col justify-center">
        <div className="rounded-[20px] bg-[#1C1C1C] border border-[#404040] p-6 flex flex-col gap-5 text-center">
          <div className="w-12 h-12 rounded-full bg-[#0B0B0B] border border-[#404040] flex items-center justify-center mx-auto">
            {icon}
          </div>
          <div className="flex flex-col gap-2">
            <h1 className="text-[22px] font-semibold text-white">{title}</h1>
            {emailPill && (
              <div className="rounded-[12px] bg-[#0B0B0B] border border-[#404040] px-3.5 py-2.5 text-sm font-medium text-white break-all">
                {emailPill}
              </div>
            )}
            <p className="text-sm text-[#A3A3A3] leading-relaxed">{desc}</p>
          </div>
          <button
            type="button"
            onClick={onCta}
            className="w-full h-14 rounded-[14px] bg-white hover:bg-[#E5E5E5] text-[#0B0B0B] font-semibold text-[16px] transition-all cursor-pointer"
          >
            {ctaLabel}
          </button>
        </div>
      </main>
    </div>
  );

  if (authCallback?.status === 'error') {
    return renderNoticeScreen(
      <AlertCircle className="w-5 h-5 text-white" />,
      t('emailConfirmErrorTitle'),
      authCallback.detail || t('emailConfirmErrorDesc'),
      t('backToSignInBtn'),
      () => setAuthCallback(null)
    );
  }

  if (!session) {
    return <LoginPage supabase={supabase} pendingRoomCode={roomCode} />;
  }

  if (!profile || isProfileSuspended(profile)) {
    const suspended = isProfileSuspended(profile);
    return (
      <div className="min-h-screen bg-[#0B0B0B] text-white flex items-center justify-center p-4">
        <div className="max-w-sm w-full rounded-[20px] bg-[#1C1C1C] border border-[#404040] p-6 flex flex-col gap-4 text-center">
          <div>
            <p className="text-xs text-[#A3A3A3] truncate mb-2">{session.user.email}</p>
            <h2 className="text-[20px] font-semibold mb-1.5">
              {suspended ? t('suspendedTitle') : t('profileLoadErrorTitle')}
            </h2>
            <p className="text-sm text-[#A3A3A3] leading-relaxed">
              {suspended ? t('suspendedDesc') : t('profileLoadErrorDesc')}
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => void handleRefreshProfile()}
              className="w-full h-12 rounded-[12px] bg-white hover:bg-[#E5E5E5] text-[#0B0B0B] font-semibold text-sm cursor-pointer"
            >
              {t('refreshStatusBtn')}
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="w-full h-12 rounded-[12px] border border-[#404040] text-[#A3A3A3] hover:text-white text-sm cursor-pointer"
            >
              {t('signOutBtn')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (authCallback?.status === 'confirmed') {
    return renderNoticeScreen(
      <CheckCircle2 className="w-5 h-5 text-white" />,
      t('emailConfirmedTitle'),
      t('emailConfirmedDesc'),
      t('continueToAppBtn'),
      () => setAuthCallback(null),
      session.user.email
    );
  }

  if (roomCode) {
    return (
      <RoomPage
        roomCode={roomCode}
        profile={profile}
        onLeave={navigateHome}
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <HomePage
      supabase={supabase}
      session={session}
      profile={profile}
      onRefreshProfile={handleRefreshProfile}
      onSignOut={handleSignOut}
      onEnterRoom={(code) => navigateToRoom(code)}
    />
  );
};

export const App: React.FC = () => (
  <I18nProvider>
    <AppContent />
  </I18nProvider>
);

export default App;
