import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';

const TOKEN = 'sec-test-token-123456';
const AUTH = `u:user:${TOKEN}`;
async function fixture(t, options = {}) {
  const server = createApp({ authTokens: AUTH, ...options });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, post: (p, b, tok = TOKEN) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` }, body: JSON.stringify(b ?? {}) }) };
}
const slot = () => ({ equipmentId: 'EQ-01', startAt: '2026-10-05T10:00:00Z', endAt: '2026-10-05T11:00:00Z' });

test('A02: бүх хариунд security header байна', async t => {
  const { base } = await fixture(t);
  const res = await fetch(base + '/healthz');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
});

test('A10: authorize алдаа гаргавал fail closed, stack алдагдахгүй', async t => {
  const { base } = await fixture(t, { authorize: () => { throw new Error('policy boom'); } });
  const res = await fetch(base + '/reservations', { headers: { Authorization: `Bearer ${TOKEN}` } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), []);
});

test('A06/A07: минутын хязгаараас хэтрэхэд 429 + Retry-After', async t => {
  const { post } = await fixture(t, { rateLimitPerMin: 3 });
  const codes = [];
  for (let i = 0; i < 3; i++) codes.push((await post('/reservations', { ...slot(), startAt: `2026-10-0${i+1}T10:00:00Z`, endAt: `2026-10-0${i+1}T11:00:00Z` })).status);
  assert.deepEqual(codes, [201, 201, 201]);
  const limited = await post('/reservations', slot());
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
});
