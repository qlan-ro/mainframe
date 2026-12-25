/** The real branch menu over a faked git API: `renderPopover()` opens it, `raised` holds its toasts. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, vi } from 'vitest';
import type { BranchListResult } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import * as api from '@/lib/api/git';
import { BranchPopover, type BranchPopoverProps } from '../BranchPopover';
import { requestGitConfirm } from '../git-confirm';

const toasts = vi.hoisted(() => [] as string[]);
export const raised = toasts;
vi.mock('@/lib/toast', () => {
  const raise = (kind: string) => (title: string) => toasts.push(`${kind}: ${title}`);
  return {
    mfToast: { success: raise('success'), error: raise('error'), info: raise('info'), warning: raise('warning') },
  };
});
vi.mock('@/lib/api/git');
vi.mock('../git-confirm');
const { threads } = vi.hoisted(() => ({ threads: { threadItems: [] as unknown[], switchToThread: vi.fn() } }));
vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({ threads }),
  useAuiState: (select: (s: { threads: typeof threads }) => unknown) => select({ threads }),
}));
const { newSession } = vi.hoisted(() => ({ newSession: vi.fn() }));
vi.mock('../use-new-session-action', () => ({ useNewSessionAction: () => newSession }));

export { newSession, threads };
export const git = vi.mocked(api);
export const confirm = vi.mocked(requestGitConfirm);

export const BRANCHES: BranchListResult = {
  current: 'main',
  local: [
    { name: 'main', current: true },
    { name: 'feat/login', current: false, tracking: 'upstream/team/login' },
    { name: 'topic', current: false, worktree: 'wt-dir', worktreePath: '/wt/wt-dir' },
  ],
  remote: ['origin/main'],
  worktrees: ['wt-dir'],
};

beforeEach(() => {
  vi.resetAllMocks();
  threads.threadItems = [];
  raised.length = 0;
  git.getGitBranches.mockResolvedValue(BRANCHES);
  git.getGitStatus.mockResolvedValue([]);
  git.getProjectWorktrees.mockResolvedValue([{ path: '/wt/wt-dir', branch: 'topic' }]);
  git.deleteWorktree.mockResolvedValue({ branchKept: false });
  git.gitAbort.mockResolvedValue({ aborted: true });
  confirm.mockResolvedValue(true);
});

export const popover = (props: Partial<BranchPopoverProps> = {}) => (
  <TooltipProvider>
    <BranchPopover port={1} projectId="project" chatId="chat" open onOpenChange={vi.fn()} {...props} />
  </TooltipProvider>
);

export async function renderPopover(props: Partial<BranchPopoverProps> = {}) {
  const view = render(popover(props));
  await screen.findByTestId('git-branch-row-main');
  return view;
}

export const get = (name: string) => screen.getByTestId(`git-${name}`);
export const query = (name: string) => screen.queryByTestId(`git-${name}`);
export const click = (name: string) => fireEvent.click(get(name));
export const type = (name: string, value: string) => fireEvent.change(get(name), { target: { value } });

export function openFlyout(branch: string) {
  if (!query(`branch-row-${branch}`)) type('branch-search', branch);
  click(`branch-actions-${branch}`);
}
export const untilIdle = () => waitFor(() => expect(get('branch-row-main')).not.toHaveAttribute('data-disabled'));
