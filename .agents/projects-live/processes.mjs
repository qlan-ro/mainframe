/** Starts processes on record, and stops exactly those. */
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { LOGS, RUN } from './setup.mjs';

const RECORD = path.join(RUN, 'processes.json');
export const recorded = () => (existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : []);
const save = (list) => writeFileSync(RECORD, JSON.stringify(list, null, 2));

/** When the kernel started this PID, which tells a process from a later one that got its number. */
function startedAt(pid) {
  try {
    return execFileSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}
const alive = (entry) => Boolean(entry.started) && startedAt(entry.pid) === entry.started;
export const running = (name) => recorded().some((entry) => entry.name === name && alive(entry));

export function start(name, command, args, { env, cwd = RUN } = {}) {
  const log = openSync(path.join(LOGS, `${name}.log`), 'a');
  const child = spawn(command, args, { cwd, env, detached: true, stdio: ['ignore', log, log] });
  closeSync(log);
  if (!child.pid) throw new Error(`${name} did not start.`);
  save([...recorded().filter((entry) => entry.name !== name), { name, pid: child.pid, started: startedAt(child.pid) }]);
  child.unref();
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Each process leads its own group, so what it spawned goes with it. */
async function end(entry) {
  if (!alive(entry)) return;
  process.kill(entry.pid, 'SIGTERM');
  for (let tries = 0; tries < 50 && alive(entry); tries++) await wait(100);
  try {
    process.kill(-entry.pid, 'SIGKILL');
  } catch {
    // The whole group is gone already.
  }
}

export async function stop(names) {
  const chosen = recorded().filter((entry) => !names || names.includes(entry.name));
  await Promise.all(chosen.map(end));
  save(recorded().filter((entry) => !chosen.some(({ name }) => name === entry.name)));
  return chosen.map(({ name }) => name);
}

export async function ready(name, url, seconds = 60) {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    if (!running(name)) break;
    const answer = await fetch(url, { signal: AbortSignal.timeout(3000) }).catch(() => undefined);
    if (answer && answer.status < 500) return;
    await wait(200);
  }
  throw new Error(`${name} did not answer. See ${path.join(LOGS, `${name}.log`)}`);
}
