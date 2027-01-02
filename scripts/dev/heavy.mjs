#!/usr/bin/env node
// `pnpm heavy <command>`: at most one Rust and one UI job at a time on this machine, across worktrees, at low priority.
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import {
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

/** The Rust slot. Worktrees from before the second slot take it for every job. */
const LOCK = process.env.MAINFRAME_HEAVY_LOCK ?? `/tmp/mainframe-heavy-${process.getuid?.() ?? 0}.lock`;
const UI_LOCK = `${LOCK}.ui`;
/** While this file exists, every job takes both slots, in all worktrees at once. */
const ONE_QUEUE = `${LOCK}.one-queue`;
/** Native phone builds weigh as much as Rust ones. */
const RUST = /\b(?:cargo|rustc|xcodebuild|ios|android|tauri(?!\/))\b|\btarget\//;
const UI =
  /\b(?:vitest|tsc|eslint|prettier|vite|typecheck|lint|pnpm (?:run )?(?:test|build)|tauri[ :](?:build|dev))\b|@qlan-ro\/mainframe-|\bpackages\/(?:ui|mobile|types|client-core|e2e)\b/;
/** Shorter than the ten minutes after which an agent's command is cut. */
const WAIT_SECONDS = 540;
const RETRY_MS = 1000;
const BUSY = 75;
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

const LIMITS = {
  CARGO_BUILD_JOBS: '4',
  RUST_TEST_THREADS: '4',
  VITEST_MAX_WORKERS: '3',
};

const MAC = process.platform === 'darwin';
const SLOW = MAC ? ['taskpolicy', '-c', 'utility', 'nice', '-n', '10'] : ['nice', '-n', '10'];

/** The PATH of a job. Apple's /usr/bin/git starts the real one on each call, which more than doubles its time. */
function jobPath(path = '') {
  const ask = (tool, ...args) => spawnSync(tool, args, { encoding: 'utf8' }).stdout?.trim();
  // Git's own hooks set it, and then the real git comes first already.
  const folder =
    MAC &&
    !process.env.GIT_EXEC_PATH &&
    ask('sh', '-c', 'command -v git') === '/usr/bin/git' &&
    ask('git', '--exec-path');
  return folder ? `${folder}${delimiter}${path}` : path;
}

/** `text` with the text of every shell script it names, and of those they name. Undefined when one can't be read. */
function withScripts(text, cwd, seen = new Set()) {
  let all = text;
  for (const word of text.split(/[\s'"`;&|()<>=]+/)) {
    const path = resolve(cwd, word);
    if (!/\.(?:ba|z)?sh$/.test(word) || seen.has(path)) continue;
    seen.add(path);
    try {
      const inner = withScripts(readFileSync(path, 'utf8'), cwd, seen);
      if (inner === undefined) return undefined;
      all += `\n${inner}`;
    } catch {
      return undefined;
    }
  }
  return all;
}

/** The slots of what a command names, in itself or in its shell scripts. Any doubt takes both. */
function slotsOf(command, cwd) {
  const text = withScripts(command.join(' '), cwd);
  const [rust, ui] = [RUST, UI].map((words) => text === undefined || words.test(text));
  // Everybody takes them in this order, so two jobs never wait for each other.
  if (rust === ui || existsSync(ONE_QUEUE)) return [LOCK, UI_LOCK];
  return rust ? [LOCK] : [UI_LOCK];
}

function holder(lock) {
  try {
    const { branch, tool, since } = JSON.parse(readFileSync(lock, 'utf8'));
    return `${tool} on ${branch}, running since ${since}`;
  } catch {
    return 'another job';
  }
}

/** Locks the open file itself, so the lock outlives this helper and ends with the last process that holds `fd`. */
async function locked(fd) {
  const [tool, ...args] = MAC ? ['lockf', '-s', '-t', '0', '3'] : ['flock', '-n', '3'];
  const child = spawn(tool, args, { stdio: ['ignore', 'ignore', 'ignore', fd] });
  const [code] = await once(child, 'close');
  return code === 0;
}

/** Asks again and again, because `lockf` uses a full core while it waits for an open file. */
async function lockedInTime(fd, end) {
  while (Date.now() < end) {
    await sleep(RETRY_MS);
    if (await locked(fd)) return true;
  }
  return false;
}

/** Waits for the slots of `command`. `busy` is the holder of the one that took too long. */
async function takeSlots(command, cwd) {
  if (process.env.MAINFRAME_HEAVY) return { fds: [] };
  const end = Date.now() + WAIT_SECONDS * 1000;
  const fds = [];
  const branch = spawnSync('git', ['branch', '--show-current'], { cwd, encoding: 'utf8' }).stdout?.trim();
  for (const lock of slotsOf(command, cwd)) {
    const fd = openSync(lock, 'a');
    fds.push(fd);
    if (!(await locked(fd))) {
      process.stderr.write(`Waiting for ${holder(lock)} to finish.\n`);
      if (!(await lockedInTime(fd, end))) {
        fds.forEach(closeSync);
        return { busy: holder(lock) };
      }
    }
    const since = new Date().toTimeString().slice(0, 5);
    writeFileSync(lock, JSON.stringify({ branch: branch || 'no branch', tool: basename(command[0]), since }));
  }
  return { fds };
}

/**
 * Runs `command` at low priority in the slots from `takeSlots` and returns its exit status. What it leaves running
 * ends with it. A signal ends the command with all it started, and then this process.
 */
async function run(command, fds, cwd) {
  const dataDir = mkdtempSync(join(tmpdir(), 'mainframe-heavy-'));
  // It starts at a line from this process, once the guard is there. Without this process it never starts.
  const child = spawn('sh', ['-c', 'read -r _ <&3 && exec 3<&- && exec "$@"', 'sh', ...SLOW, ...command], {
    cwd,
    detached: true,
    env: {
      ...LIMITS,
      MAINFRAME_DATA_DIR: dataDir,
      ...process.env,
      PATH: jobPath(process.env.PATH),
      MAINFRAME_HEAVY: '1',
    },
    stdio: ['inherit', 'inherit', 'inherit', 'pipe'],
  });
  // A tool that kills this whole process group can't reach the job. This one sees its input close, and ends it.
  // It holds the slots until then. The job doesn't, or a stray process of a test would keep them.
  const guard = spawn('sh', ['-c', 'read _; kill -KILL "-$1"', 'sh', String(child.pid)], {
    detached: true,
    stdio: ['pipe', 'ignore', 'ignore', ...fds],
  });
  const guarded = once(guard, 'close');
  const end = (signal) => {
    try {
      process.kill(-child.pid, signal);
    } catch {
      // It ended in the meantime.
    }
  };
  let stopped;
  const forward = (signal) => end((stopped = signal));
  for (const signal of SIGNALS) process.on(signal, forward);
  try {
    const closed = once(child, 'close');
    await once(guard, 'spawn');
    child.stdio[3].on('error', () => {}).end('\n');
    const [code] = await closed;
    return code ?? 1;
  } finally {
    end('SIGKILL');
    guard.kill('SIGKILL');
    await guarded.catch(() => {});
    for (const signal of SIGNALS) process.off(signal, forward);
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
  const { fds, busy } = await takeSlots(command, cwd);
  if (busy) {
    process.stderr.write(`Still waiting for ${busy}. Run the same command again.\n`);
    process.exitCode = BUSY;
  } else {
    process.exitCode = await run(command, fds, cwd);
    fds.forEach(closeSync);
  }
}
