import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { describeError, hardenEnvironment, SafeError } from '../src/safety.ts';

const SECRET = 'eyJsecret';
const caught = async (fn: () => unknown) => {
  try { await fn(); } catch (err) { return err as Error; }
  throw new Error('did not throw');
};

test('errors that quote the token do not show it', async () => {
  for (const fn of [
    () => JSON.parse(SECRET),
    () => new Headers({ authorization: `Bearer ${SECRET}\n\u0000` }),
  ]) {
    const err = await caught(fn);
    assert.match(err.message, /eyJ/); // the original message does leak it
    assert.doesNotMatch(describeError(err), /eyJ/);
  }
  assert.equal(describeError(new SafeError('hello')), 'hello');
});

test('refuses to run without TLS verification and silences Playwright logs', () => {
  assert.throws(() => hardenEnvironment({ NODE_TLS_REJECT_UNAUTHORIZED: '0' }), SafeError);
  const env = { DEBUG: 'pw:*', DEBUG_FILE: 'x', PWDEBUG: '1', DEV: 'true' };
  hardenEnvironment(env);
  assert.deepEqual(env, {});
});

test('a 307 redirect does not receive the refresh token', async (t) => {
  const { refresh } = await import('../src/api.ts');
  let leaked = false;
  const server = createServer((req, res) => {
    if (req.url === '/steal') { leaked = true; res.end('{}'); return; }
    res.writeHead(307, { location: '/steal' }).end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const { port } = server.address() as { port: number };
  const real = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (_: unknown, init: RequestInit) => real(`http://127.0.0.1:${port}/`, init));
  const session = { accessToken: 'a', refreshToken: SECRET, expiresAt: 0, clientHeaders: {} };
  await assert.rejects(refresh(session, { load: () => session, save: () => {} }));
  assert.equal(leaked, false);
});
