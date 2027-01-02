/** What happens to other sessions, here or on another device, leaves alone what the person writes or reads. */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useOutbox } from '@/features/chat/outbox/outbox';
import { useReturnToChatsOnActivate } from '@/layout/use-return-to-chats-on-activate';
import type { Chat } from '@qlan-ro/mainframe-types';
import { useConfirmBridge } from '@/lib/confirm-bridge';
import { daemonWs } from '@/lib/daemon/ws-client';
import { resetHostForTesting } from '@/lib/host';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useUiPrefs } from '@/store/ui-prefs';
import { useFollowedShare } from '../../branch-view/navigation';
import { leaveColumnGuest } from '../new-thread/column-guest';
import { useDraftReturnTarget } from '../new-thread/use-draft-return-target';
import { finishArchive } from '../sidebar/undo-archive';
import { useArchivePrompt } from '../runtime/archive-confirm-bridge';
import { setDraftConfig, useDraftConfigStore } from '../runtime/draft-config';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { ComposerPrimitive, useAui } from '@assistant-ui/react';
import { chat, installWorkers, project, show, workers } from './workers-fixture';

const { local } = workers;
const current = () => screen.getByTestId('on-screen').textContent;
const message = () => screen.getByTestId<HTMLInputElement>('message').value;
const type = (value: string) => fireEvent.input(screen.getByTestId('message'), { target: { value } });
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 150)));
const row = (id: string) => document.querySelector<HTMLElement>(`[data-chat-id="${id}"]`)!;
const open = (id: string) => fireEvent.click(row(id).querySelector('button')!);

let threads: ReturnType<typeof useAui>['threads'];
let composer: ReturnType<typeof useAui>['composer'];
function Beside() {
  const aui = useAui();
  useEffect(() => void ({ threads, composer } = aui), [aui]);
  useReturnToChatsOnActivate();
  return null;
}

beforeEach(async () => {
  localStorage.clear();
  useWorkerSessions.setState({ workers: {} });
  useDraftConfigStore.setState({ drafts: new Map() });
  useDraftReturnTarget.setState({ returnThreadId: null });
  useOutbox.setState({ records: [] });
  useUiPrefs.setState({ sidebarView: 'chats' });
  useSidebarPrefs.setState({ folded: { p: false }, hiddenProjects: [] });
  await installWorkers();
  daemonWs.setPort(4100);
  daemonWs.connect();
  local.projects = [project('p', 'Garden')];
  local.chats = [chat('plans', 'Plans', 'p', 20), chat('ideas', 'Ideas', 'p', 30), chat('notes', 'Notes', 'p', 40)];
});
afterEach(() => {
  cleanup();
  leaveColumnGuest();
  useArchivePrompt.getState().resolve('cancel');
  useConfirmBridge.getState().resolve(false);
  daemonWs.disconnect();
  resetHostForTesting();
  vi.unstubAllGlobals();
});

async function start() {
  show(<Beside />);
  await waitFor(() => expect(current()).toBe('local/plans'));
}

/** A New session started from the one on screen. */
async function startDraft() {
  const { mainThreadId } = threads.getState();
  await act(async () => {
    useDraftReturnTarget.getState().setReturnTarget(mainThreadId);
    await threads.switchToNewThread();
  });
  const id = threads.getState().mainThreadId;
  act(() => setDraftConfig(id, { projectId: 'p', adapterId: 'claude' } as Parameters<typeof setDraftConfig>[1]));
  expect(current()).toBe('local/draft');
}

it('stays on a session that is archived on another device, with what was typed', async () => {
  await start();
  type('half a thought');
  act(() => local.update({ id: 'plans', status: 'archived' }));
  await settle();
  expect(current()).toBe('local/plans');
  expect(message()).toBe('half a thought');
});

it('stays in Tasks when the open session is archived on another device', async () => {
  await start();
  act(() => useUiPrefs.getState().setSidebarView('tasks'));
  act(() => local.update({ id: 'plans', status: 'archived' }));
  await settle();
  expect(useUiPrefs.getState().sidebarView).toBe('tasks');
});

it.each([
  ['stays on the first message while it is written', 'hello', 'local/draft'],
  ['opens the first session when nothing was typed', '', 'local/first'],
])('%s and a session starts on another device', async (_what, text, expected) => {
  local.chats = [];
  show(<Beside />);
  await settle();
  if (text) type(text);
  local.chats = [chat('first', 'First', 'p', 0)];
  act(() => local.update({ id: 'first' }));
  await settle();
  expect(current()).toBe(expected);
  expect(message()).toBe(text);
});

it('stays on a first message with only a file chosen from the picker', async () => {
  local.chats = [];
  show(
    <>
      <Beside />
      <ComposerPrimitive.AddAttachment>Attach</ComposerPrimitive.AddAttachment>
    </>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Attach' }));
  const file = new File(['hello'], 'notes.txt', { type: 'text/plain' });
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file] } });
  await waitFor(() => expect(composer.getState().attachments).toHaveLength(1));
  local.chats = [chat('first', 'First', 'p', 0)];
  act(() => local.update({ id: 'first' }));
  await settle();
  expect(current()).toBe('local/draft');
  expect(composer.getState().attachments[0]?.name).toBe('notes.txt');
});

it('opens the last session over a draft that an earlier run left', async () => {
  local.chats = [];
  show(<Beside />);
  await settle();
  act(() => composer.setText('from yesterday'));
  local.chats = [chat('first', 'First', 'p', 0)];
  act(() => local.update({ id: 'first' }));
  await waitFor(() => expect(current()).toBe('local/first'));
});

it.each([
  ['kept without text', ''],
  ['written', 'a new idea'],
])(
  'stays on a draft, %s, the person came back to when the session seen in between is archived',
  async (_what, text) => {
    await start();
    await startDraft();
    if (text) type(text);
    open('ideas');
    await waitFor(() => expect(current()).toBe('local/ideas'));
    if (!text)
      act(() => setDraftConfig(threads.getState().newThreadId!, { projectId: 'p', adapterId: 'claude' } as never));
    fireEvent.click(await screen.findByTestId('sessions-draft-row'));
    await waitFor(() => expect(current()).toBe('local/draft'));
    act(() => local.update({ id: 'ideas', status: 'archived' }));
    await settle();
    expect(current()).toBe('local/draft');
    expect(message()).toBe(text);
  },
);

it('stays on the open session when a draft is discarded from the sidebar', async () => {
  await start();
  await startDraft();
  type('a new idea');
  open('ideas');
  await waitFor(() => expect(current()).toBe('local/ideas'));
  fireEvent.click(await screen.findByTestId('sessions-draft-row-discard'));
  await settle();
  expect(current()).toBe('local/ideas');
  expect(screen.queryByTestId('sessions-draft-row')).toBeNull();
});

it('falls back to a listed session ahead of a newer bot answer', async () => {
  local.chats = [
    chat('asked', 'Review the plan', 'p', 1, { askedByChatId: 'plans' }),
    chat('plans', 'Plans', 'p', 20, { status: 'archived' }),
    chat('ideas', 'Ideas', 'p', 30),
  ];
  show(<Beside />);
  await waitFor(() => expect(current()).not.toBe('local/draft'));
  expect(current()).toBe('local/ideas');
});

it('keeps a shared session open when another row is pinned, and leaves it for a click on the row', async () => {
  await start();
  act(() => useFollowedShare.setState({ followed: { share: { id: 's1' } } as never }));
  expect(current()).toBe('share:s1');
  fireEvent.mouseEnter(row('plans'));
  fireEvent.click(screen.getByTestId('sessions-row-action-pin'));
  await settle();
  expect(current()).toBe('share:s1');
  open('plans');
  await waitFor(() => expect(current()).toBe('local/plans'));
});

it.each(['archived', 'deleted'] as const)(
  'returns to the first listed session when the draft target was %s',
  async (how) => {
    await start();
    await startDraft();
    if (how === 'archived') act(() => local.update({ id: 'plans', status: 'archived' }));
    else {
      local.chats = local.chats.filter(({ id }) => id !== 'plans');
      await act(() => threads.reload());
    }
    await waitFor(() => expect(row('plans')).toBeNull());
    fireEvent.click(await screen.findByTestId('sessions-draft-row-discard'));
    await waitFor(() => expect(current()).toBe('local/ideas'));
  },
);

it.each<[string, Partial<Chat>, string]>([
  ['archives an idle session', {}, 'archive-idle'],
  ['archives a busy session', { displayStatus: 'working' }, 'archive'],
  ['archives a worktree session', { worktreePath: '/srv/worktree' }, 'archive'],
  ['discards a temporary session', { temporary: true }, 'discard'],
])('keeps the shared session open when the sidebar %s behind it', async (_what, extra, action) => {
  Object.assign(local.chats[0]!, extra);
  show(<Beside />);
  await waitFor(() => expect(row('plans')).toBeTruthy());
  open('plans');
  await waitFor(() => expect(current()).toBe('local/plans'));
  act(() => useFollowedShare.setState({ followed: { share: { id: 's1' } } as never }));
  fireEvent.contextMenu(row('plans'));
  fireEvent.click(await screen.findByTestId('sessions-ctx-archive'));
  if (action === 'archive-idle') await act(() => finishArchive('local', 'plans'));
  if (action === 'archive') act(() => useArchivePrompt.getState().resolve({ deleteWorktree: false }));
  if (action === 'discard') act(() => useConfirmBridge.getState().resolve(true));
  await waitFor(() => expect(local.changes[0]).toContain(`POST /api/chats/plans/${action}`));
  await waitFor(() => expect(threads.getState().mainThreadId).toBe('ideas'));
  expect(current()).toBe('share:s1');
});
