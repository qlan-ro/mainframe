import { expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import { click, confirm, get, git, openFlyout, renderPopover, threads, type } from './branch-popover-fixture';

function session(id: string, path: string, updatedAt: number, branchName?: string) {
  return {
    id,
    remoteId: id,
    title: id,
    status: 'regular',
    custom: {
      projectId: 'project',
      worktreePath: path,
      branchName,
      updatedAt,
      isRunning: true,
      displayStatus: 'working',
    },
  };
}

it('opens the latest session on the exact worktree path', async () => {
  threads.threadItems = [
    session('earlier', '/wt/wt-dir', 1),
    session('latest', '/wt/wt-dir', 2),
    session('other', '/another/wt-dir', 3),
  ];
  await renderPopover();
  expect(get('branch-row-topic')).toHaveTextContent('latest');
  click('branch-row-topic');
  expect(threads.switchToThread).toHaveBeenCalledWith('latest');
  expect(git.gitCheckout).not.toHaveBeenCalled();
});

it('leaves the branch alone if a switch under a working agent is declined', async () => {
  threads.threadItems = [session('chat', '/wt/wt-dir', 1)];
  confirm.mockResolvedValue(false);
  await renderPopover();
  click('branch-row-feat/login');
  await waitFor(() =>
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Switch to feat/login?',
        body: '“chat” is working in this folder. Its files will change while it works.',
      }),
    ),
  );
  expect(git.gitCheckout).not.toHaveBeenCalled();
});

it('asks before a switch under a working side chat', async () => {
  const { custom, ...chat } = session('chat', '/wt/wt-dir', 1);
  threads.threadItems = [
    { ...chat, custom: { ...custom, isRunning: false, displayStatus: 'idle', sideChatRunning: true } },
  ];
  confirm.mockResolvedValue(false);
  await renderPopover();
  click('branch-row-feat/login');
  await waitFor(() => expect(confirm).toHaveBeenCalled());
  expect(git.gitCheckout).not.toHaveBeenCalled();
});

it('finds the session of a worktree that it reaches through a symlink', async () => {
  threads.threadItems = [
    session('linked', '/link/wt-dir', 1, 'topic'),
    session('other branch', '/link/wt-dir', 2, 'main'),
    session('other folder', '/link/else', 3, 'topic'),
  ];
  await renderPopover();
  click('branch-row-topic');
  expect(threads.switchToThread).toHaveBeenCalledExactlyOnceWith('linked');
});

it('counts the other sessions that a new branch switches too', async () => {
  threads.threadItems = [
    session('chat', '/wt/atlas', 1),
    session('second', '/wt/atlas', 2),
    session('elsewhere', '/wt/wt-dir', 3),
  ];
  await renderPopover();
  click('new-branch');
  expect(get('new-branch-dialog')).toHaveTextContent('atlas switches to it at once, also for the other session');
});

it('leaves the question to the menu it opened from, and asks it once', async () => {
  threads.threadItems = [session('chat', '/wt/wt-dir', 1)];
  const mayCheckout = vi.fn().mockResolvedValue(true);
  await renderPopover({ mayCheckout });
  click('branch-row-feat/login');
  await waitFor(() => expect(git.gitCheckout).toHaveBeenCalledTimes(1));
  expect(mayCheckout).toHaveBeenCalledExactlyOnceWith('feat/login');
  expect(confirm).not.toHaveBeenCalled();
});

it('asks before a new branch switches the folder of an agent that waits for an answer', async () => {
  const waiting = session('chat', '/wt/wt-dir', 1);
  Object.assign(waiting.custom, { isRunning: false, displayStatus: 'waiting' });
  threads.threadItems = [waiting];
  confirm.mockResolvedValue(false);
  await renderPopover();
  click('new-branch');
  type('new-branch-name', 'feat/new');
  click('new-branch-create');
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  expect(git.gitCreateBranch).not.toHaveBeenCalled();
  expect(get('new-branch-name')).toHaveValue('feat/new');
});

it('keeps the branch name and leaves the busy folder alone when switching is declined', async () => {
  const mayCheckout = vi.fn().mockResolvedValue(false);
  await renderPopover({ mayCheckout });
  openFlyout('feat/login');
  click('submenu-new-branch-from');
  type('new-branch-name', 'feat/new');
  click('new-branch-create');
  await waitFor(() => expect(mayCheckout).toHaveBeenCalledWith('feat/new'));
  expect(git.gitCreateBranch).not.toHaveBeenCalled();
  expect(get('new-branch-name')).toHaveValue('feat/new');
});
