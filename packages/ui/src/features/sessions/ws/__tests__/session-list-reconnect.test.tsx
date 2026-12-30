// @vitest-environment jsdom

/**
 * A row catches up when the socket comes back. Events sent while it was down are
 * lost, so a gate that opened (or a run that ended) in that window reaches the
 * row only through a reload on reconnect — over the real thread-list runtime and
 * chats adapter, with only the REST layer and the socket stubbed.
 *
 * At boot the socket opens while the first load is running. The answer to that
 * load can be older than the socket, so once it is in the list asks again, and a
 * failed second request leaves the first answer in place.
 */
import { useOutbox } from '@/features/chat/outbox/outbox';
import { hold } from '@/features/chat/outbox/__tests__/outbox-kit';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useMemo, type FC } from 'react';
import { beforeEach, expect, it, vi, onTestFinished } from 'vitest';
import { AssistantRuntimeProvider, useExternalStoreRuntime, useRemoteThreadListRuntime } from '@assistant-ui/react';
import type { AssistantRuntime, ThreadMessage } from '@assistant-ui/react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { SidebarProvider } from '@/components/ui/sidebar';

const { ws, listChats, chatExists } = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    listChats: vi.fn(),
    chatExists: vi.fn(async (chatId: string) => chatId !== 'removed'),
    ws: {
      connected: true,
      listeners,
      stopEvents: vi.fn(),
      onEvent: vi.fn((_listener: (event: { type: string; chat: Chat }) => void) => ws.stopEvents),
      subscribeConnection: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
  };
});

vi.mock('../../../../lib/daemon/ws-client', () => ({ daemonWs: ws }));
vi.mock('../../../../lib/host', () => ({ getHost: () => ({ notify: async () => {} }) }));
// `use-saved-workspace-prune.test.tsx` has the worker's answer.
vi.mock('@/lib/api/worker-id', () => ({ readWorkerId: () => new Promise(() => {}) }));
vi.mock('@/lib/api/chats', () => ({ listChats, chatExists, getChat: vi.fn() }));

import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useUnreadStore } from '@/store/unread-store';
import { DaemonPortProvider } from '../../runtime/daemon-port-context';
import { makeChatsRemoteAdapter } from '../../runtime/chats-remote-adapter';
import { useThreadItems } from '../../runtime/use-thread-items';
import { SessionRow } from '../../SessionRow';
import { listedThreadItemsToSessionItems } from '../../view-model/task-chats';
import { useSessionListRouter } from '../use-session-list-router';

const PORT = 31415;
const RUNNING = {
  id: 'chat-a',
  adapterId: 'claude',
  projectId: 'proj-a',
  title: 'Alpha',
  status: 'active',
  displayStatus: 'working',
  isRunning: true,
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
} as Chat;
const WAITING: Chat = { ...RUNNING, displayStatus: 'waiting' };
const ENDED: Chat = { ...RUNNING, displayStatus: 'idle', isRunning: false };

const useStubThreadRuntime = (): AssistantRuntime =>
  useExternalStoreRuntime<ThreadMessage>({ isRunning: false, messages: [], onNew: async () => {} });

const Rows: FC = () => {
  useSessionListRouter();
  const threadItems = useThreadItems();
  const items = useMemo(() => listedThreadItemsToSessionItems(threadItems), [threadItems]);
  return items.map((item) => <SessionRow key={item.id} item={item} />);
};

const Harness: FC = () => {
  const adapter = useMemo(() => makeChatsRemoteAdapter(PORT), []);
  const runtime = useRemoteThreadListRuntime({ runtimeHook: useStubThreadRuntime, adapter });
  return (
    <DaemonPortProvider port={PORT}>
      <SidebarProvider>
        <AssistantRuntimeProvider runtime={runtime}>
          <Rows />
        </AssistantRuntimeProvider>
      </SidebarProvider>
    </DaemonPortProvider>
  );
};

function setConnected(connected: boolean) {
  ws.connected = connected;
  for (const listener of ws.listeners) listener();
}
const rowStatus = () => screen.getAllByTestId('sessions-row-status')[0]!.getAttribute('data-status');
const shows = (status: string) => waitFor(() => expect(rowStatus()).toBe(status));

beforeEach(() => {
  vi.clearAllMocks();
  ws.connected = true;
  ws.listeners.clear();
  listChats.mockReset().mockResolvedValue([RUNNING]);
});

it.each([
  ['a gate that opened', WAITING, 'needs-you'],
  ['a run that ended', ENDED, 'idle'],
])('shows %s while the socket was down, and forgets what it held for a removed session', async (_what, now, status) => {
  // A paired daemon: one on this machine is not asked (`useOutboxUpkeep`).
  const local = getActiveDaemon();
  setActiveDaemon({ ...local, id: 'paired', kind: 'remote' });
  onTestFinished(() => setActiveDaemon(local));
  render(<Harness />);
  await shows('running');

  act(() => setConnected(false));
  hold('removed', {
    messageId: 'm1',
    chatId: 'removed',
    uuid: 'u1',
    content: 'held',
    timestamp: '2026-11-24T10:00',
  });
  listChats.mockResolvedValue([now]);
  expect(rowStatus()).toBe('running');

  act(() => setConnected(true));
  await shows(status);
  await waitFor(() => expect(useOutbox.getState().records).toEqual([]));
});

it('marks what ended while the socket was down, but not the open session', async () => {
  useUnreadStore.setState({ unread: new Set() });
  const others = [
    { ...RUNNING, id: 'chat-b', title: 'Beta' },
    { ...RUNNING, id: 'chat-c', title: 'Gamma' },
    { ...ENDED, id: 'chat-d', title: 'Delta' },
  ];
  listChats.mockResolvedValue([RUNNING, ...others]);
  render(<Harness />);
  fireEvent.click(await screen.findByText('Alpha'));
  const row = () => screen.getByText('Alpha').closest('[data-testid="sessions-row"]');
  await waitFor(() => expect(row()).toHaveAttribute('data-active', 'true'));

  act(() => setConnected(false));
  const [beta, gamma, delta] = others;
  listChats.mockResolvedValue([
    { ...ENDED, unreadAt: '2026-10-01T00:05:00.000Z' },
    { ...beta, displayStatus: 'idle', isRunning: false, unreadAt: '2026-10-01T00:05:00.000Z' },
    { ...gamma, displayStatus: 'waiting', isRunning: false },
    { ...delta, pinned: true },
  ]);
  act(() => setConnected(true));
  await waitFor(() => expect([...useUnreadStore.getState().unread]).toEqual(['chat-b']));
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const AGAIN = {
  'a gate': () => wait(20).then(() => [WAITING]),
  'a run': async () => [RUNNING],
  'an error': async () => Promise.reject(new Error('daemon went away')),
  nothing: () => new Promise<Chat[]>(() => {}),
};
it.each<[order: string, again: keyof typeof AGAIN, status: string]>([
  ['up, answer', 'a gate', 'needs-you'],
  ['up, answer', 'an error', 'running'],
  ['up, answer', 'nothing', 'running'],
  ['up, fail', 'a run', 'running'],
  ['down, up, answer', 'a gate', 'needs-you'],
  ['answer, up', 'a gate', 'needs-you'],
  ['fail, up', 'a run', 'running'],
])('asks again once at boot after "%s", gets %s and shows %s', async (order, again, status) => {
  ws.connected = false;
  const boot: Record<string, () => void> = { up: () => setConnected(true), down: () => setConnected(false) };
  const answer = new Promise<Chat[]>((resolve, reject) => {
    boot.answer = () => resolve([RUNNING]);
    boot.fail = () => reject(new Error('daemon still starting'));
  });
  listChats.mockReturnValueOnce(answer).mockImplementation(AGAIN[again]);
  render(<Harness />);
  expect(listChats).toHaveBeenCalledTimes(1);
  for (const step of order.split(', ')) await act(async () => boot[step]!());
  await shows(status);

  // Past the 200 ms window that would collapse a repeat.
  await act(() => wait(250));
  expect(listChats).toHaveBeenCalledTimes(2);
  expect(rowStatus()).toBe(status);
});

it('keeps its one subscription to the socket when another session opens', async () => {
  listChats.mockResolvedValue([RUNNING, { ...RUNNING, id: 'chat-b', title: 'Beta' }]);
  render(<Harness />);
  for (const title of ['Alpha', 'Beta']) {
    fireEvent.click(await screen.findByText(title));
    const row = () => screen.getByText(title).closest('[data-testid="sessions-row"]');
    await waitFor(() => expect(row()).toHaveAttribute('data-active', 'true'));
  }
  expect(ws.onEvent).toHaveBeenCalledTimes(1);
  expect(ws.stopEvents).not.toHaveBeenCalled();
});

it('applies live status and pin changes without reading the session list again', async () => {
  render(<Harness />);
  await shows('running');
  const notify = ws.onEvent.mock.calls[0]![0];
  act(() => notify({ type: 'chat.updated', chat: { ...WAITING, pinned: true } }));
  await shows('needs-you');
  act(() => notify({ type: 'chat.updated', chat: ENDED }));
  await shows('idle');
  expect(listChats).toHaveBeenCalledTimes(1);
});

it('keeps the first list when the already open socket announces its state', async () => {
  render(<Harness />);
  await shows('running');
  await act(async () => setConnected(true));
  expect(rowStatus()).toBe('running');
  expect(listChats).toHaveBeenCalledTimes(1);
});

it('applies a gate opened during initial loading without replacing the list request', async () => {
  let finish!: (rows: Chat[]) => void;
  listChats.mockReturnValueOnce(
    new Promise<Chat[]>((resolve) => {
      finish = resolve;
    }),
  );
  render(<Harness />);
  const notify = ws.onEvent.mock.calls[0]![0];
  act(() =>
    notify({ type: 'chat.updated', chat: { ...ENDED, id: 'side', temporary: true, parentChatId: RUNNING.id } }),
  );
  act(() => notify({ type: 'chat.updated', chat: WAITING }));
  await act(async () => finish([{ ...RUNNING, sideChatId: 'side' }]));
  await shows('needs-you');
  expect(listChats).toHaveBeenCalledTimes(1);
});
