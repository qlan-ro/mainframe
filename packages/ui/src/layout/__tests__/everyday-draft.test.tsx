import {
  aui,
  contentOf,
  flush,
  LOCAL,
  mount,
  openDraft,
  switchTo,
  text,
  toast,
} from '@/features/sessions/runtime/__tests__/sessions-runtime-fixture';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Chat, Project } from '@qlan-ro/mainframe-types';
import { getAttachment, uploadAttachments, type LoadedAttachment } from '@/lib/api/attachments';
import { listChats, takeBackQueuedMessage } from '@/lib/api/chats';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { getHost } from '@/lib/host';
import { useAppUpdate } from '@/store/app-update';
import { useProjectsStore } from '@/store/projects';
import { useDraftCarry, leaveWorker } from '@/features/sessions/new-thread/draft-carry';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { patchDraftConfig, useDraftConfig, getDraftConfig } from '@/features/sessions/runtime/draft-config';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import { DraftBranchPicker } from '@/features/chat/composer/strips/DraftBranchPicker';
import {
  Controls,
  Editor,
  Preview,
  project,
  capture,
  comment,
} from '@/features/sessions/runtime/__tests__/draft-workspace';
import { acp, startDaemon, stopDaemon, queue } from '@/features/chat/outbox/__tests__/every-send-kit';
import { restartOutbox } from '@/features/chat/outbox/__tests__/outbox-kit';
import { useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { UpdateButton } from '../UpdateButton';

vi.mock('@/lib/api/files', () => ({ getFileForView: async () => ({ content: 'hello' }) }));
vi.mock('@/lib/api/git', () => ({
  getGitBranch: async () => ({ branch: 'main' }),
  getGitBranches: async () => ({ current: 'main', local: [{ name: 'main' }] }),
  getProjectWorktrees: async () => [{ path: '/tree', branch: 'refs/heads/feature' }],
}));

const uploads = new Map<string, LoadedAttachment>();
function connect() {
  startDaemon();
  vi.mocked(uploadAttachments).mockImplementation(async (_port, chat, items) =>
    items.map((item) => {
      const id = 'up-' + uploads.size;
      uploads.set(chat + '/' + id, {
        ...item,
        kind: item.mediaType.startsWith('image/') ? 'image' : 'file',
        sizeBytes: atob(item.data).length,
      });
      return id;
    }),
  );
  vi.mocked(getAttachment).mockImplementation(async (_port, chat, id) => {
    const file = uploads.get(chat + '/' + id);
    if (!file) throw new Error('Missing upload');
    return file;
  });
}

function Workspace() {
  useDraftCarry();
  const id = useActiveThreadId();
  const draft = useDraftConfig(id ?? null);
  return (
    <>
      {id && draft?.projectId && <DraftBranchPicker localId={id} draft={draft} projectId={draft.projectId} />}
      <Editor />
      <Controls />
      <Preview />
      <UpdateButton />
    </>
  );
}

const write = (value: string) => fireEvent.change(screen.getByTestId('field'), { target: { value } });
const press = async (id: string) => {
  const button = await screen.findByTestId(id, {}, { timeout: 4000 });
  await waitFor(() => expect(button).toBeEnabled());
  await act(async () => void fireEvent.click(button));
  await flush();
};

async function firstMessage(thread: string) {
  write('Please review');
  await act(async () => {
    await aui().composer.addAttachment(new File(['notes'], 'notes.txt', { type: 'text/plain' }));
  });
  comment('Check the name');
  await press('composer-branch-picker');
  fireEvent.change(screen.getByTestId('composer-branch-search'), { target: { value: 'feature' } });
  await press('composer-branch-worktree-feature');
  expect(getDraftConfig(thread)?.worktreePath).toBe('/tree');
  expect(toast.info.mock.lastCall?.[0]).toBe('Draft changed');
  act(() => toast.info.mock.lastCall![1].action.onClick());
  expect(screen.getByDisplayValue('Check the name')).toBeVisible();
  expect(contentOf(thread)).toMatchObject({ text: 'Please review', files: ['notes.txt'] });
  await press('editor-comment-widget-save');
  await press('chat-composer-send');
  await waitFor(() => expect(acp.promptCalls).toHaveLength(1));
  const call = acp.promptCalls[0]!;
  expect(call.text).toContain('Please review');
  expect(call.text).toContain('Check the name');
  expect(call.request._meta?.['_mainframe.dev']).toMatchObject({ attachmentIds: ['up-0'] });
  await act(async () => call.insert('first'));
  const chat = call.request.sessionId;
  act(() => acp.emitUpdate(chat, { sessionUpdate: 'state_update', state: 'running' }));
  return chat;
}

const withdrawal = (withdrawn: string) => ({ code: -32800, data: { '_mainframe.dev': { withdrawn } } });
const revised = 'Look at the blue button';

async function queueAndEdit(chat: string, thread: string) {
  await capture();
  fireEvent.change(await screen.findByTestId('picked-note-input'), { target: { value: 'Too dark' } });
  await press('picked-note-save');
  expect(contentOf(thread).items).toMatchObject([{ kind: 'capture', note: 'Too dark' }]);
  write('Look at the button');
  await press('chat-composer-send-running');
  await waitFor(() => expect(acp.promptCalls).toHaveLength(2));
  const call = acp.promptCalls[1]!;
  const meta = call.request._meta?.['_mainframe.dev'] as { attachmentIds: string[] };
  const row = { ...(await queue(call)), attachmentIds: meta.attachmentIds };
  expect(row.attachmentIds).toEqual(['up-1']);
  act(() => acp.emitQueueState(chat, [row]));
  vi.mocked(takeBackQueuedMessage).mockResolvedValueOnce({ outcome: 'cancelled', message: row });
  await press('chat-queued-edit');
  await act(async () => {
    call.refuse(withdrawal('removed'));
    acp.emitQueueState(chat, []);
  });
  await waitFor(() => expect(text()).toBe('Look at the button'));
  expect(contentOf(thread).items).toMatchObject([{ kind: 'capture', note: 'Too dark' }]);
  write(revised);
  await press('chat-composer-send-running');
  await waitFor(() => expect(acp.promptCalls).toHaveLength(3));
  expect(acp.promptCalls[2]!.text).toContain(revised);
  expect(acp.promptCalls[2]!.text).toContain('Too dark');
  await press('chat-composer-cancel');
  await waitFor(() => expect(acp.cancelCalls).toContain(chat));
  await act(async () => acp.promptCalls[2]!.refuse(withdrawal('session_cancel')));
  act(() => acp.emitUpdate(chat, { sessionUpdate: 'state_update', state: 'idle' }));
  await waitFor(() => expect(text()).toBe(revised));
}

async function changeWorker(target: typeof LOCAL, chats: Chat[]) {
  act(() => void leaveWorker(target.id));
  cleanup();
  chatControllerRegistry.disposeAll();
  setActiveDaemon(target);
  vi.mocked(listChats).mockResolvedValue(chats);
  mount(<Workspace />);
  await flush();
}

async function roundTrip(chat: string, thread: string) {
  const other = await openDraft();
  act(() => patchDraftConfig(other, { projectId: 'p2' }));
  project('p2');
  expect(text()).toBe('');
  await switchTo(thread);
  project();
  expect(text()).toBe(revised);
  await changeWorker({ ...LOCAL, id: 'remote-1', kind: 'remote', label: 'Studio' }, []);
  expect(text()).toBe('');
  await changeWorker(LOCAL, [{ id: chat, projectId: 'p1', title: 'Review' } as Chat]);
  await switchTo(chat);
  await waitFor(() => expect(text()).toBe(revised));
  expect(contentOf(chat).items).toMatchObject([{ kind: 'capture' }]);
}

async function update(chat: string) {
  const install = vi.spyOn(getHost().updates, 'install').mockResolvedValue(undefined);
  act(() => useAppUpdate.setState({ status: { state: 'downloaded', version: '2.0' } }));
  await flush();
  fireEvent.pointerDown(screen.getByTestId('title-bar-update'), { button: 0 });
  await press('title-bar-update-app');
  expect(install).toHaveBeenCalledOnce();
  cleanup();
  stopDaemon();
  chatControllerRegistry.disposeAll();
  useDraftContent.setState({ byThread: {} });
  await restartOutbox();
  connect();
  mount(<Workspace />);
  await flush();
  await switchTo(chat);
  await waitFor(() => expect(text()).toBe(revised));
  expect(contentOf(chat).items).toMatchObject([{ kind: 'capture', imageDataUrl: 'data:image/png;base64,iVBORw==' }]);
}

afterEach(() => {
  cleanup();
  stopDaemon();
  setActiveDaemon(LOCAL);
  vi.restoreAllMocks();
  useAppUpdate.setState({ status: { state: 'not-available' } });
});

it('keeps a working day of comments, captures and queue edits across sessions, projects, workers and an update', async () => {
  useProjectsStore.setState({
    listed: true,
    projects: [
      { id: 'p1', name: 'Review', path: '/repo' },
      { id: 'p2', name: 'Notes', path: '/other' },
    ] as Project[],
  });
  project();
  connect();
  mount(<Workspace />);
  const thread = await openDraft();
  const chat = await firstMessage(thread);
  await queueAndEdit(chat, thread);
  await roundTrip(chat, thread);
  expect(toast.error).not.toHaveBeenCalled();
  await update(chat);
  expect(toast.warning).not.toHaveBeenCalled();
  expect(toast.error).not.toHaveBeenCalled();
}, 30000);
