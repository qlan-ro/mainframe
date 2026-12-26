/** What the branch menu shows: the list, each branch's flyout, the conflict dialog and the trigger. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import {
  BRANCHES,
  click,
  confirm,
  get,
  git,
  newSession,
  openFlyout,
  popover,
  query,
  raised,
  renderPopover,
  type,
} from './branch-popover-fixture';
// After the fixture, whose mocks it needs.
import { ConflictView } from '../ConflictView';

const list = () =>
  [...get('branch-list').querySelectorAll('[data-testid^="git-branch-row-"]')].map((node) =>
    (node as HTMLElement).dataset.testid!.replace(/^git-(branch-)?/, ''),
  );

it('orders branches by latest commit with the current one first, and narrows local and remote ones by a case-blind search', async () => {
  const local = ['main', 'feat', 'feat/a', 'fix/b', 'feat/c'].map((name) => ({ name, current: name === 'main' }));
  git.getGitBranches.mockResolvedValue({
    ...BRANCHES,
    local: [
      ...local.map((b, lastCommitAt) => ({ ...b, lastCommitAt })),
      { name: 'feat/wt', current: false, worktree: 'wt-dir' },
    ],
    remote: ['origin/main', 'origin/feat'],
  });
  await renderPopover();
  const tree = ['row-main', 'row-feat/c', 'row-fix/b', 'row-feat/a', 'row-feat'];
  const worktree = ['row-feat/wt'];
  expect(list()).toEqual([...tree, ...worktree]);

  // Real keystrokes: the menu's typeahead must not take them.
  await userEvent.type(get('branch-search'), 'FEAT');
  const matches = tree.filter((name) => name.includes('feat'));
  expect(list()).toEqual([...matches, ...worktree, 'row-origin/feat']);

  type('branch-search', 'zzz');
  expect(list()).toEqual([]);
  expect(get('branch-list')).toHaveTextContent('No matching branches');
});

it.each([
  ['feat/login', 'new-branch-from checkout pull push merge rebase rename delete', '', ''],
  ['main', 'new-branch-from pull push rename', 'checkout merge rebase delete', ''],
  ['topic', 'new-session new-branch-from push merge rebase', '', ' delete-worktree'],
  ['origin/main', 'checkout new-branch-from merge rebase delete', '', ''],
])('offers %s "%s", disables "%s", and offers worktree actions%s', async (branch, on, off, worktree) => {
  await renderPopover();
  openFlyout(branch);
  const items = (selector: string) =>
    [...get('submenu').querySelectorAll<HTMLElement>(`[role=menuitem]${selector}`)]
      .map((item) => item.dataset.testid!.replace('git-submenu-', ''))
      .join(' ');
  expect(items(':not([aria-disabled])')).toBe(on + worktree);
  expect(items('[aria-disabled=true]')).toBe(off);
});

it('opens on the search, from where Down goes to the first action', async () => {
  await renderPopover();
  expect(get('branch-search')).toHaveFocus();
  await userEvent.keyboard('{ArrowDown}');
  expect(get('new-branch')).toHaveFocus();
});

it('says which branches are not pushed and how far others are apart, and nothing for one in sync', async () => {
  const [main, login, topic] = BRANCHES.local;
  const local = [
    { ...main!, tracking: 'origin/main', ahead: 0, behind: 0 },
    { ...login!, ahead: 2, behind: 1 },
    topic!,
  ];
  git.getGitBranches.mockResolvedValue({ ...BRANCHES, local });
  await renderPopover();
  const texts = ['main', 'feat/login', 'topic'].map((name) => get(`branch-row-${name}`).textContent);
  expect(texts).toEqual(['main', 'feat/login21', 'topicNo sessionnot pushed']);
});

it('shows how old each branch is, and how many branches are only on the remote', async () => {
  const day = 86_400;
  const [main, login] = BRANCHES.local;
  const lastCommitAt = Math.floor(Date.now() / 1000) - 3 * day;
  git.getGitBranches.mockResolvedValue({
    ...BRANCHES,
    local: [{ ...main!, lastCommitAt }, login!],
    remote: ['origin/main', 'upstream/team/login', 'origin/release', 'origin/next'],
  });
  await renderPopover();
  expect(get('branch-list')).toHaveTextContent(/^main.*3d.*2 more on origin\. Search to find them\.$/);
  type('branch-search', 'release');
  expect(get('branch-row-origin/release')).toBeInTheDocument();
  expect(get('branch-list')).not.toHaveTextContent('more on origin');
});

it.each([
  [{ tracking: undefined }, 'Publish mainNot pushed yet'],
  [{ ahead: 1 }, 'Push 1 commitmain'],
  [{ behind: 3 }, 'Pull 3 commitsmain'],
  [{ behind: 3, ahead: 2 }, 'Pull 3 commitsMerges them with your 2 on main'],
  [{}, 'Up to datemain'],
])('says what the next step with the current branch does: %j', async (state, shown) => {
  const local = [{ name: 'main', current: true, tracking: 'origin/main', ...state }];
  git.getGitBranches.mockResolvedValue({ ...BRANCHES, local });
  await renderPopover();
  await waitFor(() => expect(get('sync')).toHaveTextContent(shown));
});

it('names both branches of a rebase that stopped, and the one a file was deleted in', async () => {
  const operationBranches = { from: 'fix/quota', into: 'main' };
  git.getGitStatus.mockResolvedValue([
    { path: 'a.ts', status: 'UU' },
    { path: 'b.ts', status: 'DU' },
    { path: 'c.ts', status: 'UD' },
  ]);
  git.getGitBranches.mockResolvedValue({ ...BRANCHES, activeOperation: 'rebase', operationBranches });
  render(popover());
  expect(await screen.findByTestId('git-conflict-view')).toHaveTextContent('Rebasing fix/quota onto main');
  expect(['a', 'b', 'c'].map((name) => get(`conflict-file-${name}.ts`).textContent)).toEqual([
    'a.ts',
    'b.tsdeleted in main',
    'c.tsdeleted in fix/quota',
  ]);
});

it.each([['main', 'checkout merge rebase delete', 'This is the current branch']])(
  'says why actions of %s are unavailable',
  async (branch, actions, reason) => {
    await renderPopover();
    openFlyout(branch);
    for (const action of actions.split(' ')) expect(get(`submenu-${action}`)).toHaveTextContent(reason);
    expect(get('submenu-push')).toHaveTextContent(/^Push$/);
  },
);

it('keeps the list beside an open flyout, and moves the flyout to the branch clicked next', async () => {
  await renderPopover();
  click('branch-actions-feat/login');
  expect(get('submenu')).toBeInTheDocument();
  expect(get('branch-search')).toBeInTheDocument();
  expect(get('branch-actions-feat/login')).toHaveAttribute('data-state', 'open');
  expect(get('branch-actions-main')).toHaveAttribute('data-state', 'closed');

  // The old row's `closed` flip rides Radix's pointer-grace polygon, which jsdom's zero rects make degenerate.
  click('branch-actions-main');
  expect(get('branch-actions-main')).toHaveAttribute('data-state', 'open');
});

it.each([
  ['Merge / rebase conflicts', undefined, ['src/a.ts', 'src/b.ts']],
  ['Merge conflicts', 'merge', ['src/a.ts']],
  ['Rebase conflicts', 'rebase', ['src/a.ts']],
  ['Merge in progress', 'merge', []],
  ['Rebase in progress', 'rebase', []],
] as const)('swaps the menu for "%s", and closes it after an abort', async (header, activeOperation, files) => {
  const status = ['UU', 'AA'].map((code, index) => ({ path: files[index]!, status: code })).filter(({ path }) => path);
  git.getGitStatus.mockResolvedValueOnce([...status, { path: 'src/edited.ts', status: 'M' }]);
  git.getGitBranches.mockResolvedValueOnce({ ...BRANCHES, activeOperation });
  const onOpenChange = vi.fn();
  render(popover({ onOpenChange }));
  expect(await screen.findByTestId('git-conflict-view')).toHaveTextContent(header);
  expect(
    screen.queryAllByTestId(/^git-conflict-file-/).map((file) => file.querySelector('[title]')?.getAttribute('title')),
  ).toEqual(files);
  expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);

  expect(get('conflict-abort')).not.toHaveFocus();
  expect(get('conflict-abort')).toHaveTextContent(activeOperation ? `Abort ${activeOperation}` : 'Abort');

  confirm.mockResolvedValueOnce(false);
  click('conflict-abort');
  await act(async () => {});
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(git.gitAbort).not.toHaveBeenCalled();
  expect(get('conflict-view')).toBeInTheDocument();

  click('conflict-abort');
  await waitFor(() => expect(query('conflict-view')).not.toBeInTheDocument());
  expect(git.gitAbort).toHaveBeenCalledExactlyOnceWith(1, 'project', 'chat');
  expect(raised).toEqual(['success: Aborted']);
});

it.each([
  ['git refuses to abort', new Error('index.lock exists'), 'error: index.lock exists', true],
  ['nothing was left to abort', { aborted: false }, 'info: No merge or rebase in progress', false],
])('does not claim an abort when %s', async (_name, reply, toast, stays) => {
  if (reply instanceof Error) git.gitAbort.mockRejectedValue(reply);
  else git.gitAbort.mockResolvedValue(reply);
  git.getGitBranches.mockResolvedValueOnce({ ...BRANCHES, activeOperation: 'merge' });
  render(popover());
  await screen.findByTestId('git-conflict-view');
  click('conflict-abort');
  await waitFor(() => expect(raised).toEqual([toast]));
  await waitFor(() => expect(Boolean(query('conflict-view'))).toBe(stays));
});

it.each([
  [undefined, 'Resolve the conflicts in these files:', 'then stage the files'],
  ['merge', 'Resolve the merge conflicts in these files:', 'then complete the merge'],
  ['rebase', 'Resolve the rebase conflicts in these files:', 'then continue the rebase'],
] as const)(
  'hands the files of a %s conflict to the agent’s composer, and closes',
  async (activeOperation, asks, ends) => {
    git.getGitStatus.mockResolvedValueOnce([
      { path: 'src/a.ts', status: 'UU' },
      { path: 'src/edited.ts', status: 'M' },
      { path: 'src/b.ts', status: 'AA' },
    ]);
    git.getGitBranches.mockResolvedValueOnce({ ...BRANCHES, activeOperation });
    const agentComposer = { put: vi.fn(), focus: vi.fn() };
    render(popover({ agentComposer }));
    await screen.findByTestId('git-conflict-view');
    const buttons = within(get('conflict-view')).getAllByRole('button');
    expect(
      buttons
        .filter((button) => !button.dataset.testid?.startsWith('git-conflict-file-'))
        .map((button) => [button.textContent, button.dataset.variant]),
    ).toEqual([
      [activeOperation ? `Abort ${activeOperation}` : 'Abort', 'outline'],
      ['Ask agent to resolve', 'default'],
    ]);

    click('conflict-ask-agent');
    await waitFor(() => expect(query('conflict-view')).not.toBeInTheDocument());
    const [message] = agentComposer.put.mock.calls[0]!;
    expect(message).toContain(`${asks}\n\n- \`src/a.ts\`\n- \`src/b.ts\`\n\n`);
    expect(message).toContain(ends);
    await waitFor(() => expect(agentComposer.focus).toHaveBeenCalledTimes(1));
    expect(git.gitAbort).not.toHaveBeenCalled();
  },
);

it.each([
  ['merge', 'Finish it in Review'],
  ['rebase', 'Continue it in Review'],
] as const)('points at Review to end a %s with no conflicts left', async (activeOperation, way) => {
  git.getGitBranches.mockResolvedValueOnce({ ...BRANCHES, activeOperation });
  render(popover());
  expect(await screen.findByTestId('git-conflict-view')).toHaveTextContent(way);
});

it.each([
  ['merge', 'mark them with git add and commit.'],
  ['rebase', 'mark them with git add and continue the rebase.'],
] as const)('says how to end a %s when no open session works in the folder', async (activeOperation, way) => {
  git.getGitStatus.mockResolvedValueOnce([{ path: 'src/a.ts', status: 'UU' }]);
  git.getGitBranches.mockResolvedValueOnce({ ...BRANCHES, activeOperation });
  render(popover());
  expect(await screen.findByTestId('git-conflict-view')).toHaveTextContent('No session is open in this folder.');
  expect(get('conflict-view')).toHaveTextContent(way);
  expect(query('conflict-ask-agent')).not.toBeInTheDocument();
  expect(get('conflict-abort')).toBeEnabled();
});

it('refuses a second abort while one is running', () => {
  render(<ConflictView conflictFiles={[]} activeOperation="merge" onAbort={vi.fn()} aborting />);
  click('conflict-abort');
  expect(confirm).not.toHaveBeenCalled();
  expect(get('conflict-abort')).toHaveTextContent('Aborting…');
});

it('labels its trigger with a tooltip, and tells it whether the menu is open', async () => {
  // The expanded state only reaches the button while Hint wraps the menu trigger, not the other way round.
  const trigger = { triggerLabel: 'Switch branch', children: <button>main</button> };
  const { rerender } = render(popover({ ...trigger, open: false }));
  const button = screen.getByRole('button', { name: 'main' });
  await userEvent.hover(button);
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Switch branch');
  expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(query('branch-popover')).not.toBeInTheDocument();
  expect(git.getGitBranches).not.toHaveBeenCalled();

  rerender(popover(trigger));
  await screen.findByTestId('git-branch-row-main');
  expect(button).toHaveAttribute('aria-expanded', 'true');
});

it('does not let a stale first-open response overwrite a fresher reopen', async () => {
  const only = (name: string) => ({ ...BRANCHES, local: [{ name, current: false }] });
  let resolveFirst!: (stale: typeof BRANCHES) => void;
  git.getGitBranches.mockReturnValueOnce(new Promise((resolve) => (resolveFirst = resolve)));
  const { rerender } = render(popover());
  await waitFor(() => expect(git.getGitBranches).toHaveBeenCalledTimes(1));
  rerender(popover({ open: false }));
  git.getGitBranches.mockResolvedValueOnce(only('fresh'));
  rerender(popover());
  await screen.findByTestId('git-branch-row-fresh');

  await act(async () => resolveFirst(only('stale')));
  expect(get('branch-row-fresh')).toBeInTheDocument();
  expect(query('branch-row-stale')).not.toBeInTheDocument();
});

it('switches to the first search match on Enter without opening a flyout', async () => {
  await renderPopover();
  await userEvent.type(get('branch-search'), 'login{Enter}');
  await waitFor(() => expect(git.gitCheckout).toHaveBeenCalledWith(1, 'project', 'feat/login', 'chat'));
  expect(query('submenu')).toBeNull();
});

it('keeps a failed fetch in the sync row and offers the next step after retry', async () => {
  git.gitFetch.mockRejectedValueOnce(new Error('offline'));
  git.getGitBranches.mockResolvedValue({
    ...BRANCHES,
    local: [{ name: 'main', current: true, tracking: 'origin/main', behind: 2, ahead: 0 }],
  });
  await renderPopover();
  expect(get('sync')).toHaveTextContent('Retry');
  click('sync');
  await waitFor(() => expect(get('sync')).toHaveTextContent('Pull 2 commits'));
  git.gitPull.mockResolvedValue({ status: 'up-to-date' });
  click('sync');
  await waitFor(() => expect(raised).toEqual(['info: Already up to date']));
});

it('starts a new session when the worktree has none', async () => {
  await renderPopover();
  click('branch-row-topic');
  expect(newSession).toHaveBeenCalledWith('wt-dir', 'topic');
});
