import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./heavy.mjs', import.meta.url));

function locked(t) {
  const dir = mkdtempSync(join(tmpdir(), 'mainframe-heavy-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, MAINFRAME_HEAVY_LOCK: join(dir, 'lock') };
  delete env.MAINFRAME_HEAVY;
  const start = (detached, command, [shell, ...prefix] = ['env']) => {
    const child = spawn(shell, [...prefix, process.execPath, script, ...command], {
      env,
      detached,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const output = { text: '' };
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (output.text += chunk));
    return { child, output, closed: once(child, 'close') };
  };
  const heavy = (...command) => start(false, command);
  /** In a process group of its own, as an agent's shell runs it. */
  heavy.apart = (...command) => start(true, command);
  heavy.timed = (...command) => start(false, command, ['sh', '-c', '"$@"; status=$?; times; exit $status', 'sh']);
  return { dir, heavy };
}

test('a second job waits, says for what without its arguments, and passes on the exit status', async (t) => {
  const { dir, heavy } = locked(t);
  const go = join(dir, 'go');
  const first = heavy('sh', '-c', `echo started; until [ -e '${go}' ]; do sleep 0.05; done; echo ended # secret`);
  await once(first.child.stdout, 'data');
  const second = heavy('sh', '-c', 'echo mine; exit 3');
  await once(second.child.stderr, 'data');
  writeFileSync(go, '');
  const [status] = await second.closed;
  assert.match(first.output.text, /ended/);
  assert.equal(status, 3);
  assert.match(second.output.text, /^Waiting for sh on .+ to finish\.\nmine\n$/);
  assert.doesNotMatch(second.output.text, /secret/);
});

test('waiting costs almost no CPU, and the job starts soon after the lock is free', async (t) => {
  const { dir, heavy } = locked(t);
  const go = join(dir, 'go');
  const first = heavy('sh', '-c', `echo started; until [ -e '${go}' ]; do sleep 0.05; done`);
  await once(first.child.stdout, 'data');
  // `times` of the shell counts every process that the waiting job started.
  const second = heavy.timed('echo', 'mine');
  await once(second.child.stderr, 'data');
  await sleep(4000);
  const at = (event) => event.then(() => Date.now());
  const times = Promise.all([at(first.closed), at(once(second.child.stdout, 'data'))]);
  writeFileSync(go, '');
  const [freed, started] = await times;
  const delay = started - freed;
  const [status] = await second.closed;
  assert.equal(status, 0);
  assert.match(second.output.text, /^mine$/m);
  const used = [...second.output.text.matchAll(/(\d+)m([\d.]+)s/g)].map(([, min, sec]) => min * 60 + Number(sec));
  assert.equal(used.length, 4, second.output.text);
  assert.ok(used[2] + used[3] < 2, `waiting used CPU: ${second.output.text}`);
  assert.ok(delay < 4000, `started after ${delay} ms`);
});

test('a process left behind keeps the lock under the name of its job', async (t) => {
  const { dir, heavy } = locked(t);
  const go = join(dir, 'go');
  const first = heavy('sh', '-c', `until [ -e '${go}' ]; do sleep 0.05; done >/dev/null 2>&1 &`);
  await first.closed;
  const second = heavy('echo', 'mine');
  await once(second.child.stderr, 'data');
  writeFileSync(go, '');
  await second.closed;
  assert.match(second.output.text, /^Waiting for sh on /);
});

for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
  test(`${signal} ends a job with what it started and frees the lock`, async (t) => {
    const { heavy } = locked(t);
    const first = heavy('sh', '-c', "sh -c 'echo $$; exec sleep 60'; true");
    const [pid] = await once(first.child.stdout, 'data');
    first.child.kill(signal);
    const [, ended] = await first.closed;
    assert.equal(ended, signal);
    assert.equal(await gone(Number(pid)), true);
    const second = heavy('echo', 'free');
    await second.closed;
    assert.equal(second.output.text, 'free\n');
  });
}

test('a tool that kills the whole command leaves no job behind', async (t) => {
  const { heavy } = locked(t);
  const first = heavy.apart('sh', '-c', "sh -c 'echo $$; exec sleep 60'; true");
  const [pid] = await once(first.child.stdout, 'data');
  process.kill(-first.child.pid, 'SIGKILL');
  assert.equal(await gone(Number(pid)), true);
  const second = heavy('echo', 'free');
  await second.closed;
  assert.equal(second.output.text, 'free\n');
});

async function gone(pid) {
  for (let tries = 0; tries < 100; tries++) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    await sleep(20);
  }
  return false;
}
