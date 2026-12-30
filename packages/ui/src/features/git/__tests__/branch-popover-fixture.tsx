/** The real branch menu over a faked git API: `renderPopover()` opens it, `raised` holds its toasts. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, expect, vi } from 'vitest';
import type { BranchListResult, Chat } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import * as api from '@/lib/api/git';
import type { MfToastOptions } from '@/lib/toast';
import { createAcpSession } from '@/lib/daemon/acp-sessions';
import { BranchDialogs, BranchPopover, type BranchPopoverProps } from '../BranchPopover';
import { requestGitConfirm } from '../git-confirm';

const { toasts, options, showing } = vi.hoisted(() => ({
  toasts: [] as string[],
  options: [] as MfToastOptions[],
  showing: new Map<string, string>(),
}));
export const raised = toasts;
/** What came with each of them. */
export const raisedWith = options;
/** The notices with an id that still show. */
export const standing = () => [...showing.values()];
vi.mock('@/lib/toast', () => {
  const raise =
    (kind: string) =>
    (title: string, opts: MfToastOptions = {}) => {
      toasts.push(`${kind}: ${title}`);
      options.push(opts);
      if (opts.id) showing.set(opts.id, title);
    };
  return {
    mfToast: {
      success: raise('success'),
      error: raise('error'),
      info: raise('info'),
      warning: raise('warning'),
      dismissIfActive: (id: string) => showing.delete(id),
    },
  };
});
vi.mock('@/lib/api/git');
vi.mock('../git-confirm', async (load) => ({
  ...(await load<typeof import('../git-confirm')>()),
  requestGitConfirm: vi.fn(),
}));
const { threads } = vi.hoisted(() => ({
  threads: { threadItems: [] as unknown[], switchToThread: vi.fn(), reload: vi.fn() },
}));
vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({ threads }),
  useAuiState: (select: (s: object) => unknown) => select({ threads, threadListItem: undefined }),
}));
vi.mock('@/lib/daemon/acp-sessions');

export { threads };
export const newSession = vi.mocked(createAcpSession);
export const git = vi.mocked(api);
export const confirm = vi.mocked(requestGitConfirm);
/** Answers a question, and runs its action after a yes. */
export const answer = (yes: boolean) => async (question: Parameters<typeof requestGitConfirm>[0]) => {
  if (!yes) return false;
  try {
    await question.action?.();
    return true;
  } catch (reason) {
    raised.push(`asked again: ${(reason as Error).message}`);
    return false;
  }
};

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

beforeAll(async () => void (await BranchDialogs.load()));

beforeEach(() => {
  vi.resetAllMocks();
  threads.threadItems = [];
  newSession.mockResolvedValue({ id: 'new' } as Chat);
  raised.length = 0;
  raisedWith.length = 0;
  showing.clear();
  git.getGitBranches.mockResolvedValue(BRANCHES);
  git.getGitStatus.mockResolvedValue([]);
  git.getProjectWorktrees.mockResolvedValue([{ path: '/wt/wt-dir', branch: 'topic' }]);
  git.deleteWorktree.mockResolvedValue({ branchKept: false });
  git.gitAbort.mockResolvedValue({ aborted: true });
  confirm.mockImplementation(answer(true));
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
