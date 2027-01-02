import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { designRefresh } from './design-refresh.mjs';
import { repository } from './repo.mjs';
import { testRepo } from './test-repo.mjs';

const BOARD = 'design/canvas/project/Board.dc.html';
const REF = 'refs/heads/design-refresh/topic';

/** A branch with a stale board, and a GitHub whose capture ends the way `outcome` says. */
function setup(t, outcome = {}) {
  const { cwd, git, write, commit } = testRepo(t);
  commit({ [BOARD]: 'old\n', 'design/canvas/desktop-capture.json': '{}\n', 'packages/ui/src/App.tsx': 'one\n' });
  git('switch', '-qc', 'topic');
  const head = commit({ 'packages/ui/src/App.tsx': 'two\n' });
  write(outcome.file ?? BOARD, 'new\n');
  const patch = `${git('diff')}\n`;
  git('checkout', '-q', '--', '.');
  const github = { runs: [], dispatched: 0 };
  const end = { status: 'completed', conclusion: outcome.conclusion ?? 'success' };
  const hub = {
    runs: async () => github.runs.toReversed(),
    run: async (id) => github.runs.find((run) => run.id === id),
    async dispatch() {
      github.runs.push({ id: ++github.dispatched, status: 'in_progress', conclusion: '', url: 'the run' });
    },
    progress: async () => 'capturing',
    failedJobs: async () => 'capture (shell)',
    cancel: async () => {},
    async download(id, folder) {
      outcome.meanwhile?.({ git, write, commit });
      writeFileSync(join(folder, 'desktop.patch'), patch);
      writeFileSync(join(folder, 'revision.txt'), `${outcome.revision ?? head}\n`);
    },
  };
  const call = async ({ cut = false } = {}) => {
    const complete = () => github.runs.forEach((run) => cut || Object.assign(run, end));
    const repo = repository(cwd);
    const refresh = designRefresh({ repo, hub, say() {}, stillStale: () => [], pause: 1, expired: () => cut });
    complete();
    const run = await refresh.start();
    complete();
    return refresh.finish(run);
  };
  return { git, head, github, call, onRemote: () => git('ls-remote', 'origin', REF) };
}

test('a call that was cut is continued by the next one, which commits the boards', async (t) => {
  const { git, head, github, call, onRemote } = setup(t);
  assert.equal(await call({ cut: true }), undefined);
  assert.match(onRemote(), new RegExp(head));
  assert.equal(await call(), git('rev-parse', 'HEAD'));
  assert.equal(github.dispatched, 1);
  assert.equal(git('show', `HEAD:${BOARD}`), 'new');
  assert.equal(git('diff', '--name-only', head, 'HEAD'), BOARD);
  assert.equal(onRemote(), '');
});

test('a failed capture is reported, leaves no branch behind, and the next call starts another', async (t) => {
  const { git, head, github, call, onRemote } = setup(t, { conclusion: 'failure' });
  await assert.rejects(call(), /failure: capture \(shell\)\nthe run/);
  assert.equal(onRemote(), '');
  assert.equal(git('rev-parse', 'HEAD'), head);
  await assert.rejects(call());
  assert.equal(github.dispatched, 2);
});

for (const [name, outcome, message] of [
  ['of another commit', { revision: 'b'.repeat(40) }, /The capture is of bbbbbbbbb/],
  ['that changes code', { file: 'packages/ui/src/App.tsx' }, /changed other files: packages\/ui\/src\/App\.tsx/],
]) {
  test(`refuses a capture ${name}`, async (t) => {
    const { git, head, call, onRemote } = setup(t, outcome);
    await assert.rejects(call(), message);
    assert.equal(git('rev-parse', 'HEAD'), head);
    assert.equal(git('status', '--porcelain'), '');
    assert.equal(onRemote(), '');
  });
}

for (const [name, meanwhile, message] of [
  [
    'staged',
    ({ git, write }) => (write('mine.ts', 'mine'), git('add', 'mine.ts')),
    /only the commit is checked:\nA {2}mine\.ts/,
  ],
  ['committed', ({ commit }) => commit({ 'mine.ts': 'mine' }), /HEAD moved from/],
]) {
  test(`leaves alone what was ${name} during the capture`, async (t) => {
    const { git, call } = setup(t, { meanwhile });
    await assert.rejects(call(), message);
    assert.equal(git('show', `HEAD:${BOARD}`), 'old');
    assert.equal(git('log', '-1', '--format=%s'), 'change');
  });
}

test("leaves another run's branch on GitHub", async (t) => {
  let other;
  const takeOver = ({ git }) => {
    other = git('commit-tree', 'HEAD^{tree}', '-m', 'other');
    git('push', '-qf', 'origin', `${other}:${REF}`);
  };
  const { call, onRemote } = setup(t, { meanwhile: takeOver });
  await call();
  assert.match(onRemote(), new RegExp(`^${other}`));
});
