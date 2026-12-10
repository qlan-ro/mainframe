import { expect, it } from 'vitest';
import { worktreeBasename } from '../worktree-basename';

it.each(['/repos/mf/.git/worktrees/feat-x', '/repos/mf/.git/worktrees/feat-x/', 'feat-x'])(
  'names %s feat-x',
  (path) => {
    expect(worktreeBasename(path)).toBe('feat-x');
  },
);
