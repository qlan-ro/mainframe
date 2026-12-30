import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Project } from '@qlan-ro/mainframe-types';
import { markFirstTranscriptShown, openAfterFirstPaintForTests, resetAfterFirstPaint } from '@/lib/after-first-paint';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { useProjectsStore } from '@/store/projects';
import { announceTreeChange } from '../use-tree-signals';
import { toChangesSummary, useWorkingChanges, type UseWorkingChangesOptions } from '../use-working-changes';

const git = vi.hoisted(() => ({
  getGitWorkingTree: vi.fn(),
  getWorkingStat: vi.fn(),
  getGitBranch: vi.fn(),
  getBranchDiffs: vi.fn(),
}));
const getSessionFiles = vi.hoisted(() => vi.fn());
const ws = vi.hoisted(() => ({ emit: (_event: object) => {} }));
/** The chats open in this window. */
const open = vi.hoisted(() => new Map<string, object>());
vi.mock('@/lib/api/git', () => git);
vi.mock('@/lib/api/files', () => ({ getSessionFiles }));
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: {
    get: (id: string) => open.has(id) && { getState: () => ({ chatConfig: open.get(id) }) },
  },
}));
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    onEvent: (handler: (event: object) => void) => {
      ws.emit = handler;
      return () => (ws.emit = () => {});
    },
  },
}));

const options = { port: 31415, projectId: 'proj-1', chatId: 'chat-1', draftFolder: undefined };
/** Renders the hook and lets its reads settle. */
async function load(over: Partial<UseWorkingChangesOptions> = {}) {
  const hook = renderHook((props: UseWorkingChangesOptions) => useWorkingChanges(props), {
    initialProps: { ...options, ...over },
  });
  await act(async () => {});
  return hook;
}
const updated = (chatId: string) => ws.emit({ type: 'context.updated', chatId });
const chatUpdated = (id: string, reason?: string, chat: object = {}) =>
  ws.emit({ type: 'chat.updated', chat: { id, ...chat }, reason });
const project = (id: string, path: string) => ({ id, path }) as Project;
const focus = () => void window.dispatchEvent(new Event('focus'));

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const files = [
    { path: 'a.ts', status: 'MM' },
    { path: 'b.ts', status: '??' },
    { path: 'c.ts', status: 'D' },
    { path: 'd.ts', status: 'RM', oldPath: 'old.ts' },
  ];
  git.getGitWorkingTree.mockResolvedValue({ files, treeState: 'tree-1' });
  const stat = { path: 'a.ts', additions: 10, deletions: 2 };
  git.getWorkingStat.mockResolvedValue({ files: [stat], totalAdditions: 10, totalDeletions: 2 });
  git.getGitBranch.mockResolvedValue({ branch: 'feat/x' });
});
afterEach(() => {
  vi.useRealTimers();
  openAfterFirstPaintForTests();
});

it('merges the status, the stat and the branch of the chat’s working tree by default', async () => {
  const { result } = await load();
  expect(result.current).toMatchObject({ branch: 'feat/x', pending: false, error: false });
  expect(result.current.files).toEqual([
    { path: 'a.ts', status: 'modified', additions: 10, deletions: 2 },
    { path: 'b.ts', status: 'added', additions: 0, deletions: 0 },
    { path: 'c.ts', status: 'deleted', additions: 0, deletions: 0 },
    { path: 'd.ts', status: 'renamed', oldPath: 'old.ts', additions: 0, deletions: 0 },
  ]);
  expect(toChangesSummary(result.current)).toEqual({ fileCount: 4, additions: 10, deletions: 2 });
  const moved = [
    { path: 'new/e.ts', status: 'added', oldPath: 'e.ts', additions: 6, deletions: 0 },
    { path: 'e.ts', status: 'deleted', additions: 0, deletions: 6 },
  ] as const;
  const withMove = { files: [...result.current.files, ...moved], totalAdditions: 16, totalDeletions: 8 };
  expect(toChangesSummary(withMove)).toEqual({ fileCount: 5, additions: 10, deletions: 2 });
  const empty = { files: [], totalAdditions: 0, totalDeletions: 0 };
  expect(toChangesSummary(empty)).toEqual({ fileCount: 0, additions: 0, deletions: 0 });
  for (const read of [git.getGitWorkingTree, git.getWorkingStat, git.getGitBranch]) {
    expect(read).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'chat-1');
  }
});

it.each([
  ['getWorkingStat', { fileCount: 4 }, { branch: 'feat/x', error: false }],
  ['getGitBranch', { fileCount: 4, additions: 10, deletions: 2 }, { branch: null, error: false }],
  ['getGitWorkingTree', { fileCount: 0 }, { branch: null, error: true }],
] as const)('reports only what is known when %s fails: %j', async (read, summary, state) => {
  git[read].mockRejectedValue(new Error('not a repo'));
  const { result } = await load();
  expect(toChangesSummary(result.current)).toEqual(summary);
  expect(result.current).toMatchObject({ ...state, pending: false });
});

it.each<Partial<UseWorkingChangesOptions>>([{ chatId: 'chat-2' }, { scope: 'branch' }])(
  'never reports the previous files after a switch to %j',
  async (next) => {
    const { result, rerender } = await load();
    expect(result.current.files).toHaveLength(4);
    git.getGitWorkingTree.mockReturnValue(new Promise(() => {}));
    git.getBranchDiffs.mockReturnValue(new Promise(() => {}));
    rerender({ ...options, ...next });
    expect(result.current).toMatchObject({ files: [], pending: true });
  },
);

it('reports the files of the scope it was switched to', async () => {
  let resolve!: (value: object) => void;
  git.getBranchDiffs.mockReturnValue(new Promise((done) => (resolve = done)));
  const { result, rerender } = await load();
  rerender({ ...options, scope: 'branch' });
  const files = [{ path: 'c.ts', status: 'A' }];
  await act(async () => resolve({ branch: 'feat/x', baseBranch: 'main', mergeBase: 'abc', files }));
  expect(result.current.files).toEqual([{ path: 'c.ts', status: 'added' }]);
});

it.each<Partial<UseWorkingChangesOptions>>([
  { enabled: false },
  { projectId: null },
  { scope: 'session', chatId: undefined },
  { scope: 'branch', noProject: true },
  { scope: 'session', noProject: true },
])('reads nothing for %j, not even on an update', async (over) => {
  const { result } = await load(over);
  act(() => updated('chat-1'));
  act(focus);
  act(announceTreeChange);
  for (const read of [...Object.values(git), getSessionFiles]) expect(read).not.toHaveBeenCalled();
  expect(result.current).toMatchObject({ files: [], pending: false });
});

it.each<[string, number, (refetch: () => void) => void]>([
  ['an update of this chat', 2, () => updated('chat-1')],
  ['a finished turn of this chat', 2, () => chatUpdated('chat-1', 'completed')],
  ['another event of this chat', 1, () => chatUpdated('chat-1')],
  ['a change made in this window', 2, announceTreeChange],
  ['the window regaining focus', 2, focus],
  ['refetch()', 2, (refetch) => refetch()],
])('after %s, has read the status %i time(s)', async (_name, reads, trigger) => {
  vi.useFakeTimers();
  const { result } = await load();
  await act(async () => trigger(result.current.refetch));
  await act(async () => vi.advanceTimersByTime(1000));
  expect(git.getGitWorkingTree).toHaveBeenCalledTimes(reads);
});

it.each([
  ['the project folder', {}, 'the project folder', { projectId: 'proj-1' }, true],
  ['the project folder', {}, 'a worktree', { projectId: 'proj-1', worktreePath: '/wt/a' }, false],
  ['the project folder', {}, 'another project', { projectId: 'proj-2' }, false],
  ['a worktree', { worktreePath: '/wt/a' }, 'that worktree', { projectId: 'proj-1', worktreePath: '/wt/a' }, true],
  ['a worktree', { worktreePath: '/wt/a' }, 'the project folder', { projectId: 'proj-1' }, false],
  ['a linked folder', { projectPath: '/docs' }, 'it', { projectId: 'proj-1', boundProjectPath: '/docs' }, true],
])('in %s (%j), reads after an edit and a turn of a chat in %s (%j): %s', async (_here, bases, _there, chat, reads) => {
  vi.useFakeTimers();
  useProjectsStore.setState({ projects: [project('proj-1', '/repo'), project('proj-2', '/other')] });
  useActiveBasesStore.setState({ bases: { projectPath: '/repo', ...bases } });
  open.set('chat-2', chat);
  await load();
  act(() => updated('chat-2'));
  await act(async () => vi.advanceTimersByTime(1000));
  expect(git.getGitWorkingTree).toHaveBeenCalledTimes(reads ? 2 : 1);
  act(() => chatUpdated('chat-2', 'completed', chat));
  await act(async () => vi.advanceTimersByTime(1000));
  expect(git.getGitWorkingTree).toHaveBeenCalledTimes(reads ? 3 : 1);
});

it('reads once for a burst of edits, never two at a time, and keeps the known files meanwhile', async () => {
  vi.useFakeTimers();
  const { result } = await load();
  let finish!: (tree: object) => void;
  git.getGitWorkingTree.mockReturnValueOnce(new Promise((done) => (finish = done)));
  const editFor = async (seconds: number) => {
    for (let i = 0; i < seconds * 10; i++) {
      act(() => updated('chat-1'));
      await act(async () => vi.advanceTimersByTime(100));
    }
  };
  await editFor(3);
  expect(git.getGitWorkingTree).toHaveBeenCalledTimes(2);
  expect(result.current.pending).toBe(false);
  expect(result.current.files).toHaveLength(4);

  await act(async () => finish({ files: [{ path: 'a.ts', status: 'M' }] }));
  expect(result.current.files).toHaveLength(1);
  await act(async () => vi.advanceTimersByTime(1000));
  expect(git.getGitWorkingTree).toHaveBeenCalledTimes(3);
});

it('waits for a hidden window to be visible before reading what changed meanwhile, once', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  await load();
  act(() => updated('chat-1'));
  act(() => updated('chat-1'));
  expect(git.getGitWorkingTree).toHaveBeenCalledTimes(1);

  hidden.mockReturnValue(false);
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  expect(git.getGitWorkingTree).toHaveBeenCalledTimes(2);
  hidden.mockRestore();
});

it('reads after the first paint, not while the chat opens, and skips a branch the surface does not name', async () => {
  vi.useFakeTimers();
  resetAfterFirstPaint();
  await load({ withBranch: false });
  await act(async () => vi.advanceTimersByTime(100));
  expect(git.getGitWorkingTree).not.toHaveBeenCalled();
  expect(git.getWorkingStat).not.toHaveBeenCalled();
  act(() => markFirstTranscriptShown());
  await act(async () => vi.advanceTimersByTime(60));
  expect(git.getGitWorkingTree).toHaveBeenCalledTimes(1);
  expect(git.getWorkingStat).toHaveBeenCalledTimes(1);
  expect(git.getGitBranch).not.toHaveBeenCalled();
});
