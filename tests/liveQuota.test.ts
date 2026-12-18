import test from 'node:test';
import assert from 'node:assert/strict';
import { acquireLiveSessionSlot, activateLiveSessionSlot, releaseLiveSessionSlot, validateActiveLiveSession, getLiveQuotaSnapshot } from '../server/services/liveQuotaService.ts';
import { handleLiveSessionCreateRequest } from '../server/routes/handlers.ts';

test('owner checks and Live quota fail closed in production', async () => {
  process.env.NODE_ENV = 'production';
  process.env.FIREBASE_CLIENT_EMAIL = '';
  process.env.FIREBASE_PRIVATE_KEY = '';
  process.env.OWNER_EMAIL = '';
  process.env.OWNER_UID = '';
  const noOwner = await handleLiveSessionCreateRequest(undefined, {});
  assert.equal(noOwner.status, 503);
  assert.equal(noOwner.body.code, 'OWNER_NOT_CONFIGURED');
  process.env.OWNER_EMAIL = 'owner@example.invalid';
  const unauth = await handleLiveSessionCreateRequest(undefined, {});
  assert.equal(unauth.status, 401);
  assert.equal(unauth.body.code, 'UNAUTHORIZED');
  await assert.rejects(getLiveQuotaSnapshot('test-user'), { code: 'LIVE_QUOTA_STORAGE_UNAVAILABLE' });
});

test('local quota counts session attempts and validates active IDs', async () => {
  process.env.NODE_ENV = 'development';
  process.env.VERCEL = '';
  process.env.FIREBASE_CLIENT_EMAIL = '';
  process.env.FIREBASE_PRIVATE_KEY = '';
  process.env.MAX_LIVE_SESSIONS_PER_DAY = '2';
  const uid = 'quota-test';
  const slot = await acquireLiveSessionSlot(uid);
  assert.equal(slot.snapshot.dailyUsed, 1);
  await assert.rejects(acquireLiveSessionSlot(uid), { code: 'LIVE_SESSION_ALREADY_ACTIVE' });
  const active = await activateLiveSessionSlot(uid, slot.reservationId, 'mock-interaction', slot.expiresAtMs);
  assert.equal(active.activeSessionId, 'mock-interaction');
  assert.equal((await validateActiveLiveSession(uid, 'mock-interaction')).valid, true);
  assert.equal((await validateActiveLiveSession(uid, 'wrong')).valid, false);
  const released = await releaseLiveSessionSlot(uid, 'mock-interaction');
  assert.equal(released.dailyUsed, 1);
  assert.equal((await validateActiveLiveSession(uid, 'mock-interaction')).valid, false);
  const second = await acquireLiveSessionSlot(uid);
  await releaseLiveSessionSlot(uid, second.reservationId);
  await assert.rejects(acquireLiveSessionSlot(uid), { code: 'LIVE_DAILY_LIMIT_REACHED' });
});
