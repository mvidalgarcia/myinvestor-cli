import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { fetchJson } from '../src/api.ts';
import type { Session } from '../src/session.ts';

afterEach(() => mock.restoreAll());

function setup(expiresAt: number, responses: Response[]) {
  const saved: Session[] = [];
  const session: Session = {
    accessToken: 'old', refreshToken: 'r1', expiresAt, clientHeaders: { 'x-device-id': 'd' },
  };
  const fetchMock = mock.method(globalThis, 'fetch', async (..._: Parameters<typeof fetch>) => responses.shift()!).mock;
  const seen = () => fetchMock.calls.map((c) => `${c.arguments[1]?.method ?? 'GET'} ${new URL(String(c.arguments[0])).pathname}`);
  return { saved, fetchMock, seen, store: { load: () => session, save: (s: Session) => void saved.push(s) } };
}
const renewed = () => Response.json({ payload: { data: { accessToken: 'new', refreshToken: 'r2', expiresIn: 300 } } });
const REFRESH = 'POST /login/api/v1/auth/token/refresh';
const PROFILE = 'GET /cperf-server/api/v3/customers/self';

test('valid token: does not refresh', async () => {
  const t = setup(Date.now() + 60_000, [Response.json({ ok: 1 })]);
  assert.deepEqual(await fetchJson('profile', t.store), { ok: 1 });
  assert.deepEqual(t.seen(), [PROFILE]);
});

test('expired token: refreshes, saves the rotated refresh token and uses the new token', async () => {
  const t = setup(0, [renewed(), Response.json({ ok: 1 })]);
  await fetchJson('profile', t.store);
  assert.deepEqual(t.seen(), [REFRESH, PROFILE]);
  assert.equal(t.saved[0]?.refreshToken, 'r2');
  assert.equal(new Headers(t.fetchMock.calls[1]!.arguments[1]?.headers).get('authorization'), 'Bearer new');
});

test('401 with a valid token: refreshes once and retries', async () => {
  const t = setup(Date.now() + 60_000, [new Response('', { status: 401 }), renewed(), Response.json({ ok: 1 })]);
  await fetchJson('profile', t.store);
  assert.deepEqual(t.seen(), [PROFILE, REFRESH, PROFILE]);
});

test('persistent 401: fails without looping', async () => {
  const t = setup(0, [renewed(), new Response('', { status: 401 })]);
  await assert.rejects(fetchJson('profile', t.store), /401/);
  assert.equal(t.fetchMock.calls.length, 2);
});
