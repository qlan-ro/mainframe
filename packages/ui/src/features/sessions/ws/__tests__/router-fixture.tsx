import { vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { Fragment, type ComponentType, type PropsWithChildren } from 'react';
import type { BackgroundTask, Chat, DaemonEvent, DelegatedTask } from '@qlan-ro/mainframe-types';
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
    sideChatUpdatedAt?: string;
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
    markChatRead: vi.fn(async (_port: number, _id: string, _at: string) => {}),
  };
});
vi.mock('@/lib/api/chats', () => ({
  listChats: h.listChats,
  markChatRead: h.markChatRead,
  chatExists: vi.fn(async () => true),
}));
vi.mock('../../../../lib/daemon/ws-client', () => ({ daemonWs: h.ws }));
vi.mock('../../../../lib/host', () => ({ getHost: () => ({ notify: h.notify }) }));
// `use-saved-workspace-prune.test.tsx` has the worker's answer.
vi.mock('@/lib/api/worker-id', () => ({ readWorkerId: () => new Promise(() => {}) }));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAui: () => h.client,
  useAuiState: (select: (state: unknown) => unknown) => select({ threads: h.state }),
}));

import { __resetSideChatRegistryForTests } from '@/features/side-chat/side-chat-ids';
import { useMountedConversations } from '@/features/workspace-chat/mounted-conversations';
import { useLastSessionStore } from '@/store/last-session';
import { useLayoutStore } from '@/store/layout';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useUnreadStore } from '@/store/unread-store';
import { useReadMarks } from '../../read-marks';
import { DaemonPortProvider } from '../../runtime/daemon-port-context';
import { useNewThreadSwitchPending } from '../../new-thread/new-thread-switch-pending';
import { useDraftReturnTarget } from '../../new-thread/use-draft-return-target';
import { useSessionListRouter } from '../use-session-list-router';

const focused = vi.spyOn(document, 'hasFocus');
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
  useReadMarks.setState({}, true);
  focused.mockReturnValue(true);
  useSidebarPrefs.setState({ hiddenProjects: [] });
  useLastSessionStore.setState({ lastSessionId: null, lastByProject: {} });
  useLayoutStore.setState({ sessions: new Map(), activeSessionId: null });
  useDraftReturnTarget.setState({ returnThreadId: null });
});

export {
  h,
  focused,
  DRAFT,
  CHAT,
  TASK,
  DELEGATED,
  item,
  updated,
  notification,
  open,
  emit,
  switchPending,
  viewInTabs,
  unread,
  asked,
  opened,
  type Item,
};
