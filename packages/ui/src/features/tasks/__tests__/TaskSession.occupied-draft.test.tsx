/** A shared task's Start beside an unfinished new session, over the real runtime. */
import {
  aui,
  contentOf,
  EMPTY,
  fill,
  flush,
  mount,
  openDraft,
  SETUP,
  switchTo,
} from '../../sessions/runtime/__tests__/sessions-runtime-fixture';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import {
  noteSessionKey,
  typedNotesOf,
  usePendingNotesStore,
} from '@/features/editor/inline-comments/pending-notes-store';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { AdapterInfo, Chat } from '@qlan-ro/mainframe-types';
import { listChats } from '@/lib/api/chats';
import { createAcpSession } from '@/lib/daemon/acp-sessions';
import { seedAdapters } from '@/store/adapters';
import { getDraftConfig, patchDraftConfig, useDraftConfigStore } from '../../sessions/runtime/draft-config';
import { TaskSession } from '../TaskSession';

const providers = vi.hoisted(() => vi.fn(async () => ({ claude: { defaultModel: 'opus' } })));
vi.mock('@/lib/api/settings', () => ({ getProviderSettings: providers }));

const TASK = <TaskSession id="issue:p2:i1" projectId="p2" text="Fix the login" detail />;
const start = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Start session' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Start session' })).toBeEnabled());
  await flush();
};
const configs = () => [...useDraftConfigStore.getState().drafts];
const seed = () =>
  seedAdapters([{ id: 'claude', name: 'Claude', installed: true, models: [{ id: 'opus' }] } as unknown as AdapterInfo]);

it('starts in a chat of its own and leaves the unfinished new session as it was', async () => {
  seed();
  vi.mocked(createAcpSession).mockImplementation(async () => {
    vi.mocked(listChats).mockResolvedValue([{ id: 'task-chat', projectId: 'p2' } as Chat]);
    return { id: 'task-chat' } as Chat;
  });
  mount(TASK);
  const draft = await openDraft();
  await fill(draft);
  const written = contentOf(draft);
  await start();

  expect(aui().threads.getState().mainThreadId).toBe('task-chat');
  expect(contentOf('task-chat')).toEqual({ ...EMPTY, composition: undefined, text: 'Fix the login' });
  expect(vi.mocked(createAcpSession).mock.calls).toMatchObject([
    [1, 'claude', { projectId: 'p2', taskKey: 'issue:p2:i1' }],
  ]);
  await switchTo(draft);
  expect(contentOf(draft)).toEqual(written);
  expect(getDraftConfig(draft)).toEqual(SETUP);
});

it('leaves the unfinished new session as it was when the task cannot start, and nothing of its own', async () => {
  seed();
  vi.mocked(createAcpSession).mockRejectedValue(new Error('offline'));
  mount(TASK);
  const draft = await openDraft();
  await fill(draft);
  const [written, setups] = [contentOf(draft), configs()];
  await start();

  expect(aui().threads.getState().mainThreadId).toBe(draft);
  expect(contentOf(draft)).toEqual(written);
  expect(configs()).toEqual(setups);
});

it('leaves a pending-only comment behind when starting a task', async () => {
  seed();
  vi.mocked(listChats).mockResolvedValue([{ id: 'task-chat', projectId: 'p2' } as Chat]);
  vi.mocked(createAcpSession).mockResolvedValue({ id: 'task-chat' } as Chat);
  mount(TASK);
  const draft = await openDraft();
  const note = { id: 'n', text: 'unfinished', filePath: 'a', lineContent: 'a', startLine: 1, endLine: 1 };
  act(() => usePendingNotesStore.getState().put(noteSessionKey(draft, 'p1'), note));
  await start();
  expect(aui().threads.getState().mainThreadId).toBe('task-chat');
  expect(typedNotesOf(draft)).toEqual([note]);
  expect(getDraftConfig(draft)).toEqual(SETUP);
});

it.each(['worker', 'folder'])('cancels task creation when the %s changes during the provider read', async (place) => {
  seed();
  mount(TASK);
  const draft = await openDraft();
  const worker = getActiveDaemon();
  providers.mockImplementationOnce(async () => {
    if (place === 'worker') setActiveDaemon({ ...worker, id: 'other' });
    else patchDraftConfig(draft, { boundProjectPath: '/other' });
    return { claude: { defaultModel: 'opus' } };
  });
  await start();
  expect(aui().threads.getState().mainThreadId).toBe(draft);
  expect(createAcpSession).not.toHaveBeenCalled();
});
