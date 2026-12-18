import crypto from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { getServerConfig } from '../config/env.ts';
import { getAdminFirestoreIfAvailable } from './authService.ts';
import { redisLiveQuota, usesRedisQuota } from './redisQuotaService.ts';
import { GeminiServiceError } from './geminiService.ts';

export interface LiveQuotaSnapshot {
  dateId: string;
  dailyUsed: number;
  dailyLimit: number;
  maxSessionSeconds: number;
  activeSessionId: string | null;
  activeExpiresAt: number | null;
  quotaExhaustedToday: boolean;
  storageMode: 'firestore-transaction' | 'redis-transaction' | 'server-memory';
  persistentAcrossInstances: boolean;
}

export class LiveQuotaError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly liveUsage: LiveQuotaSnapshot;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    liveUsage: LiveQuotaSnapshot
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.liveUsage = liveUsage;
  }
}

interface MemoryLiveState {
  dateId: string;
  dailyCount: number;
  quotaExhaustedToday: boolean;
  activeSession: {
    reservationId: string;
    interactionId: string | null;
    startedAtMs: number;
    expiresAtMs: number;
  } | null;
}

const memoryLiveByUid = new Map<string, MemoryLiveState>();

/** Diagnose without emitting credentials, IDs, request data or raw error text. */
function quotaStorageUnavailable(stage: string, error?: unknown): GeminiServiceError {
  const record = error && typeof error === 'object'
    ? error as { code?: unknown; message?: unknown }
    : {};
  const code = String(record.code ?? '').toLowerCase();
  const message = typeof record.message === 'string' ? record.message.toLowerCase() : '';
  const check = (numeric: string, label: string) =>
    code === numeric || code.replace(/-/g, '_') === label ||
    message.includes(label) || message.includes(label.replace(/_/g, ' '));
  let reason = 'FIRESTORE_OTHER';
  if (stage === 'missing-admin') reason = 'FIRESTORE_ADMIN_MISSING';
  else if (message.includes('invalid_grant') || message.includes('invalid jwt') ||
      message.includes('invalid signature') || message.includes('private key') ||
      code === 'app/invalid-credential') reason = 'FIRESTORE_INVALID_CREDENTIAL';
  else if (check('7', 'permission_denied') || message.includes('missing or insufficient permissions')) reason = 'FIRESTORE_PERMISSION_DENIED';
  else if (check('5', 'not_found') || message.includes('database does not exist')) reason = 'FIRESTORE_NOT_FOUND';
  else if (check('8', 'resource_exhausted') || message.includes('quota exceeded')) reason = 'FIRESTORE_QUOTA_EXCEEDED';
  else if (check('16', 'unauthenticated')) reason = 'FIRESTORE_UNAUTHENTICATED';
  else if (check('9', 'failed_precondition')) reason = 'FIRESTORE_FAILED_PRECONDITION';
  else if (check('14', 'unavailable')) reason = 'FIRESTORE_UNAVAILABLE';
  else if (check('4', 'deadline_exceeded')) reason = 'FIRESTORE_TIMEOUT';
  else if (check('3', 'invalid_argument')) reason = 'FIRESTORE_INVALID_ARGUMENT';
  else if (message.includes('cannot find module') || message.includes('module not found')) reason = 'FIRESTORE_DEPENDENCY_MISSING';
  console.warn('[EVO Live quota]', { stage, reason, grpcCode: /^\d{1,2}$/.test(code) ? code : undefined });
  return new GeminiServiceError(
    503, 'LIVE_QUOTA_STORAGE_UNAVAILABLE',
    `ระบบควบคุมโควตา Live Voice ไม่สามารถเชื่อมต่อ Firestore ได้ (วินิจฉัย: ${reason} / ${stage})`
  );
}

function getLiveQuotaDatabase() {
  try {
    const cfg = getServerConfig();
    const adminDb = getAdminFirestoreIfAvailable();
    if (!adminDb && (process.env.VERCEL === '1' || process.env.NODE_ENV === 'production' ||
      cfg.firebaseClientEmail || cfg.firebasePrivateKey)) {
      throw quotaStorageUnavailable('missing-admin');
    }
    return adminDb;
  } catch (err) {
    if (err instanceof GeminiServiceError) throw err;
    throw quotaStorageUnavailable('initialize', err);
  }
}

function getTodayDateId(): string {
  // UTC+7 (Asia/Bangkok) for Thai owner daily quota clarity
  const bangkokNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return bangkokNow.toISOString().slice(0, 10);
}

function getOrResetMemoryState(uid: string, dateId: string): MemoryLiveState {
  let state = memoryLiveByUid.get(uid);
  if (!state || state.dateId !== dateId) {
    state = {
      dateId,
      dailyCount: 0,
      quotaExhaustedToday: false,
      activeSession: null,
    };
    memoryLiveByUid.set(uid, state);
  }
  const now = Date.now();
  // Expire stale lock after session expiry + 15s grace
  if (state.activeSession && now > state.activeSession.expiresAtMs + 15_000) {
    state.activeSession = null;
  }
  return state;
}

function buildSnapshotFromMemory(
  state: MemoryLiveState,
  dailyLimit: number,
  maxSessionSeconds: number
): LiveQuotaSnapshot {
  return {
    dateId: state.dateId,
    dailyUsed: state.dailyCount,
    dailyLimit,
    maxSessionSeconds,
    activeSessionId: state.activeSession?.interactionId || state.activeSession?.reservationId || null,
    activeExpiresAt: state.activeSession?.expiresAtMs || null,
    quotaExhaustedToday: state.quotaExhaustedToday || state.dailyCount >= dailyLimit,
    storageMode: 'server-memory',
    persistentAcrossInstances: false,
  };
}

function redisSnapshot(result: Awaited<ReturnType<typeof redisLiveQuota>>, dateId: string, cfg: ReturnType<typeof getServerConfig>): LiveQuotaSnapshot {
  return {
    dateId, dailyUsed: result.dailyUsed, dailyLimit: cfg.maxLiveSessionsPerDay,
    maxSessionSeconds: cfg.maxLiveSessionSeconds, activeSessionId: result.activeSessionId,
    activeExpiresAt: result.activeExpiresAt, quotaExhaustedToday: result.quotaExhaustedToday,
    storageMode: 'redis-transaction', persistentAcrossInstances: true,
  };
}

export async function getLiveQuotaSnapshot(uid: string): Promise<LiveQuotaSnapshot> {
  const cfg = getServerConfig();
  const dateId = getTodayDateId();
  const now = Date.now();
  if (usesRedisQuota()) {
    const result = await redisLiveQuota({ uid, dateId, now, dailyLimit: cfg.maxLiveSessionsPerDay, action: 'status' });
    return redisSnapshot(result, dateId, cfg);
  }
  const adminDb = getLiveQuotaDatabase();

  if (adminDb) {
    try {
      const usageRef = adminDb.doc(`users/${uid}/usage/live_${dateId}`);
      const activeRef = adminDb.doc(`users/${uid}/liveState/active`);
      const [usageSnap, activeSnap] = await Promise.all([usageRef.get(), activeRef.get()]);

      const usageData = usageSnap.data() as
        | { count?: number; quotaExhaustedToday?: boolean }
        | undefined;
      const activeData = activeSnap.data() as
        | { interactionId?: string | null; reservationId?: string; expiresAtMs?: number; active?: boolean }
        | undefined;

      const isActive =
        Boolean(activeData?.active) &&
        typeof activeData?.expiresAtMs === 'number' &&
        now <= activeData.expiresAtMs + 15_000;

      const dailyUsed = usageData?.count ?? 0;
      const quotaExhaustedToday =
        Boolean(usageData?.quotaExhaustedToday) || dailyUsed >= cfg.maxLiveSessionsPerDay;

      return {
        dateId,
        dailyUsed,
        dailyLimit: cfg.maxLiveSessionsPerDay,
        maxSessionSeconds: cfg.maxLiveSessionSeconds,
        activeSessionId: isActive
          ? activeData?.interactionId || activeData?.reservationId || null
          : null,
        activeExpiresAt: isActive ? activeData?.expiresAtMs ?? null : null,
        quotaExhaustedToday,
        storageMode: 'firestore-transaction',
        persistentAcrossInstances: true,
      };
    } catch (err) {
      throw quotaStorageUnavailable('read-status', err);
    }
  }

  const state = getOrResetMemoryState(uid, dateId);
  return buildSnapshotFromMemory(state, cfg.maxLiveSessionsPerDay, cfg.maxLiveSessionSeconds);
}

export async function acquireLiveSessionSlot(uid: string): Promise<{
  reservationId: string;
  startedAtMs: number;
  expiresAtMs: number;
  snapshot: LiveQuotaSnapshot;
}> {
  const cfg = getServerConfig();
  const dateId = getTodayDateId();
  const now = Date.now();
  const reservationId = `live_${crypto.randomUUID()}`;
  const expiresAtMs = now + cfg.maxLiveSessionSeconds * 1000;
  if (usesRedisQuota()) {
    const result = await redisLiveQuota({ uid, dateId, now, dailyLimit: cfg.maxLiveSessionsPerDay, action: 'reserve', ref: reservationId, expiresAtMs });
    const snapshot = redisSnapshot(result, dateId, cfg);
    if (result.code === 'LIVE_SESSION_ALREADY_ACTIVE') throw new LiveQuotaError(409, result.code, 'กำลังมีเซสชันเปิดอยู่ กรุณาจบเซสชันเดิมก่อนเริ่มใหม่', snapshot);
    if (result.code === 'LIVE_DAILY_LIMIT_REACHED') throw new LiveQuotaError(429, result.code, 'ใช้งานครบโควตา EVO Live Voice วันนี้แล้ว', snapshot);
    if (result.code !== 'OK') throw new GeminiServiceError(409, 'LIVE_SLOT_EXPIRED', 'สิทธิ์เริ่มเซสชันหมดอายุ');
    return { reservationId, startedAtMs: now, expiresAtMs, snapshot };
  }
  const adminDb = getLiveQuotaDatabase();

  if (adminDb) {
    try {
      const usageRef = adminDb.doc(`users/${uid}/usage/live_${dateId}`);
      const activeRef = adminDb.doc(`users/${uid}/liveState/active`);

      const snapshot = await adminDb.runTransaction(async (tx) => {
        const [usageSnap, activeSnap] = await Promise.all([
          tx.get(usageRef),
          tx.get(activeRef),
        ]);

        const usageData = usageSnap.data() as
          | { count?: number; quotaExhaustedToday?: boolean }
          | undefined;
        const activeData = activeSnap.data() as
          | {
              active?: boolean;
              interactionId?: string | null;
              reservationId?: string;
              expiresAtMs?: number;
            }
          | undefined;

        const currentDaily = usageSnap.exists ? usageData?.count ?? 0 : 0;
        const exhausted = Boolean(usageData?.quotaExhaustedToday);

        const isAlreadyActive =
          Boolean(activeData?.active) &&
          typeof activeData?.expiresAtMs === 'number' &&
          now <= activeData.expiresAtMs + 15_000;

        if (isAlreadyActive) {
          throw new LiveQuotaError(
            409,
            'LIVE_SESSION_ALREADY_ACTIVE',
            'กำลังมีเซสชัน EVO Live Voice เปิดใช้งานอยู่ กรุณาจบเซสชันเดิมก่อนเริ่มใหม่',
            {
              dateId,
              dailyUsed: currentDaily,
              dailyLimit: cfg.maxLiveSessionsPerDay,
              maxSessionSeconds: cfg.maxLiveSessionSeconds,
              activeSessionId: activeData?.interactionId || activeData?.reservationId || null,
              activeExpiresAt: activeData?.expiresAtMs ?? null,
              quotaExhaustedToday: exhausted || currentDaily >= cfg.maxLiveSessionsPerDay,
              storageMode: 'firestore-transaction',
              persistentAcrossInstances: true,
            }
          );
        }

        if (exhausted || currentDaily >= cfg.maxLiveSessionsPerDay) {
          throw new LiveQuotaError(
            429,
            'LIVE_DAILY_LIMIT_REACHED',
            `ใช้งาน EVO Live Voice ครบโควตา Free Tier สำหรับวันนี้แล้ว (${currentDaily}/${cfg.maxLiveSessionsPerDay} เซสชัน) สามารถสลับไปใช้โหมดแชทหรืออ่านออกเสียงปกติได้ครับ`,
            {
              dateId,
              dailyUsed: currentDaily,
              dailyLimit: cfg.maxLiveSessionsPerDay,
              maxSessionSeconds: cfg.maxLiveSessionSeconds,
              activeSessionId: null,
              activeExpiresAt: null,
              quotaExhaustedToday: true,
              storageMode: 'firestore-transaction',
              persistentAcrossInstances: true,
            }
          );
        }

        const nextDaily = currentDaily + 1;
        tx.set(
          usageRef,
          {
            ownerId: uid,
            dateId,
            count: nextDaily,
            quotaExhaustedToday: false,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        tx.set(activeRef, {
          ownerId: uid,
          active: true,
          reservationId,
          interactionId: null,
          startedAtMs: now,
          expiresAtMs,
          updatedAt: FieldValue.serverTimestamp(),
        });

        return {
          dateId,
          dailyUsed: nextDaily,
          dailyLimit: cfg.maxLiveSessionsPerDay,
          maxSessionSeconds: cfg.maxLiveSessionSeconds,
          activeSessionId: reservationId,
          activeExpiresAt: expiresAtMs,
          quotaExhaustedToday: false,
          storageMode: 'firestore-transaction' as const,
          persistentAcrossInstances: true,
        };
      });

      return { reservationId, startedAtMs: now, expiresAtMs, snapshot };
    } catch (err) {
      if (err instanceof LiveQuotaError) throw err;
      throw quotaStorageUnavailable('reserve-session', err);
    }
  }

  const state = getOrResetMemoryState(uid, dateId);

  if (state.activeSession) {
    throw new LiveQuotaError(
      409,
      'LIVE_SESSION_ALREADY_ACTIVE',
      'กำลังมีเซสชัน EVO Live Voice เปิดใช้งานอยู่ กรุณาจบเซสชันเดิมก่อนเริ่มใหม่',
      buildSnapshotFromMemory(state, cfg.maxLiveSessionsPerDay, cfg.maxLiveSessionSeconds)
    );
  }

  if (state.quotaExhaustedToday || state.dailyCount >= cfg.maxLiveSessionsPerDay) {
    throw new LiveQuotaError(
      429,
      'LIVE_DAILY_LIMIT_REACHED',
      `ใช้งาน EVO Live Voice ครบโควตา Free Tier สำหรับวันนี้แล้ว (${state.dailyCount}/${cfg.maxLiveSessionsPerDay} เซสชัน) สามารถสลับไปใช้โหมดแชทหรืออ่านออกเสียงปกติได้ครับ`,
      buildSnapshotFromMemory(state, cfg.maxLiveSessionsPerDay, cfg.maxLiveSessionSeconds)
    );
  }

  state.dailyCount += 1;
  state.activeSession = {
    reservationId,
    interactionId: null,
    startedAtMs: now,
    expiresAtMs,
  };

  return {
    reservationId,
    startedAtMs: now,
    expiresAtMs,
    snapshot: buildSnapshotFromMemory(
      state,
      cfg.maxLiveSessionsPerDay,
      cfg.maxLiveSessionSeconds
    ),
  };
}

export async function activateLiveSessionSlot(
  uid: string,
  reservationId: string,
  interactionId: string,
  expiresAtMs: number
): Promise<LiveQuotaSnapshot> {
  const cfg = getServerConfig();
  const dateId = getTodayDateId();
  if (usesRedisQuota()) {
    const result = await redisLiveQuota({ uid, dateId, now: Date.now(), dailyLimit: cfg.maxLiveSessionsPerDay,
      action: 'activate', ref: reservationId, interactionId, expiresAtMs });
    if (result.code !== 'OK') throw new GeminiServiceError(409, 'LIVE_SLOT_EXPIRED', 'สิทธิ์เริ่มเซสชันหมดอายุหรือไม่ตรงกับคำขอ');
    return redisSnapshot(result, dateId, cfg);
  }
  const adminDb = getLiveQuotaDatabase();

  if (adminDb) {
    try {
      const activeRef = adminDb.doc(`users/${uid}/liveState/active`);
      await adminDb.runTransaction(async (tx) => {
        const doc = await tx.get(activeRef);
        const slot = doc.data();
        if (!slot?.active || slot.reservationId !== reservationId || Date.now() >= expiresAtMs) {
          throw new GeminiServiceError(409, 'LIVE_SLOT_EXPIRED', 'สิทธิ์เริ่มเซสชันหมดอายุหรือไม่ตรงกับคำขอ');
        }
        tx.set(activeRef, { interactionId, expiresAtMs, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      });
      return await getLiveQuotaSnapshot(uid);
    } catch (err) {
      if (err instanceof GeminiServiceError) throw err;
      throw quotaStorageUnavailable('activate-session', err);
    }
  }

  const state = getOrResetMemoryState(uid, dateId);
  if (state.activeSession && state.activeSession.reservationId === reservationId && Date.now() < expiresAtMs) {
    state.activeSession.interactionId = interactionId;
    state.activeSession.expiresAtMs = expiresAtMs;
  } else {
    throw new GeminiServiceError(409, 'LIVE_SLOT_EXPIRED', 'สิทธิ์เริ่มเซสชันหมดอายุหรือไม่ตรงกับคำขอ');
  }

  return buildSnapshotFromMemory(state, cfg.maxLiveSessionsPerDay, cfg.maxLiveSessionSeconds);
}

export async function releaseLiveSessionSlot(
  uid: string,
  sessionRefId?: string,
  options?: { refundDaily?: boolean; markQuotaExhausted?: boolean }
): Promise<LiveQuotaSnapshot> {
  const cfg = getServerConfig();
  const dateId = getTodayDateId();
  if (usesRedisQuota()) {
    const result = await redisLiveQuota({ uid, dateId, now: Date.now(), dailyLimit: cfg.maxLiveSessionsPerDay,
      action: 'release', ref: sessionRefId, markExhausted: options?.markQuotaExhausted });
    return redisSnapshot(result, dateId, cfg);
  }
  const adminDb = getLiveQuotaDatabase();

  if (adminDb) {
    try {
      const usageRef = adminDb.doc(`users/${uid}/usage/live_${dateId}`);
      const activeRef = adminDb.doc(`users/${uid}/liveState/active`);

      const snapshot = await adminDb.runTransaction(async (tx) => {
        const [usageSnap, activeSnap] = await Promise.all([
          tx.get(usageRef),
          tx.get(activeRef),
        ]);
        const usageData = usageSnap.data() as
          | { count?: number; quotaExhaustedToday?: boolean }
          | undefined;
        const activeData = activeSnap.data() as
          | { active?: boolean; interactionId?: string | null; reservationId?: string }
          | undefined;

        let nextDaily = usageSnap.exists ? usageData?.count ?? 0 : 0;
        let exhausted = Boolean(usageData?.quotaExhaustedToday);

        if (options?.refundDaily && nextDaily > 0) {
          nextDaily -= 1;
        }
        if (options?.markQuotaExhausted) {
          exhausted = true;
        }

        if (options?.refundDaily || options?.markQuotaExhausted) {
          tx.set(
            usageRef,
            {
              ownerId: uid,
              dateId,
              count: nextDaily,
              quotaExhaustedToday: exhausted,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
        }

        const shouldClear =
          !sessionRefId ||
          activeData?.interactionId === sessionRefId ||
          activeData?.reservationId === sessionRefId;

        if (shouldClear && activeData?.active) {
          tx.set(
            activeRef,
            {
              ownerId: uid,
              active: false,
              interactionId: null,
              reservationId: null,
              expiresAtMs: 0,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
        }

        return {
          dateId,
          dailyUsed: nextDaily,
          dailyLimit: cfg.maxLiveSessionsPerDay,
          maxSessionSeconds: cfg.maxLiveSessionSeconds,
          activeSessionId: shouldClear ? null : activeData?.interactionId || null,
          activeExpiresAt: null,
          quotaExhaustedToday: exhausted || nextDaily >= cfg.maxLiveSessionsPerDay,
          storageMode: 'firestore-transaction' as const,
          persistentAcrossInstances: true,
        };
      });

      return snapshot;
    } catch (err) {
      throw quotaStorageUnavailable('release-session', err);
    }
  }

  const state = getOrResetMemoryState(uid, dateId);
  if (options?.refundDaily && state.dailyCount > 0) {
    state.dailyCount -= 1;
  }
  if (options?.markQuotaExhausted) {
    state.quotaExhaustedToday = true;
  }

  const matchesActive =
    !sessionRefId ||
    state.activeSession?.interactionId === sessionRefId ||
    state.activeSession?.reservationId === sessionRefId;
  if (matchesActive) {
    state.activeSession = null;
  }

  return buildSnapshotFromMemory(state, cfg.maxLiveSessionsPerDay, cfg.maxLiveSessionSeconds);
}

export async function validateActiveLiveSession(
  uid: string,
  interactionId: string
): Promise<{ valid: boolean; reason?: string }> {
  if (!interactionId || interactionId.length > 256) {
    return { valid: false, reason: 'รหัส Live Session ไม่ถูกต้อง' };
  }

  const snap = await getLiveQuotaSnapshot(uid);
  const now = Date.now();

  if (snap.activeSessionId) {
    if (snap.activeSessionId !== interactionId) {
      return { valid: false, reason: 'Live Session ไม่ตรงกับเซสชันที่กำลังใช้งานอยู่' };
    }
    if (snap.activeExpiresAt && now > snap.activeExpiresAt + 15_000) {
      return { valid: false, reason: 'เซสชัน EVO Live Voice หมดเวลาแล้ว' };
    }
    return { valid: true };
  }

  return { valid: false, reason: 'ไม่พบเซสชัน EVO Live Voice ที่กำลังใช้งาน' };
}
