// Starts an already-built Mainframe daemon in a throwaway root: its own HOME,
// data directory, port and the deterministic `mock-cli` replay adapter. No
// provider CLI, account, tunnel or real device is reachable from it.

import { spawn, execFileSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { assertDisposableBinary, INSTALLED_PORT, MARKER } from './guard.mjs';
import { probeUpgrade } from './transport.mjs';

export const PROFILE = 'mock-cli';
export const RECORDING_KEY = 'acp-conformance';
export const REPLY_TEXT = 'ACP conformance fixture reply.';
const TURNS_PER_SESSION = 6;
const SESSION_RECORDINGS = 200;
const KEPT_ENV = ['PATH', 'SHELL', 'TERM', 'TMPDIR', 'TZ', 'LANG', 'RUST_LOG', 'RUST_BACKTRACE'];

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

/** One replayed session: N turns, each answering the next prompt after `turnMs`. */
export function recording(turnMs) {
  const lines = [{ dir: 'out', method: 'onInit', args: ['acp-conformance-session'], delayMs: 0 }];
  const usage = { input_tokens: 8, output_tokens: 6 };
  for (let turn = 0, at = 0; turn < TURNS_PER_SESSION; turn += 1, at += turnMs + 200) {
    lines.push({ dir: 'in', method: 'sendMessage', args: ['ACP conformance prompt'], delayMs: at });
    lines.push({
      dir: 'out',
      method: 'onMessage',
      args: [[{ type: 'text', text: REPLY_TEXT }], { model: 'claude-haiku-4-5-20251001', usage }],
      delayMs: at + turnMs,
    });
    const result = { total_cost_usd: 0, usage, subtype: 'success', is_error: false };
    lines.push({ dir: 'out', method: 'onResult', args: [result], delayMs: at + turnMs + 100 });
  }
  return `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`;
}

function layout(root, port, turnMs) {
  const dirs = {
    home: join(root, 'home'),
    data: join(root, 'data'),
    recordings: join(root, 'recordings'),
    cwd: join(root, 'workspace', 'primary'),
    otherCwd: join(root, 'workspace', 'other'),
  };
  Object.values(dirs).forEach((dir) => mkdirSync(dir, { recursive: true }));
  writeFileSync(join(dirs.cwd, 'fixture-notes.md'), '# Fixture notes\n\nThree fictional widgets.\n');
  const body = recording(turnMs);
  for (let i = 0; i < SESSION_RECORDINGS; i += 1)
    writeFileSync(join(dirs.recordings, `${RECORDING_KEY}.${i}.ndjson`), body);
  writeFileSync(join(root, MARKER), `${JSON.stringify({ createdBy: 'tools/acp-conformance', port }, null, 2)}\n`);
  return dirs;
}

function daemonEnv(dirs, port, turnMs) {
  const kept = Object.entries(process.env).filter(([name]) => KEPT_ENV.includes(name) || name.startsWith('LC_'));
  return {
    ...Object.fromEntries(kept),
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

/** Starts the daemon at `daemonPath` in a fresh root; `stop()` ends it and deletes the root unless `keep`. */
export async function startDisposableDaemon({ daemonPath, turnMs = 2500, readyTimeoutMs = 60_000 }) {
  assertDisposableBinary(daemonPath);
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'acp-conformance-'));
  const port = await freePort();
  const dirs = layout(root, port, turnMs);
  const log = openSync(join(root, 'daemon.log'), 'w');
  const child = spawn(daemonPath, [], { cwd: root, env: daemonEnv(dirs, port, turnMs), stdio: ['ignore', log, log] });
  closeSync(log);
  const url = `ws://127.0.0.1:${port}/acp/${PROFILE}`;
  const stop = async ({ keep = false } = {}) => {
    await stopChild(child);
    if (!keep) removeRoot(root);
  };
  try {
    await waitReady(child, url, readyTimeoutMs);
    assertNoTunnel(child.pid);
  } catch (error) {
    await stop({ keep: true });
    throw new Error(`${error.message}\n  daemon log kept at ${join(root, 'daemon.log')}`);
  }
  const target = { url, root, cwd: dirs.cwd, otherCwd: dirs.otherCwd, expectedReply: REPLY_TEXT };
  return {
    target: { ...target, pairing: { httpBase: `http://127.0.0.1:${port}` } },
    log: join(root, 'daemon.log'),
    stop,
  };
}
