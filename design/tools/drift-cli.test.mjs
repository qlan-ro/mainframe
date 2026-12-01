import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('./drift.mjs', import.meta.url));

test('partial capture fails and accounts for boards it could not compare', (context) => {
  const fresh = mkdtempSync(join(tmpdir(), 'mf-441-fix1-'));
  context.after(() => rmSync(fresh, { recursive: true, force: true }));
  writeFileSync(join(fresh, 'Shell-TitleBar.dc.html'), '<p>Missing capture markup</p>');

  const result = spawnSync(process.execPath, [cli, fresh], { encoding: 'utf8' });
  assert.equal(result.status, 1, result.stderr);
  const [changed, unchecked] = result.stdout.split('## Not checked');
  for (const section of [changed, unchecked]) {
    assert.match(section, /Shell-TitleBar[\s\S]*fresh board has no capture states/);
    assert.match(section, /Shell-Window.*missing fresh board/);
  }
  assert.match(unchecked, /Settings-Surface.*lacks a matching capture baseline/);
  assert.match(unchecked, /Shell-Flow.*Interactive board/);
  assert.doesNotMatch(changed, /Settings-Surface|Shell-Flow/);
});

test('an invalid base fails area selection', () => {
  const result = spawnSync(process.execPath, [cli, '--areas', 'refs/heads/nonexistent-drift-test'], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
});
