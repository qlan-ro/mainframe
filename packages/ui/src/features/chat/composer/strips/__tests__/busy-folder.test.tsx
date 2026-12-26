/** Another branch in a folder where something works: the question comes for every kind of agent, listed or not. */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Project } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useConfirmBridge } from '@/lib/confirm-bridge';
import type { SessionCustom, SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { rowItem } from '@/features/sessions/__tests__/session-rows-fixture';

const { git, checkout, list } = vi.hoisted(() => ({
  git: { getGitBranch: vi.fn(), getGitBranches: vi.fn(), getProjectWorktrees: vi.fn() },
  checkout: vi.fn(),
  list: { items: [] as SessionItem[] },
}));
vi.mock('@/lib/api/git', () => git);
vi.mock('@/features/sessions/runtime/use-thread-items', () => ({ useThreadItems: () => list.items }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/git/use-branch-actions', () => ({ useBranchActions: () => ({ handleCheckout: checkout }) }));
vi.mock('@/features/git/BranchPopover', () => ({ BranchPopover: () => null }));

import type { DraftCfg } from '@/features/sessions/runtime/draft-config';
import { useProjectsStore } from '@/store/projects';
import { DraftBranchPicker } from '../DraftBranchPicker';

const WORKTREE = '/repo/.worktrees/old';
const task = { taskId: 't', status: 'running' } as unknown as SessionCustom['delegation'];
const session = (id: string, custom: Partial<SessionCustom> = {}) => rowItem(id, { projectId: 'p1', ...custom });
const child = (custom: Partial<SessionCustom> = {}) =>
  session('Check the parser', { parentChatId: 'Plans', delegation: task, displayStatus: 'working', ...custom });

beforeEach(() => {
  vi.resetAllMocks();
  checkout.mockResolvedValue(true);
  useProjectsStore.setState({ projects: [{ id: 'p1', path: '/repo', name: 'repo' } as Project], listed: true });
  git.getGitBranch.mockResolvedValue({ branch: 'main' });
  git.getGitBranches.mockResolvedValue({ current: 'main', local: [{ name: 'main' }, { name: 'feat/x' }] });
  git.getProjectWorktrees.mockResolvedValue([{ path: WORKTREE, branch: 'refs/heads/feat/old' }]);
});

async function openPicker(items: SessionItem[], draft: Partial<DraftCfg> = {}) {
  list.items = items;
  render(
    <TooltipProvider>
      <DraftBranchPicker localId="local-1" projectId="p1" draft={{ projectId: 'p1', adapterId: 'claude', ...draft }} />
    </TooltipProvider>,
  );
  fireEvent.click(screen.getByTestId('composer-branch-picker'));
  await act(async () => {});
}

it.each<[string, SessionItem[], string]>([
  ['a delegated agent', [session('Plans'), child()], 'Check the parser'],
  ['a side chat', [session('Plans', { sideChatId: 'side', sideChatRunning: true })], 'Plans'],
  ['a side chat that waits for you', [session('Plans', { sideChatId: 'side', sideChatWaiting: true })], 'Plans'],
])('asks before switching the folder under %s', async (_who, items, named) => {
  await openPicker(items);
  await act(async () => void fireEvent.click(screen.getByTestId('composer-branch-option-feat/x')));
  expect(checkout).not.toHaveBeenCalled();
  expect(useConfirmBridge.getState().pending?.body).toBe(
    `“${named}” is working in this folder. Its files will change while it works.`,
  );
  await act(async () => useConfirmBridge.getState().resolve(true));
  expect(checkout).toHaveBeenCalledExactlyOnceWith('feat/x');
});

it('switches at once when the delegated agent works elsewhere', async () => {
  await openPicker([session('Plans'), child({ worktreePath: WORKTREE })]);
  await act(async () => void fireEvent.click(screen.getByTestId('composer-branch-option-feat/x')));
  expect(checkout).toHaveBeenCalledExactlyOnceWith('feat/x');
});

it('names a worktree by its own session while a delegated agent works there', async () => {
  await openPicker([session('Plans', { worktreePath: WORKTREE }), child({ worktreePath: WORKTREE })], {
    worktreePath: WORKTREE,
    branchName: 'feat/old',
  });
  const row = screen.getByTestId('composer-branch-worktree-feat/old');
  expect(row).toHaveTextContent('Plansfeat/old');
  expect(within(row).getByRole('status', { name: 'Working' })).toBeVisible();
});
