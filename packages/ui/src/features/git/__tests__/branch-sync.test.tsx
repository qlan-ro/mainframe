import { screen } from '@testing-library/react';
import { it, expect } from 'vitest';
import { BRANCHES, get, untilIdle, click, git, openFlyout, raised, renderPopover } from './branch-popover-fixture';

it('shows a rebase that stopped without a conflict as in progress, though its request failed', async () => {
  git.gitRebase.mockRejectedValue(new Error('The rebase stopped.'));
  await renderPopover();
  git.getGitBranches.mockResolvedValue({ ...BRANCHES, activeOperation: 'rebase' });
  openFlyout('feat/login');
  click('submenu-rebase');
  expect(await screen.findByTestId('git-conflict-view')).toHaveTextContent('Rebase in progress');
  expect(raised).toEqual(['error: Couldn’t rebase onto feat/login']);
});

it('keeps the rejected branch in sync through retry and dismissal', async () => {
  git.gitPush
    .mockResolvedValueOnce({ status: 'rejected', message: 'non-fast-forward' })
    .mockResolvedValueOnce({ status: 'rejected', message: 'protected branch' });
  await renderPopover();
  openFlyout('feat/login');
  click('submenu-push');
  await untilIdle();
  expect(git.gitPush).toHaveBeenCalledTimes(1);
  expect(git.getGitBranches).toHaveBeenCalledTimes(1);
  expect(get('sync')).toHaveTextContent('Retry push to feat/login');
  expect(get('sync')).toHaveTextContent('The remote has newer commits.');
  click('sync');
  await untilIdle();
  expect(git.gitPush).toHaveBeenLastCalledWith(1, 'project', { branch: 'feat/login', chatId: 'chat' });
  expect(get('sync')).toHaveTextContent('The remote branch is protected.');
  click('dismiss-push');
  expect(get('sync')).toHaveTextContent('Publish main');
  expect(raised).toEqual([]);
});
