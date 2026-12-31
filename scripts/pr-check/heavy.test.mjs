import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  const start = (detached, command) => {
    const child = spawn(process.execPath, [script, ...command], { env, detached, stdio: ['ignore', 'pipe', 'pipe'] });
    const output = { text: '' };
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (output.text += chunk));
    return { child, output, closed: once(child, 'close') };
  };
  const heavy = (...command) => start(false, command);
  /** In a process group of its own, as an agent's shell runs it. */
  heavy.apart = (...command) => start(true, command);
  return { dir, env, heavy };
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

test('stopping a job ends what it started and frees the lock', async (t) => {
  const { heavy } = locked(t);
  const first = heavy('sh', '-c', "sh -c 'echo $$; exec sleep 60'; true");
  const [pid] = await once(first.child.stdout, 'data');
  first.child.kill('SIGTERM');
  await first.closed;
  assert.equal(await gone(Number(pid)), true);
  const second = heavy('echo', 'free');
  await second.closed;
  assert.equal(second.output.text, 'free\n');
});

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

/** Runs a stage of two checks, each of which logs the ID of a process it started and waits for it. */
function stage({ dir, env }, options) {
  const source = `
    import { runStage } from '${new URL('./run-checks.mjs', import.meta.url)}';
    const wait = (id) => ({ id, run: ['sh', '-c', "sh -c 'echo $$; exec sleep 60'; true"] });
    const say = (line) => console.log(line);
    const pr = { root: '${dir}', repo: { requireExactly() {} } };
    const stage = { ...${JSON.stringify(options)}, checks: [wait('one'), wait('two')] };
    await runStage(stage, pr, { known() {}, logs: '${dir}', say, keyOf: String, store: { add() {} } });
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', source], {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const output = { text: '' };
  child.stdout.on('data', (chunk) => (output.text += chunk));
  /** The process that the check started, once it runs. */
  const started = async (id) => {
    const log = join(dir, `${id}.log`);
    while (!existsSync(log) || !readFileSync(log, 'utf8').endsWith('\n')) await sleep(20);
    return Number(readFileSync(log, 'utf8'));
  };
  return { child, output, started };
}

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

for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
  test(`${signal} ends the whole run of checks and frees the lock`, async (t) => {
    const { dir, env, heavy } = locked(t);
    const run = stage({ dir, env }, { heavy: true });
    await run.started('one');
    run.child.kill(signal);
    const [, ended] = await once(run.child, 'exit');
    assert.equal(ended, signal);
    assert.equal(run.output.text, 'one …\n');
    const after = heavy('echo', 'free');
    await after.closed;
    assert.equal(after.output.text, 'free\n');
  });
}

test('stopping quick checks ends what they started', async (t) => {
  const { dir, env } = locked(t);
  const run = stage({ dir, env }, {});
  const pid = await run.started('one');
  run.child.kill('SIGTERM');
  await once(run.child, 'exit');
  assert.equal(await gone(pid), true);
});

test('a check that takes too long is ended and named, and the next one runs', async (t) => {
  const { dir, env } = locked(t);
  const run = stage({ dir, env }, { minutes: 0.01 });
  await once(run.child, 'close');
  assert.match(run.output.text, /^one …\none failed\nStopped after 0\.01 minutes\.\n[^]*two …\ntwo failed/);
  for (const id of ['one', 'two']) assert.equal(await gone(await run.started(id)), true);
});
