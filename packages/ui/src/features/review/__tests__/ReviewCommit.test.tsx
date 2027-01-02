/** A commit from Review takes what Review lists, for the session it was written in. */
import { expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiRequestError } from '@/lib/api/http';
import {
  byId,
  chooseScope,
  click,
  git,
  isOpen,
  missing,
  openReview,
  panel,
  renderPanel,
  rows,
  session,
  setOpen,
  toast,
} from './review-panel-fixture';

it.each([
  ['files changed since the list was read', 409, 'The files changed after this list was loaded.'],
  ['a commit hook failed', 500, 'lint failed'],
])('after %s (%i), keeps the message, reads the list again and commits that', async (_why, status, reason) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  git.gitCommit.mockRejectedValueOnce(new ApiRequestError(reason, [], status)).mockResolvedValue({ commit: 'abc' });
  await openReview();
  await userEvent.type(byId('commit-input'), 'fix: mine');
  const files = ['src/a.ts', 'README.md', 'b.ts'].map((path) => ({ path, status: 'M' }));
  git.getGitWorkingTree.mockResolvedValue({ files, treeState: 'tree-2' });
  await click('commit-submit');

  await waitFor(() => expect(rows()).toHaveLength(3));
  expect(byId('commit-error')).toHaveTextContent(reason);
  expect(byId('commit-input')).toHaveValue('fix: mine');
  expect(isOpen()).toBe(true);
  expect(byId('commit-submit')).toHaveTextContent('Commit 3 files');

  await click('commit-submit');
  expect(git.gitCommit.mock.calls.map(([, , , tree]) => tree)).toEqual(['tree-1', 'tree-2']);
  expect(isOpen()).toBe(false);
  expect(toast.success).toHaveBeenCalledExactlyOnceWith('Committed 3 files', { description: 'fix: mine' });
});

it.each([
  ['another session', 'clears', { thread: 'chat-2', chatId: 'chat-2' }],
  ['the chat an unsent session became', 'keeps', { thread: 'local', chatId: 'chat-1' }],
])('behind Review, a switch to %s %s the message, the scope and the viewed files', async (_to, does, next) => {
  const unsent = { projectId: 'proj-1', projectPath: '/repo', noProject: false };
  session.thread = 'local';
  session.identity = unsent;
  const files = [{ path: 'src/a.ts', status: 'M' }];
  git.getBranchDiffs.mockResolvedValue({ branch: 'feat/x', baseBranch: 'main', mergeBase: 'abc', files });
  const { rerender } = await openReview();
  await click('viewed-toggle');
  await userEvent.type(byId('commit-input'), 'fix: chat one');
  chooseScope('branch');

  session.thread = next.thread;
  session.identity = { ...unsent, chatId: next.chatId };
  rerender(panel());
  const kept = does === 'keeps';
  expect(byId('scope-branch')).toHaveAttribute('aria-selected', String(kept));
  chooseScope('uncommitted');
  await waitFor(() => expect(byId('viewed-counter')).toHaveTextContent(kept ? '1/2 viewed' : '0/2 viewed'));
  expect(byId('commit-input')).toHaveValue(kept ? 'fix: chat one' : '');
});

it('has the typed message and the viewed files again after Review closes, until they are committed', async () => {
  git.gitWriteCommitMessage.mockResolvedValue('chore: from the session');
  const { unmount } = await openReview();
  await waitFor(() => expect(byId('commit-input')).toHaveValue('chore: from the session'));
  await click('viewed-toggle');
  await userEvent.clear(byId('commit-input'));
  await userEvent.type(byId('commit-input'), 'fix: mine');
  await userEvent.keyboard('{Escape}');
  expect(isOpen()).toBe(false);
  unmount();

  await openReview();
  expect(byId('commit-input')).toHaveValue('fix: mine');
  missing('review-commit-source');
  expect(byId('viewed-counter')).toHaveTextContent('1/2 viewed');
  expect(git.gitWriteCommitMessage).toHaveBeenCalledOnce();

  git.gitCommit.mockResolvedValue({ commit: 'abc' });
  await click('commit-submit');
  expect(isOpen()).toBe(false);
  setOpen(true);
  await waitFor(() => expect(byId('commit-input')).toHaveValue('chore: from the session'));
  expect(byId('viewed-counter')).toHaveTextContent('0/2 viewed');
});

it('doesn’t offer a message again once its commit lands behind a reopened Review', async () => {
  let commit!: (done: object) => void;
  git.gitCommit.mockReturnValueOnce(new Promise((done) => (commit = done)));
  await openReview();
  await userEvent.type(byId('commit-input'), 'fix: first');
  await click('commit-submit');
  setOpen(false);
  setOpen(true);
  expect(byId('commit-input')).toHaveValue('fix: first');
  await act(async () => commit({ commit: 'abc' }));
  expect(byId('commit-input')).toHaveValue('');
});

it('shows a file as viewed in Branch only when it was marked since Review opened', async () => {
  const files = ['src/a.ts', 'README.md'].map((path) => ({ path, status: 'M' }));
  git.getBranchDiffs.mockResolvedValue({ branch: 'feat/x', baseBranch: 'main', mergeBase: 'abc', files });
  await openReview();
  await click('viewed-toggle');
  chooseScope('branch');
  await waitFor(() => expect(git.getBranchDiffs).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(byId('viewed-counter')).toHaveTextContent('1/2 viewed'));
  setOpen(false);
  setOpen(true);
  await waitFor(() => expect(byId('viewed-counter')).toHaveTextContent('1/2 viewed'));
  chooseScope('branch');
  await waitFor(() => expect(byId('viewed-counter')).toHaveTextContent('0/2 viewed'));
});

it('keeps a message typed while an earlier one is being committed', async () => {
  let commit!: (done: object) => void;
  git.gitCommit.mockReturnValueOnce(new Promise((done) => (commit = done)));
  await openReview();
  await userEvent.type(byId('commit-input'), 'fix: first');
  await click('commit-submit');
  setOpen(false);
  setOpen(true);
  await userEvent.clear(byId('commit-input'));
  await userEvent.type(byId('commit-input'), 'fix: second');
  await act(async () => commit({ commit: 'abc' }));
  setOpen(false);
  setOpen(true);
  expect(byId('commit-input')).toHaveValue('fix: second');
});

it('cannot submit a list that no commit could name', async () => {
  git.getGitWorkingTree.mockResolvedValue({ files: [{ path: 'src/a.ts', status: 'M' }] });
  await openReview();
  await userEvent.type(byId('commit-input'), 'fix: mine');
  expect(byId('commit-submit')).toHaveAttribute('aria-disabled', 'true');
});

it('finishes a merge that changes no files', async () => {
  git.getGitWorkingTree.mockResolvedValue({ files: [], treeState: 'tree-1', activeOperation: 'merge' });
  git.gitCommit.mockResolvedValue({ commit: 'abc' });
  renderPanel();
  setOpen(true);
  expect(await screen.findByText(/so the merge changes no files/)).toBeInTheDocument();
  expect(byId('commit-submit')).toHaveTextContent('Finish merge');
  expect(byId('commit-submit')).toHaveAttribute('aria-disabled', 'true');

  await userEvent.type(byId('commit-input'), 'Merge main');
  await click('commit-submit');
  expect(git.gitCommit).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'Merge main', 'tree-1', 'chat-1');
  expect(isOpen()).toBe(false);
  expect(toast.success).toHaveBeenCalledExactlyOnceWith('Merge finished', { description: 'Merge main' });
});

it('continues a stopped rebase without a message, through another conflict, to its end', async () => {
  git.getWorkingDiff.mockReturnValue(new Promise(() => {}));
  let load!: (tree: object) => void;
  git.getGitWorkingTree.mockReturnValueOnce(new Promise((done) => (load = done)));
  renderPanel();
  setOpen(true);
  expect(byId('commit-submit')).toHaveAttribute('aria-disabled', 'true');
  await act(async () =>
    load({ files: [{ path: 'a.ts', status: 'M' }], treeState: 'tree-1', activeOperation: 'rebase' }),
  );
  missing('review-commit-input');
  expect(byId('commit-hint')).toHaveTextContent('the commit the rebase stopped at');

  const conflict = [{ path: 'src/b.ts', status: 'UU' }];
  git.getGitWorkingTree.mockResolvedValue({ files: conflict, treeState: 'tree-2', activeOperation: 'rebase' });
  git.gitContinueRebase.mockResolvedValueOnce({ status: 'conflict', conflicts: ['src/b.ts'], message: 'CONFLICT' });
  await userEvent.click(screen.getByRole('button', { name: 'Continue rebase' }));
  await waitFor(() => expect(rows()).toEqual(['Mb.ts']));
  const stopped = byId('rebase-stopped');
  expect(screen.getAllByRole('status')).toContain(stopped);
  expect(stopped).toHaveTextContent(/The rebase stopped at another conflict\..*src\/b\.ts$/);
  expect(byId('file-row-src/b.ts')).toHaveAttribute('aria-current', 'true');
  missing('review-commit-error');
  expect(toast.info).not.toHaveBeenCalled();

  git.gitContinueRebase.mockResolvedValueOnce({ status: 'success' });
  git.getGitWorkingTree.mockResolvedValue({ files: [], treeState: 'tree-3' });
  await click('commit-submit');
  expect(isOpen()).toBe(false);
  expect(toast.success).toHaveBeenCalledExactlyOnceWith('Rebase finished');
  expect(git.gitContinueRebase.mock.calls).toEqual([
    [31415, 'proj-1', 'tree-1', 'chat-1'],
    [31415, 'proj-1', 'tree-2', 'chat-1'],
  ]);
  expect(git.gitCommit).not.toHaveBeenCalled();
});

it('shows why a rebase could not continue, with the list as it is now', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  git.getGitWorkingTree.mockResolvedValueOnce({ files: [], treeState: 'tree-1', activeOperation: 'rebase' });
  git.gitContinueRebase.mockRejectedValue(new ApiRequestError('No rebase is in progress.', [], 409));
  renderPanel();
  setOpen(true);
  await userEvent.click(await screen.findByRole('button', { name: 'Continue rebase' }));
  expect(await screen.findByRole('button', { name: 'Commit 2 files' })).toBeInTheDocument();
  expect(byId('commit-error')).toHaveTextContent('No rebase is in progress.');
});

it('says the branch’s changes come after the rebase, and counts none', async () => {
  const during = { branch: 'feat/x', baseBranch: null, mergeBase: null, files: [], activeOperation: 'rebase' };
  git.getBranchDiffs.mockResolvedValue(during);
  await openReview();
  chooseScope('branch');
  await waitFor(() => expect(byId('file-tree-empty')).toHaveTextContent('A rebase is in progress.'));
  expect(byId('branch-badge')).toHaveTextContent('feat/x');
  missing(/^review-(file-counts|viewed-counter)$/);
});
