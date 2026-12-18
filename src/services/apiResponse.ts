import type { LiveQuotaSnapshot, UsageSnapshot } from '../types/index.ts';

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

/**
 * Fetch may return a proxy error page or plain text instead of JSON.
 * Never display the raw body (it can contain credentials or HTML).
 */
export async function readApiJson<T>(response: Response): Promise<T> {
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  let data: unknown;
  if (contentType.includes('application/json') || contentType.includes('+json')) {
    try {
      data = JSON.parse(await response.text());
    } catch {
      // fall through to the safe transport error
    }
    if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
      return data as T;
    }
  }
  const status = response.status;
  if (status === 429) {
    throw new ApiClientError(429, 'HTTP_429', 'บริการจำกัดจำนวนคำขอ (HTTP 429) โปรดรอและตรวจสอบโควตา Gemini ก่อนลองใหม่');
  }
  const code = response.ok ? 'INVALID_API_RESPONSE' : `HTTP_${status}`;
  throw new ApiClientError(
    response.ok ? 502 : status,
    code,
    `เซิร์ฟเวอร์ส่งข้อมูลที่ไม่ใช่ JSON (HTTP ${status}, ${contentType.split(';')[0] || 'ไม่ระบุชนิดข้อมูล'}) โปรดตรวจสอบ API Endpoint และ Server Logs`
  );
}
