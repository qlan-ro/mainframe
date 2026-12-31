import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { checkKeys, commitPassed, passes, rememberCommit } from './passes.mjs';
import { unchecked } from './push-hook.mjs';
import { repository } from './repo.mjs';
import { testRepo } from './test-repo.mjs';

const UI = 'packages/ui/src/App.tsx';
const RUST = 'packages/core-rs/crates/mainframe-db/src/lib.rs';

function branched(t) {
  const { cwd, git, commit } = testRepo(t);
  commit({ [UI]: 'one', [RUST]: 'one', 'docs/guide.md': 'one' });
  git('push', '-q', 'origin', 'main');
  git('switch', '-qc', 'topic');
  commit({ [UI]: 'two' });
  const repo = repository(cwd);
  return { cwd, git, commit, repo, store: passes(repo) };
}

test('a pass covers the same files under another message, and nothing else', (t) => {
  const { git, commit, repo, store } = branched(t);
  rememberCommit(repo, store, 'HEAD', 'origin/main');
  git('commit', '-q', '--amend', '-m', 'better words');
  assert.equal(commitPassed(repo, store, 'HEAD'), true);
  commit({ 'docs/guide.md': 'two' });
  assert.equal(commitPassed(repo, store, 'HEAD'), false);
});

test('a pass ends when the branch starts from another base', (t) => {
  const { git, commit, repo, store } = branched(t);
  rememberCommit(repo, store, 'HEAD', 'origin/main');
  const files = git('rev-parse', 'HEAD^{tree}');
  git('switch', '-q', 'main');
  const moved = commit({ [RUST]: 'two' });
  git('push', '-q', 'origin', 'main');
  assert.equal(commitPassed(repo, store, 'topic'), true);
  const rebased = git('commit-tree', files, '-p', moved, '-m', 'same files, new base');
  assert.equal(commitPassed(repo, store, rebased), false);
});

test('a check runs again only when a file of its areas changed', (t) => {
  const { commit, repo } = branched(t);
  const keys = () => {
    const keyOf = checkKeys(repo, 'HEAD', repo.changed('origin/main', 'HEAD'));
    return {
      ui: keyOf({ id: 'ui', areas: ['ui'] }),
      rust: keyOf({ id: 'rust', areas: ['daemon'] }),
      any: keyOf({ id: 'any', areas: null }),
    };
  };
  const before = keys();
  commit({ 'design/canvas/project/Board.dc.html': 'new', 'design/canvas/desktop-capture.json': '{}' });
  assert.deepEqual(keys(), before);
  commit({ [RUST]: 'two' });
  const after = keys();
  assert.equal(after.ui, before.ui);
  assert.notEqual(after.rust, before.rust);
  assert.notEqual(after.any, before.any);
});

const SHA = 'a'.repeat(40);
const NONE = '0'.repeat(40);
const pushes = {
  'an unchecked branch': [`refs/heads/x ${SHA} refs/heads/x ${NONE}`, ['x']],
  'HEAD to a named branch': [`HEAD ${SHA} refs/heads/feat/y ${NONE}`, ['feat/y']],
  'a deletion': [`(delete) ${NONE} refs/heads/x ${SHA}`, []],
  'a tag': [`refs/tags/v1 ${SHA} refs/tags/v1 ${NONE}`, []],
  main: [`refs/heads/main ${SHA} refs/heads/main ${NONE}`, []],
  'a branch named like main': [`refs/heads/main-2 ${SHA} refs/heads/main-2 ${NONE}`, ['main-2']],
  'a release branch': [`refs/heads/release/2 ${SHA} refs/heads/release/2 ${NONE}`, []],
  'the version branch': [`refs/heads/changeset-release/main ${SHA} refs/heads/changeset-release/main ${NONE}`, []],
  'a design capture': [`${SHA} ${SHA} refs/heads/design-refresh/x ${NONE}`, []],
  'several at once': [`refs/tags/v1 ${SHA} refs/tags/v1 ${NONE}\nrefs/heads/x ${SHA} refs/heads/x ${NONE}\n`, ['x']],
  nothing: ['', []],
};
for (const [name, [lines, refused]] of Object.entries(pushes)) {
  test(`pushing ${name}`, () => {
    assert.deepEqual(
      unchecked(lines, () => false).map(({ branch }) => branch),
      refused,
    );
    assert.deepEqual(
      unchecked(lines, () => true),
      [],
    );
  });
}

test('git refuses a branch without a pass, judged by the pushed commit and not by HEAD', (t) => {
  const { cwd, git, repo, store } = branched(t);
  const hook = join(cwd, '.git/hooks/pre-push');
  writeFileSync(
    hook,
    `#!/bin/sh\nexec '${process.execPath}' '${fileURLToPath(new URL('./push-hook.mjs', import.meta.url))}'\n`,
  );
  chmodSync(hook, 0o755);
  const push = (branch = 'topic') => spawnSync('git', ['push', 'origin', branch], { cwd, encoding: 'utf8' });
  git('switch', '-q', 'main');
  const refused = push();
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /Not pushed: topic .*pnpm pr:check/);
  rememberCommit(repo, store, 'topic', 'origin/main');
  assert.equal(push().status, 0);
  git('branch', 'same', 'main');
  assert.equal(push('same').status, 0, 'a commit of origin/main has nothing left to check');
});
