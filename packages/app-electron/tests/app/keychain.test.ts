import { createDecipheriv, pbkdf2Sync } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { fakeDaemon, freshProfile, remove, start, type Daemon, type Running } from './harness';

let daemon: Daemon;
let running: Running;
const profile = freshProfile();

beforeAll(async () => {
  daemon = await fakeDaemon();
  running = await start(profile, daemon.port);
});
afterAll(async () => {
  await running?.app.close();
  daemon?.close();
  remove(profile);
});

/** Chromium's format on a Mac: `v10`, then AES-128-CBC with a key made from the password in the keychain. */
function opened(secret: Buffer, password: string): string {
  const key = pbkdf2Sync(password, 'saltysalt', 1003, 16, 'sha1');
  const cipher = createDecipheriv('aes-128-cbc', key, Buffer.alloc(16, ' '));
  return Buffer.concat([cipher.update(secret.subarray(3)), cipher.final()]).toString('utf8');
}

it('never reaches the real keychain: what it encrypts opens with the password of the mock one', async () => {
  const secret = await running.app.evaluate(({ safeStorage }) =>
    safeStorage.encryptString('a test').toString('base64'),
  );
  expect(opened(Buffer.from(secret, 'base64'), 'mock_password')).toBe('a test');
});
