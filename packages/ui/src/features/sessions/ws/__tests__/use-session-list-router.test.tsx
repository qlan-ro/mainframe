/** The real router, stores and layout over a double of the list; `session-list-reconnect.test.tsx` has the real list. */
import { Fragment, type ComponentType, type PropsWithChildren } from 'react';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import type { BackgroundTask, Chat, DaemonEvent, DelegatedTask, DetectedPr } from '@qlan-ro/mainframe-types';

interface Item {
  id: string;
  remoteId?: string;
  status?: string;
  custom?: {
    projectId: string;
    updatedAt: number;
    noProject?: boolean;
    sideChatId?: string;
    sideChatWaiting?: boolean;
  };
}

const h = vi.hoisted(() => {
  const listeners = <T,>() => {
    const all = new Set<T>();
    return { all, subscribe: (listener: T) => (all.add(listener), () => void all.delete(listener)) };
  };
  const events = listeners<(event: DaemonEvent) => void>();
  const connection = listeners<() => void>();
  const state = { mainThreadId: null as string | null, threadItems: [] as Item[] };
  const threads = { reload: vi.fn(), switchToThread: vi.fn(), getState: () => state };
  return {
    events: events.all,
    connection: connection.all,
    ws: { connected: true, onEvent: events.subscribe, subscribeConnection: connection.subscribe },
    state,
    threads,
    client: { threads },
    notify: vi.fn(),
    listChats: vi.fn(),
  };
});
vi.mock('@/lib/api/chats', () => ({ listChats: h.listChats, chatExists: vi.fn() }));
vi.mock('../../../../lib/daemon/ws-client', () => ({ daemonWs: h.ws }));
vi.mock('../../../../lib/host', () => ({ getHost: () => ({ notify: h.notify }) }));
// `use-saved-workspace-prune.test.tsx` has the worker's answer.
vi.mock('@/lib/api/worker-id', () => ({ readWorkerId: () => new Promise(() => {}) }));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAui: () => h.client,
  useAuiState: (select: (state: unknown) => unknown) => select({ threads: h.state }),
}));

import { handoffDraft, takeStash } from '@/features/chat/runtime/draft-stash';
import { useHeldQueue } from '@/features/chat/composer/queue/held-queue-store';
import { holdUnsent, useUnsentMessages } from '@/features/chat/composer/unsent/unsent-store';
import { disclosureStore } from '@/features/chat/messages/turn/disclosure-store';
import { __resetSideChatRegistryForTests, registerSideChat } from '@/features/side-chat/side-chat-ids';
import { useMountedConversations } from '@/features/workspace-chat/mounted-conversations';
import { useLastSessionStore } from '@/store/last-session';
import { useLayoutStore } from '@/store/layout';
import { ConnectionStatusProvider } from '@/app/ConnectionStatusContext';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useUnreadStore } from '@/store/unread-store';
import { DaemonPortProvider } from '../../runtime/daemon-port-context';
import { useNewThreadSwitchPending } from '../../new-thread/new-thread-switch-pending';
import { useDraftReturnTarget } from '../../new-thread/use-draft-return-target';
import { useSessionListRouter } from '../use-session-list-router';

const DRAFT = '__LOCALID_draft';
const CHAT = { id: 'c1', status: 'active', displayStatus: 'working', temporary: false } as Chat;
const TASK = {} as BackgroundTask;
const DELEGATED = { id: 't', childChatId: 'child', parentChatId: 'c1' } as DelegatedTask;
const NOTE = { type: 'chat.notification', title: 'Title', body: 'Body', level: 'success' } as const;

const item = (id: string, updatedAt = 1, extra: Partial<Item> = {}): Item => ({
  id,
  remoteId: id,
  status: 'regular',
  custom: { projectId: 'p1', updatedAt },
  ...extra,
});
const updated = (chat: Partial<Chat>, reason?: 'completed' | 'error' | 'interrupted'): DaemonEvent => ({
  type: 'chat.updated',
  chat: { ...CHAT, ...chat },
  reason,
});
const notification = (chatId: string, kind?: 'attention_request' | 'task_complete') => ({ ...NOTE, chatId, kind });

function open(mainThreadId: string | null, threadItems: Item[], Outer: ComponentType<PropsWithChildren> = Fragment) {
  Object.assign(h.state, { mainThreadId, threadItems });
  const wrapper = ({ children }: PropsWithChildren) => (
    <DaemonPortProvider port={1}>
      <Outer>{children}</Outer>
    </DaemonPortProvider>
  );
  const { rerender, unmount } = renderHook(() => useSessionListRouter(), { wrapper });
  return {
    unmount,
    show: (next: Partial<typeof h.state>) => (Object.assign(h.state, next), rerender()),
  };
}
const emit = (event: DaemonEvent) => act(() => h.events.forEach((listener) => listener(event)));
const switchPending = (count: number) => act(() => useNewThreadSwitchPending.setState({ count }));
const viewInTabs = (...ids: string[]) => act(() => useMountedConversations.setState({ viewed: new Set(ids) }));
const unread = () => [...useUnreadStore.getState().unread];
const asked = () => h.listChats.mock.calls.map(([, query]) => (query as { ids: string[] }).ids);
const opened = () => h.threads.switchToThread.mock.calls.map(([id]) => id as string);

beforeEach(() => {
  vi.clearAllMocks();
  h.notify.mockResolvedValue(undefined);
  h.listChats.mockResolvedValue([]);
  __resetSideChatRegistryForTests();
  viewInTabs();
  switchPending(0);
  useUnreadStore.setState({ unread: new Set() });
  useSidebarPrefs.setState({ hiddenProjects: [] });
  useLastSessionStore.setState({ lastSessionId: null, lastByProject: {} });
  useLayoutStore.setState({ sessions: new Map(), activeSessionId: null });
  useDraftReturnTarget.setState({ returnThreadId: null });
});

it.each<[name: string, event: DaemonEvent, reads: string[], dots: string[], banners?: string[][]]>([
  ['a created chat', { type: 'chat.created', chat: CHAT }, ['c1'], []],
  ['an ended chat', { type: 'chat.ended', chatId: 'c1' }, ['c1'], []],
  ['a chat that works', updated({}), ['c1'], []],
  ['a chat that waits', updated({ displayStatus: 'waiting' }), ['c1'], ['c1']],
  ['a completed run', updated({ displayStatus: 'idle' }, 'completed'), ['c1'], ['c1']],
  ['a failed run', updated({ displayStatus: 'idle' }, 'error'), ['c1'], ['c1']],
  ['an interrupted run', updated({ displayStatus: 'idle' }, 'interrupted'), ['c1'], []],
  ['a side chat answer', updated({ temporary: true, parentChatId: 'p' }, 'completed'), ['p'], ['c1']],
  ['a side chat', updated({ temporary: true, parentChatId: 'p', displayStatus: 'waiting' }), ['p'], []],
  ['a pull request', { type: 'chat.prDetected', chatId: 'c1', pr: {} as DetectedPr }, ['c1'], []],
  ['a delegated task', { type: 'delegated_task.updated', task: DELEGATED }, ['child', 'c1'], []],
  ['a started background task', { type: 'background_task.started', chatId: 'c1', task: TASK }, ['c1'], []],
  ['an updated background task', { type: 'background_task.updated', chatId: 'c1', task: TASK }, ['c1'], []],
  ['an ended background task', { type: 'background_task.ended', chatId: 'c1', task: TASK }, ['c1'], []],
  ['an unrelated event', { type: 'context.updated', chatId: 'c1' }, [], []],
  ['a notification', notification('c1'), [], ['c1']],
  ['a finished task', notification('c1', 'task_complete'), [], ['c1']],
  ['a side chat notification', notification('side-1'), [], []],
  ['an attention request', notification('c1', 'attention_request'), [], ['c1'], [['Title', 'Body']]],
])('reads the chat of %s, and updates the dots and the OS banner', (_name, event, reads, dots, banners = []) => {
  registerSideChat('side-1', 'c1');
  open(null, []);
  emit(event);
  expect(asked()).toEqual(reads.length > 0 ? [reads] : []);
  expect(h.threads.reload).not.toHaveBeenCalled();
  expect(unread()).toEqual(dots);
  expect(h.notify.mock.calls).toEqual(banners);
});

it('refreshes the archive warning when a side chat starts working', () => {
  open(null, [
    item('c1', 1, { custom: { projectId: 'p1', updatedAt: 1, sideChatId: 'side', sideChatWaiting: false } }),
  ]);
  emit(updated({ id: 'side', temporary: true, parentChatId: 'c1', displayStatus: 'working' }));
  expect(asked()).toEqual([['c1']]);
});

it('reads the parent once its side chat waits in a Computer Use panel, and again once it doesn’t', () => {
  const side = { id: 'side', temporary: true, parentChatId: 'c1', displayStatus: 'idle' as const };
  const parent = (sideChatWaiting: boolean) => {
    const known = { sideChatId: 'side', sideChatWaiting };
    return item('c1', 1, { custom: { projectId: 'p1', updatedAt: 1, ...known } });
  };
  const view = open(null, [parent(false)]);
  emit(updated(side));
  expect(asked()).toEqual([]);
  emit(updated({ ...side, computerWaiting: 'app' }));
  expect(asked()).toEqual([['c1']]);
  view.show({ threadItems: [parent(true)] });
  emit(updated({ ...side, computerWaiting: 'app' }));
  expect(asked()).toHaveLength(1);
});

it('reads at once and once more for a burst, and no more after unmount', async () => {
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  const view = open(null, []);
  const burst = () => ['c1', 'c2', 'c3', 'c2'].forEach((id) => emit(updated({ id })));
  const wait = () => act(() => vi.advanceTimersByTimeAsync(200));
  burst();
  expect(asked()).toEqual([['c1']]);
  await wait();
  expect(asked()).toEqual([['c1'], ['c2', 'c3']]);
  await wait();
  expect(asked()).toHaveLength(2);

  burst();
  view.unmount();
  await wait();
  expect(asked()).toHaveLength(3);
  expect([h.events.size, h.connection.size]).toEqual([0, 0]);
});

it('loads the whole list when a read fails or very many chats are named at once', async () => {
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  open(null, []);
  h.listChats.mockRejectedValueOnce(new Error('offline'));
  emit({ type: 'chat.ended', chatId: 'c0' });
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(h.threads.reload).toHaveBeenCalledTimes(1);
  for (let i = 0; i < 60; i++) emit({ type: 'chat.ended', chatId: `c${i}` });
  await act(() => vi.advanceTimersByTimeAsync(300));
  expect(asked()).toEqual([['c0']]);
  expect(h.threads.reload).toHaveBeenCalledTimes(2);
});

it('logs a banner the host could not show', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  onTestFinished(() => warn.mockRestore());
  h.notify.mockRejectedValue(new Error('no permission'));
  open(null, []);
  emit(notification('c1', 'attention_request'));
  await act(async () => {});
  expect(warn).toHaveBeenCalledTimes(1);
});

it('gives a chat on screen a banner but no dot, in the chat column or in a tab in front', () => {
  viewInTabs('thread-B', 'chat-B');
  open('thread-A', [
    item('thread-A', 1, { remoteId: 'chat-A' }),
    item('thread-B', 1, { remoteId: 'chat-B' }),
    item('chat-C'),
  ]);
  const all = ['thread-A', 'chat-A', 'thread-B', 'chat-B', 'chat-C'];
  all.forEach((id) => emit(notification(id, 'attention_request')));
  expect(unread()).toEqual(['chat-C']);
  expect(h.notify).toHaveBeenCalledTimes(all.length);

  viewInTabs();
  all.forEach((id) => emit(notification(id)));
  expect(unread()).toEqual(['chat-C', 'thread-B', 'chat-B']);
  viewInTabs('thread-B', 'chat-B');
  expect(unread()).toEqual(['chat-C']);
});

it('clears the dots of the chat it opens, under both of its ids', () => {
  useUnreadStore.setState({ unread: new Set(['chat-A', '__LOCALID_B', 'chat-B']) });
  const view = open('chat-A', [item('chat-A'), item('__LOCALID_B', 1, { remoteId: 'chat-B' })]);
  expect(unread()).toEqual(['__LOCALID_B', 'chat-B']);
  view.show({ mainThreadId: '__LOCALID_B' });
  expect(unread()).toEqual([]);
  expect(useLayoutStore.getState().activeSessionId).toBe('chat-B');
});

it('forgets what an ended or archived chat left behind, and nothing of another chat', () => {
  for (const id of ['c1', 'c2']) {
    useHeldQueue.getState().hold(id, { messageId: 'm', chatId: id, uuid: 'u', content: 'text', timestamp: 't' });
    holdUnsent({ threadId: id, draft: { text: 'x', items: [], attachments: [], references: {} } });
    disclosureStore.rememberAutomatic(`row-${id}`, [], { rootThreadId: id });
    handoffDraft(id, { text: 'half a thought', attachments: [] });
    useLayoutStore.getState().setActiveSession(id);
    const diff = { kind: 'diff', path: 'a.ts', title: 'a.ts', original: `text of ${id}`, modified: '' } as const;
    useLayoutStore.getState().openFileTab(diff, 'preview');
  }
  const savedDiffs = () => localStorage.getItem('mf:session-layout::local')?.match(/(?<=text of )\w+/g);
  expect(savedDiffs()).toEqual(['c1', 'c2']);
  open(null, []);
  emit({ type: 'chat.ended', chatId: 'c1' });
  expect(Object.keys(useHeldQueue.getState().byChat)).toEqual(['c2']);
  expect(['c1', 'c2'].map((id) => takeStash(id)?.text)).toEqual([undefined, 'half a thought']);
  expect(useUnsentMessages.getState().entries.map(({ threadId }) => threadId)).toEqual(['c2']);
  expect(['row-c1', 'row-c2'].map((key) => disclosureStore.autoOpened(key))).toEqual([false, true]);
  expect(savedDiffs()).toEqual(['c2']);
  emit(updated({ id: 'c2', status: 'archived' }));
  expect(disclosureStore.autoOpened('row-c2')).toBe(false);
});

it('leaves a chat archived under it for the latest one in a project the sidebar shows, once no New is pending', () => {
  useSidebarPrefs.setState({ hiddenProjects: ['p2'] });
  const archived = item('chat-A', 9, { status: 'archived' });
  const elsewhere = item('chat-D', 8, { custom: { projectId: 'p2', updatedAt: 8 } });
  const view = open('chat-A', [item('chat-A', 9)]);
  switchPending(1);
  view.show({ threadItems: [archived, item('chat-B', 1), item('chat-C', 2), elsewhere] });
  expect(opened()).toEqual([]);
  switchPending(0);
  expect(opened()).toEqual(['chat-C']);
});

it('stays on a chat that was archived when it was opened, with its own workspace', () => {
  const archived = item('chat-A', 9, { status: 'archived' });
  const view = open('chat-B', [archived, item('chat-B', 1)]);
  view.show({ mainThreadId: 'chat-A' });
  view.show({ threadItems: [archived, item('chat-B', 1), item('chat-C', 2)] });
  expect(opened()).toEqual([]);
  expect(useLayoutStore.getState().activeSessionId).toBe('chat-A');
  expect(useLastSessionStore.getState().lastSessionId).toBe('chat-B');

  // Restored, it is an open session like any other.
  view.show({ threadItems: [item('chat-A', 9), item('chat-B', 1)] });
  expect(useLastSessionStore.getState().lastSessionId).toBe('chat-A');
});

it.each([
  ['archived', [item('chat-A', 3, { status: 'archived' }), item('chat-B', 2)]],
  ['discarded', [item('chat-B', 2)]],
])('leaves the empty draft for another chat when the one it was bumped off is %s', (_how, left) => {
  const view = open('chat-A', [item('chat-A', 3), item('chat-B', 2)]);
  // A New that was sent, and back: its spent return target must not pass for a New again.
  useDraftReturnTarget.setState({ returnThreadId: 'chat-A' });
  view.show({ mainThreadId: DRAFT });
  useDraftReturnTarget.getState().clear();
  view.show({ mainThreadId: 'chat-A' });

  view.show({ mainThreadId: '__LOCALID_bump' });
  expect(opened()).toEqual([]);
  view.show({ threadItems: left });
  expect(opened()).toEqual(['chat-B']);
});

it('stays on a New draft when the chat it was started from goes away', () => {
  const view = open('chat-A', [item('chat-A', 3), item('chat-B', 2)]);
  useDraftReturnTarget.setState({ returnThreadId: 'chat-A' });
  view.show({ mainThreadId: DRAFT });
  view.show({ threadItems: [item('chat-B', 2)] });
  expect(opened()).toEqual([]);
});

it('moves a sent draft, layout included, to its chat when the list has it, once no New is pending', () => {
  const view = open('chat-A', [item('chat-A', 3)]);
  view.show({ mainThreadId: DRAFT });
  useLayoutStore.getState().toggleSurface('workspace');
  view.show({ threadItems: [item('chat-A', 3), { id: DRAFT, status: 'new' }, item('chat-B', 9)] });
  const sent = [item('chat-A', 3), { id: DRAFT, remoteId: 'chat-new', status: 'regular' }];
  view.show({ threadItems: sent });
  expect(opened()).toEqual([]);

  switchPending(1);
  view.show({ threadItems: [...sent, item('chat-new', 4)] });
  expect(opened()).toEqual([]);
  const { sessions } = useLayoutStore.getState();
  expect(sessions.has(DRAFT)).toBe(false);
  expect(sessions.get('chat-new')?.layout.top).toContain('workspace');
  switchPending(0);
  expect(opened()).toEqual(['chat-new']);
});

it.each([
  ['opens the latest chat', 0, ['chat-B']],
  ['yields to a pending New for good', 1, []],
])('boot %s', (_what, pending, expected) => {
  switchPending(pending);
  const items = [item('chat-A', 1), item('chat-B', 2)];
  const view = open('__LOCALID_boot', items);
  switchPending(0);
  view.show({ threadItems: [...items, item('chat-C', 3)] });
  expect(opened()).toEqual(expected);
});

it('gives every chat and draft its own layout, and remembers only chats as the last session', () => {
  const layout = useLayoutStore.getState;
  const view = open('chat-A', [item('chat-A'), item('chat-B')]);
  expect(layout().layout.top).toEqual(['chat']);
  layout().toggleSurface('workspace');
  view.show({ mainThreadId: DRAFT });
  expect(layout().activeSessionId).toBe(DRAFT);
  expect(layout().layout.top).toEqual(['chat']);
  expect(useLastSessionStore.getState()).toMatchObject({ lastSessionId: 'chat-A', lastByProject: { p1: 'chat-A' } });

  layout().toggleSurface('workspace');
  view.show({ mainThreadId: 'chat-A' });
  expect(layout().activeSessionId).toBe('chat-A');
  expect(layout().layout.top).toContain('workspace');
  view.show({ mainThreadId: 'chat-B' });
  expect(layout().layout.top).toEqual(['chat']);
});

it('keeps a chat unread when it is opened while its worker is offline, until the worker is back', () => {
  useUnreadStore.setState({ unread: new Set(['chat-A']) });
  let state: 'connected' | 'disconnected' = 'disconnected';
  const view = open('chat-A', [item('chat-A')], ({ children }) => (
    <ConnectionStatusProvider value={{ state, daemonStatus: '' }}>{children}</ConnectionStatusProvider>
  ));
  expect(unread()).toEqual(['chat-A']);
  state = 'connected';
  view.show({});
  expect(unread()).toEqual([]);
});

it('opens a session, and its remembered layout, while the storage is full', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
  });
  onTestFinished(() => void vi.restoreAllMocks());
  open('chat-A', [item('chat-A')]);
  expect(useLayoutStore.getState().activeSessionId).toBe('chat-A');
  expect(useLastSessionStore.getState()).toMatchObject({ lastSessionId: 'chat-A', lastByProject: { p1: 'chat-A' } });
});
