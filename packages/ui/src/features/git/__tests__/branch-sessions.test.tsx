import { expect, it } from 'vitest';
import { waitFor } from '@testing-library/react';
import { click, confirm, get, git, renderPopover, threads } from './branch-popover-fixture';

function session(id: string, path: string, updatedAt: number) {
  return {
    id,
    remoteId: id,
    title: id,
    status: 'regular',
    custom: {
      projectId: 'project',
      worktreePath: path,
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
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Switch to feat/login?' })),
  );
  expect(git.gitCheckout).not.toHaveBeenCalled();
});
