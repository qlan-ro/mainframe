import { expect, it } from 'vitest';
import { resolveWorktree } from '../worktree-resolve';

const worktrees = [
  { path: '/projects/myrepo', branch: 'main' },
  { path: '/projects/myrepo-wt/feat-login', branch: 'feat/login' },
  { path: '/projects/myrepo-wt/prefix-foo', branch: 'hotfix/foo' },
];

it.each([
  ['the last path segment', { dirName: 'feat-login' }, 1],
  ['the directory before the branch', { dirName: 'feat-login', branchName: 'hotfix/foo' }, 1],
  ['the branch when no directory matches', { dirName: 'gone', branchName: 'feat/login' }, 1],
  ['no mere suffix of a segment', { dirName: 'foo' }, undefined],
  ['no directory named by a branch', { dirName: 'feat/login' }, undefined],
  ['nothing when neither is known', { dirName: 'gone', branchName: 'gone/away' }, undefined],
])('resolves a worktree by %s', (_name, query, index) => {
  expect(resolveWorktree(worktrees, query)).toBe(index === undefined ? undefined : worktrees[index]);
});
