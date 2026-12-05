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

export function isProfileSuspended(profile: UserProfile): boolean {
  return profile.role !== 'admin' && profile.access_status === 'suspended';
}

export function extractBearerToken(
  authHeader?: string,
  queryToken?: unknown
): string | undefined {
  if (authHeader) {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match?.[1]?.trim()) return match[1].trim();
  }
  if (typeof queryToken === 'string' && queryToken.trim()) {
    return queryToken.trim();
  }
  return undefined;
}

export async function verifyUserAccess(accessToken?: string): Promise<UserProfile> {
  if (!isAuthEnabled()) {
    throw new AppError('AUTH_REQUIRED', 'Authentication is not configured');
  }
  if (!accessToken) {
    throw new AppError('AUTH_REQUIRED', 'Sign in required');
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

  if (profileError || !profile) {
    throw new AppError('ACCESS_DENIED', 'User profile not found');
  }
  if (isProfileSuspended(profile)) {
    throw new AppError('ACCESS_DENIED', 'Account is suspended');
  }

  return profile;
}

export async function verifyHostAccess(accessToken?: string): Promise<UserProfile> {
  const profile = await verifyUserAccess(accessToken);
  if (!isProfileAllowed(profile)) {
    throw new AppError('ACCESS_DENIED', 'Account pending approval or inactive');
  }
  return profile;
}
