#!/usr/bin/env node
// `pnpm heavy <command>`: one heavy job at a time on this machine, across worktrees, at low priority.
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { closeSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LOCK = process.env.MAINFRAME_HEAVY_LOCK ?? `/tmp/mainframe-heavy-${process.getuid?.() ?? 0}.lock`;
/** Shorter than the ten minutes after which an agent's command is cut. */
const WAIT_SECONDS = 540;
const BUSY = 75;

const LIMITS = {
  CARGO_BUILD_JOBS: '4',
  CARGO_INCREMENTAL: '0',
  RUST_TEST_THREADS: '4',
  VITEST_MAX_WORKERS: '3',
};

const MAC = process.platform === 'darwin';
const SLOW = MAC ? ['taskpolicy', '-c', 'utility', 'nice', '-n', '10'] : ['nice', '-n', '10'];

function holder() {
  try {
    const { branch, tool, since } = JSON.parse(readFileSync(LOCK, 'utf8'));
    return `${tool} on ${branch}, running since ${since}`;
  } catch {
    return 'another job';
  }
}

/** Locks the open file itself, so the lock outlives this helper and ends with the last process that holds `fd`. */
async function locked(fd, seconds) {
  const args = [...(MAC ? ['-s', '-t'] : ['-w']), String(seconds), '3'];
  const child = spawn(MAC ? 'lockf' : 'flock', args, { stdio: ['ignore', 'ignore', 'ignore', fd] });
  const [code] = await once(child, 'close');
  return code === 0;
}

/** Waits for the machine. Undefined when that took too long; `waited` is in milliseconds. */
export async function takeLock(tool, { cwd, seconds = WAIT_SECONDS } = {}) {
  if (process.env.MAINFRAME_HEAVY) return { waited: 0, release() {} };
  const asked = Date.now();
  const fd = openSync(LOCK, 'a');
  if (!(await locked(fd, 0))) {
    process.stderr.write(`Waiting for ${holder()} to finish.\n`);
    if (!(await locked(fd, seconds))) return void closeSync(fd);
  }
  const branch = spawnSync('git', ['branch', '--show-current'], { cwd, encoding: 'utf8' }).stdout?.trim();
  const since = new Date().toTimeString().slice(0, 5);
  writeFileSync(LOCK, JSON.stringify({ branch: branch || 'no branch', tool, since }));
  // The file keeps the name, since a process left behind still holds the lock.
  return { fd, waited: Date.now() - asked, release: () => closeSync(fd) };
}

/**
 * Runs `command` at low priority under a lock from `takeLock`, which it also holds, and returns its exit status.
 * A signal ends the command first and then this process, whatever it had left to do.
 */
export async function run(command, lock, { env = {}, stdio = ['inherit', 'inherit', 'inherit'], cwd } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'mainframe-heavy-'));
  const child = spawn(SLOW[0], [...SLOW.slice(1), ...command], {
    cwd,
    env: { ...LIMITS, MAINFRAME_DATA_DIR: dataDir, ...process.env, MAINFRAME_HEAVY: '1', ...env },
    stdio: lock.fd === undefined ? stdio : [...stdio, lock.fd],
  });
  let stopped;
  const forward = (signal) => child.kill((stopped = signal));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, forward);
  try {
    const [code] = await once(child, 'close');
    return code ?? 1;
  } finally {
    for (const signal of ['SIGINT', 'SIGTERM']) process.off(signal, forward);
    rmSync(dataDir, { recursive: true, force: true });
    if (stopped) process.kill(process.pid, stopped);
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const command = process.argv.slice(2);
  if (!command.length) {
    process.stderr.write('Usage: pnpm heavy <command> [arguments]\n');
    process.exit(2);
  }
  // pnpm runs scripts at the package root; the command belongs where it was typed.
  const cwd = process.env.INIT_CWD ?? process.cwd();
  const lock = await takeLock(basename(command[0]), { cwd });
  if (lock) {
    process.exitCode = await run(command, lock, { cwd });
    lock.release();
  } else {
    process.stderr.write(`Still waiting for ${holder()}. Run the same command again.\n`);
    process.exitCode = BUSY;
  }
}
