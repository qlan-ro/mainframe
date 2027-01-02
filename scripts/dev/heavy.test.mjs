import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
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
  delete env.GIT_EXEC_PATH;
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

for (const [name, start] of [
  ['in its process group', 'sleep 20 >/dev/null 2>&1 &'],
  ['in a process group of its own', 'set -m; sleep 20 >/dev/null 2>&1 &'],
]) {
  test(`a process left behind ${name} doesn't keep the slot`, async (t) => {
    const { heavy } = locked(t);
    const begin = Date.now();
    await heavy('sh', '-c', start).closed;
    const second = heavy('echo', 'free');
    await second.closed;
    assert.equal(second.output.text, 'free\n');
    assert.ok(Date.now() - begin < 10_000, 'waited for the process');
  });
}

/** Starts `command` while a job in the Rust slot, one in the UI slot, or both run, and says for which ones it waits. */
async function waitsFor(t, command, files = {}) {
  const { dir, heavy } = locked(t);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text.replaceAll('DIR', dir));
  const waits = [];
  for (const [slot, word] of [
    ['rust', 'cargo'],
    ['ui', 'vitest'],
  ]) {
    const go = join(dir, `go-${slot}`);
    const first = heavy('sh', '-c', `echo ${word}; until [ -e '${go}' ]; do sleep 0.05; done`);
    await once(first.child.stdout, 'data');
    const second = heavy(...command.map((part) => part.replace('DIR', dir)));
    const waiting = await Promise.race([
      once(second.child.stderr, 'data').then(() => true),
      second.closed.then(() => false),
    ]);
    if (waiting) waits.push(slot);
    writeFileSync(go, '');
    await Promise.all([first.closed, second.closed]);
  }
  return waits;
}

for (const [name, command, expected, files] of [
  ['cargo', ['echo', 'cargo', 'test', '-p', 'mainframe-db'], ['rust']],
  ['a built Rust test program', ['echo', 'packages/core-rs/target/debug/deps/integration-1a2b'], ['rust']],
  ['Vitest', ['echo', 'pnpm', '--filter', '@qlan-ro/mainframe-ui', 'exec', 'vitest', 'run'], ['ui']],
  ['a package test', ['echo', 'pnpm', '--filter', '@qlan-ro/mainframe-mobile', 'test'], ['ui']],
  ['a script with Vitest', ['sh', 'DIR/x.sh'], ['ui'], { 'x.sh': 'true vitest run' }],
  [
    'a script with Rust and UI steps',
    ['sh', 'DIR/x.sh'],
    ['rust', 'ui'],
    { 'x.sh': 'true cargo test\ntrue vitest run' },
  ],
  [
    'a shell expression whose script builds Rust',
    ['sh', '-c', 'echo lint; sh DIR/x.sh'],
    ['rust', 'ui'],
    { 'x.sh': 'true cargo build' },
  ],
  [
    'a script that runs another one',
    ['sh', 'DIR/x.sh'],
    ['rust'],
    { 'x.sh': 'sh DIR/y.sh', 'y.sh': 'true cargo build' },
  ],
  ['a script that cannot be read', ['echo', 'vitest', 'DIR/missing.sh'], ['rust', 'ui']],
  [
    'cargo and a quoted UI package',
    ['echo', "cargo test && pnpm --filter '@qlan-ro/mainframe-ui' test"],
    ['rust', 'ui'],
  ],
  ['cargo and a UI folder', ['echo', 'cargo test && cd packages/ui && pnpm test'], ['rust', 'ui']],
  ['the Rust crate mainframe-types', ['echo', 'cargo test -p mainframe-types'], ['rust']],
  ['a native phone build', ['echo', 'pnpm --filter @qlan-ro/mainframe-mobile ios'], ['rust', 'ui']],
  [
    'the desktop app build by package',
    ['echo', 'pnpm --filter @qlan-ro/mainframe-app-tauri tauri:build'],
    ['rust', 'ui'],
  ],
  ['the desktop app build by Cargo', ['echo', 'cd packages/app-tauri && cargo tauri build'], ['rust', 'ui']],
  [
    'the Rust tests of the desktop app',
    ['echo', 'cargo test --manifest-path packages/app-tauri/src-tauri/Cargo.toml'],
    ['rust'],
  ],
  ['a command that names neither', ['echo', 'capture'], ['rust', 'ui']],
  ['Vitest in one queue', ['echo', 'vitest'], ['rust', 'ui'], { 'lock.one-queue': '' }],
])
  test(`${name} waits for: ${expected.join(' and ')}`, async (t) => {
    assert.deepEqual(await waitsFor(t, command, files), expected);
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

for (const chosen of [false, true]) {
  const name = chosen ? 'keeps the git that GIT_EXEC_PATH chose' : "skips Apple's git launcher and keeps any other git";
  test(`a job ${name}`, async (t) => {
    const { env, heavy } = locked(t);
    const ask = (command) => spawnSync('sh', ['-c', command], { env, encoding: 'utf8' }).stdout.trim();
    const first = ask('command -v git');
    const folder = ask('git --exec-path');
    if (chosen) env.GIT_EXEC_PATH = folder;
    const job = heavy('sh', '-c', 'command -v git');
    await job.closed;
    const apple = process.platform === 'darwin' && first === '/usr/bin/git';
    assert.equal(job.output.text.trim(), apple && !chosen ? `${folder}/git` : first);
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
