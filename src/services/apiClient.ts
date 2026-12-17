import { auth } from '../lib/firebase';
import type {
  LiveQuotaSnapshot,
  ManualCitation,
  ServerHealth,
  UsageSnapshot,
  VehicleProfile,
} from '../types';

export interface AskEvoPayload {
  question: string;
  requestId: string;
  vehicle?: VehicleProfile | null;
  chunks: Array<{
    documentName: string;
    vehicleModel?: string;
    vehicleVariant?: string;
    manualVersion?: string;
    pageNumber: number;
    sectionTitle?: string;
    content: string;
  }>;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  image?: {
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    base64Data: string;
  };
}

export interface AskEvoSuccess {
  ok: true;
  reply: string;
  model: string;
  usage: UsageSnapshot;
}

export interface LiveSessionBootstrapResponse {
  ok: true;
  interactionId: string;
  authToken: string;
  expiresAt: string;
  expiresAtMs: number;
  maxSessionSeconds: number;
  model: string;
  transportHint: 'webrtc' | 'websocket';
  liveUsage: LiveQuotaSnapshot;
}

export interface LiveRagToolResponse {
  ok: true;
  found: boolean;
  searchedDocuments: number;
  chunks: Array<{
    documentName: string;
    vehicleModel?: string;
    vehicleVariant?: string;
    manualVersion?: string;
    pageNumber: number;
    sectionTitle?: string;
    content: string;
    score: number;
  }>;
  citations: ManualCitation[];
  message: string;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly retryAfterSeconds?: number;
  public readonly usage?: UsageSnapshot;
  public readonly liveUsage?: LiveQuotaSnapshot;

  constructor(
    status: number,
    code: string,
    message: string,
    retryAfterSeconds?: number,
    usage?: UsageSnapshot,
    liveUsage?: LiveQuotaSnapshot
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
    this.usage = usage;
    this.liveUsage = liveUsage;
  }
}

async function getBearerHeader(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new ApiClientError(401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบก่อนใช้งาน');
  }
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

function buildSafeVehiclePayload(vehicle?: VehicleProfile | null) {
  if (!vehicle) return undefined;
  // Strip PII fields (VIN/plate/phone/notes) before sending to server
  return {
    nickname: vehicle.nickname,
    brand: vehicle.brand,
    model: vehicle.model,
    variant: vehicle.variant,
    modelYear: vehicle.modelYear,
    batteryCapacityKwh: vehicle.batteryCapacityKwh,
    batteryType: vehicle.batteryType,
    acChargePowerKw: vehicle.acChargePowerKw,
    dcChargePowerKw: vehicle.dcChargePowerKw,
    standardRangeKm: vehicle.standardRangeKm,
    latestOdometerKm: vehicle.latestOdometerKm,
    warrantyInfo: vehicle.warrantyInfo,
  };
}

export async function fetchServerHealth(): Promise<ServerHealth> {
  const res = await fetch('/api/health');
  if (!res.ok) {
    throw new Error('ไม่สามารถตรวจสอบสถานะเซิร์ฟเวอร์ได้');
  }
  return (await res.json()) as ServerHealth;
}

export async function fetchServerUsage(): Promise<UsageSnapshot | null> {
  try {
    const headers = await getBearerHeader();
    const res = await fetch('/api/usage', { headers });
    const data = (await res.json()) as {
      ok: boolean;
      usage?: UsageSnapshot;
      code?: string;
      message?: string;
    };
    if (!res.ok || !data.ok) {
      throw new ApiClientError(
        res.status,
        data.code || 'USAGE_ERROR',
        data.message || 'ไม่สามารถตรวจสอบโควตาการใช้งานได้'
      );
    }
    return data.usage || null;
  } catch (err) {
    if (err instanceof ApiClientError) throw err;
    return null;
  }
}

export async function askEvoApi(payload: AskEvoPayload): Promise<AskEvoSuccess> {
  const headers = await getBearerHeader();
  const endpoint = payload.image ? '/api/vision' : '/api/chat';
  const safeVehicle = buildSafeVehiclePayload(payload.vehicle);

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      requestId: payload.requestId,
      question: payload.question,
      vehicle: safeVehicle,
      chunks: payload.chunks,
      history: payload.history,
      image: payload.image,
    }),
  });

  const data = (await res.json()) as {
    ok: boolean;
    reply?: string;
    model?: string;
    usage?: UsageSnapshot;
    code?: string;
    message?: string;
    retryAfterSeconds?: number;
  };

  if (!res.ok || !data.ok || !data.reply) {
    throw new ApiClientError(
      res.status,
      data.code || 'API_ERROR',
      data.message || 'เกิดข้อผิดพลาดในการติดต่อผู้ช่วย EVO',
      data.retryAfterSeconds,
      data.usage
    );
  }

  return {
    ok: true,
    reply: data.reply,
    model: data.model || '',
    usage: data.usage!,
  };
}

export async function fetchLiveStatusApi(): Promise<{
  liveModel: string;
  liveSupported: boolean;
  liveUsage: LiveQuotaSnapshot;
}> {
  const headers = await getBearerHeader();
  const res = await fetch('/api/live/status', { headers });
  const data = (await res.json()) as {
    ok: boolean;
    liveModel?: string;
    liveSupported?: boolean;
    liveUsage?: LiveQuotaSnapshot;
    code?: string;
    message?: string;
  };

  if (!res.ok || !data.ok || !data.liveUsage) {
    throw new ApiClientError(
      res.status,
      data.code || 'LIVE_STATUS_ERROR',
      data.message || 'ไม่สามารถตรวจสอบสถานะ EVO Live Voice ได้'
    );
  }

  return {
    liveModel: data.liveModel || 'gemini-live-duplex-1',
    liveSupported: Boolean(data.liveSupported),
    liveUsage: data.liveUsage,
  };
}

export async function createLiveSessionApi(
  vehicle?: VehicleProfile | null
): Promise<LiveSessionBootstrapResponse> {
  const headers = await getBearerHeader();
  const res = await fetch('/api/live/session', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      vehicle: buildSafeVehiclePayload(vehicle),
    }),
  });

  const data = (await res.json()) as Partial<LiveSessionBootstrapResponse> & {
    ok: boolean;
    code?: string;
    message?: string;
    liveUsage?: LiveQuotaSnapshot;
  };

  if (!res.ok || !data.ok || !data.interactionId || !data.authToken) {
    throw new ApiClientError(
      res.status,
      data.code || 'LIVE_SESSION_ERROR',
      data.message || 'ไม่สามารถเริ่มเซสชัน EVO Live Voice ได้',
      undefined,
      undefined,
      data.liveUsage
    );
  }

  return data as LiveSessionBootstrapResponse;
}

export async function executeLiveRagToolApi(params: {
  interactionId: string;
  query: string;
  vehicleModel?: string;
  vehicleBrand?: string;
}): Promise<LiveRagToolResponse> {
  const headers = await getBearerHeader();
  const res = await fetch('/api/live/rag', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });

  const data = (await res.json()) as Partial<LiveRagToolResponse> & {
    ok: boolean;
    code?: string;
    message?: string;
  };

  if (!res.ok || !data.ok) {
    throw new ApiClientError(
      res.status,
      data.code || 'LIVE_RAG_ERROR',
      data.message || 'ไม่สามารถค้นหาข้อมูลจากคู่มือรถได้'
    );
  }

  return data as LiveRagToolResponse;
}

export async function endLiveSessionApi(
  interactionId: string,
  options?: { keepalive?: boolean }
): Promise<LiveQuotaSnapshot | null> {
  try {
    const headers = await getBearerHeader();
    const res = await fetch('/api/live/end', {
      method: 'POST',
      headers,
      keepalive: Boolean(options?.keepalive),
      body: JSON.stringify({ interactionId }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      liveUsage?: LiveQuotaSnapshot;
    };
    return data.liveUsage || null;
  } catch {
    return null;
  }
}
