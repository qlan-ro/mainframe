import assert from 'node:assert/strict';
import { chmodSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import test from 'node:test';

import { checkPr } from './check-pr.mjs';
import { github } from './github.mjs';
import { commitPassed, passes } from './passes.mjs';
import { repository } from './repo.mjs';
import { testRepo } from './test-repo.mjs';

const check = (id, script, more) => ({ id, areas: null, run: ['sh', '-c', script], ...more });

/** A topic branch and `pnpm pr:check` with checks of the test's own. */
function setup(t, files = { 'a.txt': 'two' }) {
  const { cwd, git, write, commit } = testRepo(t);
  commit({ 'a.txt': 'one' });
  git('push', '-q', 'origin', 'main');
  git('switch', '-qc', 'topic');
  commit(files);
  const said = [];
  const run = (checks, options) =>
    checkPr({
      root: cwd,
      hub: { openPr: async () => undefined },
      planFor: () => ({ stages: [{ name: 'Checks', checks }], onGitHub: [] }),
      staleBoards: () => [],
      say: (line) => said.push(line),
      ...options,
    });
  const repo = repository(cwd);
  const accepted = (commit = 'HEAD') => commitPassed(repo, passes(repo), commit);
  return { cwd, git, write, commit, run, accepted, said };
}

for (const [name, script, message] of [
  ['a commit', 'echo broken > b.txt && git add b.txt && git commit -qm broken', /HEAD moved from/],
  ['an edit', 'echo broken > a.txt', /only the commit is checked:\n M a\.txt/],
  ['a new file', 'echo broken > b.txt', /only the commit is checked:\n\?\? b\.txt/],
]) {
  test(`${name} made during the run is not accepted, and what ran beside it runs again`, async (t) => {
    const { cwd, git, run, accepted } = setup(t);
    const head = git('rev-parse', 'HEAD');
    await assert.rejects(run([check('slow', script)]), message);
    assert.equal(accepted(), false);
    git('reset', '-q', '--hard', head);
    git('clean', '-fdq');
    assert.equal(accepted(), false);
    assert.equal(await run([check('slow', 'exit 1')]), false, cwd);
  });
}

test('a pass is accepted, and a second run repeats no check but still names what it left out', async (t) => {
  const { run, accepted, said } = setup(t);
  const partial = (command) => ({
    id: 'tests',
    areas: null,
    run: (_, note) => (note('ui: 7 more test files are affected'), ['sh', '-c', command]),
  });
  assert.equal(await run([partial('exit 0')]), true);
  assert.equal(accepted(), true);
  said.length = 0;
  assert.equal(await run([partial('exit 1')]), true);
  assert.match(said.join('\n'), /Left to GitHub:\n {2}ui: 7 more test files are affected/);
});

test('refuses a base that holds the commit, and a pass against one base is none against another', async (t) => {
  const { git, commit, run, accepted } = setup(t);
  await assert.rejects(run([check('any', 'exit 0')], { base: 'HEAD' }), /HEAD already holds this commit/);
  assert.equal(accepted(), false);
  git('branch', 'parent');
  commit({ 'b.txt': 'two' });
  assert.equal(await run([check('any', 'exit 0')], { base: 'parent' }), true);
  assert.equal(await run([check('any', 'exit 1')]), false);
});

for (const [name, text, ready] of [
  ['and accepts the commit that brings them', 'new', true],
  ['and refuses the commit when they break the design tests', 'broken', false],
]) {
  test(`captures stale boards after the checks ${name}`, async (t) => {
    const board = 'design/canvas/project/Board.dc.html';
    const { git, write, run, accepted, said } = setup(t, {
      [board]: 'old\n',
      'design/canvas/desktop-capture.json': '{}\n',
      'design/tools/check.mjs': '',
      'package.json': JSON.stringify({ scripts: { 'test:design': `! grep broken ${board}` } }),
    });
    const head = git('rev-parse', 'HEAD');
    write(board, `${text}\n`);
    const patch = `${git('diff')}\n`;
    git('checkout', '-q', '--', '.');
    const hub = {
      openPr: async () => undefined,
      runs: async () => [{ id: 1, status: 'completed', conclusion: 'success' }],
      async download(_, folder) {
        writeFileSync(join(folder, 'desktop.patch'), patch);
        writeFileSync(join(folder, 'revision.txt'), head);
      },
    };
    const staleBoards = () => (git('show', `:${board}`) === 'old' ? ['Board'] : []);
    assert.equal(await run([check('any', 'exit 0')], { hub, staleBoards }), ready, said.join('\n'));
    assert.equal(git('rev-parse', 'HEAD^'), head);
    assert.equal(git('show', `HEAD:${board}`), text);
    assert.equal(accepted(), ready);
  });
}

test('no PR is fine, and any other answer of GitHub is shown', async (t) => {
  const { cwd } = testRepo(t);
  const answer = (line) => {
    writeFileSync(join(cwd, 'gh'), `#!/bin/sh\necho '${line}' >&2\nexit 1\n`);
    chmodSync(join(cwd, 'gh'), 0o755);
    return github(cwd).openPr();
  };
  const { PATH } = process.env;
  t.after(() => (process.env.PATH = PATH));
  process.env.PATH = `${cwd}${delimiter}${PATH}`;
  assert.equal(await answer('no pull requests found for branch "topic"'), undefined);
  await assert.rejects(answer('HTTP 401: Bad credentials'), /Bad credentials/);
});
