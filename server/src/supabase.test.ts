import assert from 'node:assert/strict';
import test from 'node:test';
import type { UserProfile } from '@listen-together/shared';
import { AppError, config } from './config.js';
import {
  extractBearerToken,
  isProfileAllowed,
  isProfileSuspended,
  verifyHostAccess,
  verifyUserAccess,
} from './supabase.js';

const baseProfile: UserProfile = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'user@example.com',
  display_name: 'User',
  role: 'user',
  access_status: 'pending',
  plan: 'free',
  plan_expires_at: null,
};

test('extractBearerToken parses Authorization header and optional query token', () => {
  assert.equal(extractBearerToken('Bearer abc.123'), 'abc.123');
  assert.equal(extractBearerToken('bearer   xyz  '), 'xyz');
  assert.equal(extractBearerToken('Basic abc'), undefined);
  assert.equal(extractBearerToken(undefined, 'query-tok'), 'query-tok');
  assert.equal(extractBearerToken(undefined, '   '), undefined);
  assert.equal(extractBearerToken('Bearer hdr', 'query-tok'), 'hdr');
});

test('isProfileAllowed checks role, active status, and expiration', () => {
  assert.equal(isProfileAllowed({ ...baseProfile, role: 'admin', access_status: 'suspended' }), true);
  assert.equal(isProfileAllowed({ ...baseProfile, access_status: 'active', plan_expires_at: null }), true);
  assert.equal(
    isProfileAllowed({
      ...baseProfile,
      access_status: 'active',
      plan_expires_at: new Date(Date.now() + 60_000).toISOString(),
    }),
    true
  );
  assert.equal(
    isProfileAllowed({
      ...baseProfile,
      access_status: 'active',
      plan_expires_at: new Date(Date.now() - 60_000).toISOString(),
    }),
    false
  );
  assert.equal(isProfileAllowed({ ...baseProfile, access_status: 'pending' }), false);
  assert.equal(isProfileAllowed({ ...baseProfile, access_status: 'suspended' }), false);
});

test('isProfileSuspended blocks suspended non-admins only', () => {
  assert.equal(isProfileSuspended({ ...baseProfile, access_status: 'suspended' }), true);
  assert.equal(isProfileSuspended({ ...baseProfile, role: 'admin', access_status: 'suspended' }), false);
  assert.equal(isProfileSuspended({ ...baseProfile, access_status: 'pending' }), false);
  assert.equal(isProfileSuspended({ ...baseProfile, access_status: 'active' }), false);
});

test('verifyUserAccess and verifyHostAccess fail closed when token or config is missing', async () => {
  const prevUrl = config.supabaseUrl;
  const prevKey = config.supabasePublishableKey;
  try {
    config.supabaseUrl = 'https://example.supabase.co';
    config.supabasePublishableKey = 'sb_publishable_test';
    await assert.rejects(
      () => verifyUserAccess(undefined),
      (err: unknown) => err instanceof AppError && err.errorCode === 'AUTH_REQUIRED'
    );
    await assert.rejects(
      () => verifyHostAccess(undefined),
      (err: unknown) => err instanceof AppError && err.errorCode === 'AUTH_REQUIRED'
    );

    config.supabaseUrl = '';
    config.supabasePublishableKey = '';
    await assert.rejects(
      () => verifyUserAccess('some-token'),
      (err: unknown) => err instanceof AppError && err.errorCode === 'AUTH_REQUIRED'
    );
    await assert.rejects(
      () => verifyHostAccess('some-token'),
      (err: unknown) => err instanceof AppError && err.errorCode === 'AUTH_REQUIRED'
    );
  } finally {
    config.supabaseUrl = prevUrl;
    config.supabasePublishableKey = prevKey;
  }
});
