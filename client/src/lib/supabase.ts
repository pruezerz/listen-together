import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { UserProfile } from '@listen-together/shared';

interface AuthConfig {
  enabled: boolean;
  supabaseUrl: string;
  supabasePublishableKey: string;
}

let initPromise: Promise<SupabaseClient | null> | null = null;
let cachedClient: SupabaseClient | null = null;
let currentAccessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  currentAccessToken = token;
}

export function getAccessToken(): string | null {
  return currentAccessToken;
}

export function getSupabaseClient(): Promise<SupabaseClient | null> {
  if (cachedClient) return Promise.resolve(cachedClient);
  if (initPromise) return initPromise;

  initPromise = fetch('/api/auth-config')
    .then(async (res) => {
      if (!res.ok) return null;
      const cfg = (await res.json()) as AuthConfig;
      if (!cfg.enabled || !cfg.supabaseUrl || !cfg.supabasePublishableKey) return null;
      cachedClient = createClient(cfg.supabaseUrl, cfg.supabasePublishableKey);
      return cachedClient;
    })
    .catch(() => null);

  return initPromise;
}

export async function fetchMyProfile(
  client: SupabaseClient,
  userId: string
): Promise<UserProfile | null> {
  const { data, error } = await client
    .from('profiles')
    .select('id, email, display_name, role, access_status, plan, plan_expires_at')
    .eq('id', userId)
    .maybeSingle<UserProfile>();
  return error ? null : data;
}

export function isProfileAllowed(profile: UserProfile | null): boolean {
  if (!profile) return false;
  if (profile.role === 'admin') return true;
  if (profile.access_status !== 'active') return false;
  if (!profile.plan_expires_at) return true;
  return new Date(profile.plan_expires_at).getTime() > Date.now();
}

export function isProfileSuspended(profile: UserProfile | null): boolean {
  return Boolean(profile && profile.role !== 'admin' && profile.access_status === 'suspended');
}

export async function fetchAllProfiles(client: SupabaseClient): Promise<UserProfile[]> {
  const { data, error } = await client
    .from('profiles')
    .select('id, email, display_name, role, access_status, plan, plan_expires_at')
    .order('created_at', { ascending: false });
  return error || !data ? [] : (data as UserProfile[]);
}

export async function adminSetUserAccess(
  client: SupabaseClient,
  targetUserId: string,
  newStatus: 'pending' | 'active' | 'suspended',
  newPlan: 'free' | 'pro',
  daysValid?: number | null
): Promise<string | null> {
  const { error } = await client.rpc('admin_set_user_access', {
    target_user_id: targetUserId,
    new_status: newStatus,
    new_plan: newPlan,
    days_valid: daysValid ?? null,
  });
  return error ? error.message : null;
}
