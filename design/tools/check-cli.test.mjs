import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const TOOLS = ['tools/check.mjs', 'tools/instances.mjs', 'tools/desktop-dependencies.mjs', 'canvas/lib/local-paths.json'];

/** A repository with one fresh desktop board, and its design check. */
function example(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'design-check-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const project = join(root, 'design/canvas/project');
  for (const dir of ['design/tools', 'design/canvas/lib', 'design/canvas/project', 'design/redesign', 'packages/ui/src', 'packages/ui/.impeccable'])
    mkdirSync(join(root, dir), { recursive: true });
  for (const file of TOOLS) copyFileSync(join(repo, 'design', file), join(root, 'design', file));
  mkdirSync(join(root, 'node_modules'));
  symlinkSync(join(repo, 'node_modules/yaml'), join(root, 'node_modules/yaml'));
  const write = (file, content) => writeFileSync(join(root, file), typeof content === 'string' ? content : JSON.stringify(content));
  const areas = [{ id: 'shell', page: 'shell', paths: ['packages/ui/src/'], boards: ['Shell-'] }];
  write('design/areas.json', { proposalsPage: 'proposals', proposalBoardPrefix: 'Proposal-', areas });
  write('design/tools/reference-boards.json', {});
  write('design/README.md', '');
  write('DESIGN.md', '');
  write('packages/ui/src/Sidebar.tsx', 'initial');
  write('design/canvas/project/Shell-Window.dc.html', '<p>Window</p>');
  const name = 'Shell-Window.dc.html';
  write('design/canvas/project/canvas.json', {
    pages: [{ id: 'shell' }, { id: 'proposals' }],
    boards: { [name]: { page: 'shell' } },
    order: [name],
  });
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '.'], { cwd: root });
  const save = `
    import { createHash } from 'node:crypto';
    import { saveReceipt, sourceDigest } from './design/tools/instances.mjs';
    const hash = createHash('sha256').update('Shell-Window\\0<p>Window</p>').digest('hex');
    saveReceipt(process.cwd(), [{ source: sourceDigest(process.cwd()), exports: { 'Shell-Window': hash } }]);`;
  execFileSync(process.execPath, ['--input-type=module', '-e', save], { cwd: root });
  const check = (...args) => {
    const summary = join(root, 'summary.md');
    rmSync(summary, { force: true });
    const env = { ...process.env, GITHUB_STEP_SUMMARY: summary };
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(root, 'design/tools/check.mjs'), ...args], { env, encoding: 'utf8' });
    return { status, output: stdout + stderr, summary: existsSync(summary) ? readFileSync(summary, 'utf8') : '' };
  };
  return { write, check, board: join(project, name) };
}

const LAGGING = /Boards need a refresh before the release/;

test('fresh boards pass both checks without a note', (t) => {
  const { check } = example(t);
  for (const args of [[], ['--fresh-boards']]) {
    const { status, output, summary } = check(...args);
    assert.deepEqual([status, summary], [0, ''], output);
    assert.match(output, /the boards are fresh/);
  }
});

test('stale boards only get a note, and stop a release', (t) => {
  const { write, check } = example(t);
  write('packages/ui/src/Sidebar.tsx', 'changed');
  const ordinary = check();
  assert.equal(ordinary.status, 0, ordinary.output);
  assert.match(ordinary.summary, LAGGING);
  assert.doesNotMatch(ordinary.output, /the boards are fresh/);
  const release = check('--fresh-boards');
  assert.equal(release.status, 1);
  assert.match(release.summary, /inputs changed[\s\S]*pnpm design:refresh/);
});

test('a problem that a refresh cannot settle fails with stale boards as well', (t) => {
  const { write, check, board } = example(t);
  write('packages/ui/src/Sidebar.tsx', 'changed');
  rmSync(board);
  const { status, summary } = check();
  assert.equal(status, 1);
  assert.match(summary, LAGGING);
  assert.match(summary, /Shell-Window\.dc\.html, which has no file/);
});
