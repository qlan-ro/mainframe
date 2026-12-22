import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';
import { removeRoot } from '../smoke/env.mjs';
import { PROVIDER_STUBS, recording, REPLY_TEXT, STUB_LOG } from '../smoke/fixture.mjs';
import { run } from '../smoke/smoke-commands.mjs';

const FAKE_DAEMON_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'support', 'fake-daemon.mjs');

/** The stand-in as one executable; the daemon's PATH has no node, so the wrapper names it. */
function fakeDaemon(dir) {
  const path = join(dir, 'fake-daemon');
  writeFileSync(path, `#!/bin/sh\nexec '${process.execPath}' '${FAKE_DAEMON_SCRIPT}' "$@"\n`);
  chmodSync(path, 0o755);
  return path;
}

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
  test('starts one isolated daemon per fixture group, drives each, stops them and deletes the roots', async () => {
    process.env.ACP_CONFORMANCE_DISPOSABLE = '1';
    process.env.ACP_CONFORMANCE_FIXTURE_SECRET = 'fictional-value-that-must-not-leak';
    const lines = [];
    const only = ['transport.pairing-boundary', 'init.handshake', 'session.unregistered-cwd', 'prompt.insert-idle'];
    only.push('permission.offered-option');
    const bin = mkdtempSync(join(realpathSync(tmpdir()), 'acp-conformance-bin-'));
    const code = await run({ daemon: fakeDaemon(bin), only, keep: true, turnMs: 200 }, (line) => lines.push(line));
    rmSync(bin, { recursive: true });
    const roots = [...lines.join('\n').matchAll(/disposable daemon: (\S+) \(group (\S+),/g)];
    const [root] = roots.map((match) => match[1]);
    try {
      assert.equal(code, 0, lines.join('\n'));
      assert.deepEqual(
        roots.map((match) => match[2]),
        ['standard', 'permission'],
      );
      const seen = JSON.parse(readFileSync(join(root, 'data', 'seen-env.json'), 'utf8'));
      for (const key of ['HOME', 'MAINFRAME_DATA_DIR', 'E2E_RECORDINGS_DIR']) {
        assert.ok(!relative(root, seen[key]).startsWith('..'), `${key} stays inside the run root`);
      }
      assert.equal(seen.E2E_MODE, 'mock');
      assert.notEqual(seen.DAEMON_PORT, '31415');
      assert.equal(seen.ACP_CONFORMANCE_FIXTURE_SECRET, undefined, 'unrelated environment does not reach the daemon');
      assert.equal(seen.PATH, '/usr/bin:/bin:/usr/sbin:/sbin', 'the user PATH does not reach the daemon');
      const workspace = join(root, 'workspace');
      const projects = JSON.parse(readFileSync(join(root, 'data', 'projects.json'), 'utf8'));
      assert.deepEqual(projects, [join(workspace, 'primary'), join(workspace, 'other')]);
      const bin = join(seen.HOME, '.local', 'bin');
      for (const name of PROVIDER_STUBS) {
        assert.throws(() => execFileSync(join(bin, name), ['--version'], { stdio: 'ignore' }), { status: 127 });
      }
      const calls = readFileSync(join(root, STUB_LOG), 'utf8').trim().split('\n');
      assert.deepEqual(
        calls,
        PROVIDER_STUBS.map((name) => `${name} --version`),
      );
    } finally {
      delete process.env.ACP_CONFORMANCE_FIXTURE_SECRET;
      roots.forEach((match) => removeRoot(match[1]));
    }
    assert.ok(roots.every((match) => !existsSync(match[1])));
  });
});
