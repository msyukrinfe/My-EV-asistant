import { createHash } from 'node:crypto';
import { GeminiServiceError } from './geminiService.ts';

// REST access from server only. No SDK dependency or token in the browser.
export function usesRedisQuota(): boolean {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL?.trim() || process.env.UPSTASH_REDIS_REST_TOKEN?.trim());
}
export function redisQuotaConfigured(): boolean {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL?.trim() && process.env.UPSTASH_REDIS_REST_TOKEN?.trim());
}
function quotaError(stage: string, status?: number): GeminiServiceError {
  console.warn('[EVO Redis quota]', { stage, status });
  return new GeminiServiceError(503, 'REDIS_QUOTA_UNAVAILABLE',
    'ระบบควบคุมโควตา Redis ไม่พร้อมใช้งาน (' + stage + (status ? ', HTTP ' + status : '') + ') ระบบหยุดคำขอ AI เพื่อป้องกันการใช้โควตาเกินกำหนด');
}
async function command(args: (string | number)[]): Promise<unknown> {
  if (!redisQuotaConfigured()) throw quotaError('CONFIG_MISSING');
  let endpoint: URL;
  try {
    endpoint = new URL(process.env.UPSTASH_REDIS_REST_URL!.trim());
    if (endpoint.protocol !== 'https:' || !endpoint.hostname.endsWith('.upstash.io') ||
        endpoint.username || endpoint.password || endpoint.port || endpoint.search || endpoint.hash ||
        (endpoint.pathname !== '' && endpoint.pathname !== '/')) throw new Error();
  } catch { throw quotaError('INVALID_URL'); }
  let res: Response;
  try {
    res = await fetch(endpoint.toString(), {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + process.env.UPSTASH_REDIS_REST_TOKEN!.trim(),
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify(args),
    });
  } catch { throw quotaError('NETWORK'); }
  if (!res.ok) throw quotaError('REST', res.status);
  let payload: { result?: unknown; error?: unknown };
  try { payload = await res.json(); }
  catch { throw quotaError('INVALID_RESPONSE'); }
  if (!payload || typeof payload !== 'object' || payload.error || !Object.hasOwn(payload, 'result')) {
    throw quotaError('COMMAND_FAILED');
  }
  return payload.result;
}

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const prefix = (uid: string) => 'evo:quota:v2:{' + hash(uid) + '}:';

// Chat counter: daily counter and sliding 60-second window are updated in one Lua execution.
export const CHAT_SCRIPT = `
local action = ARGV[1]
local now = tonumber(ARGV[2])
local dailyLimit = tonumber(ARGV[3])
local minuteLimit = tonumber(ARGV[4])
local daily = tonumber(redis.call('GET', KEYS[1]) or '0')
local prev = cjson.decode(redis.call('GET', KEYS[2]) or '[]')
local recent = {}
for _, ts in ipairs(prev) do
  if ts > now - 60000 then table.insert(recent, ts) end
end
local code = 'OK'
local retry = 0
if action == 'consume' then
  if daily >= dailyLimit then
    code = 'DAILY_LIMIT_REACHED'
    retry = 3600
  elseif #recent >= minuteLimit then
    code = 'MINUTE_LIMIT_REACHED'
    retry = math.max(5, math.ceil((recent[1] + 60000 - now)/1000))
  else
    daily = daily + 1
    table.insert(recent, now)
    redis.call('SET', KEYS[1], tostring(daily), 'EX', 172800)
    redis.call('SET', KEYS[2], cjson.encode(recent), 'EX', 120)
  end
end
return {code,daily,#recent,retry}
`;

// The active key is independent of the daily key, so midnight cannot open a
// second live session while the first one's reservation is still active.
export const LIVE_SCRIPT = `
local action = ARGV[1]
local now = tonumber(ARGV[2])
local dailyLimit = tonumber(ARGV[3])
local ref = ARGV[4]
local interaction = ARGV[5]
local expiry = tonumber(ARGV[6])
local markExhausted = ARGV[7] == '1'
local daily = tonumber(redis.call('GET', KEYS[1]) or '0')
local exhausted = redis.call('GET', KEYS[2]) == '1'
local activeRaw = redis.call('GET', KEYS[3])
local active = activeRaw and cjson.decode(activeRaw) or nil
if active and active.expiry + 15000 <= now then
  redis.call('DEL', KEYS[3])
  active = nil
end
local function writeActive(value)
  local ttl = math.max(1, math.ceil((value.expiry + 15000 - now)/1000))
  redis.call('SET', KEYS[3], cjson.encode(value), 'EX', ttl)
end
local code = 'OK'
if action == 'reserve' then
  if active then
    code = 'LIVE_SESSION_ALREADY_ACTIVE'
  elseif exhausted or daily >= dailyLimit then
    code = 'LIVE_DAILY_LIMIT_REACHED'
  elseif expiry <= now then
    code = 'LIVE_SLOT_EXPIRED'
  else
    daily = daily + 1
    redis.call('SET', KEYS[1], tostring(daily), 'EX', 172800)
    active = {reservation = ref, interaction = '', expiry = expiry}
    writeActive(active)
  end
elseif action == 'activate' then
  if not active or active.reservation ~= ref or active.interaction ~= '' or
      active.expiry <= now or expiry ~= active.expiry then
    code = 'LIVE_SLOT_EXPIRED'
  else
    active.interaction = interaction
    writeActive(active)
  end
elseif action == 'release' then
  if markExhausted then
    exhausted = true
    redis.call('SET', KEYS[2], '1', 'EX', 172800)
  end
  if active and ref ~= '' and (active.reservation == ref or active.interaction == ref) then
    redis.call('DEL', KEYS[3])
    active = nil
  end
end
local activeId = ''
local activeExpiry = 0
if active then
  activeId = active.interaction ~= '' and active.interaction or active.reservation
  activeExpiry = active.expiry
end
return {code,daily,(exhausted or daily >= dailyLimit) and 1 or 0,activeId,activeExpiry}
`;

const numberOk = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const safeChatCodes = new Set(['OK', 'DAILY_LIMIT_REACHED', 'MINUTE_LIMIT_REACHED']);
const safeLiveCodes = new Set(['OK', 'LIVE_SESSION_ALREADY_ACTIVE', 'LIVE_DAILY_LIMIT_REACHED', 'LIVE_SLOT_EXPIRED']);
export async function redisChatQuota(params: { uid: string; dateId: string; now: number; dailyLimit: number; minuteLimit: number; consume: boolean }) {
  const p = prefix(params.uid);
  const result = await command(['EVAL', CHAT_SCRIPT, 2,
    p + 'chat:day:' + params.dateId, p + 'chat:minute',
    params.consume ? 'consume' : 'status', params.now, params.dailyLimit, params.minuteLimit]);
  if (!Array.isArray(result) || result.length !== 4 || !safeChatCodes.has(result[0]) ||
      !numberOk(result[1]) || !numberOk(result[2]) || !numberOk(result[3])) throw quotaError('INVALID_CHAT_RESULT');
  return { code: result[0] as string, dailyUsed: result[1], minuteUsed: result[2], retryAfterSeconds: result[3] };
}

export async function redisDuplicateRequest(uid: string, requestId: string): Promise<boolean> {
  const result = await command(['SET', prefix(uid) + 'dedupe:' + hash(requestId), '1', 'NX', 'EX', 120]);
  if (result === 'OK') return false;
  if (result === null) return true;
  throw quotaError('INVALID_DEDUPE_RESULT');
}

export async function redisLiveQuota(params: {
  uid: string; dateId: string; now: number; dailyLimit: number;
  action: 'status' | 'reserve' | 'activate' | 'release';
  ref?: string; interactionId?: string; expiresAtMs?: number; markExhausted?: boolean;
}) {
  const p = prefix(params.uid);
  const result = await command(['EVAL', LIVE_SCRIPT, 3,
    p + 'live:day:' + params.dateId, p + 'live:blocked:' + params.dateId, p + 'live:active',
    params.action, params.now, params.dailyLimit, params.ref || '', params.interactionId || '',
    params.expiresAtMs ?? 0, params.markExhausted ? '1' : '0']);
  if (!Array.isArray(result) || result.length !== 5 || !safeLiveCodes.has(result[0]) ||
      !numberOk(result[1]) || ![0, 1].includes(result[2]) ||
      typeof result[3] !== 'string' || result[3].length > 256 || !numberOk(result[4])) throw quotaError('INVALID_LIVE_RESULT');
  return { code: result[0] as string, dailyUsed: result[1], quotaExhaustedToday: result[2] === 1,
    activeSessionId: result[3] || null, activeExpiresAt: result[4] || null };
}
