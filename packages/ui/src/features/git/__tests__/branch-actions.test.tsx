/** What each action of the branch menu sends to git, and what it reports back. */
import { screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  BRANCHES,
  click,
  answer,
  confirm,
  get,
  git,
  openFlyout,
  popover,
  query,
  raised,
  raisedWith,
  renderPopover,
  standing,
  type,
  untilIdle,
} from './branch-popover-fixture';
import { pendingCheckout } from '../pending-checkouts';

const chatId = 'chat';
const tracked = { remote: 'upstream', branch: 'team/login', localBranch: 'feat/login', chatId };
const summary = { changes: 3, commits: 2, insertions: 10, deletions: 3 };

beforeEach(() => {
  git.gitPull.mockResolvedValue({ status: 'success', summary });
  git.gitPush.mockResolvedValue({ status: 'success', remote: 'origin', branch: 'main', remoteBranch: 'team/main' });
  git.gitPreviewMerge.mockResolvedValue([]);
  git.gitMerge.mockResolvedValue({ status: 'success', summary });
  git.gitRebase.mockResolvedValue({ status: 'success' });
  git.gitDeleteBranch.mockResolvedValue({ status: 'success' });
});

const dialogs: Record<string, [field: string, value: string, submit: string]> = {
  rename: ['rename-input', 'feat/signup', 'rename-submit'],
  'new-branch-from': ['new-branch-name', 'feat/new', 'new-branch-create'],
};
/** Runs a quick action, or an action of `feat/login`'s flyout through to its dialog's submit. */
function run(action: string) {
  if (query(action)) return click(action);
  openFlyout('feat/login');
  click(`submenu-${action}`);
  if (!dialogs[action]) return;
  const [field, value, submit] = dialogs[action];
  type(field, value);
  click(submit);
}

it.each<[action: string, api: keyof typeof git, args: unknown[], toast: string, loads: number, announced: number]>([
  ['checkout', 'gitCheckout', ['feat/login', chatId], 'Switched to feat/login', 2, 1],
  ['pull', 'gitPull', [tracked], 'Pulled 3 changes', 2, 0],
  ['push', 'gitPush', [{ branch: 'feat/login', chatId }], 'Pushed to origin/team/main', 2, 0],
  ['sync', 'gitPush', [{ branch: 'main', chatId }], 'Pushed to origin/team/main', 2, 0],
  ['merge', 'gitMerge', ['feat/login', chatId], 'Merged feat/login (+10 −3)', 2, 1],
  ['rebase', 'gitRebase', ['feat/login', chatId], 'Rebase complete', 2, 1],
  ['delete', 'gitDeleteBranch', ['feat/login', { remote: false, chatId }], "Deleted branch 'feat/login'", 2, 1],
  ['rename', 'gitRenameBranch', ['feat/login', 'feat/signup', chatId], 'Renamed to feat/signup', 2, 1],
  ['new-branch-from', 'gitCreateBranch', ['feat/new', 'feat/login', chatId], 'Created feat/new', 2, 1],
])(
  '%s calls %s, toasts, reloads the branches and announces a change',
  async (action, api, args, toast, loads, announced) => {
    const onBranchChanged = vi.fn();
    await renderPopover({ onBranchChanged });
    run(action);
    await waitFor(() => expect(raised).toEqual([`success: ${toast}`]));
    await untilIdle();
    expect(git[api]).toHaveBeenCalledExactlyOnceWith(1, 'project', ...args);
    expect(git.getGitBranches).toHaveBeenCalledTimes(loads);
    expect(onBranchChanged).toHaveBeenCalledTimes(announced);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  },
);

const conflict = { status: 'conflict', conflicts: ['a.ts'], message: 'conflict' } as const;
it.each<[action: string, api: 'gitPull' | 'gitMerge', reply: object, toasts: string[]]>([
  ['pull', 'gitPull', { status: 'up-to-date' }, ['info: Already up to date']],
  ['pull', 'gitPull', conflict, ['error: Pull stopped at conflicts']],
  ['merge', 'gitMerge', conflict, []],
])('%s reports what %s answered: %j', async (action, api, reply, toasts) => {
  git[api].mockResolvedValue(reply as never);
  await renderPopover();
  run(action);
  await untilIdle();
  expect(git[api]).toHaveBeenCalledTimes(1);
  expect(raised).toEqual(toasts);
  expect(git.getGitBranches).toHaveBeenCalledTimes(2);
});

it.each([
  ['checkout', 'gitCheckout', 'Couldn’t switch to feat/login'],
  ['pull', 'gitPull', 'Couldn’t pull feat/login'],
  ['push', 'gitPush', 'Couldn’t push feat/login'],
] as const)('keeps one notice while %s fails, and takes it away when it works', async (action, api, notice) => {
  git[api].mockRejectedValueOnce(new Error('timeout')).mockRejectedValueOnce(new Error('timeout'));
  const view = await renderPopover();
  const attempt = async (call: number) => {
    run(action);
    if (action === 'push') view.rerender(popover({ open: false }));
    await waitFor(() => expect(raised).toHaveLength(call));
    view.rerender(popover());
    await screen.findByTestId('git-branch-row-main');
    await untilIdle();
  };
  await attempt(1);
  await attempt(2);
  expect(standing()).toEqual([notice]);
  await attempt(3);
  expect(standing()).toEqual([]);
});

it('refuses to pull a branch that tracks no remote', async () => {
  await renderPopover();
  openFlyout('main');
  click('submenu-pull');
  await untilIdle();
  expect(raised).toEqual(['error: Couldn’t pull main']);
  expect(git.gitPull).not.toHaveBeenCalled();
});

it.each([
  ['checkout', 'gitCheckout'],
  ['merge', 'gitMerge'],
  ['rebase', 'gitRebase'],
] as const)('%s starts at once with uncommitted changes', async (action, api) => {
  git.gitPreviewMerge.mockResolvedValue([]);
  git.getGitStatus.mockResolvedValue([{ path: 'src/a.ts', status: 'M' }]);
  await renderPopover();
  run(action);
  await untilIdle();
  expect(git[api]).toHaveBeenCalledTimes(1);
  expect(confirm).not.toHaveBeenCalled();
});

it('says how many changed files came along, and Switch back returns to the branch before', async () => {
  git.getGitStatus.mockResolvedValue([
    { path: 'src/a.ts', status: 'M' },
    { path: 'new.ts', status: '??' },
  ]);
  const onBranchChanged = vi.fn();
  await renderPopover({ onBranchChanged });
  run('checkout');
  await waitFor(() => expect(raisedWith[0]?.description).toBe('Your 2 changed files came along.'));
  await waitFor(() => expect(onBranchChanged).toHaveBeenCalledTimes(1));
  expect(raisedWith[0]!.action!.label).toBe('Switch back');
  raisedWith[0]!.action!.onClick();
  await waitFor(() => expect(onBranchChanged).toHaveBeenCalledTimes(2));
  expect(git.gitCheckout.mock.calls.map(([, , branch]) => branch)).toEqual(['feat/login', 'main']);
});

const overwrite = (kind: string, by: string, files: string[]) =>
  `error: ${kind} would be overwritten by ${by}:\n${files.map((file) => `\t${file}\n`).join('')}Aborting`;
const TRACKED = 'Your local changes to the following files';
const UNTRACKED = 'The following untracked working tree files';
it.each([
  [
    'checkout',
    'gitCheckout',
    overwrite(TRACKED, 'checkout', ['src/meter.css']),
    'It would overwrite your changes in meter.css. Commit them first.',
  ],
  [
    'merge',
    'gitMerge',
    overwrite(TRACKED, 'merge', ['a.ts', 'b.ts', 'c.ts', 'd.ts']),
    'It would overwrite your changes in a.ts, b.ts, c.ts and 1 more. Commit them first.',
  ],
  [
    'checkout',
    'gitCheckout',
    overwrite(UNTRACKED, 'checkout', ['notes.md']),
    'It would overwrite notes.md, which isn’t in Git yet. Commit or move it first.',
  ],
  [
    'rebase',
    'gitRebase',
    'error: cannot rebase: You have unstaged changes.\nerror: Please commit or stash them.',
    'limits.ts has changes that aren’t committed. Commit them first.',
  ],
] as const)('a refused %s names the file in the way (%s)', async (action, api, message, reason) => {
  git.gitPreviewMerge.mockResolvedValue([]);
  git.getGitStatus.mockResolvedValue([
    { path: 'src/limits.ts', status: ' M' },
    { path: 'new.ts', status: '??' },
  ]);
  git[api].mockRejectedValue(new Error(message));
  await renderPopover();
  run(action);
  await waitFor(() => expect(raised).toHaveLength(1));
  expect(raised[0]).toMatch(/^error: Couldn’t/);
  expect(raisedWith[0]).toMatchObject({ description: reason, details: message });
  await untilIdle();
});

it.each<[string, () => void, boolean]>([
  ['is done', () => {}, true],
  ['fails', () => git.gitCheckout.mockRejectedValue(new Error('index.lock exists')), false],
])('lets a new session wait for a checkout until it %s', async (_how, arrange, switched) => {
  git.getGitStatus.mockResolvedValue([{ path: 'src/a.ts', status: 'M' }]);
  arrange();
  await renderPopover({ chatId: undefined });
  run('checkout');
  const checkout = pendingCheckout('project');
  await untilIdle();
  await expect(checkout).resolves.toBe(switched);
  expect(pendingCheckout('project')).toBeUndefined();
});

const plain = { remote: false, chatId };
it.each([
  ['stops at a declined confirm', [false], [], []],
  [
    'force-deletes an unmerged branch after a second one',
    [true, true],
    [plain, { ...plain, force: true }],
    ["success: Deleted branch 'feat/login'"],
  ],
  ['keeps an unmerged branch when the second is declined', [true, false], [plain], []],
])('delete %s', async (_name, answers, deletes, toasts) => {
  answers.forEach((yes) => confirm.mockImplementationOnce(answer(yes)));
  git.gitDeleteBranch.mockResolvedValueOnce({ status: 'not-merged', message: 'Branch not fully merged' });
  await renderPopover();
  run('delete');
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(answers.length));
  await untilIdle();
  expect(git.gitDeleteBranch.mock.calls.map(([, , branch, options]) => [branch, options])).toEqual(
    deletes.map((options) => ['feat/login', options]),
  );
  expect(raised).toEqual(toasts);
});

it('deletes a remote branch on the remote', async () => {
  await renderPopover();
  openFlyout('origin/main');
  click('submenu-delete');
  await waitFor(() => expect(raised).toEqual(["success: Deleted remote branch 'origin/main'"]));
  expect(git.gitDeleteBranch).toHaveBeenCalledExactlyOnceWith(1, 'project', 'origin/main', { remote: true, chatId });
});

// The session may have run in the deleted worktree, so its branch list can no longer load.
it.each<[name: string, branchKept: boolean, toasts: string[]]>([
  ['with its branch', false, ["success: Deleted worktree 'wt-dir'"]],
  ['keeping a branch that moved', true, ["success: Deleted worktree 'wt-dir'", 'warning: Kept branch topic']],
])('deletes a worktree %s, without a failed reload toast', async (_name, branchKept, toasts) => {
  git.deleteWorktree.mockResolvedValue({ branchKept });
  await renderPopover();
  git.getGitBranches.mockRejectedValue(new Error('scope unavailable'));
  openFlyout('topic');
  click('submenu-delete-worktree');
  await waitFor(() => expect(git.getGitBranches).toHaveBeenCalledTimes(2));
  await untilIdle();
  expect(raised).toEqual(toasts);
  expect(git.deleteWorktree).toHaveBeenCalledExactlyOnceWith(1, 'project', '/wt/wt-dir', 'topic', undefined, chatId);
});

it('threads the selected linked folder to git reads, branch actions and worktree deletes', async () => {
  git.deleteWorktree.mockResolvedValue({ branchKept: false });
  const folder = '/src/layout-print';
  await renderPopover({ chatId: undefined, folder });
  expect(git.getGitBranches).toHaveBeenCalledWith(1, 'project', { folder });
  expect(git.getGitStatus).toHaveBeenCalledWith(1, 'project', { folder });

  run('checkout');
  await waitFor(() => expect(raised).toEqual(['success: Switched to feat/login']));
  await untilIdle();
  expect(git.gitCheckout).toHaveBeenCalledExactlyOnceWith(1, 'project', 'feat/login', { folder });

  openFlyout('topic');
  click('submenu-delete-worktree');
  await waitFor(() => expect(git.deleteWorktree).toHaveBeenCalledTimes(1));
  await untilIdle();
  expect(git.deleteWorktree).toHaveBeenCalledExactlyOnceWith(1, 'project', '/wt/wt-dir', 'topic', undefined, {
    folder,
  });
});

it('closes the new-branch dialog on cancel, and keeps it open when git refuses the branch', async () => {
  git.gitCreateBranch.mockRejectedValue(new Error('Permission denied'));
  const onBranchChanged = vi.fn();
  await renderPopover({ onBranchChanged });
  click('new-branch');
  expect(get('new-branch-dialog')).toBeInTheDocument();
  click('new-branch-cancel');
  expect(query('new-branch-dialog')).not.toBeInTheDocument();
  expect(get('branch-search')).toBeInTheDocument();

  run('new-branch-from');
  expect(await screen.findByRole('alert')).toHaveTextContent('Permission denied');
  expect(get('new-branch-create')).toBeEnabled();
  await untilIdle();
  expect(get('new-branch-dialog')).toBeInTheDocument();
  expect(onBranchChanged).not.toHaveBeenCalled();
});

it('turns the search into an editable name and explains the switch', async () => {
  await renderPopover();
  type('branch-search', 'fix menu');
  click('new-branch');
  expect(get('new-branch-name')).toHaveValue('fix-menu');
  expect(get('new-branch-dialog')).toHaveTextContent('This folder switches to it at once.');
});

it('names the clashing files and the branch that deleted one, and leaves the merge to the agent', async () => {
  const agentComposer = { put: vi.fn(), focus: vi.fn() };
  git.gitPreviewMerge.mockResolvedValue([
    { path: '.github/workflows/ci.yml', status: 'UU' },
    { path: 'src/quota.ts', status: 'DU' },
    { path: 'src/usage.ts', status: 'UD' },
  ]);
  await renderPopover({ agentComposer });
  run('merge');
  expect(await screen.findByTestId('git-merge-preview')).toHaveTextContent(
    'ci.yml.github/workflowsquota.tssrcdeleted in mainusage.tssrcdeleted in feat/login',
  );
  click('merge-ask');
  expect(agentComposer.put).toHaveBeenCalledWith(
    expect.stringMatching(/^Merge feat\/login into main[^]*- src\/quota.ts/),
  );
  expect(git.gitMerge).not.toHaveBeenCalled();
});

it('shows actual conflicts after the menu has closed, only after choosing to merge', async () => {
  git.gitPreviewMerge.mockResolvedValue([{ path: 'a.ts', status: 'UU' }]);
  const view = await renderPopover();
  run('merge');
  view.rerender(popover({ open: false }));
  await screen.findByTestId('git-merge-preview');
  expect(git.gitMerge).not.toHaveBeenCalled();
  git.getGitStatus.mockResolvedValue([{ path: 'a.ts', status: 'UU' }]);
  const operationBranches = { from: 'feat/login', into: 'main' };
  git.getGitBranches.mockResolvedValue({ ...BRANCHES, activeOperation: 'merge', operationBranches });
  click('merge-resolve');
  expect(await screen.findByTestId('git-conflict-view')).toHaveTextContent('Merging feat/login into main');
  expect(get('conflict-file-a.ts')).toBeEnabled();
});

it('checks the fetched upstream for conflicts before a divergent pull', async () => {
  git.getGitBranches.mockResolvedValue({
    ...BRANCHES,
    local: [{ name: 'main', current: true, tracking: 'origin/main', behind: 2, ahead: 1 }],
  });
  git.gitPreviewMerge.mockResolvedValue([{ path: 'a.ts', status: 'UU' }]);
  await renderPopover();
  click('sync');
  expect(await screen.findByTestId('git-merge-preview')).toHaveTextContent('Merge this branch into main?origin/main');
  click('merge-cancel');
  expect(git.gitPull).not.toHaveBeenCalled();
  expect(git.gitMerge).not.toHaveBeenCalled();
});

it.each([
  [true, 1],
  [false, 0],
])('offers to merge without a check when the check itself fails: %s', async (agreed, merges) => {
  git.gitPreviewMerge.mockRejectedValue(new Error('git 2.38 or newer is needed'));
  confirm.mockResolvedValue(agreed);
  await renderPopover();
  run('merge');
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  await untilIdle();
  expect(confirm).toHaveBeenCalledWith(
    expect.objectContaining({
      body: expect.stringContaining('git 2.38 or newer is needed.'),
      confirmLabel: 'Merge anyway',
    }),
  );
  expect(git.gitMerge).toHaveBeenCalledTimes(merges);
});

it('keeps the rename form open with the reason when git refuses the name', async () => {
  git.gitRenameBranch.mockRejectedValueOnce(new Error('fatal: a branch named feat/signup already exists'));
  await renderPopover();
  run('rename');
  expect(await screen.findByRole('alert')).toHaveTextContent('a branch named feat/signup already exists');
  expect(get('rename-input')).toHaveValue('feat/signup');
  expect(raised).toEqual([]);
});
