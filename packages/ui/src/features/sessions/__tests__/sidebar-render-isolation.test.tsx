// @vitest-environment jsdom

/**
 * Render isolation for the session list over the REAL remote thread-list
 * runtime and the real chats adapter (only the REST layer is stubbed).
 *
 * Rows are the real `SessionRow`; its body is swapped for a counter, which
 * renders exactly when the row's inner component does.
 */
import { act, render, waitFor } from '@testing-library/react';
import { useMemo, useSyncExternalStore, type FC } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  AssistantRuntimeProvider,
  useAui,
  useAuiState,
  useExternalStoreRuntime,
  useRemoteThreadListRuntime,
} from '@assistant-ui/react';
import type { AssistantRuntime, ThreadMessageLike } from '@assistant-ui/react';
import type { Chat, Project } from '@qlan-ro/mainframe-types';
import { SidebarProvider } from '@/components/ui/sidebar';
import { useStableList } from '@/lib/use-stable-list';
import { useUnreadStore } from '@/store/unread-store';

const { rowRenders, listChatsMock } = vi.hoisted(() => ({
  rowRenders: new Map<string, number>(),
  listChatsMock: vi.fn(),
}));

vi.mock('@/lib/api/chats', () => ({
  listChats: listChatsMock,
  getChat: vi.fn(),
  archiveChat: vi.fn(),
  discardChat: vi.fn(),
  unarchiveChat: vi.fn(),
}));

vi.mock('../SessionRowBody', () => ({
  RowBody: ({ item }: { item: { id: string; title?: string } }) => {
    rowRenders.set(item.id, (rowRenders.get(item.id) ?? 0) + 1);
    return <span data-testid="sessions-row-title">{item.title}</span>;
  },
}));

const PROJECTS: Project[] = [{ id: 'proj-a', name: 'Alpha', path: '/repos/alpha' } as Project];
vi.mock('../use-projects', () => ({ useProjects: () => ({ projects: PROJECTS, loading: false }) }));

import { DaemonPortProvider } from '../runtime/daemon-port-context';
import { makeChatsRemoteAdapter } from '../runtime/chats-remote-adapter';
import { useThreadItems } from '../runtime/use-thread-items';
import { SessionLineageProvider, useSessionLineageValue } from '../SessionLineageContext';
import { SessionRow } from '../SessionRow';
import { useActiveIdentity } from '../use-active-identity';
import { listedThreadItemsToSessionItems } from '../view-model/task-chats';

const PORT = 31415;
const IDS = ['chat-a', 'chat-b', 'chat-c'];

function chat(id: string, patch: Partial<Chat> = {}): Chat {
  return {
    id,
    adapterId: 'claude',
    projectId: 'proj-a',
    title: id,
    status: 'active',
    displayStatus: 'idle',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    totalCost: 0,
    totalTokensInput: 0,
    totalTokensOutput: 0,
    temporary: false,
    noProject: false,
    ...patch,
  } as Chat;
}

// Main-thread messages, driven by the test to emulate a streamed answer.
let messages: ThreadMessageLike[] = [];
const messageListeners = new Set<() => void>();
const messageStore = {
  subscribe: (listener: () => void) => {
    messageListeners.add(listener);
    return () => messageListeners.delete(listener);
  },
  get: () => messages,
};

const NO_MESSAGES: ThreadMessageLike[] = [];

/** Streams into `chat-a` (the main thread) only; the boot draft stays empty. */
const useStubThreadRuntime = (): AssistantRuntime => {
  const current = useSyncExternalStore(messageStore.subscribe, messageStore.get);
  const streams = useAuiState((s) => s.threadListItem.id === 'chat-a');
  return useExternalStoreRuntime<ThreadMessageLike>({
    isRunning: true,
    messages: streams ? current : NO_MESSAGES,
    convertMessage: (message) => message,
    onNew: async () => {},
  });
};

const shell = { identityRenders: 0, listRenders: 0 };
let aui: ReturnType<typeof useAui> | null = null;

/** Stands in for the shell's identity consumers (RuntimeBody's leaf, TitleBar, the surfaces). */
function IdentityProbe() {
  shell.identityRenders += 1;
  aui = useAui();
  useActiveIdentity();
  return null;
}

/** The sidebar's list data path, minus the windowing and the header chrome. */
function Rows() {
  shell.listRenders += 1;
  const threadItems = useThreadItems();
  const items = useStableList(useMemo(() => listedThreadItemsToSessionItems(threadItems), [threadItems]));
  const groups = useMemo(() => [{ items }], [items]);
  const lineage = useSessionLineageValue(items, groups);
  return (
    <SessionLineageProvider value={lineage}>
      {items.map((item) => (
        <SessionRow key={item.id} item={item} />
      ))}
    </SessionLineageProvider>
  );
}

const Harness: FC = () => {
  const adapter = useMemo(() => makeChatsRemoteAdapter(PORT), []);
  const runtime = useRemoteThreadListRuntime({ runtimeHook: useStubThreadRuntime, adapter });
  return (
    <DaemonPortProvider port={PORT}>
      <SidebarProvider>
        <AssistantRuntimeProvider runtime={runtime}>
          <IdentityProbe />
          <Rows />
        </AssistantRuntimeProvider>
      </SidebarProvider>
    </DaemonPortProvider>
  );
};

// The aui store flushes on a MessageChannel macrotask.
const flush = () => act(() => new Promise<void>((resolve) => setImmediate(resolve)));

function resetCounts() {
  rowRenders.clear();
  shell.identityRenders = 0;
  shell.listRenders = 0;
}

async function reloadWith(changed: Partial<Chat> = {}) {
  listChatsMock.mockResolvedValue(IDS.map((id) => chat(id, id === 'chat-b' ? changed : {})));
  await act(() => aui!.threads.reload());
  await flush();
}

async function stream(text: string) {
  messages = [{ id: 'm1', role: 'assistant', content: [{ type: 'text', text }] }];
  act(() => messageListeners.forEach((listener) => listener()));
  await flush();
}

async function switchTo(id: string) {
  await act(async () => {
    await aui!.threads.switchToThread(id);
  });
  await flush();
}

beforeEach(async () => {
  messages = [];
  useUnreadStore.setState({ unread: new Set() });
  listChatsMock.mockReset().mockResolvedValue(IDS.map((id) => chat(id)));
  render(<Harness />);
  await waitFor(() => expect(rowRenders.get('chat-c')).toBeGreaterThan(0));
  await switchTo('chat-a');
  resetCounts();
});

it.each<[string, () => Promise<void>, { rows: Record<string, number>; lists: number }]>([
  [
    'a background reload that only moved cost and tokens, for nothing',
    () => reloadWith({ totalCost: 1.25, totalTokensInput: 900 }),
    { rows: {}, lists: 0 },
  ],
  [
    'a background chat whose status moved, for its own row',
    () => reloadWith({ displayStatus: 'working', isRunning: true }),
    { rows: { 'chat-b': 1 }, lists: 1 },
  ],
  [
    'an unread mark, for the marked row',
    async () => {
      act(() => useUnreadStore.setState({ unread: new Set(['chat-c']) }));
      await flush();
    },
    { rows: { 'chat-c': 1 }, lists: 0 },
  ],
  [
    'an answer streaming into the open chat, for nothing',
    async () => {
      await stream('h');
      resetCounts();
      for (let length = 2; length <= 6; length++) await stream('h'.repeat(length));
    },
    { rows: {}, lists: 0 },
  ],
])('renders on %s', async (_change, change, { rows, lists }) => {
  await change();
  expect(Object.fromEntries(rowRenders)).toEqual(rows);
  expect(shell.identityRenders).toBe(0);
  expect(shell.listRenders).toBe(lists);
});

it('renders an uninvolved row at most once on a chat switch, for the client aui hands out anew', async () => {
  await switchTo('chat-b');
  expect(rowRenders.get('chat-c') ?? 0).toBeLessThanOrEqual(1);
});

it('keeps the session list snapshot while the composer changes', async () => {
  const before = aui!.threads.getState().threadItems;
  act(() => aui!.composer.setText('draft'));
  await flush();
  expect(aui!.composer.getState().text).toBe('draft');
  expect(aui!.threads.getState().threadItems).toBe(before);
});
