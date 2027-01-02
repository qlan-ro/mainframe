import { extractFile } from '@electron/asar';
import { FuseState, FuseV1Options as Fuse, getCurrentFuseWire } from '@electron/fuses';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { environment, freshProfile, remove, ROOT, runToEnd } from './harness';

const folder = freshProfile();
let bundle: string;
let program: string;

beforeAll(() => {
  const made = execFileSync(process.execPath, [join(ROOT, 'scripts/pack.mjs'), folder], { encoding: 'utf8' });
  bundle = made.trim();
  program = join(bundle, 'Contents/MacOS/Electron');
});
afterAll(() => remove(folder));

/** Starts the app with `args` and says how it ended and whether it got as far as making a profile. */
async function refused(args: string[], env: Record<string, string> = {}) {
  const profile = freshProfile();
  const ended = await runToEnd(program, args, { ...environment(profile, 31500), ...env });
  const made = readdirSync(profile);
  remove(profile);
  return { ...ended, made };
}

it('is the local build, which switches to the mock keychain first', () => {
  const packed = extractFile(join(bundle, 'Contents/Resources/app.asar'), 'out/main.cjs').toString();
  expect(packed).toBe(readFileSync(join(ROOT, 'out/main.cjs'), 'utf8'));
  expect(packed.indexOf('appendSwitch(MOCK_KEYCHAIN)')).toBeGreaterThan(0);
});

it('has the fuses set', async () => {
  const wire = await getCurrentFuseWire(bundle);
  const on = (fuse: Fuse) => wire[fuse] === FuseState.ENABLE;
  expect({
    runAsNode: on(Fuse.RunAsNode),
    nodeOptions: on(Fuse.EnableNodeOptionsEnvironmentVariable),
    inspect: on(Fuse.EnableNodeCliInspectArguments),
    fileRights: on(Fuse.GrantFileProtocolExtraPrivileges),
    onlyAsar: on(Fuse.OnlyLoadAppFromAsar),
    integrity: on(Fuse.EnableEmbeddedAsarIntegrityValidation),
    encryptedCookies: on(Fuse.EnableCookieEncryption),
  }).toEqual({
    runAsNode: false,
    nodeOptions: false,
    inspect: false,
    fileRights: false,
    onlyAsar: true,
    integrity: true,
    encryptedCookies: true,
  });
});

it('starts from its archive, and its page reaches the daemon from its own address', async () => {
  const profile = freshProfile();
  const origins = new Set<string | undefined>();
  const server = createServer((request, response) => {
    origins.add(request.headers.origin);
    response.writeHead(404).end();
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  // The installers' variable and Node's are no reason to end, and Node's must do nothing.
  const env = { ...environment(profile, port), NODE_OPTIONS: '--require=/nowhere.js', ELECTRON_MIRROR: 'x' };
  const app = spawn(program, [], { env, stdio: 'ignore' });
  const ended = once(app, 'exit');
  try {
    await expect.poll(() => [...origins], { timeout: 15_000 }).toContain('tauri://localhost');
    app.kill('SIGTERM');
    expect(await ended).toEqual([0, null]);
  } finally {
    app.kill('SIGKILL');
    server.close();
    remove(profile);
  }
});

describe('ends before a window opens', () => {
  it.each([
    '--remote-debugging-port=9333',
    '-remote-debugging-port=9333',
    '--REMOTE-DEBUGGING-PORT=9333',
    '--remote-debugging-pipe',
    '--no-sandbox',
    '--inspect=9334',
    '--inspect-brk',
    '--js-flags=--expose-gc',
    '--user-data-dir=/tmp/mf-not-used',
    '--renderer-cmd-prefix=/usr/bin/true',
    '/tmp/other-app',
  ])('for %s', async (option) => {
    const { status, output, made } = await refused([option]);
    expect(output).toContain('is not allowed');
    expect({ status, made }).toEqual({ status: 1, made: [] });
  });

  it.each(['ELECTRON_ENABLE_LOGGING', 'ELECTRON_NO_ASAR', 'ELECTRON_RUN_AS_NODE'])('for %s', async (name) => {
    const { status, output, made } = await refused([], { [name]: '1' });
    expect(output).toContain(`${name} is not allowed`);
    expect({ status, made }).toEqual({ status: 1, made: [] });
  });
});

it('runs no foreign code as Mainframe', async () => {
  const proof = join(folder, 'proof');
  const code = `require('node:fs').writeFileSync(${JSON.stringify(proof)}, '')`;
  const script = join(folder, 'foreign.js');
  writeFileSync(script, code);
  await refused(['-e', code], { ELECTRON_RUN_AS_NODE: '1' });
  await refused(['--no-sandbox'], { NODE_OPTIONS: `--require=${script}` });
  await refused([script]);
  expect(existsSync(proof)).toBe(false);
});

it('does not start from a changed archive', async () => {
  const archive = join(bundle, 'Contents/Resources/app.asar');
  const before = readFileSync(archive);
  const changed = Buffer.from(before);
  const at = changed.indexOf('Mainframe did not start');
  expect(at).toBeGreaterThan(0);
  changed.write('X', at);
  writeFileSync(archive, changed);
  try {
    const { status, output, made } = await refused(['--no-sandbox']);
    expect(output).not.toContain('is not allowed');
    expect(status).not.toBe(0);
    expect(made).toEqual([]);
  } finally {
    writeFileSync(archive, before);
  }
});
