/** What the right pane shows for the active thread, over the real draft, readiness and filter stores. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { SessionPanelState } from '@/features/session-panel/use-session-panel-state';

const fake = vi.hoisted(() => ({
  thread: { id: '', remoteId: undefined as string | undefined, status: 'new', messages: 0 },
  projects: [] as { id: string }[],
  listed: true,
  chatId: null as string | null,
  observed: [] as Element[],
  sideChatTab: vi.fn(),
}));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (s: unknown) => unknown) =>
    select({
      threads: { mainThreadId: fake.thread.id, threadItems: [{ id: fake.thread.id }] },
      threadListItem: fake.thread,
      thread: { messages: { length: fake.thread.messages } },
    }),
  // The workspace shortcuts need the client; no case here uses them.
  useAui: () => ({ threads: { switchToThread: () => {} } }),
}));
vi.mock('../../use-projects', () => ({ useProjects: () => ({ projects: fake.projects, listed: fake.listed }) }));
vi.mock('../use-new-thread-auto-config', () => ({ useNewThreadAutoConfig: () => undefined }));
vi.mock('../../../chat/thread/ChatThread', () => ({
  ChatThread: ({ emptyState, header }: { emptyState?: ReactNode; header?: ReactNode }) => (
    <div data-testid="thread">
      {header}
      {emptyState}
    </div>
  ),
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
    select(fake.chatId == null ? undefined : { state: { chatConfig: { id: fake.chatId } } }),
}));
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe = (el: Element) => void fake.observed.push(el);
    unobserve() {}
    disconnect() {}
  },
);

import { useFindInChatStore } from '@/features/chat/find/find-in-chat-store';
import { shortcutAction } from '@/features/shortcuts/action-store';
import { heldConversation } from '@/lib/conversation-focus';
import { useSessionFilters } from '@/store/session-filters';
import { onSurfaceIntent } from '@/store/surface-intents';
import { setDraftConfig, useDraftConfigStore } from '../../runtime/draft-config';
import { useNewThreadReady, type DraftInitialization } from '../../runtime/new-thread-ready-store';
import { ChatSurface } from '../ChatSurface';

const DRAFT = '__LOCALID_1';
const initialization = (value: DraftInitialization) =>
  useNewThreadReady.setState({
    readyIds: new Set(value.status === 'ready' ? [DRAFT] : []),
    initializations: new Map([[DRAFT, value]]),
  });
const unseeded = (...scope: string[]) => {
  useDraftConfigStore.setState({ drafts: new Map() });
  initialization({ status: 'idle' });
  useSessionFilters.setState({ filterProjectIds: new Set(scope) });
};
const sentChat = () => (fake.thread = { id: 'chat-123', remoteId: 'chat-123', status: 'regular', messages: 4 });
const column = () => document.querySelector<HTMLElement>('[data-chat-column]')!;

beforeEach(() => {
  fake.thread = { id: DRAFT, remoteId: undefined, status: 'new', messages: 0 };
  fake.projects = [{ id: 'proj-a' }];
  fake.listed = true;
  fake.chatId = null;
  fake.observed = [];
  unseeded();
  initialization({ status: 'ready' });
  setDraftConfig(DRAFT, { projectId: 'proj-a', adapterId: 'claude' });
});

const NEW_SESSION = ['thread', 'welcome', 'panel'];
const INITIALIZING = ['Initializing session…'];

it.each<[string, string[], () => void]>([
  ['a draft with a project', NEW_SESSION, () => {}],
  ['a draft whose project nothing has chosen', NEW_SESSION, () => unseeded()],
  ['a scope of several projects, which chooses none', NEW_SESSION, () => unseeded('proj-a', 'proj-b')],
  ['a scope of one project, whose draft is about to be seeded', INITIALIZING, () => unseeded('proj-a')],
  ['a draft still initializing', INITIALIZING, () => initialization({ status: 'initializing' })],
  ['a draft that failed to', ['Couldn’t initialize session'], () => initialization({ status: 'error' })],
  ['no projects', ['first-run'], () => (fake.projects = [])],
  [
    'no projects, and a draft set to "No project"',
    NEW_SESSION,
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
  ['a sent chat', ['thread', 'panel'], sentChat],
])('for %s shows %s', (_thread, pieces, arrange) => {
  arrange();
  render(<ChatSurface />);
  const shown = [
    ...['thread', 'welcome', 'first-run', 'panel'].filter((id) => screen.queryByTestId(id)),
    ...['Initializing session…', 'Couldn’t initialize session'].filter((text) => screen.queryByText(text)),
  ];
  expect(shown).toEqual(pieces);
  expect(fake.observed).toHaveLength(pieces.includes('panel') ? 1 : 0);
});

it('retries a failed initialization', () => {
  const retry = vi.fn(() => Promise.reject(new Error('still down')));
  initialization({ status: 'error', retry });
  render(<ChatSurface />);
  fireEvent.click(screen.getByTestId('new-session-initialization-retry'));
  expect(retry).toHaveBeenCalledOnce();
});

it('measures the whole column, so the workspace beside it shrinks what the panel gets (W6)', () => {
  render(<ChatSurface />);
  expect(fake.observed).toEqual([column()]);
  expect(column()).toContainElement(screen.getByTestId('thread'));
  expect(column()).toContainElement(screen.getByTestId('panel'));
  // jsdom reports a 0px host, so nothing flashes before the first real measure.
  expect(screen.getByTestId('panel')).toHaveAttribute('data-mode', 'hidden');
});

it('is the conversation of its draft, and by the daemon’s id once the draft is a chat', () => {
  const { unmount } = render(<ChatSurface />);
  expect(column().dataset.conversation).toBe(DRAFT);
  unmount();

  fake.thread = { id: DRAFT, remoteId: 'chat-1', status: 'regular', messages: 4 };
  fake.chatId = 'chat-1';
  render(<ChatSurface />);
  expect(column().dataset.conversation).toBe('chat-1');
  fireEvent.pointerDown(screen.getByTestId('panel'));
  expect(heldConversation()).toBe('chat-1');
  expect(fake.sideChatTab).toHaveBeenLastCalledWith({ parentChatId: 'chat-1', sessionId: 'chat-1' });
});

it('opens Find in a revealed column, and keeps the search until another chat is shown', () => {
  sentChat();
  const { rerender } = render(<ChatSurface />);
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
  rerender(<ChatSurface />);
  expect(useFindInChatStore.getState()).toMatchObject({ isOpen: true, query: 'needle' });

  fake.thread = { id: DRAFT, remoteId: undefined, status: 'new', messages: 0 };
  rerender(<ChatSurface />);
  expect(useFindInChatStore.getState()).toMatchObject({ isOpen: false, query: '' });
});
