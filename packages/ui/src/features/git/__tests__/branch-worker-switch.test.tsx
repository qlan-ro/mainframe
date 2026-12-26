/** A merge belongs to the worker it was asked on. */
import { waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { click, confirm, git, openFlyout, renderPopover, untilIdle } from './branch-popover-fixture';
import { requestConfirm, useConfirmBridge } from '@/lib/confirm-bridge';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';

it.each(['conflicts', 'uncommitted files'])(
  'merges nothing when another worker opened while it checked for %s',
  async (what) => {
    const before = getActiveDaemon();
    const leave = () => setActiveDaemon({ ...before, id: 'studio' });
    confirm.mockImplementation(requestConfirm);
    await renderPopover();
    git.gitPreviewMerge.mockResolvedValue([]);
    if (what === 'conflicts')
      git.gitPreviewMerge.mockImplementation(async () => {
        leave();
        throw new Error('timed out');
      });
    else
      git.getGitStatus.mockImplementation(async () => {
        leave();
        return [{ path: 'src/a.ts', status: 'M' }];
      });
    openFlyout('feat/login');
    click('submenu-merge');
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    useConfirmBridge.getState().resolve(true);
    await untilIdle();
    setActiveDaemon(before);
    expect(git.gitMerge).not.toHaveBeenCalled();
  },
);
