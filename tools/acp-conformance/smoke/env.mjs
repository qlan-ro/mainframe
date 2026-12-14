// Starts an already-built Mainframe daemon in a throwaway root: its own HOME,
// data directory, port and the deterministic `mock-cli` replay adapter. No
// provider CLI, account, tunnel or real device is reachable from it.

import { spawn, execFileSync } from 'node:child_process';
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { layout, RECORDING_KEY, registerProjects, REPLY_TEXT, STUB_LOG } from './fixture.mjs';
import { assertDisposableBinary, INSTALLED_PORT, MARKER } from './guard.mjs';
import { probeUpgrade } from './transport.mjs';

export const PROFILE = 'mock-cli';
// The user's PATH is not passed on: it would reach real provider CLIs.
const SYSTEM_PATH = '/usr/bin:/bin:/usr/sbin:/sbin';
const KEPT_ENV = ['SHELL', 'TERM', 'TMPDIR', 'TZ', 'LANG', 'RUST_LOG', 'RUST_BACKTRACE'];

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => (port === INSTALLED_PORT ? freePort().then(resolve, reject) : resolve(port)));
    });
  });
}

function daemonEnv(dirs, port, turnMs) {
  const kept = Object.entries(process.env).filter(([name]) => KEPT_ENV.includes(name) || name.startsWith('LC_'));
  return {
    ...Object.fromEntries(kept),
    PATH: SYSTEM_PATH,
    HOME: dirs.home,
    USER: 'acp-conformance',
    LOGNAME: 'acp-conformance',
    MAINFRAME_DATA_DIR: dirs.data,
    DAEMON_PORT: String(port),
    E2E_MODE: 'mock',
    E2E_RECORDINGS_DIR: dirs.recordings,
    E2E_RECORDING_KEY: RECORDING_KEY,
    E2E_MOCK_MAX_DELAY_MS: String(turnMs + 1000),
  };
}

async function waitReady(child, url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`daemon exited with code ${child.exitCode} before it was ready`);
    const status = await probeUpgrade(url, { timeoutMs: 1000 }).catch(() => undefined);
    if (status === 101) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`daemon did not accept ${url} within ${timeoutMs} ms`);
}

function assertNoTunnel(pid) {
  let children = '';
  try {
    children = execFileSync('pgrep', ['-l', '-P', String(pid)], { encoding: 'utf8' });
  } catch {
    return;
  }
  if (/cloudflared/.test(children)) throw new Error('the disposable daemon started cloudflared; stopping it');
}

async function stopChild(child) {
  if (child.exitCode !== null) return;
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.kill('SIGTERM');
  const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
  await exited;
  clearTimeout(timer);
}

/** Deletes a run root, but only one this tool created under the temp directory. */
export function removeRoot(root) {
  const inTmp = !relative(realpathSync(tmpdir()), root).startsWith('..');
  if (!inTmp || !existsSync(join(root, MARKER)))
    throw new Error(`refusing to delete ${root}: not a marked temp run root`);
  rmSync(root, { recursive: true, force: true });
}

/**
 * Starts the daemon at `daemonPath` in a fresh root that replays `group`'s
 * recordings; `stop()` ends it and deletes the root unless `keep`.
 */
export async function startDisposableDaemon({
  daemonPath,
  group = 'standard',
  turnMs = 2500,
  readyTimeoutMs = 60_000,
}) {
  assertDisposableBinary(daemonPath);
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'acp-conformance-'));
  const port = await freePort();
  const dirs = layout(root, port, turnMs, group);
  const log = openSync(join(root, 'daemon.log'), 'w');
  const child = spawn(daemonPath, [], { cwd: root, env: daemonEnv(dirs, port, turnMs), stdio: ['ignore', log, log] });
  closeSync(log);
  const url = `ws://127.0.0.1:${port}/acp/${PROFILE}`;
  const stop = async ({ keep = false } = {}) => {
    await stopChild(child);
    if (!keep) removeRoot(root);
  };
  const httpBase = `http://127.0.0.1:${port}`;
  try {
    await waitReady(child, url, readyTimeoutMs);
    assertNoTunnel(child.pid);
    await registerProjects(httpBase, [dirs.cwd, dirs.otherCwd]);
  } catch (error) {
    await stop({ keep: true });
    throw new Error(`${error.message}\n  daemon log kept at ${join(root, 'daemon.log')}`);
  }
  const { cwd, otherCwd, unregisteredCwd } = dirs;
  return {
    group,
    target: { url, root, cwd, otherCwd, unregisteredCwd, expectedReply: REPLY_TEXT, pairing: { httpBase } },
    log: join(root, 'daemon.log'),
    stubCalls: () => readStubCalls(root),
    stop,
  };
}

/** Provider CLI invocations the stubs refused, one `name args` line each. */
function readStubCalls(root) {
  const path = join(root, STUB_LOG);
  return existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean) : [];
}
