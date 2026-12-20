import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { chromium } from '../../../../packages/e2e/node_modules/@playwright/test/index.mjs';
import { restoreScroll } from './evidence.mjs';

const dir = mkdtempSync(join(tmpdir(), 'mainframe-review-'));
after(() => rmSync(dir, { recursive: true, force: true }));

function write(file, value) {
  const path = join(dir, file);
  writeFileSync(path, JSON.stringify(value));
  return path;
}

function run(script, ...args) {
  return spawnSync(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...args], { encoding: 'utf8' });
}

const plan = fileURLToPath(new URL('../benchmark/boards.json', import.meta.url));

test('the benchmark produces eight pairs at native scale and preserves them when using PNG input', () => {
  const out = join(dir, 'boards');
  const result = run('evidence.mjs', plan, out);
  assert.equal(result.status, 0, result.stderr);
  const records = JSON.parse(readFileSync(join(out, 'index.json')));
  assert.equal(records.length, 4);
  const views = records.flatMap((row) => Object.keys(row.views));
  assert.equal(views.filter((key) => key.endsWith('-component')).length, 8);
  assert.equal(views.filter((key) => key.endsWith('-context')).length, 8);
  const png = readFileSync(join(out, 'B-1-component.png'));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [138, 39]);
  const target = { id: 'x', component: [881, 4, 138, 39], context: [720, 0, 720, 150] };
  const input = write('copy.json', [{ id: 'Z', png: join(out, 'B.png'), targets: [target] }]);
  const copy = join(dir, 'copies');
  const replay = run('evidence.mjs', input, copy);
  assert.equal(replay.status, 0, replay.stderr);
  assert.ok(png.equals(readFileSync(join(copy, 'Z-x-component.png'))));
  assert.notEqual(run('evidence.mjs', input, copy).status, 0);
});

test('missing states and misleading crops cannot create a complete evidence index', () => {
  for (const [name, state, context, reason] of [
    ['missing', 'absent', [0, 0, 160, 50], /Expected one/],
    ['offset', 'run-console', [900, 0, 160, 50], /Context must surround/],
    ['outside', 'run-console', [0, 0, 1441, 900], /Out of bounds/],
  ]) {
    const targets = [{ id: '1', component: [881, 4, 138, 39], context }];
    const input = write(name + '.json', [{ id: 'B', board: 'Workspace-Run', state, targets }]);
    const result = run('evidence.mjs', input, join(dir, name));
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, reason);
    assert.throws(() => readFileSync(join(dir, name, 'index.json')), { code: 'ENOENT' });
  }
});

test('a clipped sidebar row is expanded to its source viewport', () => {
  const input = write('row.json', [{ id: 'W', board: 'Shell-SidebarRows', state: 'row-idle' }]);
  const out = join(dir, 'row');
  const result = run('../../../../.claude/skills/design-review/scripts/evidence.mjs', input, out);
  assert.equal(result.status, 0, result.stderr);
  const png = readFileSync(join(out, 'W.png'));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1440, 900]);
  const index = join(out, 'index.json');
  assert.notEqual(run('coverage.mjs', index).status, 0);
});

test('a window assessment cannot stand in for an isolated or contextual verdict', () => {
  const views = { window: { sha256: 'a' }, 'control-component': { sha256: 'b' }, 'control-context': { sha256: 'c' } };
  const index = write('index.json', [{ id: 'W', views }]);
  const ledger = JSON.parse(run('coverage.mjs', index).stdout);
  for (const entry of Object.values(ledger)) entry.verdict = 'keep Visible indication of selection';
  const component = ledger['component/W-control'];
  delete ledger['component/W-control'];
  ledger['context/W-control'].verdict = 'gap Missing neighbor';
  const review = () => run('coverage.mjs', index, write('review.json', ledger));
  const result = review();
  assert.equal(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout), {
    total: 5,
    reviewed: 3,
    pending: ['component/W-control'],
    gaps: ['context/W-control'],
  });
  ledger['component/W-control'] = component;
  component.verdict = 'finding Stop and close share the same shape';
  ledger['context/W-control'].verdict = 'keep Nearby labels clarify which pane will close';
  assert.equal(review().status, 0);
  views['control-component'].sha256 = 'd';
  write('index.json', [{ id: 'W', views }]);
  assert.deepEqual(JSON.parse(review().stdout).pending, ['component/W-control']);
  ledger['component/other'] = { verdict: 'keep Visible status' };
  assert.notEqual(review().status, 0);
});

test('legacy boards retain the visible part of nested scrollers without running page scripts', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ javaScriptEnabled: false, offline: true });
    await page.setContent(
      '<main><div style="width:100px;height:80px;overflow:auto" data-mf-scrolltop="1815" data-mf-scrollleft="120"><div style="height:2200px;width:500px;position:relative"><button style="position:absolute;top:1820px;left:125px">Send</button></div></div></main>',
    );
    const visible = () =>
      page.locator('button').evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return document.elementFromPoint(rect.x + 2, rect.y + 2) === el;
      });
    assert.equal(await visible(), false);
    await page.locator('main').evaluate(restoreScroll);
    assert.equal(await visible(), true);
  } finally {
    await browser.close();
  }
});
