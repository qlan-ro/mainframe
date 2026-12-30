/** The message Review starts with, and what stays on screen after "Commit and push". */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { byId, click, git, isOpen, missing, openReview, refocus, toast } from './review-panel-fixture';

const openExternal = vi.hoisted(() => vi.fn());
vi.mock('@/lib/host', async (orig) => ({ ...(await orig<object>()), useHost: () => ({ shell: { openExternal } }) }));

const WRITTEN = 'fix(checkout): show tax first\n\nIt grew late.';
const hold = () => {
  let answer!: (message: string | null) => void;
  git.gitWriteCommitMessage.mockReturnValueOnce(new Promise((done) => (answer = done)));
  return (message: string | null) => act(async () => answer(message));
};

beforeEach(() => {
  git.gitCommit.mockResolvedValue({ commit: 'abc', canUndo: true });
  git.gitPush.mockResolvedValue({ status: 'success', branch: 'feat/x', remote: 'origin', remoteBranch: 'feat/x' });
  git.listGitHubRemotes.mockResolvedValue([{ name: 'origin', owner: 'acme', repo: 'shop' }]);
  git.getBranchDiffs.mockResolvedValue({ branch: 'feat/x', baseBranch: 'main', mergeBase: 'a', files: [] });
});

it('has a message from the session once, which the person can change or have written again', async () => {
  const answer = hold();
  await openReview();
  expect(byId('commit-source')).toHaveTextContent('Writing from this session…');
  await answer(WRITTEN);
  expect(byId('commit-input')).toHaveValue(WRITTEN);
  expect(git.gitWriteCommitMessage).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'chat-1');

  await userEvent.type(byId('commit-input'), ' Mine.');
  await refocus();
  expect(byId('commit-input')).toHaveValue(`${WRITTEN} Mine.`);
  git.gitWriteCommitMessage.mockResolvedValueOnce('fix: again');
  await click('commit-rewrite');
  expect(byId('commit-input')).toHaveValue('fix: again');
});

it('leaves the box to whoever types before the message arrives, and stays quiet when none comes', async () => {
  const answer = hold();
  await openReview();
  await userEvent.type(byId('commit-input'), 'mine');
  missing('review-commit-source');
  await answer(WRITTEN);
  expect(byId('commit-input')).toHaveValue('mine');
});

it('commits, pushes and offers the pull request, which only its button opens', async () => {
  git.gitWriteCommitMessage.mockResolvedValue(WRITTEN);
  await openReview();
  await waitFor(() => expect(byId('commit-input')).toHaveValue(WRITTEN));
  await click('commit-push');
  expect(git.gitCommit).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', WRITTEN, 'tree-1', 'chat-1');
  expect(git.gitPush).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', { chatId: 'chat-1' });
  expect(byId('commit-end')).toHaveTextContent('Committed and pushed2 files, now on GitHub');
  expect(openExternal).not.toHaveBeenCalled();
  await click('create-pr');
  expect(openExternal).toHaveBeenCalledExactlyOnceWith('https://github.com/acme/shop/compare/feat/x?expand=1');
  expect(isOpen()).toBe(false);
  expect(toast.success).not.toHaveBeenCalled();
});

it.each([
  ['the main branch', { branch: 'main', baseBranch: 'main' }, undefined, 'now on GitHub'],
  ['another host', { branch: 'feat/x', baseBranch: 'main' }, [], 'now on origin/feat/x'],
])('offers no pull request from %s', async (_from, comparison, remotes, place) => {
  git.getBranchDiffs.mockResolvedValue({ ...comparison, mergeBase: 'a', files: [] });
  if (remotes) git.listGitHubRemotes.mockResolvedValue(remotes);
  git.gitWriteCommitMessage.mockResolvedValue(WRITTEN);
  await openReview();
  await click('commit-push');
  expect(byId('commit-end')).toHaveTextContent(place);
  missing('review-create-pr');
});

it('says that the commit stands when the push fails, and pushes again without committing', async () => {
  git.gitWriteCommitMessage.mockResolvedValue(WRITTEN);
  git.gitPush.mockResolvedValueOnce({ status: 'rejected', message: 'fetch first' });
  await openReview();
  await click('commit-push');
  expect(byId('commit-end')).toHaveTextContent('Committed, but not pushed2 files, only on this computerfetch first');
  await click('commit-push-again');
  expect(byId('commit-end')).toHaveTextContent('Committed and pushed');
  expect(git.gitCommit).toHaveBeenCalledOnce();
});

it('shows the push on its own button, and leaves the keyboard on what came of it', async () => {
  git.gitWriteCommitMessage.mockResolvedValue(WRITTEN);
  let answer!: (result: object) => void;
  git.gitPush.mockReturnValueOnce(new Promise((done) => (answer = done)));
  await openReview();
  await click('commit-push');
  expect(byId('commit-push')).toHaveAttribute('aria-busy', 'true');
  expect(byId('commit-submit')).toHaveAttribute('aria-disabled', 'true');
  expect(byId('commit-submit')).not.toHaveAttribute('aria-busy');

  await act(async () => answer({ status: 'rejected', message: 'fetch first' }));
  expect(screen.getByRole('heading', { name: 'Committed, but not pushed' })).toHaveFocus();
  await click('commit-push-again');
  expect(screen.getByRole('heading', { name: 'Committed and pushed' })).toHaveFocus();
});

it('leaves someone who went on writing where they are when the push ends', async () => {
  git.gitWriteCommitMessage.mockResolvedValue(WRITTEN);
  let answer!: (result: object) => void;
  git.gitPush.mockReturnValueOnce(new Promise((done) => (answer = done)));
  await openReview();
  await click('commit-push');
  const elsewhere = screen.getByTestId('review-modal').querySelector('button')!;
  elsewhere.focus();
  await act(async () => answer({ status: 'rejected', message: 'fetch first' }));
  expect(byId('commit-end')).toHaveTextContent('Committed, but not pushed');
  expect(elsewhere).toHaveFocus();
});
