import React, { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BrandLogo, LanguageToggle, useI18n } from '../i18n';
import { saveNickname } from '../lib/storage';

interface LoginPageProps {
  supabase: SupabaseClient;
  pendingRoomCode?: string | null;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  supabase,
  pendingRoomCode,
}) => {
  const { t } = useI18n();
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(id);
  }, [resendCooldown]);

  const handleResend = async () => {
    if (!confirmEmail || resending || resendCooldown > 0) return;
    setError(null);
    setInfoNotice(null);
    setResending(true);
    try {
      const { error: resendErr } = await supabase.auth.resend({
        type: 'signup',
        email: confirmEmail,
        options: { emailRedirectTo: window.location.origin },
      });
      if (resendErr) {
        setError(resendErr.message);
      } else {
        setInfoNotice(t('resendEmailSent'));
        setResendCooldown(60);
      }
    } finally {
      setResending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authBusy) return;
    setError(null);
    setInfoNotice(null);
    setAuthBusy(true);

    try {
      const cleanEmail = email.trim();
      if (authMode === 'signin') {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (signInErr) setError(signInErr.message);
      } else {
        const cleanName = displayName.trim().slice(0, 24);
        if (cleanName) saveNickname(cleanName);
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: { display_name: cleanName || cleanEmail.split('@')[0] },
          },
        });
        if (signUpErr) {
          setError(signUpErr.message);
        } else if (!data.session) {
          setConfirmEmail(cleanEmail);
          setResendCooldown(60);
        }
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const header = (
    <header className="w-full max-w-2xl mx-auto px-5 pt-6 flex items-center justify-between">
      <div className="flex items-center gap-3 text-white">
        <BrandLogo width={42} height={28} />
        <span className="text-[20px] font-semibold tracking-[-0.02em]">
          {t('appName')}
        </span>
      </div>
      <LanguageToggle />
    </header>
  );

  if (confirmEmail) {
    return (
      <div className="min-h-screen bg-[#0B0B0B] text-white flex flex-col">
        {header}
        <main className="flex-1 w-full max-w-md mx-auto px-5 py-8 flex flex-col justify-center">
          <div className="rounded-[20px] bg-[#1C1C1C] border border-[#404040] p-6 flex flex-col gap-5 text-center">
            <div className="w-12 h-12 rounded-full bg-[#0B0B0B] border border-[#404040] flex items-center justify-center mx-auto">
              <Mail className="w-5 h-5 text-white" />
            </div>

            <div className="flex flex-col gap-2">
              <h1 className="text-[22px] font-semibold text-white">
                {t('verifyEmailTitle')}
              </h1>
              <p className="text-sm text-[#A3A3A3] leading-relaxed">
                {t('verifyEmailDesc')}
              </p>
              <div className="rounded-[12px] bg-[#0B0B0B] border border-[#404040] px-3.5 py-2.5 text-sm font-medium text-white break-all">
                {confirmEmail}
              </div>
              <p className="text-xs text-[#A3A3A3] leading-relaxed pt-1">
                {t('verifyEmailHint')}
              </p>
            </div>

            {error && (
              <div className="rounded-[14px] bg-[#0B0B0B] border border-white/40 px-4 py-3 text-sm text-white text-left">
                {error}
              </div>
            )}
            {infoNotice && (
              <div className="rounded-[14px] bg-[#0B0B0B] border border-[#404040] px-4 py-3 text-sm text-[#D4D4D4] text-left">
                {infoNotice}
              </div>
            )}

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setConfirmEmail(null);
                  setAuthMode('signin');
                  setError(null);
                  setInfoNotice(null);
                }}
                className="w-full h-14 rounded-[14px] bg-white hover:bg-[#E5E5E5] text-[#0B0B0B] font-semibold text-[16px] transition-all cursor-pointer"
              >
                {t('backToSignInBtn')}
              </button>
              <button
                type="button"
                disabled={resending || resendCooldown > 0}
                onClick={() => void handleResend()}
                className="w-full h-12 rounded-[12px] border border-[#404040] hover:border-white disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                {resending
                  ? t('signingIn')
                  : resendCooldown > 0
                    ? t('resendCooldownBtn', { sec: resendCooldown })
                    : t('resendEmailBtn')}
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0B0B] text-white flex flex-col">
      {header}

      <main className="flex-1 w-full max-w-md mx-auto px-5 py-8 flex flex-col justify-center">
        <div className="rounded-[20px] bg-[#1C1C1C] border border-[#404040] p-6 flex flex-col gap-5">
          <div>
            {pendingRoomCode && (
              <div className="inline-flex items-center px-3 py-1 rounded-full bg-[#0B0B0B] border border-[#404040] text-xs font-medium text-white mb-3">
                {t('signInToJoinRoom', { code: pendingRoomCode })}
              </div>
            )}
            <h1 className="text-[22px] font-semibold text-white mb-1">
              {authMode === 'signin' ? t('signInTab') : t('signUpTab')}
            </h1>
            <p className="text-sm text-[#A3A3A3] leading-relaxed">
              {t('loginSubtitle')}
            </p>
          </div>

          {error && (
            <div className="rounded-[14px] bg-[#0B0B0B] border border-white/40 px-4 py-3 text-sm text-white">
              {error}
            </div>
          )}
          {infoNotice && (
            <div className="rounded-[14px] bg-[#0B0B0B] border border-[#404040] px-4 py-3 text-sm text-[#D4D4D4]">
              {infoNotice}
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3">
            <div className="grid grid-cols-2 rounded-[12px] bg-[#0B0B0B] p-1 border border-[#404040] text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signin');
                  setError(null);
                }}
                className={`h-9 rounded-lg transition-colors cursor-pointer ${
                  authMode === 'signin'
                    ? 'bg-white text-[#0B0B0B] font-semibold'
                    : 'text-[#A3A3A3]'
                }`}
              >
                {t('signInTab')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signup');
                  setError(null);
                }}
                className={`h-9 rounded-lg transition-colors cursor-pointer ${
                  authMode === 'signup'
                    ? 'bg-white text-[#0B0B0B] font-semibold'
                    : 'text-[#A3A3A3]'
                }`}
              >
                {t('signUpTab')}
              </button>
            </div>

            {authMode === 'signup' && (
              <div>
                <label className="block text-xs text-[#A3A3A3] mb-1.5">
                  {t('displayNameOptional')}
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={24}
                  placeholder={t('nicknamePlaceholder')}
                  className="w-full h-12 rounded-[12px] bg-[#0B0B0B] border border-[#404040] px-3.5 text-sm text-white placeholder:text-[#737373] focus:outline-none focus:border-white"
                />
              </div>
            )}

            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('emailPlaceholder')}
              className="w-full h-12 rounded-[12px] bg-[#0B0B0B] border border-[#404040] px-3.5 text-sm text-white placeholder:text-[#737373] focus:outline-none focus:border-white"
            />
            <input
              type="password"
              required
              minLength={6}
              autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('passwordPlaceholder')}
              className="w-full h-12 rounded-[12px] bg-[#0B0B0B] border border-[#404040] px-3.5 text-sm text-white placeholder:text-[#737373] focus:outline-none focus:border-white"
            />

            <button
              type="submit"
              disabled={authBusy}
              className="w-full h-14 mt-1 rounded-[14px] bg-white hover:bg-[#E5E5E5] disabled:opacity-50 text-[#0B0B0B] font-semibold text-[16px] transition-all cursor-pointer"
            >
              {authBusy
                ? t('signingIn')
                : authMode === 'signin'
                  ? t('signInBtn')
                  : t('signUpBtn')}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
};
