/** The branch a chat or draft shows: the daemon's live answer over the session's persisted name. */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { markFirstTranscriptShown, openAfterFirstPaintForTests, resetAfterFirstPaint } from '@/lib/after-first-paint';

const { getGitBranch } = vi.hoisted(() => ({ getGitBranch: vi.fn() }));
vi.mock('@/lib/api/git', () => ({ getGitBranch }));

import { useDisplayBranch, type UseDisplayBranchOptions } from '../use-display-branch';

const CHAT = { port: 31415, projectId: 'p1', chatId: 'c1' };
const mount = (initialProps: UseDisplayBranchOptions) =>
  renderHook((options: UseDisplayBranchOptions) => useDisplayBranch(options), { initialProps });
const settle = () => act(async () => {});

beforeEach(() => {
  getGitBranch.mockReset().mockResolvedValue({ branch: 'main' });
});
afterEach(() => {
  vi.useRealTimers();
  openAfterFirstPaintForTests();
});

it.each<[string, UseDisplayBranchOptions, string | null, { branch?: string; liveBranch?: string | null }]>([
  [
    'the live branch over the persisted name',
    { ...CHAT, branchName: 'saved' },
    'live',
    { branch: 'live', liveBranch: 'live' },
  ],
  ['no branch for a detached checkout', CHAT, null, { branch: undefined, liveBranch: null }],
  [
    'the stored name for a detached worktree',
    { ...CHAT, branchName: 'topic', worktreePath: '/wt' },
    null,
    { branch: 'topic', liveBranch: null },
  ],
  [
    'a worktree draft’s own name: without a chat the live read answers for the project root',
    { port: 31415, projectId: 'p1', branchName: 'feat/draft', isWorktree: true },
    'main',
    { branch: 'feat/draft', liveBranch: 'main' },
  ],
])('shows %s', async (_what, options, answer, expected) => {
  getGitBranch.mockResolvedValue({ branch: answer });
  const { result } = mount(options);
  expect(result.current.branch).toBe(options.branchName);
  await settle();
  expect(getGitBranch).toHaveBeenCalledExactlyOnceWith(31415, 'p1', options.chatId);
  const { branch, liveBranch, isDraftWorktree } = result.current;
  expect({ branch, liveBranch }).toEqual(expected);
  expect(isDraftWorktree).toBe(options.isWorktree ?? false);
});

it.each<[string, UseDisplayBranchOptions]>([
  ['is no project', { port: 31415 }],
  ['is a "No project" chat, whatever project id it carries', { ...CHAT, projectId: 'scratch', noProject: true }],
])('asks for nothing when there %s', async (_what, options) => {
  const { result } = mount(options);
  act(() => result.current.refetch());
  await settle();
  expect(getGitBranch).not.toHaveBeenCalled();
  expect(result.current.branch).toBeUndefined();
});

it('reads after the first paint, and again on refetch, showing the last answer until the next', async () => {
  vi.useFakeTimers();
  resetAfterFirstPaint();
  getGitBranch.mockResolvedValueOnce({ branch: 'before' }).mockResolvedValueOnce({ branch: 'after' });
  const { result } = mount({ ...CHAT, branchName: 'saved' });
  expect(getGitBranch).not.toHaveBeenCalled();
  expect(result.current.branch).toBe('saved');

  act(() => markFirstTranscriptShown());
  await act(async () => vi.advanceTimersByTime(60));
  expect(getGitBranch).toHaveBeenCalledTimes(1);
  expect(result.current.branch).toBe('before');

  act(() => result.current.refetch());
  expect(result.current.branch).toBe('before');
  await act(async () => vi.advanceTimersByTime(0));
  expect(result.current.branch).toBe('after');
});

it('goes back to the persisted name when a refetch fails', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  getGitBranch.mockResolvedValueOnce({ branch: 'before' }).mockRejectedValueOnce(new Error('gone'));
  const { result } = mount({ ...CHAT, branchName: 'saved' });
  await settle();
  await act(async () => result.current.refetch());
  expect(result.current.branch).toBe('saved');
});

it('reads a worktree with a recorded base only while its conversation is visible', async () => {
  const options = { ...CHAT, branchName: 'topic', worktreePath: '/wt', hasRecordedBase: true };
  const { result, rerender } = mount({ ...options, visible: false });
  act(() => result.current.refetch());
  expect(getGitBranch).not.toHaveBeenCalled();

  rerender({ ...options, visible: true });
  await settle();
  expect(result.current.liveBranch).toBe('main');
  expect(getGitBranch).toHaveBeenCalledExactlyOnceWith(31415, 'p1', 'c1');

  rerender({ ...options, visible: false, chatId: 'c2' });
  expect(getGitBranch).toHaveBeenCalledTimes(1);
  expect(result.current.liveBranch).toBeUndefined();
});
