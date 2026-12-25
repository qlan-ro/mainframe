import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { markFirstTranscriptShown, openAfterFirstPaintForTests, resetAfterFirstPaint } from '@/lib/after-first-paint';
import { announceTreeChange } from '../use-tree-signals';
import { toChangesSummary, useWorkingChanges, type UseWorkingChangesOptions } from '../use-working-changes';

const git = vi.hoisted(() => ({
  getGitStatus: vi.fn(),
  getWorkingStat: vi.fn(),
  getGitBranch: vi.fn(),
  getBranchDiffs: vi.fn(),
}));
const getSessionFiles = vi.hoisted(() => vi.fn());
const ws = vi.hoisted(() => ({ emit: (_event: object) => {} }));
vi.mock('@/lib/api/git', () => git);
vi.mock('@/lib/api/files', () => ({ getSessionFiles }));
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
const chatUpdated = (id: string, reason?: string) => ws.emit({ type: 'chat.updated', chat: { id }, reason });
const focus = () => void window.dispatchEvent(new Event('focus'));

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  git.getGitStatus.mockResolvedValue([
    { path: 'a.ts', status: 'MM' },
    { path: 'b.ts', status: '??' },
    { path: 'c.ts', status: 'D' },
    { path: 'd.ts', status: 'RM', oldPath: 'old.ts' },
  ]);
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
  const empty = { files: [], totalAdditions: 0, totalDeletions: 0 };
  expect(toChangesSummary(empty)).toEqual({ fileCount: 0, additions: 0, deletions: 0 });
  for (const read of [git.getGitStatus, git.getWorkingStat, git.getGitBranch]) {
    expect(read).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'chat-1');
  }
});

it.each([
  ['getWorkingStat', { fileCount: 4 }, { branch: 'feat/x', error: false }],
  ['getGitBranch', { fileCount: 4, additions: 10, deletions: 2 }, { branch: null, error: false }],
  ['getGitStatus', { fileCount: 0 }, { branch: null, error: true }],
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
    git.getGitStatus.mockReturnValue(new Promise(() => {}));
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
  ['an update of another chat', 1, () => updated('chat-2')],
  ['a finished turn of this chat', 2, () => chatUpdated('chat-1', 'completed')],
  ['a finished turn of another chat', 1, () => chatUpdated('chat-2', 'completed')],
  ['another event of this chat', 1, () => chatUpdated('chat-1')],
  ['a change made in this window', 2, announceTreeChange],
  ['the window regaining focus', 2, focus],
  ['refetch()', 2, (refetch) => refetch()],
])('after %s, has read the status %i time(s)', async (_name, reads, trigger) => {
  vi.useFakeTimers();
  const { result } = await load();
  await act(async () => trigger(result.current.refetch));
  await act(async () => vi.advanceTimersByTime(1000));
  expect(git.getGitStatus).toHaveBeenCalledTimes(reads);
});

it('reads once for a burst of edits, never two at a time, and keeps the known files meanwhile', async () => {
  vi.useFakeTimers();
  const { result } = await load();
  let finish!: (files: object[]) => void;
  git.getGitStatus.mockReturnValueOnce(new Promise((done) => (finish = done)));
  const editFor = async (seconds: number) => {
    for (let i = 0; i < seconds * 10; i++) {
      act(() => updated('chat-1'));
      await act(async () => vi.advanceTimersByTime(100));
    }
  };
  await editFor(3);
  expect(git.getGitStatus).toHaveBeenCalledTimes(2);
  expect(result.current.pending).toBe(false);
  expect(result.current.files).toHaveLength(4);

  await act(async () => finish([{ path: 'a.ts', status: 'M' }]));
  expect(result.current.files).toHaveLength(1);
  await act(async () => vi.advanceTimersByTime(1000));
  expect(git.getGitStatus).toHaveBeenCalledTimes(3);
});

it('waits for a hidden window to be visible before reading what changed meanwhile, once', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  await load();
  act(() => updated('chat-1'));
  act(() => updated('chat-1'));
  expect(git.getGitStatus).toHaveBeenCalledTimes(1);

  hidden.mockReturnValue(false);
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  expect(git.getGitStatus).toHaveBeenCalledTimes(2);
  hidden.mockRestore();
});

it('reads after the first paint, not while the chat opens, and skips a branch the surface does not name', async () => {
  vi.useFakeTimers();
  resetAfterFirstPaint();
  await load({ withBranch: false });
  await act(async () => vi.advanceTimersByTime(100));
  expect(git.getGitStatus).not.toHaveBeenCalled();
  expect(git.getWorkingStat).not.toHaveBeenCalled();
  act(() => markFirstTranscriptShown());
  await act(async () => vi.advanceTimersByTime(60));
  expect(git.getGitStatus).toHaveBeenCalledTimes(1);
  expect(git.getWorkingStat).toHaveBeenCalledTimes(1);
  expect(git.getGitBranch).not.toHaveBeenCalled();
});
