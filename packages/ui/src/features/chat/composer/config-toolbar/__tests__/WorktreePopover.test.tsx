/**
 * WorktreePopover — isolates a live chat into a new or existing worktree, or moves it to another.
 * Its open state and trigger belong to the caller (the bottom strip, K8).
 */
import { useState } from 'react';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { editorBufferKey, useEditorStore } from '@/store/editor';
import { useProjectsStore } from '@/store/projects';
import type { Chat, Project } from '@qlan-ro/mainframe-types';

const git = vi.hoisted(() => ({
  enableWorktree: vi.fn().mockResolvedValue(undefined),
  attachWorktree: vi.fn().mockResolvedValue(undefined),
  getGitBranches: vi.fn().mockResolvedValue({
    current: 'main',
    local: [
      { name: 'main', current: true },
      { name: 'dev', current: false },
    ],
    remote: [],
    worktrees: [],
  }),
  getProjectWorktrees: vi.fn().mockResolvedValue([
    { path: '/wt/c1', branch: 'refs/heads/feat/c1' },
    { path: '/wt/feat-a', branch: 'refs/heads/feat-a' },
  ]),
}));
vi.mock('@/lib/api/git', () => git);
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));

let daemonIsLocal = false;
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => daemonIsLocal }));
const openPath = vi.fn().mockResolvedValue(undefined);
vi.mock('@/lib/host', () => ({ useHost: () => ({ fs: { openPath } }) }));

import { WorktreePopover, type WorktreePopoverProps } from '../WorktreePopover';

const CHAT = { id: 'c1', projectId: 'p1' } as Chat;
const ISOLATED = { ...CHAT, worktreePath: '/wt/c1', branchName: 'feat/c1' };
const onOpenChange = vi.fn();

type Props = Partial<Pick<WorktreePopoverProps, 'chat' | 'branch' | 'baseBranch' | 'hasMessages' | 'busy'>>;

function Host(props: Props) {
  const [open, setOpen] = useState(false);
  const change = (next: boolean) => {
    onOpenChange(next);
    setOpen(next);
  };
  return (
    <TooltipProvider>
      <WorktreePopover chat={CHAT} hasMessages={false} busy={false} {...props} open={open} onOpenChange={change}>
        <button type="button" data-testid="trigger" />
      </WorktreePopover>
      <ConfirmDialogHost />
    </TooltipProvider>
  );
}

const part = (id: string) => screen.queryByTestId(`composer-worktree-${id}`);
const find = (id: string) => screen.findByTestId(`composer-worktree-${id}`);

function open(props: Props = {}) {
  const view = render(<Host {...props} />);
  fireEvent.click(screen.getByTestId('trigger'));
  return view;
}

beforeEach(() => {
  vi.clearAllMocks();
  daemonIsLocal = false;
});

it('fetches nothing until the caller opens it, and Cancel asks the caller to close', async () => {
  render(<Host />);
  expect(part('popover')).toBeNull();
  expect(git.getGitBranches).not.toHaveBeenCalled();

  fireEvent.click(screen.getByTestId('trigger'));
  expect(onOpenChange).toHaveBeenLastCalledWith(true);
  fireEvent.click(await find('cancel'));

  expect(onOpenChange).toHaveBeenLastCalledWith(false);
  expect(part('enable')).toBeNull();
});

describe('a new worktree', () => {
  it.each([
    ['the current branch', null, 'main'],
    ['a branch picked from the list', 'dev', 'dev'],
  ])('starts from %s', async (_base, pick, base) => {
    open();
    const name = await find('branch-name');
    expect(part('mid-session-warning')).toBeNull();
    fireEvent.click(part('base-branch')!);
    expect(await find('base-branch-option-main')).toBeInTheDocument();
    fireEvent.click(part(`base-branch-option-${pick ?? 'main'}`)!);

    fireEvent.change(name, { target: { value: 'feat/new' } });
    fireEvent.click(part('enable')!);

    await waitFor(() => expect(onOpenChange).toHaveBeenLastCalledWith(false));
    expect(git.enableWorktree).toHaveBeenCalledExactlyOnceWith(31415, 'c1', base, 'feat/new');
  });

  it('starts with a free name filled in, ready to create', async () => {
    git.getProjectWorktrees.mockResolvedValueOnce([{ path: '/wt/session-1', branch: 'refs/heads/other' }]);
    open();
    expect(await find('branch-name')).toHaveValue('session-2');
    expect(part('popover')).toHaveTextContent('Move to a worktree');

    fireEvent.click(screen.getByRole('button', { name: 'Create and move' }));

    await waitFor(() => expect(git.enableWorktree).toHaveBeenCalledExactlyOnceWith(31415, 'c1', 'main', 'session-2'));
  });

  it('is not made without a valid branch name', async () => {
    open();
    const name = await find('branch-name');
    for (const value of ['', 'bad..name']) {
      fireEvent.change(name, { target: { value } });
      fireEvent.click(part('enable')!);
    }
    expect(git.enableWorktree).not.toHaveBeenCalled();
  });
});

describe('an existing worktree', () => {
  it('takes the session from the Existing tab', async () => {
    open();
    fireEvent.mouseDown(await find('tab-existing'));

    fireEvent.click(await find('attach-/wt/feat-a'));

    await waitFor(() => expect(onOpenChange).toHaveBeenLastCalledWith(false));
    expect(git.attachWorktree).toHaveBeenCalledExactlyOnceWith(31415, 'c1', '/wt/feat-a', 'feat-a');
  });

  it('is offered to an isolated session too, instead of the setup form and without its own', async () => {
    open({ chat: ISOLATED });
    const row = await find('attach-/wt/feat-a');
    expect(part('active-info')).toHaveTextContent('feat/c1');
    expect(part('active-info')).not.toHaveTextContent('From');
    expect(part('attach-/wt/c1')).toBeNull();
    expect(part('tab-new')).toBeNull();
    expect(part('branch-name')).toBeNull();

    fireEvent.click(row);

    await waitFor(() => expect(git.attachWorktree).toHaveBeenCalledWith(31415, 'c1', '/wt/feat-a', 'feat-a'));
  });

  it('disables detached-HEAD worktrees and says why in the row', async () => {
    git.getProjectWorktrees.mockResolvedValueOnce([
      { path: '/wt/feat-a', branch: 'refs/heads/feat-a' },
      { path: '/wt/loose', branch: null },
    ]);
    open();
    fireEvent.mouseDown(await find('tab-existing'));

    const detached = await find('attach-/wt/loose');
    expect(detached).toBeDisabled();
    expect(detached).toHaveTextContent('loose');
    expect(detached).toHaveTextContent('Detached HEAD. Check out a branch.');
    fireEvent.click(detached);
    expect(git.attachWorktree).not.toHaveBeenCalled();
  });
});

describe('with unsaved edits in the folder it leaves', () => {
  const question = () => screen.findByTestId('unsaved-move-confirm');

  beforeEach(() => {
    useProjectsStore.setState({ projects: [{ id: 'p1', path: '/repo' } as Project] });
    onTestFinished(() => useEditorStore.setState({ buffers: new Map() }));
  });

  it('asks before Create and move, and keeps the form as it was after a cancel', async () => {
    useEditorStore.getState().setBuffer(editorBufferKey('notes.md', { projectPath: '/repo' }), 'typed', true);
    open();
    fireEvent.change(await find('branch-name'), { target: { value: 'feat/new' } });
    fireEvent.click(part('enable')!);

    expect(await question()).toHaveTextContent(
      'You have unsaved edits in notes.md. They stay behind in /repo and don’t move with the session.',
    );
    fireEvent.click(screen.getByTestId('unsaved-move-confirm-cancel'));
    await waitFor(() => expect(screen.queryByTestId('unsaved-move-confirm')).toBeNull());
    expect(git.enableWorktree).not.toHaveBeenCalled();
    expect(part('branch-name')).toHaveValue('feat/new');

    fireEvent.click(part('enable')!);
    await question();
    fireEvent.click(screen.getByTestId('unsaved-move-confirm-confirm'));
    await waitFor(() => expect(git.enableWorktree).toHaveBeenCalledExactlyOnceWith(31415, 'c1', 'main', 'feat/new'));
  });

  it('asks before a move between worktrees', async () => {
    useEditorStore.getState().setBuffer(editorBufferKey('a.ts', { worktreePath: '/wt/c1' }), 'typed', true);
    open({ chat: ISOLATED });
    fireEvent.click(await find('attach-/wt/feat-a'));

    expect(await question()).toHaveTextContent('a.ts');
    expect(git.attachWorktree).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('unsaved-move-confirm-confirm'));
    await waitFor(() =>
      expect(git.attachWorktree).toHaveBeenCalledExactlyOnceWith(31415, 'c1', '/wt/feat-a', 'feat-a'),
    );
  });
});

it('names the base while on the recorded branch, and drops it after a checkout', async () => {
  const { rerender } = open({ chat: ISOLATED, branch: 'feat/c1', baseBranch: 'release/stable' });
  expect(await find('active-info')).toHaveTextContent('Branchfeat/c1Fromrelease/stablePath/wt/c1');

  rerender(<Host chat={ISOLATED} branch="feat/other" />);

  expect(part('active-info')).toHaveTextContent('Branchfeat/otherPath/wt/c1');
});

// Every rebind restarts the CLI, and the daemon refuses these mid-turn with a 409 too.
describe('while a turn is in flight', () => {
  it('shows the setup disabled and says when it returns, then says the session will pause', async () => {
    const { rerender } = open({ hasMessages: true, busy: true });

    expect((await find('busy')).textContent).toBe(
      'Available once the current response finishes — rebinding now would cut it off.',
    );
    expect(part('mid-session-warning')).toBeNull();
    for (const id of ['branch-name', 'base-branch', 'enable']) expect(part(id)).toBeDisabled();
    fireEvent.mouseDown(part('tab-existing')!);
    expect(await find('attach-/wt/feat-a')).toBeDisabled();
    fireEvent.mouseDown(part('tab-new')!);

    rerender(<Host hasMessages />);

    expect(await find('mid-session-warning')).toBeInTheDocument();
    expect(part('busy')).toBeNull();
    expect(part('branch-name')).toBeEnabled();
  });

  it('an isolated session cannot move either', async () => {
    open({ chat: ISOLATED, hasMessages: true, busy: true });

    expect(await find('attach-/wt/feat-a')).toBeDisabled();
    expect(part('active-info')).toBeInTheDocument();
    expect(part('busy')).toBeInTheDocument();
  });
});

it.each([true, false])('opens the folder only on the machine the daemon runs on (local: %s)', async (local) => {
  daemonIsLocal = local;
  open({ chat: ISOLATED });
  await find('active-info');

  const buttons = screen.queryAllByTestId('composer-worktree-open-folder');
  expect(buttons).toHaveLength(local ? 1 : 0);
  buttons.forEach((button) => fireEvent.click(button));
  expect(openPath.mock.calls).toEqual(local ? [['/wt/c1']] : []);
});

it('offers the bound folder’s branch and worktrees after reopening a session', async () => {
  git.getGitBranches.mockImplementationOnce(async (_port, _project, scope) => {
    const current = scope?.chatId === CHAT.id ? 'print' : 'site';
    return { current, local: [{ name: current, current: true }], remote: [], worktrees: [] };
  });
  git.getProjectWorktrees.mockImplementationOnce(async (_port, _project, scope) =>
    scope?.chatId === CHAT.id ? [{ path: '/print/review', branch: 'refs/heads/review' }] : [],
  );
  open({ chat: { ...CHAT, boundProjectPath: '/print' } });
  expect(await find('base-branch')).toHaveTextContent('print');
  fireEvent.mouseDown(await find('tab-existing'));
  expect(await find('attach-/print/review')).toBeVisible();
});
