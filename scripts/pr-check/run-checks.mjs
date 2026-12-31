import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, statfsSync } from 'node:fs';
import { join } from 'node:path';

import { failedTests } from './failures.mjs';
import { run, takeLock } from './heavy.mjs';
import { secondsLeft } from './time.mjs';

/** Rust builds write gigabytes, and a full disk stops every agent on the machine. */
const FREE_GB = 12;
const LOG_TAIL = 60;

/** The wait for another job took too long. What passed so far is remembered. */
export class StillWaiting extends Error {}

function light(command, { stdio, cwd, env }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command[0], command.slice(1), { stdio, cwd, env: { ...process.env, ...env } });
    child.once('error', reject);
    child.once('close', (code) => resolve(code ?? 1));
  });
}

async function logged(command, log, { lock, ...options }) {
  const fd = openSync(log, 'w');
  try {
    const settings = { ...options, stdio: ['ignore', fd, fd] };
    const status = await (lock ? run(command, lock, settings) : light(command, settings));
    return { ok: status === 0, output: readFileSync(log, 'utf8') };
  } finally {
    closeSync(fd);
  }
}

/** One more run tells a flaky test from a broken one. Either way the check failed. */
async function flaky(command, failures, retry) {
  if (!command.includes('vitest') || !failures.length) return [];
  const files = [...new Set(failures.map((name) => name.split(' > ')[0]))];
  const again = await retry([...command.slice(0, command.indexOf('run') + 1), '--maxWorkers=3', ...files]);
  const still = failedTests(again.output);
  return again.ok ? failures : failures.filter((name) => !still.includes(name));
}

async function runCheck(check, pr, { logs, lock }) {
  if (check.rust) {
    const { bavail, bsize } = statfsSync(pr.root);
    const free = (bavail * bsize) / 1e9;
    if (free < FREE_GB) return { result: 'failed', detail: `Only ${free.toFixed(0)} GB free; Rust needs ${FREE_GB}.` };
  }
  const left = [];
  const command = typeof check.run === 'function' ? check.run(pr, (line) => left.push(line)) : check.run;
  if (!command) return { result: 'nothing affected', left };
  const log = join(logs, `${check.id}.log`);
  const options = { lock, cwd: join(pr.root, check.cwd ?? '.'), env: check.env };
  const { ok, output } = await logged(command, log, options);
  if (ok) return { result: 'passed', left };
  const failures = failedTests(output);
  const unsteady = await flaky(command, failures, (again) => logged(again, `${log}.again`, options));
  const names = failures.map((name) => `  ${name}${unsteady.includes(name) ? ' (flaky: passed on a second try)' : ''}`);
  const tail = output.trimEnd().split('\n').slice(-LOG_TAIL).join('\n');
  return { result: 'failed', left, detail: [names.length ? names.join('\n') : tail, `Log: ${log}`].join('\n') };
}

/** Runs every check of a stage, so one run shows all its failures. Returns a row per check. */
export async function runStage(stage, pr, { known, logs, ...rest }) {
  mkdirSync(logs, { recursive: true });
  // One wait per stage: queueing before each check takes longer than the checks on a busy machine.
  const heavy = stage.heavy && stage.checks.some((check) => !known(check));
  const lock = heavy ? await takeLock('pr:check', { cwd: pr.root, seconds: secondsLeft() }) : undefined;
  if (heavy && !lock) throw new StillWaiting();
  const rows = lock?.waited >= 1000 ? [{ id: 'waiting', result: '', seconds: Math.round(lock.waited / 1000) }] : [];
  try {
    for (const check of stage.checks) {
      const before = known(check);
      if (before) rows.push({ id: check.id, result: 'passed before', seconds: 0, left: before.left });
      else rows.push(await timed(check, pr, { ...rest, logs, lock }));
    }
    return rows;
  } finally {
    lock?.release();
  }
}

async function timed(check, pr, { store, keyOf, say, logs, lock }) {
  if (lock && secondsLeft() === 0) throw new StillWaiting();
  say(`${check.id} …`);
  const started = Date.now();
  const { result, detail, left } = await runCheck(check, pr, { logs, lock });
  if (result === 'failed') say(`${check.id} failed\n${detail}`);
  else {
    pr.repo.requireExactly(pr.head);
    if (!check.fresh && !check.builds) store.add({ key: keyOf(check), id: check.id, left });
  }
  return { id: check.id, result, left, seconds: Math.round((Date.now() - started) / 1000) };
}
