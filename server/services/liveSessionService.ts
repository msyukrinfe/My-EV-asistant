import { GoogleGenAI } from '@google/genai';
import { getServerConfig } from '../config/env.ts';
import {
  EVO_SYSTEM_INSTRUCTION,
  GeminiServiceError,
  type SafeVehicleContext,
} from './geminiService.ts';

export interface LiveSessionBootstrap {
  interactionId: string;
  authToken: string;
  expiresAt: string;
  expiresAtMs: number;
  maxSessionSeconds: number;
  model: string;
}

function buildLiveEvoSystemInstruction(vehicle?: SafeVehicleContext): string {
  const carLines: string[] = [];
  if (vehicle && (vehicle.brand || vehicle.model)) {
    if (vehicle.nickname) carLines.push(`- ชื่อเล่นรถ: ${vehicle.nickname}`);
    if (vehicle.brand) carLines.push(`- ยี่ห้อ: ${vehicle.brand}`);
    if (vehicle.model) carLines.push(`- รุ่น: ${vehicle.model}`);
    if (vehicle.variant) carLines.push(`- รุ่นย่อย: ${vehicle.variant}`);
    if (vehicle.modelYear) carLines.push(`- Model Year: ${vehicle.modelYear}`);
    if (vehicle.batteryCapacityKwh) carLines.push(`- ขนาดแบตเตอรี่: ${vehicle.batteryCapacityKwh} kWh`);
    if (vehicle.batteryType) carLines.push(`- ประเภทแบตเตอรี่: ${vehicle.batteryType}`);
    if (vehicle.acChargePowerKw) carLines.push(`- กำลังชาร์จ AC สูงสุด: ${vehicle.acChargePowerKw} kW`);
    if (vehicle.dcChargePowerKw) carLines.push(`- กำลังชาร์จ DC สูงสุด: ${vehicle.dcChargePowerKw} kW`);
    if (vehicle.standardRangeKm) carLines.push(`- ระยะทางมาตรฐาน: ${vehicle.standardRangeKm} กม.`);
    if (vehicle.latestOdometerKm) carLines.push(`- เลขไมล์ล่าสุดที่ผู้ใช้บันทึก: ${vehicle.latestOdometerKm} กม.`);
    if (vehicle.warrantyInfo) carLines.push(`- ข้อมูลการรับประกัน: ${vehicle.warrantyInfo}`);
  }

  const carSection =
    carLines.length > 0
      ? `[MY_CAR_PROFILE]\n${carLines.join('\n')}\n[/MY_CAR_PROFILE]`
      : '[MY_CAR_PROFILE]\nยังไม่ได้ระบุข้อมูลรถส่วนตัวของผู้ใช้งาน\n[/MY_CAR_PROFILE]';

  const voiceModeRules = `
[LIVE_VOICE_MODE_GUIDANCE]
คุณกำลังสนทนาด้วยเสียงแบบ Real-time (EVO Live Voice) กับเจ้าของรถ EV
1. พูดตอบเป็นภาษาไทยที่สุภาพ เป็นธรรมชาติ ชัดเจน และกระชับพอเหมาะสำหรับการฟังด้วยเสียง (หลีกเลี่ยงการอ่านสัญลักษณ์ Markdown หรือรายการยาวเกินจำเป็น หากเป็นขั้นตอนให้พูดทีละขั้นอย่างเข้าใจง่าย)
2. เมื่อผู้ใช้ถามเกี่ยวกับการใช้งานเฉพาะรุ่น สเปกรถ การชาร์จ ไฟแจ้งเตือน การตั้งค่า หรือการแก้ปัญหา ให้เรียกใช้เครื่องมือ search_vehicle_manual เพื่อค้นข้อมูลจากคู่มือรถของผู้ใช้ก่อนตอบเสมอ
3. หากผลการค้นหาจาก search_vehicle_manual แจ้งว่าไม่พบข้อมูลในคู่มือ หรือยังไม่มีคู่มือในระบบ ให้แจ้งผู้ใช้ตรงไปตรงมาว่าข้อมูลยังไม่ได้รับการยืนยันจากคู่มือรถ และหากให้คำแนะนำทั่วไปต้องแยกให้ชัดเจนว่าเป็นความรู้ทั่วไป
4. หากพบความเสี่ยงร้ายแรง (เบรก พวงมาลัย ไฟฟ้าแรงดันสูง แบตเตอรี่เสียหาย ควัน หรือไฟไหม้) ให้เตือนสั้น ชัด และแนะนำให้จอดอย่างปลอดภัยและติดต่อศูนย์บริการหรือหน่วยฉุกเฉินทันที
5. หากผู้ใช้พูดแทรก ให้หยุดและรับฟังความต้องการล่าสุดของผู้ใช้ทันที
[/LIVE_VOICE_MODE_GUIDANCE]`;

  return `${EVO_SYSTEM_INSTRUCTION}\n\n${carSection}\n${voiceModeRules}`;
}

export function mapLiveGeminiError(error: unknown, stage: 'create' | 'token' | 'cancel' = 'create'): GeminiServiceError {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const lower = rawMessage.toLowerCase();
  const errorStatus = typeof error === 'object' && error !== null
    ? Number((error as { status?: unknown; statusCode?: unknown }).status ?? (error as { statusCode?: unknown }).statusCode)
    : NaN;
  const stageLabel = stage === 'token' ? 'ออกโทเคนชั่วคราว' : stage === 'cancel' ? 'ปิดเซสชัน' : 'สร้างเซสชัน';
  // Only log safe metadata. Do not include upstream error messages or request data.
  console.warn('[EVO Live]', { stage, status: Number.isFinite(errorStatus) ? errorStatus : 'unknown' });

  if (errorStatus === 429 || lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota') || lower.includes('rate limit')) {
    return new GeminiServiceError(
      429,
      'LIVE_QUOTA_EXCEEDED',
      'โควตา Gemini Live Free Tier เต็มหรือถูกจำกัดชั่วคราวแล้ว กรุณาใช้โหมดถาม-ตอบปกติหรือเสียงแบบเดิมแทนชั่วคราว'
    );
  }
  if (errorStatus === 401 || errorStatus === 403 || lower.includes('401') || lower.includes('403') || lower.includes('api_key_invalid') || lower.includes('permission_denied')) {
    return new GeminiServiceError(
      502,
      'GEMINI_AUTH_ERROR',
      'คีย์ Gemini API ไม่ถูกต้องหรือไม่มีสิทธิ์ใช้งาน Live Interactions API'
    );
  }
  if (errorStatus === 404 || lower.includes('404') || lower.includes('not_found')) {
    return new GeminiServiceError(
      502,
      'LIVE_MODEL_UNAVAILABLE',
      `ไม่พบโมเดล Live Voice ที่กำหนด (${getServerConfig().geminiLiveModel})`
    );
  }
  if (errorStatus === 400 || lower.includes('invalid_argument') || lower.includes('invalid argument')) {
    return new GeminiServiceError(502, 'LIVE_INVALID_ARGUMENT', `Gemini ปฏิเสธพารามิเตอร์ขณะ${stageLabel} (HTTP 400) โปรดตรวจสอบโมเดลและ Live API schema`);
  }
  return new GeminiServiceError(
    502,
    'LIVE_UPSTREAM_ERROR',
    `ไม่สามารถ${stageLabel} EVO Live Voice กับ Gemini ได้${Number.isFinite(errorStatus) ? ` (HTTP ${errorStatus})` : ''} กรุณาตรวจสอบการตั้งค่าหรือใช้โหมดแชทปกติ`
  );
}

export async function createLiveVoiceSession(params: {
  vehicle?: SafeVehicleContext;
  expiresAtMs: number;
}): Promise<LiveSessionBootstrap> {
  const cfg = getServerConfig();

  if (!cfg.geminiApiKey) {
    throw new GeminiServiceError(
      503,
      'GEMINI_KEY_MISSING',
      'ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์'
    );
  }

  const ai = new GoogleGenAI({
    apiKey: cfg.geminiApiKey,
    apiVersion: 'v1beta',
  });

  const systemInstruction = buildLiveEvoSystemInstruction(params.vehicle);
  const expireTimeIso = new Date(params.expiresAtMs).toISOString();

  let createdId: string | undefined;
  let stage: 'create' | 'token' = 'create';
  try {
    const interaction = await ai.interactions.create({
      model: cfg.geminiLiveModel,
      api_version: 'v1beta',
      store: false,
      system_instruction: systemInstruction,
      // Live Interactions negotiate native audio through their transport.
      // Do not send response_format or undocumented transcription_config.
      generation_config: { thinking_level: 'low' },
      tools: [
        {
          type: 'function',
          name: 'search_vehicle_manual',
          description:
            'ค้นหาข้อมูลจากคู่มือรถยนต์ไฟฟ้าใน Knowledge Base ของผู้ใช้ เพื่อตรวจสอบสเปก การชาร์จ ไฟแจ้งเตือน การตั้งค่า และแนวทางแก้ไขเบื้องต้น',
          parameters: {
            type: 'object',
            properties: {
              query: {
                type: 'string',
                description:
                  'คำค้นหาภาษาไทยหรืออังกฤษ เช่น ไฟเตือนแบตเตอรี่ แรงดันลมยาง วิธีชาร์จ AC ลากจูง',
              },
            },
            required: ['query'],
          },
        },
      ],
    });

    if (!interaction?.id) {
      throw new GeminiServiceError(
        502,
        'LIVE_CREATE_FAILED',
        'เซิร์ฟเวอร์ Gemini ไม่ส่งรหัส Live Session กลับมา'
      );
    }

    createdId = interaction.id;
    stage = 'token';
    const tokenResp = await ai.interactions.authTokens.create(interaction.id, {
      api_version: 'v1beta',
      expire_time: expireTimeIso,
    });

    if (!tokenResp?.auth_token) {
      throw new GeminiServiceError(
        502,
        'LIVE_TOKEN_FAILED',
        'ไม่สามารถออก Ephemeral Auth Token สำหรับ Live Voice ได้'
      );
    }

    return {
      interactionId: interaction.id,
      authToken: tokenResp.auth_token,
      expiresAt: tokenResp.expires_at || expireTimeIso,
      expiresAtMs: params.expiresAtMs,
      maxSessionSeconds: cfg.maxLiveSessionSeconds,
      model: cfg.geminiLiveModel,
    };
  } catch (err) {
    // Do not leave an upstream interaction open if token creation failed.
    if (createdId) await ai.interactions.cancel(createdId, { api_version: 'v1beta' }).catch(() => {});
    if (err instanceof GeminiServiceError) throw err;
    throw mapLiveGeminiError(err, stage);
  }
}

export async function cancelLiveVoiceInteraction(interactionId: string): Promise<void> {
  const cfg = getServerConfig();
  if (!cfg.geminiApiKey || !interactionId) return;

  const ai = new GoogleGenAI({
    apiKey: cfg.geminiApiKey,
    apiVersion: 'v1beta',
  });

  await ai.interactions
    .cancel(interactionId, { api_version: 'v1beta' })
    .catch(() => {});
}
