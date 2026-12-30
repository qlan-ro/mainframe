import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { DraftCfg } from '@/features/sessions/runtime/draft-config';

const { git, checkout, patch, abandon, branchActionsArgs, popoverFolder } = vi.hoisted(() => ({
  git: { getGitBranch: vi.fn(), getGitBranches: vi.fn(), getProjectWorktrees: vi.fn() },
  checkout: vi.fn(),
  patch: vi.fn(),
  abandon: vi.fn(),
  branchActionsArgs: vi.fn(),
  popoverFolder: vi.fn(),
}));
vi.mock('@/features/sessions/runtime/use-thread-items', () => ({ useThreadItems: () => [] }));
vi.mock('@/lib/api/git', () => git);
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/sessions/runtime/draft-config', async (load) => ({
  ...(await load<typeof import('@/features/sessions/runtime/draft-config')>()),
  patchDraftConfig: (...a: unknown[]) => patch(...a),
}));
vi.mock('@/features/sessions/runtime/new-thread-coordinator', () => ({
  abandonCreateForLocal: (...a: unknown[]) => abandon(...a),
  isCreatePending: () => false,
}));
vi.mock('../../thread-composer', () => ({ useThreadComposer: () => vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: { info: vi.fn(), error: vi.fn() } }));
vi.mock('@/features/git/use-branch-actions', () => ({
  useBranchActions: (args: unknown) => {
    branchActionsArgs(args);
    return { handleCheckout: checkout };
  },
}));
vi.mock('@/features/git/BranchPopover', () => ({
  BranchPopover: ({ open, folder, agentComposer }: { open: boolean; folder?: string; agentComposer?: object }) => {
    popoverFolder(folder);
    return open ? (
      <div data-testid="git-branch-popover" data-folder={folder ?? ''} data-agent={agentComposer != null} />
    ) : null;
  },
}));

import { useProjectsStore } from '@/store/projects';
import type { Project } from '@qlan-ro/mainframe-types';
import { draftItemsOf, useDraftContent } from '../../draft-content/draft-content-store';
import { DraftBranchPicker } from '../DraftBranchPicker';
import { projectBranchKey, useProjectBranches } from '../project-branches';

const NONE = { worktreePath: undefined, branchName: undefined, pendingWorktree: undefined, temporary: false };
const PENDING = { pendingWorktree: { baseBranch: 'main', branchName: 'mine' } };
const ATTACHED = { worktreePath: '/repo/.worktrees/old', branchName: 'feat/old' };
const NOTE = { kind: 'code', filePath: 'a', startLine: 1, endLine: 1, lineContent: 'a', note: 'n' } as const;

const picker = (draft: Partial<DraftCfg> = {}, projectId = 'p1') => (
  <TooltipProvider>
    <DraftBranchPicker localId="local-1" projectId={projectId} draft={{ projectId, adapterId: 'claude', ...draft }} />
  </TooltipProvider>
);
const trigger = () => screen.getByTestId('composer-branch-picker');
async function openPicker(draft?: Partial<DraftCfg>) {
  const app = render(picker(draft));
  fireEvent.click(trigger());
  await act(async () => {});
  return app;
}
const rows = (selector: string) =>
  [...screen.getByTestId('composer-branch-menu').querySelectorAll<HTMLElement>(selector)].map(
    (row) => row.dataset.testid ?? row.textContent,
  );
const pick = (option: string) => fireEvent.click(screen.getByTestId(`composer-${option}`));
const branches = (current: string, ...names: string[]) => ({ current, local: names.map((name) => ({ name })) });
const knownBranch = () => useProjectBranches.getState().byProject[projectBranchKey('p1', '/repo')];

beforeEach(() => {
  vi.resetAllMocks();
  useProjectsStore.setState({ projects: [{ id: 'p1', path: '/repo', name: 'repo' } as Project], listed: true });
  useProjectBranches.setState({ byProject: {} });
  useDraftContent.setState({ byThread: {} });
  useDraftContent.getState().add('local-1', [NOTE]);
  checkout.mockResolvedValue(true);
  git.getGitBranch.mockResolvedValue({ branch: 'main' });
  git.getGitBranches.mockResolvedValue(branches('main', 'main', 'feat/x', 'session-2'));
  git.getProjectWorktrees.mockResolvedValue([
    { path: '/repo/.worktrees/old', branch: 'refs/heads/feat/old' },
    { path: '/repo/.worktrees/loose', branch: null },
  ]);
});

it('lists only the branches for your folder, and shares the current branch it found', async () => {
  git.getGitBranch.mockReturnValue(new Promise(() => {}));
  git.getGitBranches.mockResolvedValue(branches('feat/x', 'main', 'feat/x'));
  await openPicker();
  expect(rows('[cmdk-item], [cmdk-group-heading]')).toEqual([
    'Switch your folder to a local branch',
    'composer-branch-option-feat/x',
    'composer-branch-option-main',
    'composer-branch-manage',
  ]);
  expect(knownBranch()).toBe('feat/x');
  expect(trigger()).toHaveTextContent('feat/x');

  pick('branch-manage');
  expect(screen.getByTestId('git-branch-popover')).toBeInTheDocument();
});

it('still leaves out the project checkout if the worktree list ever includes it', async () => {
  git.getProjectWorktrees.mockResolvedValue([
    { path: '/repo', branch: 'refs/heads/main' },
    { path: '/repo/.worktrees/old', branch: 'refs/heads/feat/old' },
  ]);
  await openPicker(PENDING);
  expect(rows('[data-testid^="composer-branch-worktree-"]')).toEqual(['composer-branch-worktree-feat/old']);
});

it.each<[string, Partial<DraftCfg>, string[]]>([
  ['Your folder · main', {}, ['branch-option-main']],
  ['Temporary', { temporary: true }, []],
  ['New worktree mine from main', { ...PENDING, temporary: true }, ['branch-option-main']],
  ['feat/old worktree', ATTACHED, ['branch-worktree-feat/old']],
  ['detached worktree', { worktreePath: '/repo/.worktrees/loose' }, ['branch-worktree-loose (detached)']],
])('says where the session runs, %s, and checks it in the menu', async (text, draft, checked) => {
  await openPicker(draft);
  expect(trigger().textContent).toBe(text);
  expect(rows('[data-checked="true"]')).toEqual(checked.map((option) => `composer-${option}`));
});

it.each<[string, Partial<DraftCfg>, Partial<DraftCfg>, number]>([
  ['branch-new-worktree', {}, { pendingWorktree: { baseBranch: 'main', branchName: 'session-1' } }, 0],
  ['branch-worktree-feat/old', PENDING, ATTACHED, 0],
  ['temporary-toggle', {}, { temporary: true }, 1],
  ['temporary-toggle', PENDING, { temporary: true }, 0],
  ['branch-local', { temporary: true }, {}, 1],
  ['branch-local', PENDING, {}, 0],
  ['branch-option-feat/x', PENDING, { pendingWorktree: { baseBranch: 'feat/x', branchName: 'mine' } }, 1],
])('picking %s on %j moves the draft to %j', async (option, draft, next, notes) => {
  await openPicker(draft);
  pick(option);
  expect(abandon).toHaveBeenCalledExactlyOnceWith('local-1');
  expect(patch).toHaveBeenCalledExactlyOnceWith('local-1', { ...NONE, ...next });
  expect(draftItemsOf('local-1')).toHaveLength(notes);
  expect(checkout).not.toHaveBeenCalled();
});

it.each<[string, Partial<DraftCfg>, boolean]>([
  ['this checkout', {}, true],
  ['this checkout, for a while', { temporary: true }, true],
  ['a new worktree', PENDING, false],
  ['another worktree', ATTACHED, false],
])('lets the branch menu hand conflicts to a session that will run in %s: %j', async (_where, draft, offered) => {
  await openPicker(draft);
  pick('branch-manage');
  expect(screen.getByTestId('git-branch-popover').dataset.agent).toBe(String(offered));
});

it('disables detached-HEAD worktrees and says why in the row', async () => {
  await openPicker(PENDING);
  const detached = screen.getByTestId('composer-branch-worktree-loose (detached)');
  expect(detached).toHaveAttribute('data-disabled', 'true');
  expect(detached).toHaveAttribute('aria-disabled', 'true');
  expect(detached).toHaveTextContent('Detached HEAD. Check out a branch.');
  fireEvent.click(detached);
  expect(patch).not.toHaveBeenCalled();
});

it('suggests a name no branch or existing worktree folder has for a new worktree', async () => {
  git.getGitBranches.mockResolvedValue(branches('main', 'main', 'session-1', 'feat/renamed'));
  git.getProjectWorktrees.mockResolvedValue([
    { path: '/repo/.worktrees/session-2', branch: 'refs/heads/feat/renamed' },
  ]);
  await openPicker();
  pick('branch-new-worktree');
  expect(patch.mock.lastCall?.[1].pendingWorktree.branchName).toBe('session-3');
});

it('checks out another branch in place, and not the one already there', async () => {
  await openPicker();
  pick('branch-option-main');
  expect(checkout).not.toHaveBeenCalled();
  fireEvent.click(trigger());
  fireEvent.click(await screen.findByTestId('composer-branch-option-feat/x'));
  expect(checkout).toHaveBeenCalledExactlyOnceWith('feat/x');
  expect(draftItemsOf('local-1')).toHaveLength(1);
});

it('keeps the selected base and only changes the pending name on a valid pick', async () => {
  await openPicker({ pendingWorktree: { baseBranch: 'feat/x', branchName: 'mine' } });
  const search = screen.getByTestId('composer-branch-search');
  fireEvent.change(search, { target: { value: 'a..b' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(patch).not.toHaveBeenCalled();
  fireEvent.change(search, { target: { value: 'fix/navigation' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  const pendingWorktree = { baseBranch: 'feat/x', branchName: 'fix/navigation' };
  expect(patch).toHaveBeenCalledExactlyOnceWith('local-1', { ...NONE, pendingWorktree });
  expect(checkout).not.toHaveBeenCalled();
});

it('says why the branches could not be read and disallows worktree creation', async () => {
  git.getGitBranches.mockRejectedValue(new Error('not a git repository'));
  render(picker());
  fireEvent.click(trigger());
  expect(await screen.findByText(/not a git repository/)).toBeInTheDocument();
  expect(screen.getByTestId('composer-branch-new-worktree')).toBeDisabled();
  expect(screen.getByTestId('composer-branch-manage')).toHaveAttribute('aria-disabled', 'true');
  pick('branch-new-worktree');
  expect(patch).not.toHaveBeenCalled();
  pick('temporary-toggle');
  expect(patch).toHaveBeenCalledExactlyOnceWith('local-1', { ...NONE, temporary: true });
});

it('ignores a branch menu response from the previous daemon', async () => {
  const original = getActiveDaemon();
  let answer!: (result: object) => void;
  git.getGitBranches.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  render(picker());
  await act(async () => {});
  fireEvent.click(trigger());
  try {
    setActiveDaemon({ ...original, id: 'another-daemon' });
    await act(async () => answer(branches('stale', 'stale')));
    expect(screen.queryByTestId('composer-branch-option-stale')).toBeNull();
    expect(knownBranch()).toBe('main');
  } finally {
    setActiveDaemon(original);
  }
});

it('hides loaded branch options immediately when the project changes', async () => {
  const app = await openPicker();
  git.getGitBranches.mockReturnValueOnce(new Promise(() => {}));
  app.rerender(picker({}, 'p2'));
  expect(screen.queryByTestId('composer-branch-option-main')).toBeNull();
  await act(async () => {});
});

it('uses the selected linked folder for branch reads, branch actions and worktrees', async () => {
  useProjectsStore.setState({
    projects: [{ id: 'p1', name: 'Layout', path: '/src/layout-site', kind: 'named', createdAt: '', lastOpenedAt: '' }],
    listed: true,
  });
  git.getGitBranch.mockImplementation((_port: number, _id: string, scope?: { folder?: string }) =>
    Promise.resolve({ branch: scope?.folder === '/src/layout-print' ? 'layout-print' : 'layout-site' }),
  );
  git.getGitBranches.mockImplementation((_port: number, _id: string, scope?: { folder?: string }) =>
    Promise.resolve(
      scope?.folder === '/src/layout-print'
        ? branches('layout-print', 'layout-print', 'feat/print')
        : branches('layout-site', 'layout-site'),
    ),
  );
  git.getProjectWorktrees.mockImplementation((_port: number, _id: string, scope?: { folder?: string }) =>
    Promise.resolve(
      scope?.folder === '/src/layout-print'
        ? [{ path: '/src/layout-print/.worktrees/wt-p', branch: 'refs/heads/wt/print' }]
        : [{ path: '/src/layout-site/.worktrees/wt-s', branch: 'refs/heads/wt/site' }],
    ),
  );

  const app = render(picker({ boundProjectPath: '/src/layout-site' }));
  await act(async () => {});
  expect(trigger()).toHaveTextContent('layout-site');

  app.rerender(picker({ boundProjectPath: '/src/layout-print', ...PENDING }));
  fireEvent.click(trigger());
  expect(await screen.findByTestId('composer-branch-option-layout-print')).toBeInTheDocument();
  expect(screen.queryByTestId('composer-branch-option-layout-site')).toBeNull();
  expect(screen.getByTestId('composer-branch-worktree-wt/print')).toBeInTheDocument();
  expect(screen.queryByTestId('composer-branch-worktree-wt/site')).toBeNull();
  app.rerender(picker({ boundProjectPath: '/src/layout-print' }));
  expect(trigger()).toHaveTextContent('layout-print');
  expect(branchActionsArgs).toHaveBeenLastCalledWith(
    expect.objectContaining({ port: 31415, projectId: 'p1', folder: '/src/layout-print' }),
  );
  expect(popoverFolder).toHaveBeenLastCalledWith('/src/layout-print');
  expect(useProjectBranches.getState().byProject[projectBranchKey('p1', '/src/layout-print')]).toBe('layout-print');
});

it('offers a checked-out branch only as a worktree unless choosing a base', async () => {
  git.getGitBranches.mockResolvedValue(branches('main', 'main', 'feat/old'));
  const app = await openPicker();
  expect(screen.queryByTestId('composer-branch-option-feat/old')).toBeNull();
  fireEvent.change(screen.getByTestId('composer-branch-search'), { target: { value: 'old' } });
  expect(screen.getByTestId('composer-branch-worktree-feat/old')).toBeVisible();
  app.rerender(picker(PENDING));
  expect(screen.getByTestId('composer-branch-option-feat/old')).toBeVisible();
});

it('opens an exact worktree match instead of switching to a similar local branch', async () => {
  git.getGitBranches.mockResolvedValue(branches('main', 'main', 'feat/old', 'feat/older'));
  await openPicker();
  const search = screen.getByTestId('composer-branch-search');
  fireEvent.change(search, { target: { value: 'feat/old' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(checkout).not.toHaveBeenCalled();
  expect(patch).toHaveBeenCalledExactlyOnceWith('local-1', { ...NONE, ...ATTACHED });
});
