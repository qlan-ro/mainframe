import { describe, it, expect } from 'vitest';
import { worktreeLabel } from '../worktree-label';

describe('worktreeLabel', () => {
  it('shows the worktree directory and branch', () => {
    expect(worktreeLabel({ worktreePath: '/repo/.worktrees/feat-login', branchName: 'feat/login' })).toBe(
      'feat-login · feat/login',
    );
  });

  it('shows just the directory when the branch is unknown', () => {
    expect(worktreeLabel({ worktreePath: '/repo/.worktrees/feat-login/' })).toBe('feat-login');
  });

  it('is null for a main-checkout session or no chat', () => {
    expect(worktreeLabel({ branchName: 'main' })).toBeNull();
    expect(worktreeLabel(undefined)).toBeNull();
  });
});
