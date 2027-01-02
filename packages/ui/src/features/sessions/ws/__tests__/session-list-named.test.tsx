// @vitest-environment jsdom
/** Events that name one chat change that row alone, on the real thread list and chats adapter. */
import { act, render, waitFor } from '@testing-library/react';
import { useEffect, useMemo, type FC } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  AssistantRuntimeProvider,
  useAui,
  useExternalStoreRuntime,
  useRemoteThreadListRuntime,
} from '@assistant-ui/react';
import type { AssistantClient, AssistantRuntime, ThreadMessage } from '@assistant-ui/react';
import type { Chat, DaemonEvent, DelegatedTask, DetectedPr } from '@qlan-ro/mainframe-types';

const { ws, listChats } = vi.hoisted(() => {
  let listener: (event: unknown) => void = () => {};
  return {
    listChats: vi.fn(),
    ws: {
      connected: true,
      emit: (event: unknown) => listener(event),
      onEvent: (next: typeof listener) => ((listener = next), () => {}),
      subscribeConnection: () => () => {},
    },
  };
});
vi.mock('../../../../lib/daemon/ws-client', () => ({ daemonWs: ws }));
vi.mock('../../../../lib/host', () => ({ getHost: () => ({ notify: async () => {} }) }));
// `use-saved-workspace-prune.test.tsx` has the worker's answer.
vi.mock('@/lib/api/worker-id', () => ({ readWorkerId: () => new Promise(() => {}) }));
vi.mock('@/lib/api/chats', () => ({ listChats, chatExists: vi.fn(async () => true), getChat: vi.fn() }));

import { chatControllerRegistry } from '../../runtime/chat-controller-registry';
import { DaemonPortProvider } from '../../runtime/daemon-port-context';
import { makeChatsRemoteAdapter } from '../../runtime/chats-remote-adapter';
import { resetSessionListLoadState } from '../../runtime/list-load-state';
import { listedThreadItemsToSessionItems } from '../../view-model/task-chats';
import { refreshChats } from '../refresh-chats';
import { useSessionListRouter } from '../use-session-list-router';

const chat = (id: string, extra: Partial<Chat> = {}) =>
  ({
    id,
    adapterId: 'claude',
    projectId: 'p',
    title: id,
    status: 'active',
    displayStatus: 'idle',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...extra,
  }) as Chat;
const ALL = Array.from({ length: 500 }, (_, i) => chat(`c${i}`));
const TASK = { taskId: 't', role: 'worker', status: 'running' } as unknown as Chat['delegation'];

/** What the daemon has stored; the full list and a named read both answer from it. */
let stored: Map<string, Chat>;
const held: { client?: AssistantClient } = {};
const useThread = (): AssistantRuntime =>
  useExternalStoreRuntime<ThreadMessage>({ isRunning: false, messages: [], onNew: async () => {} });
const Router = () => {
  const client = useAui();
  useEffect(() => void (held.client = client), [client]);
  useSessionListRouter();
  return null;
};
const Harness: FC = () => {
  const adapter = useMemo(() => makeChatsRemoteAdapter(1), []);
  return (
    <DaemonPortProvider port={1}>
      <AssistantRuntimeProvider runtime={useRemoteThreadListRuntime({ runtimeHook: useThread, adapter })}>
        <Router />
      </AssistantRuntimeProvider>
    </DaemonPortProvider>
  );
};

const items = () => held.client?.threads.getState().threadItems ?? [];
const row = (id: string) => items().find((item) => item.id === id);
const listed = () => listedThreadItemsToSessionItems(items());
const fullLists = () => listChats.mock.calls.filter(([, query]) => !query.ids).length;
const emit = (event: Partial<DaemonEvent>) => act(async () => ws.emit(event));
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 230)));

beforeEach(async () => {
  resetSessionListLoadState();
  stored = new Map(ALL.map((item) => [item.id, item]));
  listChats.mockReset().mockImplementation(async (_port: number, query: { ids?: string[] }) => {
    if (!query.ids) return [...stored.values()];
    const found = query.ids.flatMap((id) => stored.get(id) ?? []);
    const parents = found.flatMap((item) => stored.get(item.parentChatId ?? '') ?? []);
    return [...new Set([...parents, ...found])];
  });
  render(<Harness />);
  await waitFor(() => expect(row('c0')).toBeDefined());
});

it('loads the sessions once while a background task keeps reporting', async () => {
  const other = row('c8')?.custom;
  stored.set('c7', chat('c7', { displayStatus: 'working' }));
  for (let i = 0; i < 5; i++) {
    await emit({ type: 'background_task.updated', chatId: 'c7' });
    await settle();
  }
  expect(row('c7')?.custom?.displayStatus).toBe('working');
  expect(row('c8')?.custom).toBe(other);
  expect(fullLists()).toBe(1);
});

it('adds a created chat, retitles one, and drops an ended one that is gone', async () => {
  stored.set('new', chat('new'));
  await emit({ type: 'chat.created', chat: stored.get('new') });
  await waitFor(() => expect(row('new')?.title).toBe('new'));

  await emit({ type: 'chat.updated', chat: chat('new', { title: 'Named' }) });
  await waitFor(() => expect(row('new')?.title).toBe('Named'));

  await settle();
  stored.delete('c1');
  await emit({ type: 'chat.ended', chatId: 'c1' });
  await waitFor(() => expect(row('c1')).toBeUndefined());
  expect(row('new')?.title).toBe('Named');
  expect(fullLists()).toBe(1);
});

it('moves an archived chat out of the sessions, and back once it is restored', async () => {
  stored.set('c2', chat('c2', { status: 'archived' }));
  await emit({ type: 'chat.ended', chatId: 'c2' });
  await waitFor(() => expect(row('c2')?.status).toBe('archived'));
  expect(listed()).toHaveLength(499);
  await emit({ type: 'chat.updated', chat: chat('c2') });
  await waitFor(() => expect(listed()).toHaveLength(500));
  expect(fullLists()).toBe(1);
});

it.each([
  ['archived', true],
  ['archived', false],
  ['deleted', true],
  ['deleted', false],
])('drops a chat created in this run once another client has %s it (open here: %s)', async (change, open) => {
  const { threads } = held.client!;
  await act(() => threads.switchToNewThread());
  const localId = threads.getState().mainThreadId;
  stored.set('mine', chat('mine'));
  chatControllerRegistry.getOrCreate(localId, 1).setRemoteId('mine');
  await act(async () => void (await threads.item({ id: localId }).initialize()));
  await emit({ type: 'chat.created', chat: stored.get('mine') });
  const mine = () => listed().filter((item) => item.remoteId === 'mine');
  await waitFor(() => expect(mine().map((item) => item.id)).toEqual([localId]));
  if (!open) await act(() => threads.switchToThread('c9'));
  await settle();

  if (change === 'archived') stored.set('mine', chat('mine', { status: 'archived' }));
  else stored.delete('mine');
  await emit({ type: 'chat.ended', chatId: 'mine' });
  await waitFor(() => expect(mine()).toEqual([]));
  const stays = change === 'archived' && open;
  await waitFor(() => expect(row(threads.getState().mainThreadId)?.remoteId).toMatch(stays ? 'mine' : /^c\d+$/));
  expect(fullLists()).toBe(1);
});

it('keeps a delegated child inside its parent and leaves side chats and automation chats out', async () => {
  stored.set('child', chat('child', { parentChatId: 'c3', delegation: TASK, automationRunId: 'run' }));
  stored.set('c3', chat('c3', { delegatedWaiting: true }));
  const task = { childChatId: 'child', parentChatId: 'c3' } as DelegatedTask;
  await emit({ type: 'delegated_task.updated', task });
  await waitFor(() => expect(row('child')).toBeDefined());
  expect(row('c3')?.custom?.delegatedWaiting).toBe(true);
  await settle();
  stored.set('auto', chat('auto', { automationRunId: 'run' }));
  await emit({ type: 'background_task.started', chatId: 'auto' });
  await settle();
  await emit({ type: 'background_task.started', chatId: 'side' });
  await settle();
  expect([row('auto'), row('side')]).toEqual([undefined, undefined]);
  expect(listed()).toHaveLength(500);
  expect(fullLists()).toBe(1);
});

it('shows a new pull request, keeps it through an update that does not know it, and says once it was created here', async () => {
  const pr = { url: 'https://example.test/pull/1', number: 1, source: 'mentioned' } as DetectedPr;
  stored.set('c4', chat('c4', { detectedPrs: [pr] }));
  await emit({ type: 'chat.prDetected', chatId: 'c4', pr });
  await waitFor(() => expect(row('c4')?.custom?.detectedPrs).toEqual([pr]));
  await emit({ type: 'chat.updated', chat: chat('c4', { displayStatus: 'working', detectedPrs: [] }) });
  expect(row('c4')?.custom).toMatchObject({ displayStatus: 'working', detectedPrs: [pr] });
  await settle();

  const created: DetectedPr = { ...pr, source: 'created' };
  stored.set('c4', chat('c4', { detectedPrs: [created] }));
  await emit({ type: 'chat.prDetected', chatId: 'c4', pr: created });
  await waitFor(() => expect(row('c4')?.custom?.detectedPrs).toEqual([created]));
  await emit({ type: 'chat.updated', chat: chat('c4', { detectedPrs: [pr] }) });
  expect(row('c4')?.custom?.detectedPrs).toEqual([created]);
});

it('does not let an older answer undo an update that came after it was asked', async () => {
  let answer!: (chats: Chat[]) => void;
  listChats.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  await emit({ type: 'background_task.updated', chatId: 'c5' });
  stored.set('c5', chat('c5', { displayStatus: 'waiting' }));
  await emit({ type: 'chat.updated', chat: stored.get('c5') });
  await act(async () => answer([chat('c5', { displayStatus: 'working' })]));
  expect(row('c5')?.custom?.displayStatus).toBe('waiting');
  await settle();
  expect(row('c5')?.custom?.displayStatus).toBe('waiting');
});

const refresh = (...ids: string[]) => {
  const outcome = refreshChats(held.client!.threads, ids);
  return act(() => outcome);
};

it('reads only the chat this window pinned, tagged or forked', async () => {
  const other = row('c8')?.custom;
  stored.set('c6', chat('c6', { pinned: true, tags: ['later'] }));
  expect(await refresh('c6')).toBe('refreshed');
  expect(row('c6')?.custom).toMatchObject({ pinned: true, tags: ['later'] });
  stored.set('fork', chat('fork'));
  expect(await refresh('fork')).toBe('refreshed');
  await waitFor(() => expect(row('fork')?.title).toBe('fork'));
  expect(row('c8')?.custom).toBe(other);
  expect(fullLists()).toBe(1);
});

it('says the refresh failed only when the full list that stands in for it fails too', async () => {
  listChats.mockRejectedValueOnce(new Error('offline'));
  stored.set('c6', chat('c6', { pinned: true }));
  expect(await refresh('c6')).toBe('refreshed');
  expect(row('c6')?.custom?.pinned).toBe(true);
  await settle();
  listChats.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'));
  expect(await refresh('c6')).toBe('failed');
  await settle();
  expect(await refresh('c6')).toBe('refreshed');
});
