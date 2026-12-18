import { redisChatQuota, redisDuplicateRequest, usesRedisQuota } from './redisQuotaService.ts';
import { GeminiServiceError } from './geminiService.ts';
import { FieldValue } from 'firebase-admin/firestore';
import { getServerConfig } from '../config/env.ts';
import { getAdminFirestoreIfAvailable } from './authService.ts';

export interface UsageSnapshot {
  dateId: string;
  dailyUsed: number;
  dailyLimit: number;
  minuteUsed: number;
  minuteLimit: number;
  storageMode: 'firestore-transaction' | 'redis-transaction' | 'server-memory';
}

export class RateLimitError extends Error {
  public readonly statusCode = 429;
  public readonly code: string;
  public readonly retryAfterSeconds: number;
  public readonly usage: UsageSnapshot;

  constructor(code: string, message: string, retryAfterSeconds: number, usage: UsageSnapshot) {
    super(message);
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
    this.usage = usage;
  }
}

interface MemoryUsageState {
  dateId: string;
  dailyCount: number;
  minuteTimestamps: number[];
}

const memoryUsageByUid = new Map<string, MemoryUsageState>();
const seenRequestIds = new Map<string, number>();

function getTodayDateId(): string {
  // Use UTC+7 (Asia/Bangkok) for Thai owner daily quota reset clarity
  const bangkokNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return bangkokNow.toISOString().slice(0, 10);
}

function pruneOldRequestIds(now: number): void {
  if (seenRequestIds.size < 200) return;
  for (const [key, exp] of seenRequestIds.entries()) {
    if (exp < now) seenRequestIds.delete(key);
  }
}

export async function checkDuplicateRequestId(uid: string, requestId: string | undefined): Promise<boolean> {
  if (!requestId) return false;
  if (usesRedisQuota()) return redisDuplicateRequest(uid, requestId);
  const now = Date.now();
  pruneOldRequestIds(now);
  const compositeKey = `${uid}:${requestId}`;
  const existingExp = seenRequestIds.get(compositeKey);
  if (existingExp && existingExp > now) {
    return true;
  }
  seenRequestIds.set(compositeKey, now + 120_000);
  return false;
}

export async function getUsageSnapshot(uid: string): Promise<UsageSnapshot> {
  const cfg = getServerConfig();
  const dateId = getTodayDateId();
  const now = Date.now();
  if (usesRedisQuota()) {
    const result = await redisChatQuota({ uid, dateId, now, dailyLimit: cfg.maxAiRequestsPerDay, minuteLimit: cfg.maxAiRequestsPerMinute, consume: false });
    return { dateId, dailyUsed: result.dailyUsed, dailyLimit: cfg.maxAiRequestsPerDay,
      minuteUsed: result.minuteUsed, minuteLimit: cfg.maxAiRequestsPerMinute, storageMode: 'redis-transaction' };
  }
  const adminDb = getAdminFirestoreIfAvailable();

  if (adminDb) {
    try {
      const ref = adminDb.doc(`users/${uid}/usage/${dateId}`);
      const snap = await ref.get();
      const data = snap.data() as { count?: number; minuteTimestamps?: number[] } | undefined;
      const minuteTimestamps = (data?.minuteTimestamps || []).filter((ts) => now - ts < 60_000);
      return {
        dateId,
        dailyUsed: data?.count ?? 0,
        dailyLimit: cfg.maxAiRequestsPerDay,
        minuteUsed: minuteTimestamps.length,
        minuteLimit: cfg.maxAiRequestsPerMinute,
        storageMode: 'firestore-transaction',
      };
    } catch {
      // Fall through to memory snapshot if Firestore Admin read fails
    }
  }

  const state = memoryUsageByUid.get(uid);
  if (!state || state.dateId !== dateId) {
    return {
      dateId,
      dailyUsed: 0,
      dailyLimit: cfg.maxAiRequestsPerDay,
      minuteUsed: 0,
      minuteLimit: cfg.maxAiRequestsPerMinute,
      storageMode: 'server-memory',
    };
  }
  const activeMinute = state.minuteTimestamps.filter((ts) => now - ts < 60_000);
  return {
    dateId,
    dailyUsed: state.dailyCount,
    dailyLimit: cfg.maxAiRequestsPerDay,
    minuteUsed: activeMinute.length,
    minuteLimit: cfg.maxAiRequestsPerMinute,
    storageMode: 'server-memory',
  };
}

export async function consumeAiQuotaOrThrow(uid: string): Promise<UsageSnapshot> {
  const cfg = getServerConfig();
  const dateId = getTodayDateId();
  const now = Date.now();
  if (usesRedisQuota()) {
    const result = await redisChatQuota({ uid, dateId, now, dailyLimit: cfg.maxAiRequestsPerDay, minuteLimit: cfg.maxAiRequestsPerMinute, consume: true });
    const usage: UsageSnapshot = { dateId, dailyUsed: result.dailyUsed, dailyLimit: cfg.maxAiRequestsPerDay,
      minuteUsed: result.minuteUsed, minuteLimit: cfg.maxAiRequestsPerMinute, storageMode: 'redis-transaction' };
    if (result.code !== 'OK') throw new RateLimitError(result.code,
      result.code === 'DAILY_LIMIT_REACHED' ? 'ใช้งาน AI ครบโควตาวันนี้แล้ว' : 'ส่งคำขอถี่เกินไป กรุณารอสักครู่',
      result.retryAfterSeconds, usage);
    return usage;
  }
  const adminDb = getAdminFirestoreIfAvailable();

  if (adminDb) {
    try {
      const ref = adminDb.doc(`users/${uid}/usage/${dateId}`);
      const result = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const data = snap.data() as { count?: number; minuteTimestamps?: number[] } | undefined;
        const currentDaily = snap.exists ? (data?.count ?? 0) : 0;
        const recentMinute = (data?.minuteTimestamps ?? []).filter((ts) => now - ts < 60_000);

        if (currentDaily >= cfg.maxAiRequestsPerDay) {
          throw new RateLimitError(
            'DAILY_LIMIT_REACHED',
            `ใช้งาน AI ครบโควตาที่แอปกำหนดสำหรับวันนี้แล้ว (${currentDaily}/${cfg.maxAiRequestsPerDay} ครั้ง) เพื่อปกป้อง Free Tier`,
            3600,
            {
              dateId,
              dailyUsed: currentDaily,
              dailyLimit: cfg.maxAiRequestsPerDay,
              minuteUsed: recentMinute.length,
              minuteLimit: cfg.maxAiRequestsPerMinute,
              storageMode: 'firestore-transaction',
            }
          );
        }

        if (recentMinute.length >= cfg.maxAiRequestsPerMinute) {
          const oldest = recentMinute[0];
          const retryAfter = Math.max(5, Math.ceil((60_000 - (now - oldest)) / 1000));
          throw new RateLimitError(
            'MINUTE_LIMIT_REACHED',
            `ส่งคำถามถี่เกินไป (${recentMinute.length}/${cfg.maxAiRequestsPerMinute} ครั้ง/นาที) กรุณารอสัก ${retryAfter} วินาที`,
            retryAfter,
            {
              dateId,
              dailyUsed: currentDaily,
              dailyLimit: cfg.maxAiRequestsPerDay,
              minuteUsed: recentMinute.length,
              minuteLimit: cfg.maxAiRequestsPerMinute,
              storageMode: 'firestore-transaction',
            }
          );
        }

        const nextDaily = currentDaily + 1;
        const nextMinute = [...recentMinute, now];
        tx.set(
          ref,
          {
            ownerId: uid,
            dateId,
            count: nextDaily,
            minuteTimestamps: nextMinute,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );

        return {
          dateId,
          dailyUsed: nextDaily,
          dailyLimit: cfg.maxAiRequestsPerDay,
          minuteUsed: nextMinute.length,
          minuteLimit: cfg.maxAiRequestsPerMinute,
          storageMode: 'firestore-transaction' as const,
        };
      });
      return result;
    } catch (err) {
      if (err instanceof RateLimitError) throw err;
      // Fall back to server-memory rate limiter if IAM Firestore access is unavailable
    }
  }

  if (process.env.VERCEL === '1' || process.env.NODE_ENV === 'production') {
    throw new GeminiServiceError(503, 'AI_QUOTA_STORAGE_UNAVAILABLE', 'ระบบควบคุมโควตา AI ไม่พร้อมใช้งาน กรุณาตรวจสอบการตั้งค่า Redis หรือ Firestore');
  }
  let state = memoryUsageByUid.get(uid);
  if (!state || state.dateId !== dateId) {
    state = { dateId, dailyCount: 0, minuteTimestamps: [] };
    memoryUsageByUid.set(uid, state);
  }
  state.minuteTimestamps = state.minuteTimestamps.filter((ts) => now - ts < 60_000);

  if (state.dailyCount >= cfg.maxAiRequestsPerDay) {
    throw new RateLimitError(
      'DAILY_LIMIT_REACHED',
      `ใช้งาน AI ครบโควตาที่แอปกำหนดสำหรับวันนี้แล้ว (${state.dailyCount}/${cfg.maxAiRequestsPerDay} ครั้ง) เพื่อปกป้อง Free Tier`,
      3600,
      {
        dateId,
        dailyUsed: state.dailyCount,
        dailyLimit: cfg.maxAiRequestsPerDay,
        minuteUsed: state.minuteTimestamps.length,
        minuteLimit: cfg.maxAiRequestsPerMinute,
        storageMode: 'server-memory',
      }
    );
  }

  if (state.minuteTimestamps.length >= cfg.maxAiRequestsPerMinute) {
    const oldest = state.minuteTimestamps[0];
    const retryAfter = Math.max(5, Math.ceil((60_000 - (now - oldest)) / 1000));
    throw new RateLimitError(
      'MINUTE_LIMIT_REACHED',
      `ส่งคำถามถี่เกินไป (${state.minuteTimestamps.length}/${cfg.maxAiRequestsPerMinute} ครั้ง/นาที) กรุณารอสัก ${retryAfter} วินาที`,
      retryAfter,
      {
        dateId,
        dailyUsed: state.dailyCount,
        dailyLimit: cfg.maxAiRequestsPerDay,
        minuteUsed: state.minuteTimestamps.length,
        minuteLimit: cfg.maxAiRequestsPerMinute,
        storageMode: 'server-memory',
      }
    );
  }

  state.dailyCount += 1;
  state.minuteTimestamps.push(now);

  return {
    dateId,
    dailyUsed: state.dailyCount,
    dailyLimit: cfg.maxAiRequestsPerDay,
    minuteUsed: state.minuteTimestamps.length,
    minuteLimit: cfg.maxAiRequestsPerMinute,
    storageMode: 'server-memory',
  };
}
