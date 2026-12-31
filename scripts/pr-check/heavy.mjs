#!/usr/bin/env node
// `pnpm heavy <command>`: one heavy job at a time on this machine, across worktrees, at low priority.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LOCK = process.env.MAINFRAME_HEAVY_LOCK ?? `/tmp/mainframe-heavy-${process.getuid?.() ?? 0}.lock`;
/** Shorter than the ten minutes after which an agent's command is cut. */
const WAIT_SECONDS = 540;
const BUSY = 75;

const LIMITS = {
  CARGO_BUILD_JOBS: '4',
  CARGO_INCREMENTAL: '0',
  CARGO_PROFILE_DEV_DEBUG: '0',
  CARGO_PROFILE_TEST_DEBUG: '0',
  RUST_TEST_THREADS: '4',
  VITEST_MAX_WORKERS: '3',
};

// The command inherits descriptor 9, so the lock ends with the command, however either of them dies.
const SCRIPT = `exec 9>>"$1"; "$2" ${process.platform === 'darwin' ? '-s -t' : '-w'} "$3" 9 || exit ${BUSY}
printf %s "$4" > "$1"; shift 4; exec "$@"`;

function holder() {
  try {
    const { branch, tool, since } = JSON.parse(readFileSync(LOCK, 'utf8'));
    return `${tool} on ${branch}, running since ${since}`;
  } catch {
    return 'another job';
  }
}

function start(command, seconds, options) {
  const branch = spawnSync('git', ['branch', '--show-current'], { cwd: options.cwd, encoding: 'utf8' }).stdout?.trim();
  const token = `${process.pid}-${Date.now()}`;
  const since = new Date().toTimeString().slice(0, 5);
  const note = JSON.stringify({ branch: branch || 'no branch', tool: basename(command[0]), since, token });
  const mac = process.platform === 'darwin';
  const slow = mac ? ['taskpolicy', '-c', 'utility', 'nice', '-n', '10'] : ['nice', '-n', '10'];
  const child = spawn(
    '/bin/sh',
    ['-c', SCRIPT, 'sh', LOCK, mac ? 'lockf' : 'flock', seconds, note, ...slow, ...command],
    {
      stdio: 'inherit',
      ...options,
    },
  );
  const forward = (signal) => child.kill(signal);
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, forward);
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => {
      for (const name of ['SIGINT', 'SIGTERM']) process.off(name, forward);
      const ran = code !== BUSY || readFileSync(LOCK, 'utf8').includes(token);
      resolve({ status: code ?? 1, signal, ran });
    });
  });
}

/** Runs `command` under the lock. `ran` is false when the wait was too long. */
export async function heavy(command, { env = {}, ...options } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'mainframe-heavy-'));
  const settings = {
    ...options,
    env: { ...LIMITS, MAINFRAME_DATA_DIR: dataDir, ...process.env, MAINFRAME_HEAVY: '1', ...env },
  };
  try {
    if (process.env.MAINFRAME_HEAVY) {
      const { status } = spawnSync(command[0], command.slice(1), { stdio: 'inherit', ...settings });
      return { status: status ?? 1, ran: true };
    }
    const first = await start(command, '0', settings);
    if (first.ran) return first;
    process.stderr.write(`Waiting for ${holder()} to finish.\n`);
    return await start(command, String(WAIT_SECONDS), settings);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const command = process.argv.slice(2);
  if (!command.length) {
    process.stderr.write('Usage: pnpm heavy <command> [arguments]\n');
    process.exit(2);
  }
  // pnpm runs scripts at the package root; the command belongs where it was typed.
  const { status, ran } = await heavy(command, { cwd: process.env.INIT_CWD ?? process.cwd() });
  if (!ran) process.stderr.write(`Still waiting for ${holder()}. Run the same command again.\n`);
  process.exitCode = status;
}
