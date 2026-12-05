import { describe, it, expect, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { BottomStrip, CHAT, changesOptions, renderStrip, state } from './bottom-strip-fixture';

describe('BottomStrip', () => {
  it('is absent before the session exists', () => {
    state.mockChat = { ...CHAT, id: '__LOCALID_1' };
    renderStrip();
    expect(screen.queryByTestId('composer-bottom-strip')).toBeNull();
  });

  it('is absent for a session with no project', () => {
    state.mockChat = { ...CHAT, noProject: true };
    renderStrip();
    expect(screen.queryByTestId('composer-bottom-strip')).toBeNull();
  });

  it('names the local checkout, and keeps the branch manager beside it', () => {
    renderStrip();
    expect(screen.getByTestId('composer-worktree-trigger')).toHaveTextContent('Local');
    expect(screen.getByTestId('composer-worktree-trigger')).toHaveAccessibleName(
      'Runs in the local checkout, repo. Isolate in a worktree',
    );
    expect(screen.getByTestId('composer-branch')).toHaveTextContent('feat/quota');
  });

  it('puts the decorative separator between the controls, outside both accessible names', () => {
    renderStrip();
    const where = screen.getByTestId('composer-worktree-trigger');
    const branch = screen.getByTestId('composer-branch');
    const dot = screen.getByText('·');
    expect(where.nextElementSibling).toBe(dot);
    expect(dot.nextElementSibling).toBe(branch);
    expect(dot).toHaveAttribute('aria-hidden', 'true');
    expect(branch).toHaveAccessibleName('Branch feat/quota. Manage branches');
  });

  it('shows the stored base only while the worktree is on its recorded branch', () => {
    state.mockChat = { ...CHAT, worktreePath: '/wt/q', branchName: 'feat/quota', baseBranch: 'release/stable' };
    const view = renderStrip();
    const branch = screen.getByTestId('composer-branch');
    expect(branch).toHaveAccessibleName('Branch feat/quota from release/stable. Manage branches');
    expect(branch).toHaveTextContent('feat/quota from release/stable');
    expect(screen.getByTitle('feat/quota from release/stable')).toBeVisible();

    state.mockBranch = 'feat/other';
    view.rerender(<BottomStrip />);
    expect(branch).toHaveTextContent('feat/other');
    expect(branch).not.toHaveTextContent('from release/stable');
  });

  it('omits From for a worktree without a recorded base', () => {
    state.mockChat = { ...CHAT, worktreePath: '/wt/q', branchName: 'feat/quota' };
    renderStrip();
    expect(screen.getByTestId('composer-branch')).toHaveTextContent('feat/quota');
    expect(screen.getByTestId('composer-branch')).not.toHaveTextContent('from');
  });

  it('names a worktree', () => {
    state.mockChat = { ...CHAT, worktreePath: '/repo/.worktrees/q' };
    renderStrip();
    expect(screen.getByTestId('composer-worktree-trigger')).toHaveTextContent('Worktree');
    expect(screen.getByTestId('composer-worktree-trigger')).toHaveAccessibleName(
      'Runs in a worktree, q. Worktree options',
    );
  });

  it('leaves the branch out while none resolves', () => {
    state.mockBranch = undefined;
    renderStrip();
    expect(screen.queryByTestId('composer-branch')).toBeNull();
    expect(screen.queryByText('·')).toBeNull();
    expect(screen.getByTestId('composer-worktree-trigger')).toBeInTheDocument();
  });

  it('in a workspace tab, it keeps the branch but not the changes: the review is the chat column’s', () => {
    state.mockChanges = {
      files: [{ path: 'a.ts' }],
      totalAdditions: 1,
      totalDeletions: 0,
      loading: false,
      error: false,
    };
    renderStrip({ inColumn: false });
    expect(screen.getByTestId('composer-branch')).toBeInTheDocument();
    expect(screen.queryByTestId('composer-changes')).toBeNull();
  });

  it('fixed, it names where the session runs, offers no move, and keeps the branch and the changes', () => {
    state.mockChat = { ...CHAT, worktreePath: '/repo/.worktrees/q' };
    state.mockChanges = {
      files: [{ path: 'a.ts' }],
      totalAdditions: 1,
      totalDeletions: 0,
      loading: false,
      error: false,
    };
    renderStrip({ fixed: true });
    expect(screen.getByTestId('composer-where')).toHaveTextContent('Worktree');
    expect(screen.getByTestId('composer-where')).toHaveAccessibleName('Runs in a worktree, q');
    expect(screen.queryByTestId('composer-worktree-trigger')).toBeNull();
    expect(screen.getByTestId('composer-branch')).toHaveTextContent('feat/quota');
    expect(screen.getByTestId('composer-changes')).toBeInTheDocument();
  });

  const CHANGED = {
    files: [{ path: 'a.ts' }],
    totalAdditions: 1,
    totalDeletions: 0,
    loading: false,
    error: false,
  };

  it('a temporary session says so, offers no worktree, and keeps its changes', () => {
    state.mockChat = { ...CHAT, temporary: true };
    state.mockChanges = CHANGED;
    renderStrip();
    expect(screen.getByTestId('composer-temporary')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByTestId('composer-worktree-trigger')).toBeNull();
    expect(screen.getByTestId('composer-changes')).toBeInTheDocument();
  });

  it('a temporary session with no changes shows none', () => {
    state.mockChat = { ...CHAT, temporary: true };
    renderStrip();
    expect(screen.queryByTestId('composer-changes')).toBeNull();
  });

  it('a temporary session with no project has neither branch nor changes', () => {
    state.mockChat = { ...CHAT, temporary: true, noProject: true };
    state.mockChanges = CHANGED;
    renderStrip();
    expect(screen.getByTestId('composer-temporary')).toBeInTheDocument();
    expect(screen.queryByTestId('composer-branch')).toBeNull();
    expect(screen.queryByTestId('composer-changes')).toBeNull();
  });

  describe('before the session’s own record has loaded', () => {
    const LISTED = { projectId: 'p1', temporary: false, noProject: false, worktreePath: '/repo/.worktrees/q' };
    beforeEach(() => {
      state.mockChat = null;
      state.mockListed = LISTED;
      state.mockChanges = CHANGED;
    });

    it('shows what the list knows, and offers no move yet', () => {
      renderStrip();
      expect(screen.getByTestId('composer-where')).toHaveAccessibleName('Runs in a worktree, q');
      expect(screen.queryByTestId('composer-worktree-trigger')).toBeNull();
      expect(screen.getByTestId('composer-branch')).toHaveTextContent('feat/quota');
      expect(screen.getByTestId('composer-changes')).toBeInTheDocument();
      expect(changesOptions).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: 'p1', chatId: 'chat-1' }));
    });

    it('a temporary session reads as one at once', () => {
      state.mockListed = { ...LISTED, temporary: true };
      renderStrip();
      expect(screen.getByTestId('composer-temporary')).toBeInTheDocument();
      expect(screen.queryByTestId('composer-where')).toBeNull();
    });

    it('is absent for one with no project, and while the list has not it either', () => {
      state.mockListed = { ...LISTED, noProject: true };
      const { unmount } = renderStrip();
      expect(screen.queryByTestId('composer-bottom-strip')).toBeNull();
      unmount();
      state.mockListed = undefined;
      renderStrip();
      expect(screen.queryByTestId('composer-bottom-strip')).toBeNull();
    });
  });
});
