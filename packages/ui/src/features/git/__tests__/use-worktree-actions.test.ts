// @vitest-environment jsdom
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { ApiRequestError } from '@/lib/api/http';
import { deleteWorktree } from '@/lib/api/git';
import { mfToast } from '@/lib/toast';
import { chatToThreadCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { sessionRows, type SessionRow } from '@/features/sessions/runtime/session-rows';
import { editorBufferKey, useEditorStore } from '@/store/editor';
import { requestGitConfirm } from '../git-confirm';
import { useWorktreeActions } from '../use-worktree-actions';

vi.mock('@/lib/api/git', () => ({ deleteWorktree: vi.fn() }));
vi.mock('../git-confirm', async (load) => ({
  ...(await load<typeof import('../git-confirm')>()),
  requestGitConfirm: vi.fn(),
}));
vi.mock('@/lib/toast', () => ({ mfToast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const LOST = 'Deleting this worktree would lose work: it has uncommitted changes.';
const TOKEN = 'token-for-these-losses';
const lost = (message = LOST, token = TOKEN) => new ApiRequestError(message, [], 409, undefined, token);
const loadBranches = vi.fn(async () => {});

const answer = (yes: boolean) => async (question: Parameters<typeof requestGitConfirm>[0]) => {
  if (yes) await question.action?.();
  return yes;
};

async function deleteFeat(path: string | null = '/b/topic'): Promise<void> {
  const runBusy = (fn: () => Promise<void>) => fn();
  const { result } = renderHook(() => useWorktreeActions({ port: 31415, projectId: 'p1', loadBranches, runBusy }));
  await result.current.handleDeleteWorktree('topic', path ?? undefined, 'feat');
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requestGitConfirm).mockImplementation(answer(true));
  vi.mocked(deleteWorktree).mockResolvedValue({ branchKept: false });
});

it('deletes at once when the daemon has nothing to lose', async () => {
  await deleteFeat();
  expect(deleteWorktree).toHaveBeenCalledExactlyOnceWith(31415, 'p1', '/b/topic', 'feat', undefined);
  expect(requestGitConfirm).toHaveBeenCalledTimes(1);
  expect(mfToast.success).toHaveBeenCalledTimes(1);
});

it('names the unsaved edits in the one question it asks, and deletes nothing after a no', async () => {
  useEditorStore.getState().setBuffer(editorBufferKey('src/app.ts', { worktreePath: '/b/topic' }), 'typed', true);
  onTestFinished(() => useEditorStore.setState({ buffers: new Map() }));
  vi.mocked(requestGitConfirm).mockResolvedValue(false);
  await deleteFeat();
  expect(requestGitConfirm).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      body: 'Removes /b/topic and its branch feat. You can’t undo this. You have unsaved edits in src/app.ts. They can’t be saved once the worktree is deleted.',
    }),
  );
  expect(deleteWorktree).not.toHaveBeenCalled();
});

it('names the edits made through the link a project was opened by, not those of another branch or project', async () => {
  const session = (id: string, projectId: string, worktreePath: string, branchName: string) =>
    chatToThreadCustom({ id, projectId, worktreePath, branchName } as Chat) as unknown as SessionRow;
  sessionRows.replace([
    session('a', 'p1', '/link/topic', 'feat'),
    session('b', 'p1', '/elsewhere/topic', 'fix'),
    session('c', 'p2', '/other/topic', 'feat'),
  ]);
  onTestFinished(() => sessionRows.clear());
  onTestFinished(() => useEditorStore.setState({ buffers: new Map() }));
  for (const folder of ['/link', '/elsewhere', '/other'])
    useEditorStore
      .getState()
      .setBuffer(editorBufferKey(`in${folder}.ts`, { worktreePath: `${folder}/topic` }), 'typed', true);
  await deleteFeat('/real/topic');
  const { body } = vi.mocked(requestGitConfirm).mock.calls[0]![0];
  expect(body).toContain('You have unsaved edits in in/link.ts. They');
});

it('deletes the worktree the menu named, not another with the same directory name', async () => {
  await deleteFeat('/b/topic');
  expect(deleteWorktree).toHaveBeenCalledExactlyOnceWith(31415, 'p1', '/b/topic', 'feat', undefined);
});

it('deletes nothing when the branch list gave no worktree path', async () => {
  await deleteFeat(null);
  expect(deleteWorktree).not.toHaveBeenCalled();
  expect(mfToast.error).toHaveBeenCalledTimes(1);
});

it('sends back the token only after the person has seen the losses', async () => {
  vi.mocked(deleteWorktree).mockRejectedValueOnce(lost());
  await deleteFeat();
  expect(requestGitConfirm).toHaveBeenLastCalledWith(
    expect.objectContaining({ body: LOST, confirmLabel: 'Delete anyway', destructive: true }),
  );
  expect(deleteWorktree).toHaveBeenLastCalledWith(31415, 'p1', '/b/topic', 'feat', TOKEN);
  expect(mfToast.success).toHaveBeenCalledTimes(1);
});

it('asks again when the losses changed while the question was open', async () => {
  const more = `${LOST.slice(0, -1)}; branch feat has commits that no other branch, tag or remote holds.`;
  vi.mocked(deleteWorktree).mockRejectedValueOnce(lost()).mockRejectedValueOnce(lost(more, 'token-for-more'));
  await deleteFeat();
  expect(requestGitConfirm).toHaveBeenCalledTimes(3);
  expect(requestGitConfirm).toHaveBeenLastCalledWith(expect.objectContaining({ body: more }));
  expect(deleteWorktree).toHaveBeenLastCalledWith(31415, 'p1', '/b/topic', 'feat', 'token-for-more');
});

it('keeps the worktree when the person declines to lose the work', async () => {
  vi.mocked(deleteWorktree).mockRejectedValueOnce(lost());
  vi.mocked(requestGitConfirm).mockImplementationOnce(answer(true)).mockResolvedValueOnce(false);
  await deleteFeat();
  expect(deleteWorktree).toHaveBeenCalledTimes(1);
  expect(mfToast.success).not.toHaveBeenCalled();
  expect(loadBranches).not.toHaveBeenCalled();
});

it('does not offer to force a failure that is not about lost work', async () => {
  vi.mocked(deleteWorktree).mockRejectedValueOnce(new ApiRequestError('Worktree path does not exist', [], 400));
  await expect(deleteFeat()).rejects.toThrow('Worktree path does not exist');
  expect(requestGitConfirm).toHaveBeenCalledTimes(1);
  expect(deleteWorktree).toHaveBeenCalledTimes(1);
});

it('does not offer to force losses the daemon could not name a token for', async () => {
  vi.mocked(deleteWorktree).mockRejectedValueOnce(new ApiRequestError(LOST, [], 409));
  await expect(deleteFeat()).rejects.toThrow(LOST);
  expect(requestGitConfirm).toHaveBeenCalledTimes(1);
  expect(deleteWorktree).toHaveBeenCalledTimes(1);
});
