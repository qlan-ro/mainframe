/** useArchiveSession over the real confirm bridge: aui hears of an archive only once the worktree question is answered. */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';

const { archive, remove, toastError } = vi.hoisted(() => ({ archive: vi.fn(), remove: vi.fn(), toastError: vi.fn() }));
vi.mock('@assistant-ui/react', () => ({ useAui: () => ({ threadListItem: { archive, delete: remove } }) }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: toastError } }));

import {
  takeArchiveChoice,
  takeDiscard,
  useArchivePrompt,
  type ArchiveChoice,
} from '../../runtime/archive-confirm-bridge';
import { clearDiscardStarted, useArchiveSession } from '../use-archive-session';

function row(hasWorktree: boolean, temporary: boolean) {
  const { result } = renderHook(() => useArchiveSession('chat-1', hasWorktree, temporary));
  return { click: () => act(async () => result.current()) };
}
const asked = () => useArchivePrompt.getState().pending;

beforeEach(() => {
  vi.resetAllMocks();
  clearDiscardStarted('chat-1');
});

it('archives a chat without a worktree at once', async () => {
  archive.mockImplementation(() => takeArchiveChoice('chat-1'));
  await row(false, false).click();
  expect(asked()).toBeNull();
  expect(archive.mock.results.map(({ value }) => value as unknown)).toEqual([{ deleteWorktree: false }]);
});

it.each<[name: string, answer: ArchiveChoice, archives: unknown[]]>([
  ['keep', { deleteWorktree: false }, [{ deleteWorktree: false }]],
  ['delete', { deleteWorktree: true }, [{ deleteWorktree: true }]],
  ['cancel', 'cancel', []],
])('asks about the worktree first, then follows the answer: %s', async (_name, answer, archives) => {
  archive.mockImplementation(() => takeArchiveChoice('chat-1'));
  await row(true, false).click();
  expect(asked()).toEqual({ remoteId: 'chat-1' });
  expect(archive).not.toHaveBeenCalled();

  await act(async () => useArchivePrompt.getState().resolve(answer));
  expect(archive.mock.results.map(({ value }) => value as unknown)).toEqual(archives);
  expect(takeArchiveChoice('chat-1')).toBeUndefined();
});

it('discards a temporary chat without asking, once for a double click', async () => {
  let done = () => {};
  // For a row that is not open, the adapter takes the staged flag before its request settles.
  remove.mockImplementation(() => {
    const discard = takeDiscard('chat-1');
    return new Promise((resolve) => (done = () => resolve(discard)));
  });
  const { click } = row(true, true);
  await click();
  await click();
  await act(async () => done());
  expect(remove).toHaveBeenCalledTimes(1);
  await expect(remove.mock.results[0]!.value).resolves.toBe(true);
  expect([asked(), takeArchiveChoice('chat-1')]).toEqual([null, undefined]);
  expect(archive).not.toHaveBeenCalled();
  expect(toastError).not.toHaveBeenCalled();
});

it('says a discard failed and lets the user try again, leaving no discard staged either time', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  onTestFinished(() => warn.mockRestore());
  remove.mockRejectedValueOnce(new Error('thread not found while deleting it'));
  const { click } = row(true, true);
  await click();
  expect(toastError).toHaveBeenCalledExactlyOnceWith('Could not discard the chat', {
    description: 'thread not found while deleting it',
  });
  expect(takeDiscard('chat-1')).toBe(false);

  await click();
  expect(remove).toHaveBeenCalledTimes(2);
  expect(toastError).toHaveBeenCalledTimes(1);
  expect(takeDiscard('chat-1')).toBe(false);
});

it('says why an archive was refused and leaves no choice staged', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  onTestFinished(() => warn.mockRestore());
  const refusal = 'The session of chat chat-1 did not stop, so nothing was archived. Try again.';
  archive.mockRejectedValueOnce(new Error(refusal));
  await row(false, false).click();
  expect(toastError).toHaveBeenCalledExactlyOnceWith('Could not archive the chat', { description: refusal });
  expect(takeArchiveChoice('chat-1')).toBeUndefined();
});
