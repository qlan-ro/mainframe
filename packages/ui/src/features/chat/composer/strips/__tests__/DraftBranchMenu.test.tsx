/** What a new session's branch menu lists, and how the keyboard works it. `DraftBranchPicker.test` covers what a pick does. */
import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BranchInfo } from '@qlan-ro/mainframe-types';
import { DraftBranchMenu } from '../DraftBranchMenu';
import type { DraftEnvironment } from '../draft-environment';

const LOCAL = { kind: 'local' } as const;
const NEW_WORKTREE: DraftEnvironment = { kind: 'new-worktree', base: 'main', branchName: 'mine' };
const onPickBranch = vi.fn();
const create = vi.fn();
const onToggleNewWorktree = vi.fn();

const local = (...names: string[]): BranchInfo[] =>
  names.map((name, i) => ({ name, current: name === 'main', lastCommitAt: name === 'main' ? 1 : 10 + i }));

const menu = (branches: BranchInfo[] | null, env: DraftEnvironment = LOCAL) => (
  <DraftBranchMenu
    data={{
      branches: branches && { current: 'main', local: branches, remote: [], worktrees: [] },
      worktrees: [],
      error: null,
      retry: vi.fn(),
    }}
    worktrees={[]}
    onLocal={vi.fn()}
    lastUse={() => ({ working: false })}
    onCreateWorktree={create}
    env={env}
    checked="main"
    canUseGit={branches != null}
    onPickBranch={onPickBranch}
    onToggleNewWorktree={onToggleNewWorktree}
    onToggleTemporary={vi.fn()}
    onPickWorktree={vi.fn()}
    onManage={vi.fn()}
  />
);
const search = () => screen.getByTestId('composer-branch-search');
const options = () =>
  screen.queryAllByTestId(/^composer-branch-option-/).map((row) => row.firstElementChild?.textContent);
const selected = () => document.querySelector<HTMLElement>('[cmdk-item][data-selected="true"]')?.dataset.testid;

beforeEach(() => vi.clearAllMocks());

it('lists the current branch and the newest others, and finds the rest by search', async () => {
  render(menu(local('a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'main')));
  expect(options()).toEqual(['main', 'a6', 'a5', 'a4', 'a3']);
  expect(screen.getByTestId('composer-branch-more')).toHaveTextContent('2 more. Search to find them.');
  await userEvent.type(search(), 'a1');
  expect(options()).toEqual(['a1']);
  expect(screen.queryByText('New worktree on a1')).toBeNull();
  expect(screen.queryByTestId('composer-branch-more')).toBeNull();
  await userEvent.type(search(), 'zzz');
  expect(screen.getByText('New worktree on a1zzz')).toBeInTheDocument();
  await userEvent.keyboard('{Enter}');
  expect(create).toHaveBeenCalledExactlyOnceWith('a1zzz');
  await userEvent.type(search(), '..');
  expect(screen.getByText('No branch matches.')).toBeInTheDocument();
});

it('keeps the order an older daemon gives, which has no commit times', () => {
  render(menu(['b', 'a', 'main'].map((name) => ({ name, current: false }))));
  expect(options()).toEqual(['main', 'b', 'a']);
});

it('puts the new worktree and its name above the branches, which then say what it starts from', () => {
  const app = render(menu(local('main')));
  expect(screen.getByText('Switch your folder to a local branch')).toBeInTheDocument();
  app.rerender(menu(local('main'), NEW_WORKTREE));
  const order = ['branch-new-worktree', 'worktree-suggestion', 'branch-option-main'].map((id) =>
    screen.getByTestId(`composer-${id}`),
  );
  for (const [i, element] of order.slice(1).entries()) {
    expect(order[i]!.compareDocumentPosition(element)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  }
  expect(screen.getByText('Start the new worktree from')).toBeInTheDocument();
  expect(screen.queryByText('Switch your folder to a local branch')).toBeNull();
});

it('starts the keyboard on the current branch once loaded and walks down from there', async () => {
  const user = userEvent.setup();
  const app = render(menu(null));
  expect(search()).toHaveFocus();
  app.rerender(menu(local('main', 'next')));
  expect(selected()).toBe('composer-branch-option-main');
  await user.keyboard('{ArrowDown}');
  expect(selected()).toBe('composer-branch-option-next');
  await user.keyboard('{Enter}');
  expect(onPickBranch).toHaveBeenCalledExactlyOnceWith('next');
});

it.each(['before', 'after'])('takes the branch on Enter when the search is typed %s they are read', async (when) => {
  const user = userEvent.setup();
  const branches = local('main', 'one');
  const app = render(menu(when === 'before' ? null : branches));
  await user.keyboard('one');
  app.rerender(menu(branches));
  expect(screen.getByTestId('composer-branch-new-worktree')).toBeInTheDocument();
  await user.keyboard('{Enter}');
  expect(onPickBranch).toHaveBeenCalledExactlyOnceWith('one');
  expect(onToggleNewWorktree).not.toHaveBeenCalled();
});

it('names a new branch on Enter when the typed name only resembles one, and lists the likely ones below', async () => {
  const user = userEvent.setup();
  render(menu(local('main', 'fix/login-page')));
  await user.keyboard('fix/{Enter}');
  expect(onPickBranch).not.toHaveBeenCalled();
  await user.keyboard('login');
  const createRow = screen.getByText('New worktree on fix/login');
  expect(options()).toEqual(['fix/login-page']);
  expect(createRow.compareDocumentPosition(screen.getByText('fix/login-page'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  await user.keyboard('{Enter}');
  expect(create).toHaveBeenCalledExactlyOnceWith('fix/login');
  expect(onPickBranch).not.toHaveBeenCalled();
});

it('selects Worktree with Enter without also checking out the highlighted branch', async () => {
  const user = userEvent.setup();
  render(menu(local('main', 'next')));
  screen.getByRole('radio', { name: 'Worktree' }).focus();
  await user.keyboard('{Enter}');
  expect(onToggleNewWorktree).toHaveBeenCalledOnce();
  expect(onPickBranch).not.toHaveBeenCalled();
});
