/** What the branch menu shows: the list, each branch's flyout and the trigger. */
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import {
  BRANCHES,
  click,
  get,
  git,
  newSession,
  openFlyout,
  popover,
  query,
  raised,
  renderPopover,
  threads,
  type,
} from './branch-popover-fixture';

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
  expect(texts).toEqual(['main', 'feat/login21', 'topicNo session·not pushed']);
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
  [{ tracking: undefined }, 'Publish mainNot on origin yet'],
  [{ ahead: 1 }, 'Push 1 commitmain, checked just now'],
  [{ behind: 3 }, 'Pull 3 commitsmain, checked just now'],
  [{ behind: 3, ahead: 2 }, 'Pull 3 commitsMerges them with your 2 on main'],
  [{}, 'Up to datemain, checked just now'],
])('says what the next step with the current branch does: %j', async (state, shown) => {
  const local = [{ name: 'main', current: true, tracking: 'origin/main', ...state }];
  git.getGitBranches.mockResolvedValue({ ...BRANCHES, local });
  await renderPopover();
  await waitFor(() => expect(get('sync')).toHaveTextContent(shown));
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

it('switches to the branch whose whole name was typed, also when another match comes first', async () => {
  git.getGitBranches.mockResolvedValue({
    ...BRANCHES,
    local: [
      { name: 'main', current: true },
      { name: 'fix/release', current: false, lastCommitAt: 2 },
      { name: 'release', current: false, lastCommitAt: 1 },
    ],
  });
  await renderPopover();
  await userEvent.type(get('branch-search'), 'release{Enter}');
  await waitFor(() => expect(git.gitCheckout.mock.lastCall?.[2]).toBe('release'));
});

it('keeps a failed fetch in the sync row and offers the next step after retry', async () => {
  git.gitFetch.mockRejectedValueOnce(new Error('offline'));
  git.getGitBranches.mockResolvedValue({
    ...BRANCHES,
    local: [{ name: 'main', current: true, tracking: 'origin/main', behind: 2, ahead: 0 }],
  });
  await renderPopover();
  expect(get('sync')).toHaveTextContent('Couldn’t reach origin');
  click('sync');
  await waitFor(() => expect(get('sync')).toHaveTextContent('Pull 2 commits'));
  git.gitPull.mockResolvedValue({ status: 'up-to-date' });
  click('sync');
  await waitFor(() => expect(raised).toEqual(['info: Already up to date']));
});

// Codex puts every worktree of a project in a folder with the project's name.
it.each([
  ['its row', () => click('branch-row-fix/two')],
  [
    'its menu',
    () => {
      openFlyout('fix/two');
      click('submenu-new-session');
    },
  ],
])('starts a session from %s in that worktree, not in one with the same folder name', async (_name, start) => {
  const worktrees = [
    { path: '/codex/ab12/app', branch: 'fix/one' },
    { path: '/codex/cd34/app', branch: 'fix/two' },
  ];
  git.getProjectWorktrees.mockResolvedValue(worktrees);
  git.getGitBranches.mockResolvedValue({
    ...BRANCHES,
    local: [
      BRANCHES.local[0]!,
      ...worktrees.map(({ path, branch }) => ({ name: branch, current: false, worktree: 'app', worktreePath: path })),
    ],
  });
  await renderPopover();
  start();
  await waitFor(() => expect(threads.switchToThread).toHaveBeenCalledWith('new'));
  const worktree = { path: '/codex/cd34/app', branchName: 'fix/two' };
  expect(newSession).toHaveBeenCalledExactlyOnceWith(1, 'claude', { projectId: 'project', worktree });
});
