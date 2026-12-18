import { redisQuotaConfigured, usesRedisQuota } from '../services/redisQuotaService.ts';
import { getServerConfig } from '../config/env.ts';
import { AuthError, verifyOwnerRequest } from '../services/authService.ts';
import {
  GeminiServiceError,
  generateEvoResponse,
} from '../services/geminiService.ts';
import type {
  ChatHistoryTurn,
  RetrievedManualChunk,
  SafeVehicleContext,
} from '../services/geminiService.ts';
import {
  RateLimitError,
  checkDuplicateRequestId,
  consumeAiQuotaOrThrow,
  getUsageSnapshot,
} from '../services/rateLimitService.ts';
import {
  LiveQuotaError,
  acquireLiveSessionSlot,
  activateLiveSessionSlot,
  getLiveQuotaSnapshot,
  releaseLiveSessionSlot,
  validateActiveLiveSession,
} from '../services/liveQuotaService.ts';
import { searchManualForLiveSession } from '../services/liveRagService.ts';
import {
  cancelLiveVoiceInteraction,
  createLiveVoiceSession,
} from '../services/liveSessionService.ts';

export interface ApiResponse {
  status: number;
  body: Record<string, unknown>;
}

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 1_150_000; // ~1.1 MB decoded ceiling

function sanitizeString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function sanitizeVehicle(raw: unknown): SafeVehicleContext | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const v = raw as Record<string, unknown>;
  // Explicitly extract ONLY safe technical fields (never phone/VIN/plate/PII)
  return {
    nickname: sanitizeString(v.nickname, 80) || undefined,
    brand: sanitizeString(v.brand, 80) || undefined,
    model: sanitizeString(v.model, 100) || undefined,
    variant: sanitizeString(v.variant, 100) || undefined,
    modelYear: sanitizeString(v.modelYear, 16) || undefined,
    batteryCapacityKwh: sanitizeString(v.batteryCapacityKwh, 32) || undefined,
    batteryType: sanitizeString(v.batteryType, 60) || undefined,
    acChargePowerKw: sanitizeString(v.acChargePowerKw, 32) || undefined,
    dcChargePowerKw: sanitizeString(v.dcChargePowerKw, 32) || undefined,
    standardRangeKm: sanitizeString(v.standardRangeKm, 32) || undefined,
    latestOdometerKm: sanitizeString(v.latestOdometerKm, 32) || undefined,
    warrantyInfo: sanitizeString(v.warrantyInfo, 400) || undefined,
  };
}

function sanitizeChunks(raw: unknown): RetrievedManualChunk[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 5)
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      documentName: sanitizeString(item.documentName, 200) || 'คู่มือรถยนต์',
      vehicleModel: sanitizeString(item.vehicleModel, 120) || undefined,
      vehicleVariant: sanitizeString(item.vehicleVariant, 120) || undefined,
      manualVersion: sanitizeString(item.manualVersion, 60) || undefined,
      pageNumber: Number.isInteger(item.pageNumber) && Number(item.pageNumber) > 0 ? Number(item.pageNumber) : 1,
      sectionTitle: sanitizeString(item.sectionTitle, 200) || undefined,
      content: sanitizeString(item.content, 2000),
    }))
    .filter((c) => c.content.length > 0);
}

function sanitizeHistory(raw: unknown): ChatHistoryTurn[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-6)
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      role: (item.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
      content: sanitizeString(item.content, 800),
    }))
    .filter((h) => h.content.length > 0);
}

export async function handleHealthRequest(): Promise<ApiResponse> {
  const cfg = getServerConfig();
  return {
    status: 200,
    body: {
      ok: true,
      hasGeminiKey: Boolean(cfg.geminiApiKey),
      hasOwnerAllowlist: Boolean(cfg.ownerEmail || cfg.ownerUid),
      hasFirebaseProject: Boolean(cfg.firebaseProjectId),
      adminFirestoreEnabled: Boolean(cfg.firebaseClientEmail && cfg.firebasePrivateKey),
      quotaStorage: usesRedisQuota() ? "redis" : "firestore",
      redisQuotaConfigured: redisQuotaConfigured(),
      configuredModel: cfg.geminiModel,
      liveModel: cfg.geminiLiveModel,
      liveSupported: Boolean(cfg.geminiApiKey && (cfg.ownerEmail || cfg.ownerUid)),
      maxDailyRequests: cfg.maxAiRequestsPerDay,
      maxMinuteRequests: cfg.maxAiRequestsPerMinute,
      maxLiveSessionsPerDay: cfg.maxLiveSessionsPerDay,
      maxLiveSessionSeconds: cfg.maxLiveSessionSeconds,
    },
  };
}

export async function handleUsageRequest(authHeader: string | undefined): Promise<ApiResponse> {
  try {
    const owner = await verifyOwnerRequest(authHeader);
    const usage = await getUsageSnapshot(owner.uid);
    return { status: 200, body: { ok: true, usage } };
  } catch (err) {
    return formatErrorResponse(err);
  }
}

export async function handleLiveStatusRequest(authHeader: string | undefined): Promise<ApiResponse> {
  try {
    const owner = await verifyOwnerRequest(authHeader);
    const cfg = getServerConfig();
    const liveUsage = await getLiveQuotaSnapshot(owner.uid);
    return {
      status: 200,
      body: {
        ok: true,
        liveModel: cfg.geminiLiveModel,
        liveSupported: Boolean(cfg.geminiApiKey && (cfg.ownerEmail || cfg.ownerUid)),
        liveUsage,
      },
    };
  } catch (err) {
    return formatErrorResponse(err);
  }
}

export async function handleLiveSessionCreateRequest(
  authHeader: string | undefined,
  body: unknown
): Promise<ApiResponse> {
  try {
    const owner = await verifyOwnerRequest(authHeader);
    const cfg = getServerConfig();

    if (!cfg.geminiApiKey) {
      return {
        status: 503,
        body: {
          ok: false,
          code: 'GEMINI_KEY_MISSING',
          message: 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์',
        },
      };
    }

    const payload =
      body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const safeVehicle = sanitizeVehicle(payload.vehicle);

    const slot = await acquireLiveSessionSlot(owner.uid);

    let createdInteractionId: string | undefined;
    try {
      const session = await createLiveVoiceSession({
        vehicle: safeVehicle,
        expiresAtMs: slot.expiresAtMs,
      });
      createdInteractionId = session.interactionId;

      const updatedUsage = await activateLiveSessionSlot(
        owner.uid,
        slot.reservationId,
        session.interactionId,
        session.expiresAtMs
      );

      return {
        status: 200,
        body: {
          ok: true,
          interactionId: session.interactionId,
          authToken: session.authToken,
          expiresAt: session.expiresAt,
          expiresAtMs: session.expiresAtMs,
          maxSessionSeconds: session.maxSessionSeconds,
          model: session.model,
          transportHint: 'webrtc',
          liveUsage: updatedUsage,
        },
      };
    } catch (err) {
      const isQuotaErr = err instanceof GeminiServiceError && err.statusCode === 429;
      if (createdInteractionId) {
        await cancelLiveVoiceInteraction(createdInteractionId).catch(() => {});
      }
      const formatted = formatErrorResponse(err);
      // A create attempt can consume upstream quota even when token issuance fails.
      // Count attempts; don't refund failed requests and retry around provider limits.
      try {
        formatted.body.liveUsage = await releaseLiveSessionSlot(owner.uid, slot.reservationId, {
          markQuotaExhausted: isQuotaErr,
        });
      } catch {
        // Preserve the original safe error if Firestore is unavailable.
      }
      return formatted;
    }
  } catch (err) {
    return formatErrorResponse(err);
  }
}

export async function handleLiveRagRequest(
  authHeader: string | undefined,
  body: unknown
): Promise<ApiResponse> {
  try {
    const owner = await verifyOwnerRequest(authHeader);
    const idToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    if (!body || typeof body !== 'object') {
      return {
        status: 400,
        body: { ok: false, code: 'INVALID_PAYLOAD', message: 'รูปแบบข้อมูลคำขอไม่ถูกต้อง' },
      };
    }

    const payload = body as Record<string, unknown>;
    const interactionId = sanitizeString(payload.interactionId, 256);
    const queryText = sanitizeString(payload.query, 1000);
    const vehicleModelHint = sanitizeString(payload.vehicleModel, 120);
    const vehicleBrandHint = sanitizeString(payload.vehicleBrand, 80);

    if (!interactionId) {
      return {
        status: 400,
        body: { ok: false, code: 'MISSING_SESSION_ID', message: 'ไม่พบรหัส Live Session' },
      };
    }

    if (!queryText) {
      return {
        status: 400,
        body: { ok: false, code: 'EMPTY_QUERY', message: 'กรุณาระบุคำค้นหาสำหรับคู่มือรถ' },
      };
    }

    const sessionCheck = await validateActiveLiveSession(owner.uid, interactionId);
    if (!sessionCheck.valid) {
      return {
        status: 403,
        body: {
          ok: false,
          code: 'INVALID_LIVE_SESSION',
          message: sessionCheck.reason || 'Live Session ไม่ถูกต้องหรือหมดอายุแล้ว',
        },
      };
    }

    const ragResult = await searchManualForLiveSession({
      uid: owner.uid,
      idToken,
      queryText,
      vehicleModelHint,
      vehicleBrandHint,
      maxChunks: 4,
    });

    return {
      status: 200,
      body: {
        ok: true,
        ...ragResult,
      },
    };
  } catch (err) {
    return formatErrorResponse(err);
  }
}

export async function handleLiveEndRequest(
  authHeader: string | undefined,
  body: unknown
): Promise<ApiResponse> {
  try {
    const owner = await verifyOwnerRequest(authHeader);
    const payload =
      body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const interactionId = sanitizeString(payload.interactionId, 256);

    const snapshot = await getLiveQuotaSnapshot(owner.uid);
    if (!snapshot.activeSessionId) return { status: 200, body: { ok: true, liveUsage: snapshot } };
    if (interactionId && snapshot.activeSessionId !== interactionId) {
      return { status: 403, body: { ok: false, code: 'INVALID_LIVE_SESSION', message: 'ไม่พบสิทธิ์ปิดเซสชันนี้' } };
    }
    // A reservation may still be waiting for the Gemini create response. Let that
    // request finish or expire rather than clear its lock prematurely.
    if (/^live_[0-9a-f-]{36}$/.test(snapshot.activeSessionId)) {
      return { status: 409, body: { ok: false, code: 'LIVE_SESSION_PENDING', message: 'กำลังสร้างเซสชัน กรุณารอให้คำขอก่อนหน้าเสร็จสิ้น' } };
    }
    await cancelLiveVoiceInteraction(snapshot.activeSessionId);
    const liveUsage = await releaseLiveSessionSlot(owner.uid, snapshot.activeSessionId);
    return {
      status: 200,
      body: {
        ok: true,
        liveUsage,
      },
    };
  } catch (err) {
    return formatErrorResponse(err);
  }
}

export async function handleChatOrVisionRequest(
  authHeader: string | undefined,
  body: unknown,
  requireImage: boolean
): Promise<ApiResponse> {
  try {
    const owner = await verifyOwnerRequest(authHeader);

    if (!body || typeof body !== 'object') {
      return {
        status: 400,
        body: { ok: false, code: 'INVALID_PAYLOAD', message: 'รูปแบบข้อมูลคำขอไม่ถูกต้อง' },
      };
    }

    const payload = body as Record<string, unknown>;
    const requestId = sanitizeString(payload.requestId, 100);
    if (requestId && await checkDuplicateRequestId(owner.uid, requestId)) {
      return {
        status: 409,
        body: {
          ok: false,
          code: 'DUPLICATE_REQUEST',
          message: 'คำขอนี้กำลังถูกประมวลผลหรือส่งซ้ำแล้ว',
        },
      };
    }

    const question = sanitizeString(payload.question, 4000);
    if (!question && !requireImage) {
      return {
        status: 400,
        body: { ok: false, code: 'EMPTY_QUESTION', message: 'กรุณาพิมพ์คำถามก่อนส่ง' },
      };
    }

    let validatedImage:
      | { mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; base64Data: string }
      | undefined;

    if (payload.image && typeof payload.image === 'object') {
      const imgObj = payload.image as Record<string, unknown>;
      const mimeType = sanitizeString(imgObj.mimeType, 40);
      const rawBase64 = typeof imgObj.base64Data === 'string' ? imgObj.base64Data.trim() : '';

      if (!ALLOWED_IMAGE_MIME.has(mimeType)) {
        return {
          status: 400,
          body: {
            ok: false,
            code: 'UNSUPPORTED_IMAGE_TYPE',
            message: 'รองรับเฉพาะรูปภาพ JPEG, PNG และ WebP เท่านั้น',
          },
        };
      }

      const cleanedBase64 = rawBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
      if (!cleanedBase64 || !/^[A-Za-z0-9+/=]+$/.test(cleanedBase64)) {
        return {
          status: 400,
          body: { ok: false, code: 'INVALID_IMAGE_DATA', message: 'ข้อมูลรูปภาพไม่ถูกต้อง' },
        };
      }

      const byteLength = Buffer.from(cleanedBase64, 'base64').byteLength;
      if (byteLength > MAX_IMAGE_BYTES) {
        return {
          status: 413,
          body: {
            ok: false,
            code: 'IMAGE_TOO_LARGE',
            message: 'ขนาดรูปภาพเกินขีดจำกัด (~1 MB) กรุณาลองเลือกรูปใหม่',
          },
        };
      }

      validatedImage = {
        mimeType: mimeType as 'image/jpeg' | 'image/png' | 'image/webp',
        base64Data: cleanedBase64,
      };
    } else if (requireImage) {
      return {
        status: 400,
        body: { ok: false, code: 'IMAGE_REQUIRED', message: 'กรุณาแนบรูปภาพที่ต้องการวิเคราะห์' },
      };
    }

    const usage = await consumeAiQuotaOrThrow(owner.uid);

    const effectiveQuestion =
      question || 'ช่วยวิเคราะห์รูปภาพหน้าปัด ไฟแจ้งเตือน หรืออุปกรณ์รถ EV นี้ให้หน่อยครับ';

    const aiResult = await generateEvoResponse({
      question: effectiveQuestion,
      vehicle: sanitizeVehicle(payload.vehicle),
      chunks: sanitizeChunks(payload.chunks),
      history: sanitizeHistory(payload.history),
      image: validatedImage,
    });

    return {
      status: 200,
      body: {
        ok: true,
        reply: aiResult.reply,
        model: aiResult.model,
        usage,
        requestId: requestId || undefined,
      },
    };
  } catch (err) {
    return formatErrorResponse(err);
  }
}

function formatErrorResponse(err: unknown): ApiResponse {
  if (err instanceof AuthError) {
    return {
      status: err.statusCode,
      body: { ok: false, code: err.code, message: err.message },
    };
  }
  if (err instanceof RateLimitError) {
    return {
      status: err.statusCode,
      body: {
        ok: false,
        code: err.code,
        message: err.message,
        retryAfterSeconds: err.retryAfterSeconds,
        usage: err.usage,
      },
    };
  }
  if (err instanceof LiveQuotaError) {
    return {
      status: err.statusCode,
      body: {
        ok: false,
        code: err.code,
        message: err.message,
        liveUsage: err.liveUsage,
      },
    };
  }
  if (err instanceof GeminiServiceError) {
    return {
      status: err.statusCode,
      body: { ok: false, code: err.code, message: err.message },
    };
  }
  return {
    status: 500,
    body: {
      ok: false,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์ กรุณาลองใหม่อีกครั้ง',
    },
  };
}
