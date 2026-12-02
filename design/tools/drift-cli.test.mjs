import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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

function fixtureRepo(context) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'mf-441-fix2-')));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const files = [
    'design/tools/drift.mjs',
    'design/tools/check.mjs',
    'design/canvas/lib/local-paths.json',
    'design/areas.json',
  ];
  for (const dir of ['design/tools', 'design/canvas/lib', 'design/canvas/project', 'packages/ui', 'fresh']) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  for (const file of files) copyFileSync(new URL('../../' + file, import.meta.url), join(root, file));
  symlinkSync(
    fileURLToPath(new URL('../../packages/ui/node_modules', import.meta.url)),
    join(root, 'packages/ui/node_modules'),
  );
  return root;
}

test('the CLI selects a changed palette and reports empty captures on both sides', (context) => {
  const root = fixtureRepo(context);
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '-q');
  const commit = (subject) =>
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.hooksPath=/dev/null',
      'commit',
      '-qm',
      subject,
    );
  git('add', 'design/areas.json');
  commit('base');
  const palette = 'packages/ui/src/features/sessions/sidebar/project-color.ts';
  mkdirSync(join(root, palette, '..'), { recursive: true });
  writeFileSync(join(root, palette), 'export const color = "blue";\n');
  git('add', palette);
  commit('palette');

  const board = 'Shell-Sidebar.dc.html';
  writeFileSync(join(root, 'design/tools/drift-unchecked.json'), '{}');
  writeFileSync(join(root, 'design/canvas/project/canvas.json'), JSON.stringify({ boards: { [board]: {} } }));
  for (const dir of ['design/canvas/project', 'fresh']) writeFileSync(join(root, dir, board), '<p>Empty</p>');
  const command = join(root, 'design/tools/drift.mjs');
  const areas = spawnSync(process.execPath, [command, '--areas', 'HEAD^'], { encoding: 'utf8' });
  assert.equal(areas.status, 0, areas.stderr);
  assert.equal(areas.stdout.trim(), 'sidebar');
  const result = spawnSync(process.execPath, [command, join(root, 'fresh'), '--base', 'HEAD^'], { encoding: 'utf8' });
  assert.equal(result.status, 1, result.stderr);
  const [changed, unchecked] = result.stdout.split('## Not checked');
  for (const section of [changed, unchecked]) {
    assert.match(section, /Shell-Sidebar[\s\S]*committed board has no capture states/);
    assert.match(section, /Shell-Sidebar[\s\S]*fresh board has no capture states/);
  }
});
