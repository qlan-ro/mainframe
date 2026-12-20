import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { REPO } from './check.mjs';
import { checkInstances, sourceDigest } from './instances.mjs';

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
  const build = (name) => {
    const body = execFileSync(
      'python3',
      [
        '-B',
        '-c',
        'import sys; sys.path.insert(0,"design/canvas/capture"); from build import instance; print(instance(sys.argv[1], sys.argv[2], "<p>Example</p>"),end="")',
        name,
        sourceDigest(root),
      ],
      { cwd: REPO },
    );
    put(name, body);
  };
  build('Shell-Window');
  build('Workspace-Run');
  return { root, put, build, source, project };
}

test('a shared change needs a fresh instance on every product page', (t) => {
  const { root, put, build, source } = example(t);
  for (const file of ['Sidebar.tsx', 'UsageFooter.tsx', 'theme.css']) {
    writeFileSync(join(source, file), 'changed');
    build('Shell-Window');
    assert.match(checkInstances(root).join(' '), /Workspace-Run/);
    build('Workspace-Run');
    assert.deepEqual(checkInstances(root), []);
  }
  put('Proposal-Footer', 'A different experiment');
  assert.deepEqual(checkInstances(root), []);
});

test('pasting or editing a product instance fails even when its source is current', (t) => {
  const { root, put, project } = example(t);
  const saved = readFileSync(join(project, 'Shell-Window.dc.html'), 'utf8');
  for (const text of [saved, saved.replace('Example', 'Other'), '<p>New fork</p>']) {
    put('Workspace-Run', text);
    assert.match(checkInstances(root).join(' '), /Workspace-Run/);
  }
  put('Shell-Window', saved.replace('Example', 'Other'));
  assert.match(checkInstances(root).join(' '), /Shell-Window/);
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
});
