import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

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

test('a window assessment cannot stand in for an isolated or contextual verdict', () => {
  const index = write('index.json', [
    { id: 'W', views: { window: {}, 'control-component': {}, 'control-context': {} } },
  ]);
  const ledger = JSON.parse(run('coverage.mjs', index).stdout);
  for (const key of Object.keys(ledger)) ledger[key] = 'keep Visible indication of selection';
  delete ledger['component/W-control'];
  ledger['context/W-control'] = 'gap Missing neighbor';
  const review = () => run('coverage.mjs', index, write('review.json', ledger));
  const result = review();
  assert.equal(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout), {
    total: 5,
    reviewed: 3,
    pending: ['component/W-control'],
    gaps: ['context/W-control'],
  });
  ledger['component/W-control'] = 'finding Stop and close share the same shape';
  ledger['context/W-control'] = 'keep Nearby labels clarify which pane will close';
  assert.equal(review().status, 0);
  ledger['component/other'] = 'keep Visible status';
  assert.notEqual(review().status, 0);
});
