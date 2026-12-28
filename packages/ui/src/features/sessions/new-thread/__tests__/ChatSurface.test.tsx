/** What the right pane shows for the active thread, over the real draft, readiness and filter stores. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useSyncExternalStore, type ReactNode } from 'react';
import { beforeAll, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import type { Project } from '@qlan-ro/mainframe-types';
import type { SessionPanelState } from '@/features/session-panel/use-session-panel-state';

const fake = vi.hoisted(() => ({
  thread: { id: '', remoteId: undefined as string | undefined, status: 'new', messages: 0 },
  projects: [] as { id: string }[],
  listed: true,
  chatId: null as string | null,
  observed: [] as Element[],
  sideChatTab: vi.fn(),
  broken: '',
  watchers: new Set<() => void>(),
}));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (s: unknown) => unknown) => {
    useSyncExternalStore(
      (changed) => {
        fake.watchers.add(changed);
        return () => fake.watchers.delete(changed);
      },
      () => fake.thread,
    );
    return select({
      threads: { mainThreadId: fake.thread.id, threadItems: [{ id: fake.thread.id }] },
      threadListItem: fake.thread,
      thread: { messages: { length: fake.thread.messages } },
    });
  },
  // The workspace shortcuts need the client; no case here uses them.
  useAui: () => ({ threads: { switchToThread: () => {} } }),
}));
vi.mock('../../use-projects', () => ({ useProjects: () => ({ projects: fake.projects, listed: fake.listed }) }));
vi.mock('../../../chat/thread/ChatThread', () => ({
  ChatThread: ({ emptyState, header }: { emptyState?: ReactNode; header?: ReactNode }) => {
    if (fake.thread.id === fake.broken) throw new Error('bad row');
    return (
      <div data-testid="thread">
        {header}
        {emptyState}
      </div>
    );
  },
}));
// What a view reads is bound to its own chat; `kept-chats.test.tsx` covers that over the real runtime.
vi.mock('../kept-chats/chat-scope', () => ({ ChatScope: ({ children }: { children: ReactNode }) => children }));
vi.mock('../../../projects/BotWorkspace', () => ({
  BotWorkspace: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/features/chat/find/DaemonFind', () => ({ DaemonFind: () => null }));
vi.mock('../NewSessionState', () => ({ NewSessionState: () => <div data-testid="welcome" /> }));
vi.mock('../FirstRunState', () => ({ FirstRunState: () => <div data-testid="first-run" /> }));
vi.mock('@/features/session-panel/SessionPanel', () => ({
  SessionPanel: ({ state }: { state: SessionPanelState }) => <div data-testid="panel" data-mode={state.mode} />,
}));
vi.mock('@/features/side-chat/use-side-chat-tab', () => ({ useSideChatTab: fake.sideChatTab }));
vi.mock('@/features/chat/runtime/chat-extras', () => ({
  useChatExtrasSelector: (select: (extras: unknown) => unknown) =>
    select(
      fake.chatId == null ? undefined : { state: { chatConfig: { id: fake.chatId }, loadState: { type: 'ready' } } },
    ),
}));
vi.mock('@/features/branch-view/SharedSessionPane', () => ({
  SharedSessionPane: ({ share }: { share: { id: string } }) => <div data-testid="shared">{share.id}</div>,
}));
vi.mock('@/features/shared-bots/OpenedBot', () => ({ OpenedBot: () => <div data-testid="bot" /> }));
vi.stubGlobal(
  'ResizeObserver',
  class {
    // A label measures itself too.
    observe = (el: Element) => void (el.matches('span') || fake.observed.push(el));
    unobserve() {}
    disconnect() {}
  },
);

import { makeShare } from '@/features/shared-sessions/__tests__/fixtures';
import { followShare } from '@/features/branch-view/navigation';
import { OpenedBot, openSharedSession } from '@/features/shared-bots';
import { useFindInChatStore } from '@/features/chat/find/find-in-chat-store';
import { shortcutAction } from '@/features/shortcuts/action-store';
import { heldConversation } from '@/lib/conversation-focus';
import { onSurfaceIntent } from '@/store/surface-intents';
import { ConnectionStatusProvider } from '@/app/ConnectionStatusContext';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { DaemonPortProvider } from '../../runtime/daemon-port-context';
import { setDraftConfig, useDraftConfigStore } from '../../runtime/draft-config';
import { recordWorker, useWorkerSessions } from '../../runtime/worker-sessions';
import { useNewThreadReady, type DraftInitialization } from '../../runtime/new-thread-ready-store';
import { leaveColumnGuest } from '../column-guest';
import { ChatSurface } from '../ChatSurface';

const DRAFT = '__LOCALID_1';
const surface = () => (
  <DaemonPortProvider port={0}>
    <ChatSurface />
  </DaemonPortProvider>
);
const initialization = (value: DraftInitialization) =>
  useNewThreadReady.setState({
    readyIds: new Set(value.status === 'ready' ? [DRAFT] : []),
    initializations: new Map([[DRAFT, value]]),
  });
const unseeded = () => {
  useDraftConfigStore.setState({ drafts: new Map() });
  initialization({ status: 'idle' });
};
const sentChat = () => (fake.thread = { id: 'chat-123', remoteId: 'chat-123', status: 'regular', messages: 4 });
const column = () => document.querySelector<HTMLElement>('[data-chat-column]')!;

beforeAll(async () => void (await OpenedBot.load()));

beforeEach(() => {
  fake.thread = { id: DRAFT, remoteId: undefined, status: 'new', messages: 0 };
  fake.projects = [{ id: 'proj-a' }];
  fake.listed = true;
  fake.chatId = null;
  fake.observed = [];
  useWorkerSessions.setState({ workers: {} });
  unseeded();
  initialization({ status: 'ready' });
  setDraftConfig(DRAFT, { projectId: 'proj-a', adapterId: 'claude' });
});

const NEW_SESSION = ['thread', 'welcome', 'panel'];
const INITIALIZING = ['Starting the session…'];

it.each<[string, string[], () => void]>([
  ['a draft with a project', NEW_SESSION, () => {}],
  ['a draft whose project nothing has chosen', NEW_SESSION, () => unseeded()],
  ['a draft still initializing', INITIALIZING, () => initialization({ status: 'initializing' })],
  ['a draft that failed to', ['Couldn’t start the session'], () => initialization({ status: 'error' })],
  [
    'no projects',
    ['thread', 'first-run'],
    () => {
      unseeded();
      fake.projects = [];
    },
  ],
  [
    'no projects here, but one on another worker',
    NEW_SESSION,
    () => {
      fake.projects = [];
      const projects = [{ id: 'p2', name: 'Docs', path: '/docs' } as Project];
      recordWorker('studio', { items: [], projects, bots: {}, unread: [] });
    },
  ],
  [
    'no projects, and a draft set to "No project"',
    ['thread', 'first-run'],
    () => {
      fake.projects = [];
      setDraftConfig(DRAFT, { projectId: null, adapterId: 'claude' });
    },
  ],
  [
    'no projects, and a draft started anyway',
    INITIALIZING,
    () => {
      fake.projects = [];
      unseeded();
      initialization({ status: 'initializing' });
    },
  ],
  [
    'a daemon that has not listed its projects',
    NEW_SESSION,
    () => {
      fake.projects = [];
      fake.listed = false;
    },
  ],
  [
    'a session loaded before the draft list updates',
    ['thread', 'panel'],
    () => {
      fake.chatId = 'chat-1';
    },
  ],
  ['a sent chat', ['thread', 'panel'], sentChat],
])('for %s shows %s', (_thread, pieces, arrange) => {
  arrange();
  render(surface());
  const shown = [
    ...['thread', 'welcome', 'first-run', 'panel'].filter((id) => screen.queryByTestId(id)),
    ...['Starting the session…', 'Couldn’t start the session'].filter((text) => screen.queryByText(text)),
  ];
  expect(shown).toEqual(pieces);
  expect(fake.observed).toHaveLength(pieces.includes('panel') ? 1 : 0);
});

it('retries a failed initialization', () => {
  const retry = vi.fn(() => Promise.reject(new Error('still down')));
  initialization({ status: 'error', retry });
  render(surface());
  fireEvent.click(screen.getByTestId('new-session-initialization-retry'));
  expect(retry).toHaveBeenCalledOnce();
});

it('measures the whole column, so the workspace beside it shrinks what the panel gets (W6)', () => {
  render(surface());
  expect(fake.observed).toEqual([column()]);
  expect(column()).toContainElement(screen.getByTestId('thread'));
  expect(column()).toContainElement(screen.getByTestId('panel'));
  // jsdom reports a 0px host, so nothing flashes before the first real measure.
  expect(screen.getByTestId('panel')).toHaveAttribute('data-mode', 'hidden');
});

it('is the conversation of its draft, and by the daemon’s id once the draft is a chat', () => {
  const { unmount } = render(surface());
  expect(column().dataset.conversation).toBe(DRAFT);
  unmount();

  fake.thread = { id: DRAFT, remoteId: 'chat-1', status: 'regular', messages: 4 };
  fake.chatId = 'chat-1';
  render(surface());
  expect(column().dataset.conversation).toBe('chat-1');
  fireEvent.pointerDown(screen.getByTestId('panel'));
  expect(heldConversation()).toBe('chat-1');
  expect(fake.sideChatTab).toHaveBeenLastCalledWith({ parentChatId: 'chat-1', sessionId: 'chat-1' });
});

it('opens Find in a revealed column, and keeps the search until another chat is shown', () => {
  sentChat();
  const { rerender } = render(surface());
  const openOnReveal: boolean[] = [];
  const unsubscribe = onSurfaceIntent((intent) => {
    if (intent.type === 'activate-surface' && intent.surface === 'chat') {
      openOnReveal.push(useFindInChatStore.getState().isOpen);
    }
  });
  act(() => shortcutAction('chat.find')?.(0));
  unsubscribe();
  expect(openOnReveal).toEqual([false]);
  expect(screen.getByTestId('thread-find-input')).toHaveFocus();

  act(() => useFindInChatStore.getState().setQuery('needle'));
  rerender(surface());
  expect(useFindInChatStore.getState()).toMatchObject({ isOpen: true, query: 'needle' });

  fake.thread = { id: DRAFT, remoteId: undefined, status: 'new', messages: 0 };
  act(() => fake.watchers.forEach((changed) => changed()));
  expect(useFindInChatStore.getState()).toMatchObject({ isOpen: false, query: '' });
});

it.each([
  ['a teammate’s session', 'shared', () => followShare({ localId: 'proj-a', share: makeShare() })],
  ['a shared bot', 'bot', () => openSharedSession('proj-a', 'designer', 's1')],
])('shows %s over the open session, which waits behind it as it was', (_guest, id, open) => {
  sentChat();
  render(surface());
  act(() => shortcutAction('chat.find')?.(0));
  act(() => useFindInChatStore.getState().setQuery('needle'));
  const thread = screen.getByTestId('thread');

  act(open);
  expect(screen.getByTestId(id)).toBeVisible();
  expect(screen.getByTestId('thread')).toBe(thread);
  expect(thread.closest('[inert]')).not.toBeNull();
  const reveal = vi.fn();
  const unsubscribe = onSurfaceIntent(reveal);
  act(() => shortcutAction('chat.find')?.(0));
  unsubscribe();
  expect(reveal).not.toHaveBeenCalled();

  act(leaveColumnGuest);
  expect(screen.queryByTestId(id)).toBeNull();
  expect(thread.closest('[inert]')).toBeNull();
  expect(useFindInChatStore.getState()).toMatchObject({ isOpen: true, query: 'needle' });
});

it('keeps the transcript readable during a disconnect and yields to a shared session', () => {
  const local = getActiveDaemon();
  setActiveDaemon({ id: 'studio', kind: 'remote', label: 'Studio', baseUrl: 'https://studio.example', token: 't' });
  sentChat();
  render(
    <ConnectionStatusProvider value={{ state: 'disconnected', daemonStatus: 'unknown' }}>
      {surface()}
    </ConnectionStatusProvider>,
  );
  expect(screen.queryByTestId('daemon-unreachable')).toBeNull();
  expect(screen.getByTestId('thread').closest('[inert]')).toBeNull();
  expect(screen.getByTestId('panel').closest('[inert]')).toBeNull();

  act(() => followShare({ localId: 'proj-a', share: makeShare() }));
  expect(screen.getByTestId('shared')).toBeVisible();
  expect(screen.getByTestId('thread').closest('[inert]')).not.toBeNull();
  act(leaveColumnGuest);
  setActiveDaemon(local);
});

it('keeps a chat that cannot be drawn from taking down the panel or the next chat', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  onTestFinished(() => {
    fake.broken = '';
    vi.restoreAllMocks();
  });
  sentChat();
  fake.broken = 'chat-123';
  render(surface());
  expect(screen.getByText(/Everything else keeps working/)).toBeVisible();
  expect(screen.getByTestId('panel')).toBeVisible();
  act(() => {
    fake.thread = { id: 'chat-2', remoteId: 'chat-2', status: 'regular', messages: 4 };
    for (const changed of fake.watchers) changed();
  });
  expect(screen.getByTestId('thread')).toBeVisible();
  expect(screen.queryByText(/Everything else keeps working/)).toBeNull();
});
