import { auth } from '../lib/firebase';
import type { ServerHealth, UsageSnapshot, VehicleProfile } from '../types';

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

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly retryAfterSeconds?: number;
  public readonly usage?: UsageSnapshot;

  constructor(
    status: number,
    code: string,
    message: string,
    retryAfterSeconds?: number,
    usage?: UsageSnapshot
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
    this.usage = usage;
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

  // Strip PII fields before sending vehicle profile to server
  const safeVehicle = payload.vehicle
    ? {
        nickname: payload.vehicle.nickname,
        brand: payload.vehicle.brand,
        model: payload.vehicle.model,
        variant: payload.vehicle.variant,
        modelYear: payload.vehicle.modelYear,
        batteryCapacityKwh: payload.vehicle.batteryCapacityKwh,
        batteryType: payload.vehicle.batteryType,
        acChargePowerKw: payload.vehicle.acChargePowerKw,
        dcChargePowerKw: payload.vehicle.dcChargePowerKw,
        standardRangeKm: payload.vehicle.standardRangeKm,
        latestOdometerKm: payload.vehicle.latestOdometerKm,
        warrantyInfo: payload.vehicle.warrantyInfo,
      }
    : undefined;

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
