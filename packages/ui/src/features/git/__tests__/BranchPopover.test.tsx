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
  [...get('branch-list').querySelectorAll('[data-testid]')].map((node) =>
    (node as HTMLElement).dataset.testid!.replace(/^git-(branch-)?/, ''),
  );

it('groups branches by prefix and worktree, and narrows local and remote ones by a case-blind search', async () => {
  const local = ['main', 'feat', 'feat/a', 'fix/b', 'feat/c'].map((name) => ({ name, current: name === 'main' }));
  git.getGitBranches.mockResolvedValue({
    ...BRANCHES,
    local: [...local, { name: 'feat/wt', current: false, worktree: 'wt-dir' }],
    remote: ['origin/main', 'origin/feat'],
  });
  await renderPopover();
  const tree = ['section-toggle-local-branches', 'row-main', 'row-feat', 'group-feat', 'row-feat/a', 'row-feat/c'];
  const worktree = ['worktree-row-wt-dir', 'row-feat/wt'];
  expect(list()).toEqual([...tree, 'group-fix', 'row-fix/b', ...worktree, 'section-toggle-remote']);

  // Real keystrokes: the menu's typeahead must not take them.
  await userEvent.type(get('branch-search'), 'FEAT');
  const matches = tree.filter((name) => name !== 'row-main');
  expect(list()).toEqual([...matches, ...worktree, 'section-toggle-remote', 'row-origin/feat']);

  type('branch-search', 'zzz');
  expect(list()).toEqual([]);
  expect(get('branch-list')).toHaveTextContent('No matching branches');
});

it.each([
  ['feat/login', 'new-branch-from checkout pull push merge rebase rename delete', '', ''],
  ['main', 'new-branch-from pull push rename', 'checkout merge rebase delete', ''],
  ['topic', 'new-branch-from push merge rebase', 'checkout pull rename delete', ' new-session delete-worktree'],
  ['origin/main', 'checkout new-branch-from merge rebase delete', '', ''],
])(
  'offers %s "%s", disables "%s", and keeps only its new branch%s while git runs',
  async (branch, on, off, worktree) => {
    await renderPopover();
    openFlyout(branch);
    const items = (selector: string) =>
      [...get('submenu').querySelectorAll<HTMLElement>(`[role=menuitem]${selector}`)]
        .map((item) => item.dataset.testid!.replace('git-submenu-', ''))
        .join(' ');
    expect(items(':not([aria-disabled])')).toBe(on + worktree);
    expect(items('[aria-disabled=true]')).toBe(off);

    git.gitFetch.mockReturnValue(new Promise(() => {}));
    click('fetch');
    expect(items(':not([aria-disabled])')).toBe(`new-branch-from${worktree}`);
  },
);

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
  expect(texts).toEqual(['main', 'login21', 'topicnot pushed']);
});

it.each([
  ['main', 'checkout merge rebase delete', 'This is the current branch'],
  ['topic', 'checkout pull rename delete', 'Checked out in worktree wt-dir'],
])('says why actions of %s are unavailable', async (branch, actions, reason) => {
  await renderPopover();
  openFlyout(branch);
  for (const action of actions.split(' ')) expect(get(`submenu-${action}`)).toHaveTextContent(reason);
  expect(get('submenu-push')).toHaveTextContent(/^Push$/);
});

it('keeps the list beside an open flyout, and moves the flyout to the branch clicked next', async () => {
  await renderPopover();
  click('branch-row-feat/login');
  expect(get('submenu')).toBeInTheDocument();
  expect(get('branch-search')).toBeInTheDocument();
  expect(get('branch-row-feat/login')).toHaveAttribute('data-state', 'open');
  expect(get('branch-row-main')).toHaveAttribute('data-state', 'closed');

  // The old row's `closed` flip rides Radix's pointer-grace polygon, which jsdom's zero rects make degenerate.
  click('branch-row-main');
  expect(get('branch-row-main')).toHaveAttribute('data-state', 'open');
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
  expect(screen.queryAllByText(/^src\//).map((file) => file.textContent)).toEqual(files);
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
    expect(buttons.map((button) => [button.textContent, button.dataset.variant])).toEqual([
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
  expect(get('conflict-abort')).toBeDisabled();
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
  rerender(popover({ open: false }));
  git.getGitBranches.mockResolvedValueOnce(only('fresh'));
  rerender(popover());
  await screen.findByTestId('git-branch-row-fresh');

  await act(async () => resolveFirst(only('stale')));
  expect(get('branch-row-fresh')).toBeInTheDocument();
  expect(query('branch-row-stale')).not.toBeInTheDocument();
});
