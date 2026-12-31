import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, statfsSync } from 'node:fs';
import { join } from 'node:path';

import { failedTests } from './failures.mjs';
import { heavy } from './heavy.mjs';

/** Rust builds write gigabytes, and a full disk stops every agent on the machine. */
const FREE_GB = 12;
const LOG_TAIL = 60;

/** The wait for another job took too long. What passed so far is remembered. */
export class StillWaiting extends Error {}

function light(command, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(command[0], command.slice(1), options);
    child.once('error', reject);
    child.once('close', (code) => resolve({ status: code ?? 1, ran: true, waited: 0 }));
  });
}

async function logged(command, log, { heavyJob, cwd, env }) {
  const fd = openSync(log, 'w');
  try {
    const options = { cwd, stdio: ['ignore', fd, fd] };
    const { status, ran, waited } = heavyJob
      ? await heavy(command, { ...options, env })
      : await light(command, { ...options, env: { ...process.env, ...env } });
    if (!ran) throw new StillWaiting();
    return { ok: status === 0, output: readFileSync(log, 'utf8'), waited };
  } finally {
    closeSync(fd);
  }
}

/** One more run tells a flaky test from a broken one. Either way the check failed. */
async function flaky(command, failures, run) {
  if (!command.includes('vitest') || !failures.length) return [];
  const files = [...new Set(failures.map((name) => name.split(' > ')[0]))];
  const again = await run([...command.slice(0, command.indexOf('run') + 1), '--maxWorkers=3', ...files]);
  const still = failedTests(again.output);
  return again.ok ? failures : failures.filter((name) => !still.includes(name));
}

async function runCheck(check, pr, logs) {
  if (check.rust) {
    const { bavail, bsize } = statfsSync(pr.root);
    const free = (bavail * bsize) / 1e9;
    if (free < FREE_GB) return { result: 'failed', detail: `Only ${free.toFixed(0)} GB free; Rust needs ${FREE_GB}.` };
  }
  const command = typeof check.run === 'function' ? await check.run(pr) : check.run;
  if (!command) return { result: 'nothing affected' };
  const log = join(logs, `${check.id}.log`);
  const options = { heavyJob: pr.heavyStage, cwd: join(pr.root, check.cwd ?? '.'), env: check.env };
  const { ok, output, waited } = await logged(command, log, options);
  if (ok) return { result: 'passed', waited };
  const failures = failedTests(output);
  const unsteady = await flaky(command, failures, (again) => logged(again, `${log}.again`, options));
  const names = failures.map((name) => `  ${name}${unsteady.includes(name) ? ' (flaky: passed on a second try)' : ''}`);
  const tail = output.trimEnd().split('\n').slice(-LOG_TAIL).join('\n');
  return { result: 'failed', waited, detail: [names.length ? names.join('\n') : tail, `Log: ${log}`].join('\n') };
}

/** Runs every check of a stage, so one run shows all its failures. Returns a row per check. */
export async function runStage(stage, pr, { store, keyOf, known, logs, say }) {
  mkdirSync(logs, { recursive: true });
  const rows = [];
  for (const check of stage.checks) {
    if (known(check)) {
      rows.push({ id: check.id, result: 'passed before', seconds: 0 });
      continue;
    }
    say(`${check.id} …`);
    const started = Date.now();
    const { result, detail, waited = 0 } = await runCheck(check, { ...pr, heavyStage: stage.heavy }, logs);
    if (result === 'failed') say(`${check.id} failed\n${detail}`);
    else if (!check.always) store.add({ key: keyOf(check), id: check.id });
    rows.push({
      id: check.id,
      result,
      seconds: Math.round((Date.now() - started - waited) / 1000),
      waited: Math.round(waited / 1000),
    });
  }
  return rows;
}
