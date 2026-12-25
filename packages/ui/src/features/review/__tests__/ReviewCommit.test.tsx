/** A commit from Review takes what Review lists, for the session it was written in. */
import { expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiRequestError } from '@/lib/api/http';
import { byId, chooseScope, click, git, missing, openReview, panel, rows, session } from './review-panel-fixture';

const CHANGED = 'The files changed after this list was loaded, so nothing was committed.';

it('commits only the list on screen: files written since are shown first, and the message stays', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  git.gitCommit.mockRejectedValueOnce(new ApiRequestError(CHANGED, [], 409)).mockResolvedValue({ commit: 'abc' });
  await openReview();
  await userEvent.type(byId('commit-input'), 'fix: mine');
  const files = ['src/a.ts', 'README.md', 'b.ts'].map((path) => ({ path, status: 'M' }));
  git.getGitWorkingTree.mockResolvedValue({ files, treeState: 'tree-2' });
  await click('commit-submit');

  await waitFor(() => expect(rows()).toHaveLength(3));
  expect(byId('commit-error')).toHaveTextContent(CHANGED);
  expect(byId('commit-input')).toHaveValue('fix: mine');
  missing('review-commit-done');
  expect(byId('commit-submit')).toHaveTextContent('Commit 3 files');

  await click('commit-submit');
  expect(git.gitCommit.mock.calls.map(([, , , tree]) => tree)).toEqual(['tree-1', 'tree-2']);
  expect(await screen.findByText('Changes committed')).toBeInTheDocument();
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
