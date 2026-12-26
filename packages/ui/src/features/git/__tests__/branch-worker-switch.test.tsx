/** A merge, switch or rebase belongs to the worker it was asked on. */
import { waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { click, confirm, git, openFlyout, renderPopover, untilIdle } from './branch-popover-fixture';
import { requestConfirm, useConfirmBridge } from '@/lib/confirm-bridge';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';

it('merges nothing when another worker opened while its check for conflicts failed', async () => {
  const before = getActiveDaemon();
  confirm.mockImplementation(requestConfirm);
  await renderPopover();
  git.gitPreviewMerge.mockImplementation(async () => {
    setActiveDaemon({ ...before, id: 'studio' });
    throw new Error('timed out');
  });
  openFlyout('feat/login');
  click('submenu-merge');
  await waitFor(() => expect(confirm).toHaveBeenCalled());
  useConfirmBridge.getState().resolve(true);
  await untilIdle();
  setActiveDaemon(before);
  expect(git.gitMerge).not.toHaveBeenCalled();
});

it.each([
  ['submenu-merge', 'gitMerge', []],
  ['submenu-merge', 'gitMerge', [{ path: 'src/a.ts', status: 'M' }]],
  ['submenu-rebase', 'gitRebase', []],
  ['submenu-rebase', 'gitRebase', [{ path: 'src/a.ts', status: 'M' }]],
  ['submenu-checkout', 'gitCheckout', []],
  ['submenu-checkout', 'gitCheckout', [{ path: 'src/a.ts', status: 'M' }]],
] as const)('%s stops when another worker opened during its status check: %s with %j', async (button, call, dirty) => {
  const before = getActiveDaemon();
  await renderPopover();
  git.gitPreviewMerge.mockResolvedValue([]);
  git.getGitStatus.mockImplementation(async () => {
    setActiveDaemon({ ...before, id: 'studio' });
    return [...dirty];
  });
  confirm.mockResolvedValue(true);
  openFlyout('feat/login');
  click(button);
  await waitFor(() => expect(git.getGitStatus).toHaveBeenCalled());
  await untilIdle();
  setActiveDaemon(before);
  expect(git[call]).not.toHaveBeenCalled();
});
