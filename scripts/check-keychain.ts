/**
 * Checks that the keychain library loads and works on this system, with an invented value. The tests cannot do it,
 * because CI also runs them on Linux without a keychain. It has its own entry: the one with your session is not touched.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Entry } from '@napi-rs/keyring';

const service = `myinvestor-cli-check-${randomUUID()}`;
const entry = () => new Entry(service, 'check');
const value = JSON.stringify({ invented: randomUUID() });

assert.equal(entry().getPassword(), null);
entry().setPassword(value);
try {
  assert.equal(entry().getPassword(), value);
} finally {
  entry().deletePassword();
}
assert.equal(entry().getPassword(), null);
console.log('The keychain saves, reads and deletes.');
