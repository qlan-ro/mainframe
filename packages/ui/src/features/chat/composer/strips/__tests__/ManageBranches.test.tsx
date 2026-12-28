import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { confirm, git, openFlyout } from '@/features/git/__tests__/branch-popover-fixture';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { DraftBranchPicker } from '../DraftBranchPicker';

vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 1 }));
vi.mock('@/features/sessions/runtime/use-thread-items', () => ({
  useThreadItems: () => [
    {
      id: 'busy',
      status: 'regular',
      title: 'Build',
      custom: { projectId: 'p', boundProjectPath: '/repo', displayStatus: 'working' },
    },
  ],
}));

it.each([
  ['Your folder', false],
  ['Manage branches', false],
  ['Manage branches', true],
] as const)('%s waits for the busy folder answer (switch %s)', async (source, accept) => {
  const actual = await vi.importActual<typeof import('@/features/git/git-confirm')>('@/features/git/git-confirm');
  confirm.mockImplementation(actual.requestGitConfirm);
  git.getGitBranch.mockResolvedValue({ branch: 'main' });
  render(
    <TooltipProvider>
      <DraftBranchPicker
        localId="draft"
        projectId="p"
        draft={{ projectId: 'p', adapterId: 'claude', boundProjectPath: '/repo' }}
      />
      <ConfirmDialogHost />
    </TooltipProvider>,
  );
  fireEvent.click(screen.getByTestId('composer-branch-picker'));
  const option = await screen.findByTestId('composer-branch-option-feat/login');
  if (source === 'Your folder') fireEvent.click(option);
  else {
    fireEvent.click(screen.getByTestId('composer-branch-manage'));
    await screen.findByTestId('git-branch-row-feat/login');
    openFlyout('feat/login');
    fireEvent.click(screen.getByTestId('git-submenu-checkout'));
  }
  expect(await screen.findByTestId('git-confirm-dialog')).toHaveTextContent('Build');
  expect(git.gitCheckout).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId(accept ? 'git-confirm-dialog-confirm' : 'git-confirm-dialog-cancel'));
  await waitFor(() => expect(screen.queryByTestId('git-confirm-dialog')).toBeNull());
  if (accept)
    await waitFor(() =>
      expect(git.gitCheckout).toHaveBeenCalledExactlyOnceWith(1, 'p', 'feat/login', { folder: '/repo' }),
    );
  else expect(git.gitCheckout).not.toHaveBeenCalled();
});
