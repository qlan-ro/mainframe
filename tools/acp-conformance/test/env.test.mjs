import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';
import { recording, removeRoot, REPLY_TEXT } from '../smoke/env.mjs';
import { run } from '../smoke/smoke-commands.mjs';

const FAKE_DAEMON = join(dirname(fileURLToPath(import.meta.url)), 'support', 'fake-daemon.mjs');

describe('mock-cli recording', () => {
  test('every prompt is answered by a reply and a result, in time order', () => {
    const lines = recording(500)
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.equal(lines[0].method, 'onInit');
    const turns = lines.slice(1);
    assert.equal(turns.length % 3, 0);
    for (let i = 0; i < turns.length; i += 3) {
      assert.deepEqual(
        turns.slice(i, i + 3).map((l) => `${l.dir}:${l.method}`),
        ['in:sendMessage', 'out:onMessage', 'out:onResult'],
      );
      assert.equal(turns[i + 1].args[0][0].text, REPLY_TEXT);
      assert.equal(turns[i + 1].delayMs - turns[i].delayMs, 500);
    }
    const delays = lines.map((l) => l.delayMs);
    assert.deepEqual(
      delays,
      [...delays].sort((a, b) => a - b),
    );
  });
});

describe('run root removal', () => {
  test('refuses a directory without the run marker', () => {
    const bare = mkdtempSync(join(realpathSync(tmpdir()), 'acp-conformance-bare-'));
    try {
      assert.throws(() => removeRoot(bare), /not a marked temp run root/);
      assert.ok(existsSync(bare));
    } finally {
      rmSync(bare, { recursive: true });
    }
  });
});

describe('run against a stand-in daemon executable', () => {
  test('starts it isolated, drives it, stops it and deletes the root', async () => {
    process.env.ACP_CONFORMANCE_DISPOSABLE = '1';
    process.env.ACP_CONFORMANCE_FIXTURE_SECRET = 'fictional-value-that-must-not-leak';
    const lines = [];
    const only = ['transport.pairing-boundary', 'init.handshake', 'prompt.insert-idle'];
    const code = await run({ daemon: FAKE_DAEMON, only, keep: true, turnMs: 200 }, (line) => lines.push(line));
    const root = /disposable daemon: (\S+)/.exec(lines.join('\n'))[1];
    try {
      assert.equal(code, 0, lines.join('\n'));
      const seen = JSON.parse(readFileSync(join(root, 'data', 'seen-env.json'), 'utf8'));
      for (const key of ['HOME', 'MAINFRAME_DATA_DIR', 'E2E_RECORDINGS_DIR']) {
        assert.ok(!relative(root, seen[key]).startsWith('..'), `${key} stays inside the run root`);
      }
      assert.equal(seen.E2E_MODE, 'mock');
      assert.notEqual(seen.DAEMON_PORT, '31415');
      assert.equal(seen.ACP_CONFORMANCE_FIXTURE_SECRET, undefined, 'unrelated environment does not reach the daemon');
    } finally {
      delete process.env.ACP_CONFORMANCE_FIXTURE_SECRET;
      removeRoot(root);
    }
    assert.ok(!existsSync(root));
  });
});
