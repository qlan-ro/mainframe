import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { REPO } from './check.mjs';
import { checkInstances, saveReceipt, sourceDigest } from './instances.mjs';

function example(t) {
  const root = mkdtempSync(join(tmpdir(), 'design-instance-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const project = join(root, 'design/canvas/project');
  const source = join(root, 'packages/ui/src');
  mkdirSync(project, { recursive: true });
  mkdirSync(source, { recursive: true });
  const declarations = ['Sidebar.tsx', 'UsageFooter.tsx', 'theme.css'];
  for (const file of declarations) writeFileSync(join(source, file), 'initial');
  const boards = {
    'Shell-Window.dc.html': { page: 'shell' },
    'Workspace-Run.dc.html': { page: 'workspace' },
    'Proposal-Footer.dc.html': { page: 'proposals' },
  };
  writeFileSync(join(project, 'canvas.json'), JSON.stringify({ boards }));
  const put = (name, text) => writeFileSync(join(project, name + '.dc.html'), text);
  put('Proposal-Footer', 'experiment');
  mkdirSync(join(root, 'design/tools'));
  writeFileSync(join(root, 'design/tools/reference-boards.json'), '{}');
  writeFileSync(
    join(root, 'design/areas.json'),
    JSON.stringify({ proposalsPage: 'proposals', proposalBoardPrefix: 'Proposal-' }),
  );
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '.'], { cwd: root });
  const build = (name, value = 'Example') => {
    const body = '<p>' + value + '</p>';
    put(name, body);
    const hash = createHash('sha256')
      .update(name + '\0' + body)
      .digest('hex');
    return { source: sourceDigest(root), exports: { [name]: hash } };
  };
  saveReceipt(root, [build('Shell-Window'), build('Workspace-Run', 'Workspace')]);
  return { root, put, build, source, project };
}

test('a shared change needs a fresh instance on every product page', (t) => {
  const { root, put, build, source } = example(t);
  const old = build('Workspace-Run', 'Workspace');
  assert.deepEqual(checkInstances(root), { stale: [], problems: [] });
  writeFileSync(join(source, 'Sidebar.tsx'), 'changed');
  const current = build('Shell-Window', 'Updated');
  assert.match(checkInstances(root).stale.join(' '), /inputs changed/);
  assert.throws(() => saveReceipt(root, [current, old]), /changed during capture/);
  saveReceipt(root, [current]);
  assert.match(checkInstances(root).stale.join(' '), /Workspace-Run/);
  saveReceipt(root, [current, build('Workspace-Run', 'Workspace')]);
  assert.deepEqual(checkInstances(root), { stale: [], problems: [] });
  put('Proposal-Footer', 'A different experiment');
  assert.deepEqual(checkInstances(root), { stale: [], problems: [] });
});

test('a missing board is stale when a capture draws it, and a problem when it is a frozen reference', (t) => {
  const { root, project } = example(t);
  const canvas = JSON.parse(readFileSync(join(project, 'canvas.json'), 'utf8'));
  delete canvas.boards['Workspace-Run.dc.html'];
  writeFileSync(join(project, 'canvas.json'), JSON.stringify(canvas));
  writeFileSync(join(root, 'design/tools/reference-boards.json'), JSON.stringify({ 'Phone-Chat': 'hash' }));
  assert.deepEqual(checkInstances(root), {
    stale: ['Workspace-Run has no board on the canvas.'],
    problems: ['Phone-Chat has no board on the canvas.'],
  });
});

test('pasting or editing a product instance fails even when its source is current', (t) => {
  const { root, put, project } = example(t);
  const saved = readFileSync(join(project, 'Shell-Window.dc.html'), 'utf8');
  for (const text of [saved, saved.replace('Example', 'Other'), '<p>New fork</p>']) {
    put('Workspace-Run', text);
    assert.match(checkInstances(root).stale.join(' '), /Workspace-Run/);
  }
  put('Shell-Window', saved.replace('Example', 'Other'));
  assert.match(checkInstances(root).stale.join(' '), /Shell-Window/);
});

test('a flow uses its captured controls to navigate between states and accepts a new view', () => {
  const script = `
import sys
sys.path.insert(0, "design/canvas/capture")
from build import flow, page
ids = ["chat", "files", "review"]
def frame(id, target):
    return dict(id=id, crop=[0,0,500,500], viewport=dict(width=500,height=500),
                theme=None, html=f'<button data-dcb-link="{target}">Open</button>')
body, w, h = flow([frame(id, ids[i-1]) for i,id in enumerate(ids)])
print(page("Flow", "", body, w, h, states=ids))
`;
  const html = execFileSync('python3', ['-B', '-c', script], { cwd: REPO, encoding: 'utf8' });
  const [, props, code] = html.match(/data-dc-script data-props='([^']+)'>([\s\S]*?)<\/script>/);
  const component = runInNewContext('class DCLogic{};' + code + ';new Component()');
  component.props = { view: JSON.parse(props).view.default };
  component.setState = (state) => {
    component.state = state;
  };
  const visible = () => Object.keys(component.renderVals().show).filter((key) => component.renderVals().show[key]);
  assert.deepEqual(visible(), ['chat']);
  const [, handler] = html.match(/onClick="{{go\.(\w+)}}"/);
  component.renderVals().go[handler]({ preventDefault() {}, stopPropagation() {} });
  assert.deepEqual(visible(), ['review']);
  component.props.view = 'files';
  assert.deepEqual(visible(), ['files']);
  component.props.view = 'chat';
  assert.deepEqual(visible(), ['chat']);
});

test('transcript renderers and capture recipes invalidate the set but test files do not', (t) => {
  const { root } = example(t);
  const git = (...args) => execFileSync('git', args, { cwd: root });
  for (const [file, affected] of [
    ['packages/client-core/src/transcript/view-model/turn/tool-row.ts', true],
    ['design/canvas/capture/areas/shell.mts', true],
    ['design/canvas/lib/boards.py', true],
    ['packages/e2e/fixtures/recordings/ask-question.0.ndjson', true],
    ['packages/e2e/helpers/tauri/wait.ts', true],
    ['packages/e2e/fixtures/app-tauri.ts', true],
    ['packages/ui/index.html', true],
    ['packages/ui/vite.config.ts', true],
    ['packages/ui/build-stubs/streamdown-unused.js', true],
    ['packages/ui/src/feature.test.tsx', false],
    ['packages/ui/src/global.d.ts', false],
  ]) {
    const before = sourceDigest(root);
    mkdirSync(join(root, file, '..'), { recursive: true });
    writeFileSync(join(root, file), 'changed');
    git('add', file);
    assert.equal(sourceDigest(root) !== before, affected, file);
  }
  const manifest = join(root, 'packages/ui/package.json');
  const change = (version, sonner) => {
    writeFileSync(manifest, JSON.stringify({ version, dependencies: { sonner } }));
    git('add', manifest);
    return sourceDigest(root);
  };
  const initial = change('1', '1');
  assert.equal(change('2', '1'), initial);
  assert.notEqual(change('2', '2'), initial);
  const before = sourceDigest(root);
  writeFileSync(join(root, 'packages/ui/src/scratch.tsx'), 'local only');
  assert.equal(sourceDigest(root), before);
});

test('switching review scope keeps the same checkout', () => {
  const board = readFileSync(join(REPO, 'design/canvas/project/Workspace-ReviewStates.dc.html'), 'utf8');
  const views = new Map(
    board
      .split('<sc-if value="{{show.')
      .slice(1)
      .map((part) => [part.split('}}')[0], part]),
  );
  let view = 'wtBranch';
  for (const scope of ['Session', 'Branch', 'Uncommitted', 'Branch']) {
    const button = views
      .get(view)
      .split('</button>')
      .find((part) => part.endsWith('>' + scope));
    const target = button
      ?.split('<button')
      .at(-1)
      .match(/data-dcb-link="(\w+)"/)?.[1];
    assert.ok(target, view + ' needs a link to ' + scope);
    assert.ok(views.get(target)?.includes('feature/quota'), scope + ' must stay on feature/quota');
    view = target;
  }
  assert.equal(view, 'wtBranch');
});

test('desktop captures follow transitive versions and ignore mobile-only lockfile changes', (t) => {
  const { root } = example(t);
  const file = 'pnpm-lock.yaml';
  const put = (child, mobile) => {
    const ref = (version) => ({ version });
    const data = {
      importers: {
        'packages/ui': { dependencies: { widget: ref('1') } },
        'packages/mobile': { dependencies: { phone: ref(mobile) } },
      },
      packages: { 'widget@1': {}, 'theme@1': {}, 'theme@2': {}, ['phone@' + mobile]: {} },
      snapshots: {
        'widget@1': { optionalDependencies: { theme: child } },
        'theme@1': {},
        'theme@2': {},
        ['phone@' + mobile]: {},
      },
    };
    writeFileSync(join(root, file), '---\nimporters: {}\n---\n' + JSON.stringify(data));
    execFileSync('git', ['add', file], { cwd: root });
    return sourceDigest(root);
  };
  const initial = put('1', '1');
  assert.equal(put('1', '2'), initial);
  assert.notEqual(put('2', '2'), initial);
});

test('a board keeps the CSS its markup can use, and a rule for a class it lacks changes nothing', () => {
  const keep = (css, markup) => {
    const script = 'import json, sys; from used_css import parse, used_css; css, markup = json.load(sys.stdin); print(used_css(parse(css), markup))';
    const cwd = new URL('../canvas/lib/', import.meta.url);
    const input = JSON.stringify([css, markup]);
    return execFileSync('python3', ['-c', script], { cwd, encoding: 'utf8', input }).trim().split('\n');
  };
  const markup = '<p class="flex hover:bg-a w-1/2 [&>a]:x">text</p>';
  const used = [
    '@layer theme,utilities;',
    ':root{--a:url(data:x;y}z)}',
    '@layer utilities{',
    '.flex{display:flex}',
    '.hover\\:bg-a:hover{content:"}.gone{"}',
    '@media (width>=1px){',
    '.w-1\\/2,.gone{width:50%}',
    '}',
    '.\\[\\&\\>a\\]\\:x>a:not(.gone){color:red}',
    '}',
    '.dark .flex{color:#fff}',
    '@keyframes spin{to{rotate:1turn}}',
  ];
  const css = used.join('').replace('.flex{', '/*! v4.3.com */.flex{');
  assert.deepEqual(keep(css, markup), used);
  const grown = css.replace('.flex{', '.gone{top:0}.flex .gone{top:0}@media print{.gone{top:0}}.flex{');
  assert.deepEqual(keep(grown, markup), used);
});
