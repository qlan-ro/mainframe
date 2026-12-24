/**
 * What a chat thread shows around its transcript: the footer for each kind of chat, the lost-context notice, the
 * first-load spinner and the load error. The transcript, the composer and the strips are stubs; the footer, the
 * recovery card and the indicators are real. Scrolling is in ChatThreadViewport.test.tsx.
 */
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';

/** The thread and its chat, as the app's stores hold them: a change re-renders its readers. */
const app = await vi.hoisted(async () => {
  const { useSyncExternalStore } = await import('react');
  const listeners = new Set<() => void>();
  let version = 0;
  const initial = () => ({
    item: { id: 'chat-42', status: 'regular' } as object,
    messages: [] as object[],
    loadState: { type: 'ready' } as object,
    chat: { id: 'chat-42' } as object,
    retry: vi.fn(),
  });
  return {
    now: initial(),
    reset: () => void (app.now = initial()),
    changed: () => {
      version++;
      listeners.forEach((listener) => listener());
    },
    use: () =>
      useSyncExternalStore(
        (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        () => version,
      ),
  };
});
const change = (next: Partial<typeof app.now>) => act(() => (Object.assign(app.now, next), app.changed()));

vi.mock('@assistant-ui/react', () => {
  const aui = {
    thread: { composer: () => ({ name: 'own' }) },
    threads: { thread: () => ({ composer: () => ({ name: 'column' }) }) },
    threadListItem: { delete: vi.fn() },
  };
  return {
    ThreadPrimitive: { Root: ({ children }: { children?: ReactNode }) => <div>{children}</div> },
    useAui: () => aui,
    useAuiState: (select: (state: unknown) => unknown) => {
      app.use();
      return select({ thread: { isRunning: false, messages: app.now.messages }, threadListItem: app.now.item });
    },
  };
});
vi.mock('../../runtime/chat-extras', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../runtime/chat-extras')>()),
  useChatExtras: () => {
    app.use();
    return {
      state: {
        chatId: 'chat-42',
        chatConfig: app.now.chat,
        loadState: app.now.loadState,
        runState: { type: 'idle' },
      },
      retry: app.now.retry,
    };
  },
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/skills/use-chat-skills', () => ({
  SkillsProvider: ({ children }: { children?: ReactNode }) => <>{children}</>,
}));
vi.mock('../../messages/turn/TurnTranscript', () => ({ TurnTranscript: () => null }));
vi.mock('../ChatSelectionToolbar', () => ({ ChatSelectionToolbar: () => null }));
vi.mock('../../gates/ChatGateMount', () => ({ ChatGateMount: () => <i data-part="gate" /> }));
vi.mock('../../orchestration/AgentOutboxChip', () => ({ AgentOutboxChip: () => <i data-part="outbox" /> }));
vi.mock('../../composer/strips/BottomStrip', () => ({
  BottomStrip: ({ fixed }: { fixed?: boolean }) => <i data-part={fixed ? 'fixed strip' : 'strip'} />,
}));
vi.mock('../../composer/strips/DraftStrip', () => ({
  DraftStrip: ({ standalone }: { standalone?: boolean }) => <i data-part={standalone ? 'project picker' : 'strip'} />,
}));
vi.mock('../../composer/Composer', async () => {
  const { useThreadComposer } = await import('../../composer/thread-composer');
  return {
    Composer: ({ variant }: { variant: string }) => {
      const composer = useThreadComposer()() as unknown as { name: string };
      return <i data-part={`${variant} composer of its ${composer.name} thread`} />;
    },
  };
});
vi.mock('../../find/FindBar', () => ({ FindBar: () => <i data-testid="find" /> }));
vi.mock('../../find/DaemonFind', () => ({ DaemonFind: () => <i data-testid="find" /> }));
vi.mock('@/features/shortcuts/platform', () => ({ isMacPlatform: () => true }));

import { useDraftConfigStore } from '@/features/sessions/runtime/draft-config';
import { useShortcutDispatcher } from '@/features/shortcuts/use-shortcut-dispatcher';
import { SideChatScopeProvider } from '@/features/side-chat/side-chat-scope';
import { LOADING_MIN_VISIBLE_MS } from '@/lib/use-delayed-visible';
import { useFindInChatStore } from '../../find/find-in-chat-store';
import { ChatThread } from '../ChatThread';
import { LOADING_DELAY_MS } from '../ChatThreadIndicators';

beforeEach(() => {
  app.reset();
  useDraftConfigStore.setState({ drafts: new Map() });
});
afterEach(() => vi.useRealTimers());

const footer = () => screen.getByTestId('chat-thread-footer');
/** Everything the footer holds, top to bottom: a turn status row here would show (it ends the transcript). */
const parts = () =>
  [...footer().querySelectorAll<HTMLElement>('[data-part], [data-testid]')]
    .filter((part) => !part.parentElement!.closest('[data-testid="chat-degraded-card"]'))
    .map(({ dataset }) => dataset.part ?? dataset.testid);

const NEW_DRAFT = { id: '__LOCALID_1', status: 'new' };
const COMPOSER = 'main composer of its own thread';
it.each<[string, { item?: object; chat?: Partial<Chat>; draftOf?: string }, string[]]>([
  ['a regular chat', {}, ['gate', 'outbox', COMPOSER, 'strip']],
  ['a draft with no project yet', { item: NEW_DRAFT }, ['gate', 'outbox', 'project picker', 'strip']],
  [
    'a draft next to another one that has a project',
    { item: NEW_DRAFT, draftOf: '__LOCALID_2' },
    ['gate', 'outbox', 'project picker', 'strip'],
  ],
  [
    'a draft whose project is picked',
    { item: NEW_DRAFT, draftOf: '__LOCALID_1' },
    ['gate', 'outbox', COMPOSER, 'strip'],
  ],
  [
    'a delegated, read-only chat',
    { item: { id: 'chat-42', custom: { delegation: { taskId: 't-1' } } } },
    ['gate', 'chat-read-only-note', 'fixed strip'],
  ],
  [
    'a chat whose directory is gone',
    { chat: { directoryMissing: true } },
    ['gate', 'outbox', 'chat-degraded-card', 'fixed strip'],
  ],
  [
    'a chat whose transcript is gone',
    { chat: { transcriptMissing: true } },
    ['gate', 'outbox', 'chat-degraded-card', COMPOSER, 'strip'],
  ],
])('holds the footer of %s below the transcript', (_, { item, chat, draftOf }, expected) => {
  Object.assign(app.now, item && { item }, chat && { chat: { id: 'chat-42', ...chat } });
  if (draftOf) useDraftConfigStore.getState().setDraft(draftOf, { projectId: 'proj-a', adapterId: 'claude' });
  render(<ChatThread />);
  expect(parts()).toEqual(expected);
  expect(screen.getByTestId('chat-thread-viewport')).not.toContainElement(footer());
});

it('bounds the footer to all but a strip of the window, which only a pending question may take (#1083)', () => {
  render(<ChatThread />);
  // The floating session panel ends above this element.
  expect(footer()).toHaveAttribute('data-chat-footer');
  expect(footer().parentElement).toHaveClass(
    'max-h-[calc(100cqh-2rem)]',
    'has-data-[gate-kind=question]:max-h-[100cqh]',
  );
  expect(footer().parentElement).not.toHaveClass('sticky');
});

it('keeps a side chat to its own composer, under the side chat’s id, with no strip, outbox or lost-context notice', () => {
  Object.assign(app.now, { item: NEW_DRAFT, chat: { id: 'side-9', contextLostAt: '2026-09-24T00:00:00.000Z' } });
  const view = render(
    <SideChatScopeProvider value={{ parentChatId: 'parent-1', sideChatId: 'side-9' }}>
      <ChatThread variant="side" />
    </SideChatScopeProvider>,
  );
  // Under the bound item's id (a draft with no project) there would be no composer.
  expect(parts()).toEqual(['gate', 'side composer of its own thread']);
  expect(screen.queryByTestId('chat-context-not-preserved-side-9')).toBeNull();
  view.unmount();
  render(<ChatThread />);
  expect(screen.getByTestId('chat-context-not-preserved-side-9')).toBeInTheDocument();
});

it('leaves Find to the chat column: a thread draws the header it is given, and ⌘F opens nothing', () => {
  function Dispatcher() {
    useShortcutDispatcher();
    return null;
  }
  useFindInChatStore.getState().close();
  render(
    <>
      <Dispatcher />
      <ChatThread header={<i data-testid="column-header" />} />
    </>,
  );
  expect(screen.getByTestId('column-header')).toBeInTheDocument();
  expect(screen.queryByTestId('find')).toBeNull();
  fireEvent.keyDown(window, { key: 'f', code: 'KeyF', metaKey: true });
  expect(useFindInChatStore.getState().isOpen).toBe(false);
});

const spinner = () => screen.queryByTestId('chat-thread-loading');
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

it('shows a spinner in the transcript once a first load outlasts the delay, per chat, and for a minimum time', () => {
  vi.useFakeTimers();
  // A chat committed in a local slot reloads like any other.
  Object.assign(app.now, { loadState: { type: 'loading' }, item: { id: '__LOCALID_abc' } });
  render(<ChatThread />);
  expect(spinner()).toBeNull();
  wait(LOADING_DELAY_MS);
  expect(screen.getByTestId('chat-thread-viewport')).toContainElement(spinner());

  change({ item: { id: 'chat-10' } });
  expect(spinner()).toBeNull();
  wait(LOADING_DELAY_MS);
  expect(spinner()).toBeInTheDocument();

  change({ loadState: { type: 'ready' } });
  wait(LOADING_MIN_VISIBLE_MS - 50);
  expect(spinner()).toBeInTheDocument();
  wait(60);
  expect(spinner()).toBeNull();
});

it.each([
  ['shows', 'only assistant-ui’s stand-in is in', 'loading', { content: [], metadata: { isOptimistic: true } }],
  ['hides', 'messages are in, though the load lags', 'loading', {}],
  ['hides', 'nothing loads', 'ready', undefined],
])('%s the spinner while %s', (shows, _, type, message) => {
  vi.useFakeTimers();
  Object.assign(app.now, { loadState: { type }, messages: message ? [message] : [] });
  render(<ChatThread />);
  wait(1000);
  expect(spinner() !== null).toBe(shows === 'shows');
});

it('replaces the spinner at once with the load error and its Retry', () => {
  vi.useFakeTimers();
  app.now.loadState = { type: 'loading' };
  render(<ChatThread />);
  wait(LOADING_DELAY_MS);
  change({ loadState: { type: 'error', error: { code: -32603, message: 'invalid paginated history lineage' } } });
  expect(spinner()).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent('invalid paginated history lineage');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(app.now.retry).toHaveBeenCalledOnce();
});
