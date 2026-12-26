/** useArchiveSession over the real confirm bridge: aui hears of an archive only once the worktree question is answered. */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';

const { archive, remove, toastError } = vi.hoisted(() => ({ archive: vi.fn(), remove: vi.fn(), toastError: vi.fn() }));
vi.mock('@assistant-ui/react', () => ({ useAui: () => ({ threadListItem: { archive, delete: remove } }) }));
const { info } = vi.hoisted(() => ({ info: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: toastError, info, dismiss: vi.fn() } }));
import { archiveAfterUndo } from '../undo-archive';
import { useWithoutConsults } from '../../../projects/consults/consult-chats';
import { rowItem } from '../../__tests__/session-rows-fixture';

import {
  takeArchiveChoice,
  takeDiscard,
  useArchivePrompt,
  type ArchiveChoice,
} from '../../runtime/archive-confirm-bridge';
import { useConfirmBridge } from '@/lib/confirm-bridge';
import { editorBufferKey, useEditorStore } from '@/store/editor';
import { clearDiscardStarted, useArchiveSession } from '../use-archive-session';

function row(worktreePath: string | undefined, temporary: boolean) {
  const { result } = renderHook(() => useArchiveSession(rowItem('chat-1', { worktreePath, temporary })));
  return { click: () => act(async () => result.current()) };
}
const asked = () => useArchivePrompt.getState().pending;
const discarding = () => useConfirmBridge.getState().pending;
const answer = (yes: boolean) => act(async () => useConfirmBridge.getState().resolve(yes));

beforeEach(() => {
  vi.resetAllMocks();
  clearDiscardStarted('chat-1');
});

it.each<[name: string, answer: ArchiveChoice, archives: unknown[]]>([
  ['keep', { deleteWorktree: false }, [{ deleteWorktree: false }]],
  ['delete', { deleteWorktree: true }, [{ deleteWorktree: true }]],
  ['cancel', 'cancel', []],
])('asks about the worktree first, then follows the answer: %s', async (_name, answer, archives) => {
  archive.mockImplementation(() => takeArchiveChoice('chat-1'));
  await row('/wt/c1', false).click();
  expect(asked()).toMatchObject({ remoteId: 'chat-1', worktreePath: '/wt/c1' });
  expect(archive).not.toHaveBeenCalled();

  await act(async () => useArchivePrompt.getState().resolve(answer));
  expect(archive.mock.results.map(({ value }) => value as unknown)).toEqual(archives);
  expect(takeArchiveChoice('chat-1')).toBeUndefined();
});

it.each<[string, deleteWorktree: boolean, goOn: boolean | null, archives: unknown[]]>([
  ['deleting the worktree after a yes', true, true, [{ deleteWorktree: true }]],
  ['nothing after a no', true, false, []],
  ['at once when the worktree stays', false, null, [{ deleteWorktree: false }]],
])('names unsaved edits the delete would lose, and archives %s', async (_name, deleteWorktree, goOn, archives) => {
  useEditorStore.getState().setBuffer(editorBufferKey('docs/plan.md', { worktreePath: '/wt/c1' }), 'typed', true);
  onTestFinished(() => useEditorStore.setState({ buffers: new Map() }));
  archive.mockImplementation(() => takeArchiveChoice('chat-1'));
  await row('/wt/c1', false).click();
  await act(async () => useArchivePrompt.getState().resolve({ deleteWorktree }));

  const question = useConfirmBridge.getState().pending;
  expect(question?.body ?? null).toBe(
    goOn === null ? null : 'You have unsaved edits in docs/plan.md. They can’t be saved once the worktree is deleted.',
  );
  if (goOn !== null) {
    expect(archive).not.toHaveBeenCalled();
    await act(async () => useConfirmBridge.getState().resolve(goOn));
  }
  expect(archive.mock.results.map(({ value }) => value as unknown)).toEqual(archives);
});

it('asks once before a temporary chat goes, and discards it once for a double click', async () => {
  let done = () => {};
  // For a row that is not open, the adapter takes the staged flag before its request settles.
  remove.mockImplementation(() => {
    const discard = takeDiscard('chat-1');
    return new Promise((resolve) => (done = () => resolve(discard)));
  });
  const { click } = row('/wt/c1', true);
  await click();
  const question = discarding();
  await click();
  expect(discarding()).toBe(question);
  expect(remove).not.toHaveBeenCalled();

  await answer(true);
  await click();
  await act(async () => done());
  expect(remove).toHaveBeenCalledTimes(1);
  await expect(remove.mock.results[0]!.value).resolves.toBe(true);
  expect([asked(), takeArchiveChoice('chat-1')]).toEqual([null, undefined]);
  expect(archive).not.toHaveBeenCalled();
  expect(toastError).not.toHaveBeenCalled();
});

it('says a discard failed and lets the user try again, leaving no discard staged either time', async () => {
  remove.mockRejectedValueOnce(new Error('thread not found while deleting it'));
  const { click } = row('/wt/c1', true);
  await click();
  await answer(true);
  expect(toastError).toHaveBeenCalledExactlyOnceWith('Couldn’t discard the session', {
    description: 'thread not found while deleting it',
  });
  expect(takeDiscard('chat-1')).toBe(false);

  await click();
  await answer(true);
  expect(remove).toHaveBeenCalledTimes(2);
  expect(toastError).toHaveBeenCalledTimes(1);
  expect(takeDiscard('chat-1')).toBe(false);
});

it('says why an archive was refused and leaves no choice staged', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  onTestFinished(() => warn.mockRestore());
  const refusal = 'The session of chat chat-1 did not stop, so nothing was archived. Try again.';
  archive.mockRejectedValueOnce(new Error(refusal));
  await row('/wt/c1', false).click();
  await act(async () => useArchivePrompt.getState().resolve({ deleteWorktree: false }));
  expect(toastError).toHaveBeenCalledExactlyOnceWith('Couldn’t archive the session', { description: refusal });
  expect(takeArchiveChoice('chat-1')).toBeUndefined();
});

it('Undo returns the same pinned session to its original place without discarding its work', async () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const rows = [rowItem('before'), rowItem('target', { pinned: true, tags: ['test'] }), rowItem('after')];
  const { result } = renderHook(() => useWithoutConsults('here')(rows));
  let pending: Promise<void>;
  act(() => {
    pending = archiveAfterUndo('here', 'target', 'Notes', archive);
  });
  expect(result.current.map((row) => row.id)).toEqual(['before', 'after']);
  const { action } = info.mock.calls[0]![1] as { action: { label: string; onClick: () => void } };
  expect(action.label).toBe('Undo');
  await act(async () => {
    action.onClick();
    await pending;
    await vi.advanceTimersByTimeAsync(7000);
  });
  expect(result.current).toEqual(rows);
  expect(result.current[1]).toBe(rows[1]);
  expect(archive).not.toHaveBeenCalled();
});
