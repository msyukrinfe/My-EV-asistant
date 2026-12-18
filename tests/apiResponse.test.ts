import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiClientError, readApiJson } from '../src/services/apiResponse.ts';

test('accepts JSON objects including structured API errors', async () => {
  assert.deepEqual(await readApiJson(Response.json({ ok: true })), { ok: true });
  assert.deepEqual(await readApiJson(Response.json({ code: 'LIVE_ERROR' }, { status: 403 })), { code: 'LIVE_ERROR' });
});
for (const [status, mime, body, code] of [
  [500, 'text/plain', 'A server error: SECRET_TEST', 'HTTP_500'],
  [502, 'text/html', '<html>SECRET_TEST</html>', 'HTTP_502'],
  [200, 'application/json', 'invalid SECRET_TEST', 'INVALID_API_RESPONSE'],
  [200, 'application/json', 'null', 'INVALID_API_RESPONSE'],
  [200, 'application/json', '[]', 'INVALID_API_RESPONSE'],
  [429, 'text/plain', 'SECRET_TEST', 'HTTP_429'],
] as const) {
  test('safely handles ' + status + ' ' + mime + ' ' + code, async () => {
    await assert.rejects(readApiJson(new Response(body, { status, headers: { 'content-type': mime } })), (err: unknown) => {
      assert.ok(err instanceof ApiClientError);
      assert.equal(err.code, code);
      assert.ok(!err.message.includes('SECRET_TEST'));
      return true;
    });
  });
}
