import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./heavy.mjs', import.meta.url));

function locked(t) {
  const dir = mkdtempSync(join(tmpdir(), 'mainframe-heavy-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, MAINFRAME_HEAVY_LOCK: join(dir, 'lock') };
  delete env.MAINFRAME_HEAVY;
  return (...command) => {
    const child = spawn(process.execPath, [script, ...command], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const output = { text: '' };
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (output.text += chunk));
    return { child, output, closed: once(child, 'close') };
  };
}

test('a second job waits, says for what without its arguments, and passes on the exit status', async (t) => {
  const heavy = locked(t);
  const first = heavy('sh', '-c', 'echo started; sleep 1; echo ended # secret');
  await once(first.child.stdout, 'data');
  const second = heavy('sh', '-c', 'echo mine; exit 3');
  const [status] = await second.closed;
  assert.match(first.output.text, /ended/);
  assert.equal(status, 3);
  assert.match(second.output.text, /^Waiting for sh on .+ to finish\.\nmine\n$/);
  assert.doesNotMatch(second.output.text, /secret/);
});

test('stopping a job frees the lock', async (t) => {
  const heavy = locked(t);
  const first = heavy('sh', '-c', 'echo started; exec sleep 60');
  await once(first.child.stdout, 'data');
  first.child.kill('SIGTERM');
  await first.closed;
  const second = heavy('echo', 'free');
  await second.closed;
  assert.equal(second.output.text, 'free\n');
});
