import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';

// Тестийн токенууд (жинхэнэ нууц биш). Production-д AUTH_TOKENS орчны хувьсагчаас.
const TOKENS = { alice: 'alice-test-token-1', bob: 'bob-test-token-22', admin: 'admin-test-token-333' };
const AUTH_TOKENS = `alice:user:${TOKENS.alice},bob:user:${TOKENS.bob},admin:admin:${TOKENS.admin}`;

async function fixture(t) {
  const server = createApp({ authTokens: AUTH_TOKENS });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}`;
  return async (path, { token, body } = {}) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(base + path, body === undefined ? { headers } : { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: res.status, data: await res.json() };
  };
}
const slot = (start = '10:00', end = '11:00', equipmentId = 'EQ-01') =>
  ({ equipmentId, startAt: `2026-10-05T${start}:00Z`, endAt: `2026-10-05T${end}:00Z` });

test('токенгүй эсвэл буруу токентой хүсэлт → 401; /healthz нэвтрэлтгүй', async t => {
  const call = await fixture(t);
  assert.equal((await call('/reservations', { body: slot() })).status, 401);
  assert.equal((await call('/reservations')).status, 401);
  assert.equal((await call('/reservations', { token: 'wrong-token-xyz', body: slot() })).status, 401);
  assert.equal((await call('/healthz')).status, 200);
});

test('userId-г body-оос биш токеноос авна', async t => {
  const call = await fixture(t);
  const r = await call('/reservations', { token: TOKENS.alice, body: { ...slot(), userId: 'bob' } });
  assert.equal(r.status, 201);
  assert.equal(r.data.userId, 'alice');
});

test('Bob Alice-ийн захиалгыг цуцлах → 403, захиалга active хэвээр', async t => {
  const call = await fixture(t);
  const a = await call('/reservations', { token: TOKENS.alice, body: slot() });
  assert.equal((await call(`/reservations/${a.data.id}/cancel`, { token: TOKENS.bob, body: {} })).status, 403);
  const list = await call('/reservations', { token: TOKENS.alice });
  assert.equal(list.data.find(r => r.id === a.data.id).status, 'active');
});

test('Alice өөрийнхөө захиалгыг цуцлах → 200; байхгүй захиалга → 404', async t => {
  const call = await fixture(t);
  const a = await call('/reservations', { token: TOKENS.alice, body: slot() });
  const res = await call(`/reservations/${a.data.id}/cancel`, { token: TOKENS.alice, body: {} });
  assert.equal(res.status, 200);
  assert.equal(res.data.status, 'cancelled');
  assert.equal((await call('/reservations/R-999/cancel', { token: TOKENS.alice, body: {} })).status, 404);
});

test('Bob-ийн жагсаалтад Alice-ийн захиалга харагдахгүй; admin бүгдийг харна', async t => {
  const call = await fixture(t);
  await call('/reservations', { token: TOKENS.alice, body: slot('10:00', '11:00') });
  await call('/reservations', { token: TOKENS.bob, body: slot('12:00', '13:00') });
  const bob = await call('/reservations', { token: TOKENS.bob });
  assert.equal(bob.status, 200);
  assert.deepEqual(bob.data.map(r => r.userId), ['bob']);
  const admin = await call('/reservations', { token: TOKENS.admin });
  assert.equal(admin.data.length, 2);
});
