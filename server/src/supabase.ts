import { createClient } from '@supabase/supabase-js';
import type { UserProfile } from '@listen-together/shared';
import { AppError, config } from './config.js';

export const isAuthEnabled = (): boolean =>
  Boolean(config.supabaseUrl && config.supabasePublishableKey);

export function isProfileAllowed(profile: UserProfile): boolean {
  if (profile.role === 'admin') return true;
  if (profile.access_status !== 'active') return false;
  if (!profile.plan_expires_at) return true;
  return new Date(profile.plan_expires_at).getTime() > Date.now();
}

export async function verifyHostAccess(
  accessToken?: string
): Promise<UserProfile | null> {
  if (!isAuthEnabled()) return null;
  if (!accessToken) {
    throw new AppError('AUTH_REQUIRED', 'Sign in required to create a room');
  }

  const supabase = createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });

  const { data: userData, error: userError } = await supabase.auth.getUser(accessToken);
  if (userError || !userData.user) {
    throw new AppError('AUTH_REQUIRED', 'Invalid or expired session');
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, email, display_name, role, access_status, plan, plan_expires_at')
    .eq('id', userData.user.id)
    .maybeSingle<UserProfile>();

  if (profileError || !profile || !isProfileAllowed(profile)) {
    throw new AppError('ACCESS_DENIED', 'Account pending approval or inactive');
  }

  return profile;
}
