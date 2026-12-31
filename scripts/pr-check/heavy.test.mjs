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
  const heavy = (...command) => {
    const child = spawn(process.execPath, [script, ...command], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const output = { text: '' };
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (output.text += chunk));
    return { child, output, closed: once(child, 'close') };
  };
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

test('stopping a job frees the lock', async (t) => {
  const { heavy } = locked(t);
  const first = heavy('sh', '-c', 'echo started; exec sleep 60');
  await once(first.child.stdout, 'data');
  first.child.kill('SIGTERM');
  await first.closed;
  const second = heavy('echo', 'free');
  await second.closed;
  assert.equal(second.output.text, 'free\n');
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  test(`${signal} ends the whole run of checks and frees the lock`, async (t) => {
    const { dir, env, heavy } = locked(t);
    const source = `
      import { runStage } from '${new URL('./run-checks.mjs', import.meta.url)}';
      const wait = (id) => ({ id, run: ['sh', '-c', 'echo; exec sleep 60'] });
      const say = (line) => console.log(line);
      const pr = { root: '${dir}', repo: { requireExactly() {} } };
      await runStage({ heavy: true, checks: [wait('one'), wait('two')] }, pr, { known() {}, logs: '${dir}', say, keyOf: String, store: { add() {} } });
    `;
    const run = spawn(process.execPath, ['--input-type=module', '-e', source], {
      env,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let text = '';
    run.stdout.on('data', (chunk) => (text += chunk));
    while (!existsSync(join(dir, 'one.log')) || !readFileSync(join(dir, 'one.log')).length) await sleep(20);
    run.kill(signal);
    const [, ended] = await once(run, 'exit');
    assert.equal(ended, signal);
    assert.equal(text, 'one …\n');
    const after = heavy('echo', 'free');
    await after.closed;
    assert.equal(after.output.text, 'free\n');
  });
}
