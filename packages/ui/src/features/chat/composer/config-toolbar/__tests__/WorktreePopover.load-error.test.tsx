import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import type { Chat } from '@qlan-ro/mainframe-types';

const git = vi.hoisted(() => ({
  getGitBranches: vi.fn(async () => ({ current: 'main', local: [{ name: 'main', current: true }] })),
  getProjectWorktrees: vi.fn(async () => []),
}));
vi.mock('@/lib/api/git', () => git);

import { WorktreePopover } from '../WorktreePopover';

const REASON = 'The folder /srv/atlas-web is no longer a Git repository';
afterEach(() => void vi.restoreAllMocks());

it('says the whole reason when the worktrees don’t load, and Retry reads them again', async () => {
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(100);
  git.getProjectWorktrees.mockRejectedValueOnce(new Error(REASON));
  render(
    <DaemonPortProvider port={42231}>
      <TooltipProvider>
        <WorktreePopover
          chat={{ id: 'c1', projectId: 'p1' } as Chat}
          hasMessages={false}
          busy={false}
          hint="/srv/atlas-web"
          open
          onOpenChange={vi.fn()}
        >
          <button type="button">atlas-web</button>
        </WorktreePopover>
      </TooltipProvider>
    </DaemonPortProvider>,
  );
  const failure = await screen.findByRole('alert');
  expect(failure).toHaveTextContent(`Couldn’t load the worktrees · ${REASON}`);
  expect(failure.querySelector('[data-truncated]')).toBeNull();
  fireEvent.click(screen.getByTestId('composer-worktree-retry'));
  expect(await screen.findByTestId('composer-worktree-enable')).toBeVisible();
});
