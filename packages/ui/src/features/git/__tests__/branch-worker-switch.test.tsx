/** A merge belongs to the worker it was asked on. */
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

it('merges nothing when another worker opened during its check for conflicts', async () => {
  const before = getActiveDaemon();
  await renderPopover();
  git.gitPreviewMerge.mockImplementation(async () => {
    setActiveDaemon({ ...before, id: 'studio' });
    return [];
  });
  openFlyout('feat/login');
  click('submenu-merge');
  await waitFor(() => expect(git.gitPreviewMerge).toHaveBeenCalled());
  await untilIdle();
  setActiveDaemon(before);
  expect(git.gitMerge).not.toHaveBeenCalled();
});
