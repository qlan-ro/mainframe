/**
 * ChatSurface — behavior tests (TDD red phase, post-interstitial-removal).
 *
 * The in-surface "choose a project" picker (NewThreadConfigPicker) is gone;
 * ChatSurface now branches into ChatEmptyState variants instead:
 *
 *  1. Zero projects (first-run) → the firstrun hero only — NO ChatThread at all
 *     (there is nowhere to send a message yet).
 *  2. A brand-new local thread (__LOCALID_* / status 'new' / no messages) whose
 *     draft already resolved a project → ChatThread renders WITH the welcome
 *     empty-state passed through as its `emptyState` prop (composer stays live).
 *  3. A brand-new local thread whose draft has NOT resolved a project → the same
 *     ChatThread + welcome empty-state, handed no projectId: the welcome screen
 *     owns the picker, so there is no boot-settle fallback and no dead end.
 *  4. Anything else (a pre-existing/regular chat with messages) → a plain
 *     ChatThread, no welcome empty-state.
 *
 * The session panel mounts in branch 2/3 only, and `SessionPanel` is stubbed
 * here: it is covered by its own suite, and rendering it for real would drag the
 * whole panel tree (daemon port, WS, launch actions) into a branch-selection
 * test. What this file owns is where the panel mounts and what it is handed —
 * including that the ResizeObserver measures the thread row, not the panel.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { vi } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { shortcutAction } from '@/features/shortcuts/action-store';
import { onSurfaceIntent } from '@/store/surface-intents';
import type { SessionPanelState } from '@/features/session-panel/use-session-panel-state';

let __mainThreadId: string | null = '__LOCALID_1';
let __remoteId: string | undefined;
let __itemStatus: string | undefined = 'new';
let __messageCount = 0;
let __projects: { id: string }[] = [{ id: 'proj-a' }];
let __listed = true;
let __draftMap = new Map<string, { projectId: string | null; adapterId: string }>([
  ['__LOCALID_1', { projectId: 'proj-a', adapterId: 'claude' }],
]);
let __filterProjectIds: Set<string> = new Set();
let __pendingProjectId: string | null = null;
let __initialization: { status: 'idle' | 'initializing' | 'ready' | 'error'; retry?: () => Promise<unknown> } = {
  status: 'ready',
};

vi.mock('@assistant-ui/react', () => ({
  useAuiState: (sel: (s: unknown) => unknown) =>
    sel({
      threads: { mainThreadId: __mainThreadId, threadItems: __mainThreadId ? [{ id: __mainThreadId }] : [] },
      threadListItem: { id: __mainThreadId, remoteId: __remoteId, status: __itemStatus },
      thread: { messages: { length: __messageCount } },
    }),
  // The workspace shortcuts need the client; no case here uses them.
  useAui: () => ({ threads: { switchToThread: () => {} } }),
}));
vi.mock('../../use-projects', () => ({
  useProjects: () => ({ projects: __projects, loading: !__listed, listed: __listed }),
}));
vi.mock('../../runtime/draft-config', () => ({
  useDraftConfigStore: (sel: (s: unknown) => unknown) => sel({ drafts: __draftMap }),
}));
vi.mock('../../runtime/new-thread-ready-store', () => ({
  useNewThreadReady: (sel: (s: unknown) => unknown) =>
    sel({
      getInitialization: () => __initialization,
      readyIds: __initialization.status === 'ready' ? new Set(['__LOCALID_1']) : new Set(),
    }),
}));
vi.mock('@/store/session-filters', () => ({
  useSessionFilters: (sel: (s: { filterProjectIds: Set<string> }) => unknown) =>
    sel({ filterProjectIds: __filterProjectIds }),
  soleProjectId: (ids: ReadonlySet<string>) => (ids.size === 1 ? [...ids][0]! : null),
}));
vi.mock('../pending-draft-project', () => ({
  usePendingDraftProject: (sel: (s: { projectId: string | null }) => unknown) => sel({ projectId: __pendingProjectId }),
}));
vi.mock('../use-new-thread-auto-config', () => ({ useNewThreadAutoConfig: () => undefined }));
vi.mock('../../../chat/thread/ChatColumnHeader', () => ({ ChatColumnHeader: () => null }));
vi.mock('../../../chat/thread/ChatThread', () => ({
  ChatThread: ({ emptyState, header }: { emptyState?: React.ReactNode; header?: React.ReactNode }) => (
    <div data-testid="chat-thread">
      {header}
      {emptyState}
    </div>
  ),
}));
vi.mock('@/features/chat/find/DaemonFind', () => ({ DaemonFind: () => null }));
vi.mock('../ChatEmptyState', () => ({
  ChatEmptyState: ({ variant }: { variant: string }) => <div data-testid={`empty-${variant}`} />,
}));
vi.mock('@/features/session-panel/SessionPanel', () => ({
  SessionPanel: ({ state }: { state: SessionPanelState }) => (
    <div data-testid="session-panel-root" data-mode={state.mode} />
  ),
}));
const useSideChatTab = vi.fn();
vi.mock('@/features/side-chat/use-side-chat-tab', () => ({
  useSideChatTab: (input: unknown) => useSideChatTab(input),
}));
let __chatId: string | null = null;
vi.mock('@/features/chat/runtime/chat-extras', () => ({
  useChatExtrasSelector: (select: (extras: unknown) => unknown) =>
    select(__chatId == null ? undefined : { state: { chatConfig: { id: __chatId } } }),
}));

// The shared setup's ResizeObserver stub is inert; this one records what was
// observed so the host-row wiring is assertable.
let observed: Element[] = [];
class RecordingResizeObserver {
  observe(el: Element) {
    observed.push(el);
  }
  unobserve() {}
  disconnect() {}
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = RecordingResizeObserver;

import { heldConversation } from '@/lib/conversation-focus';
import { ChatSurface } from '../ChatSurface';
import { useFindInChatStore } from '@/features/chat/find/find-in-chat-store';

describe('ChatSurface', () => {
  beforeEach(() => {
    __chatId = null;
    __remoteId = undefined;
    useSideChatTab.mockClear();
    observed = [];
    __mainThreadId = '__LOCALID_1';
    __itemStatus = 'new';
    __messageCount = 0;
    __projects = [{ id: 'proj-a' }];
    __listed = true;
    __filterProjectIds = new Set();
    __pendingProjectId = null;
    __draftMap = new Map([['__LOCALID_1', { projectId: 'proj-a', adapterId: 'claude' }]]);
    __initialization = { status: 'ready' };
  });

  it('is its conversation to the focus, the chat’s id once a draft has one', () => {
    const { container, rerender } = render(<ChatSurface />);
    const shown = () => container.querySelector('[data-chat-column]')!.getAttribute('data-conversation');
    expect(shown()).toBe('__LOCALID_1');

    __remoteId = 'chat-1';
    rerender(<ChatSurface key="sent" />);
    expect(shown()).toBe('chat-1');
    fireEvent.pointerDown(container.querySelector('[data-testid="session-panel-root"]')!);
    expect(heldConversation()).toBe('chat-1');
  });

  it('renders the first-run hero (no ChatThread) when there are no projects', () => {
    __projects = [];
    __listed = true;
    render(<ChatSurface />);
    expect(screen.getByTestId('empty-firstrun')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-thread')).toBeNull();
  });

  it('does not show the first-run hero once the draft is set to "No project" (todo #346)', () => {
    __projects = [];
    __listed = true;
    __draftMap = new Map([['__LOCALID_1', { projectId: null, adapterId: 'claude' }]]);
    render(<ChatSurface />);

    expect(screen.queryByTestId('empty-firstrun')).toBeNull();
    expect(screen.getByTestId('chat-thread')).toBeInTheDocument();
    expect(screen.getByTestId('empty-welcome')).toBeInTheDocument();
  });

  it('does not show the first-run hero until the daemon has listed its projects', () => {
    __projects = [];
    __listed = false;
    render(<ChatSurface />);
    expect(screen.queryByTestId('empty-firstrun')).toBeNull();
    expect(screen.getByTestId('chat-thread')).toBeInTheDocument();
  });

  it('renders ChatThread with the welcome empty-state for a resolved draft', () => {
    render(<ChatSurface />);
    expect(screen.getByTestId('chat-thread')).toBeInTheDocument();
    expect(screen.getByTestId('empty-welcome')).toBeInTheDocument();
  });

  it('renders the welcome empty-state with no project for a projectless new local thread', () => {
    __draftMap = new Map();
    __filterProjectIds = new Set();
    __initialization = { status: 'idle' };
    render(<ChatSurface />);

    expect(screen.getByTestId('chat-thread')).toBeInTheDocument();
    expect(screen.getByTestId('empty-welcome')).toBeInTheDocument();
    // No boot-settle picker and no dead end: the welcome screen owns the choice.
    expect(screen.queryByText('Initializing session…')).toBeNull();
    expect(screen.queryByTestId('empty-firstrun')).toBeNull();
  });

  it('renders a plain ChatThread (no empty-state) for a non-draft chat', () => {
    __mainThreadId = 'chat-123';
    __itemStatus = 'regular';
    __messageCount = 4;
    render(<ChatSurface />);
    expect(screen.getByTestId('chat-thread')).toBeInTheDocument();
    expect(screen.queryByTestId('empty-welcome')).toBeNull();
  });

  it('follows the conversation’s side chat, by the daemon’s id for both the chat and its workspace', () => {
    __mainThreadId = '__LOCALID_9';
    __itemStatus = 'regular';
    __messageCount = 4;
    __chatId = 'chat-123';
    render(<ChatSurface />);

    expect(useSideChatTab).toHaveBeenLastCalledWith({ parentChatId: 'chat-123', sessionId: 'chat-123' });
  });

  it('is one conversation beside the panel, which docks as a sibling of the thread’s column', () => {
    __mainThreadId = 'chat-123';
    __itemStatus = 'regular';
    __messageCount = 4;
    const { container } = render(<ChatSurface />);

    expect(screen.getAllByTestId('chat-thread')).toHaveLength(1);
    const column = container.querySelector('[data-chat-column]') as HTMLElement;
    expect([...column.children].some((el) => el === screen.getByTestId('session-panel-root'))).toBe(true);
  });

  it('closes the find bar when the active chat changes, e.g. to a new draft', () => {
    __mainThreadId = 'chat-123';
    __itemStatus = 'regular';
    __messageCount = 4;
    const { rerender } = render(<ChatSurface />);
    act(() => {
      useFindInChatStore.getState().open();
      useFindInChatStore.getState().setQuery('needle');
    });

    // A re-render of the same chat keeps the user's search.
    rerender(<ChatSurface />);
    expect(useFindInChatStore.getState()).toMatchObject({ isOpen: true, query: 'needle' });

    __mainThreadId = '__LOCALID_1';
    __itemStatus = 'new';
    __messageCount = 0;
    rerender(<ChatSurface />);
    expect(useFindInChatStore.getState()).toMatchObject({ isOpen: false, query: '' });
  });

  it('hides ChatThread and its composer while initialization is pending', () => {
    __initialization = { status: 'initializing' };
    render(<ChatSurface />);

    expect(screen.getByText('Initializing session…')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-thread')).toBeNull();
  });

  it('hides ChatThread during the initial idle render for a project-filtered draft', () => {
    __draftMap = new Map();
    __filterProjectIds = new Set(['proj-a']);
    __initialization = { status: 'idle' };
    render(<ChatSurface />);

    expect(screen.getByText('Initializing session…')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-thread')).toBeNull();
  });

  it('waits on a pending target instead of flashing choose-a-project on the no-pill path', () => {
    __draftMap = new Map();
    __filterProjectIds = new Set();
    __pendingProjectId = 'proj-a';
    __initialization = { status: 'idle' };
    render(<ChatSurface />);

    expect(screen.getByText('Initializing session…')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-thread')).toBeNull();
  });

  it('renders the welcome empty-state with no project when the scope names two or more projects', () => {
    __draftMap = new Map();
    __filterProjectIds = new Set(['proj-a', 'proj-b']);
    __initialization = { status: 'idle' };
    render(<ChatSurface />);

    // A multi-project scope is ambiguous (soleProjectId returns null), so the
    // draft is treated the same as an unresolved one: no boot-settle wait.
    expect(screen.getByTestId('chat-thread')).toBeInTheDocument();
    expect(screen.getByTestId('empty-welcome')).toBeInTheDocument();
    expect(screen.queryByText('Initializing session…')).toBeNull();
  });

  it('hides ChatThread on error and retries the same initialization', async () => {
    const retry = vi.fn(async () => undefined);
    __initialization = { status: 'error', retry };
    render(<ChatSurface />);

    expect(screen.queryByTestId('chat-thread')).toBeNull();
    await act(async () => screen.getByTestId('new-session-initialization-retry').click());
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('mounts the session panel over the thread, handed the panel state', () => {
    render(<ChatSurface />);

    const panel = screen.getByTestId('session-panel-root');
    expect(panel).toBeInTheDocument();
    // jsdom reports a 0px host, under even the rail band — the pre-measurement
    // width derives `hidden` so nothing flashes before the first real measure.
    expect(panel).toHaveAttribute('data-mode', 'hidden');
  });

  it('observes the whole column, so the workspace beside it shrinks what the panel measures (W6)', () => {
    const { container } = render(<ChatSurface />);

    const column = container.querySelector('[data-chat-column]') as HTMLElement;
    expect(observed).toEqual([column]);
    expect(column.contains(screen.getByTestId('chat-thread'))).toBe(true);
    expect(column.contains(screen.getByTestId('session-panel-root'))).toBe(true);
  });

  it('does not mount the session panel in the first-run branch', () => {
    __projects = [];
    __listed = true;
    render(<ChatSurface />);

    expect(screen.queryByTestId('session-panel-root')).toBeNull();
    expect(observed).toHaveLength(0);
  });

  it('does not mount the session panel while initialization is pending', () => {
    __initialization = { status: 'initializing' };
    render(<ChatSurface />);

    expect(screen.queryByTestId('session-panel-root')).toBeNull();
  });

  it('does not mount the session panel on an initialization error', () => {
    __initialization = { status: 'error', retry: vi.fn(async () => undefined) };
    render(<ChatSurface />);

    expect(screen.queryByTestId('session-panel-root')).toBeNull();
  });

  it('reveals the column before opening Find', () => {
    render(<ChatSurface />);
    const before = vi.fn();
    const unsubscribe = onSurfaceIntent((intent) => {
      if (intent.type === 'activate-surface' && intent.surface === 'chat') {
        before(useFindInChatStore.getState().isOpen);
      }
    });
    try {
      act(() => shortcutAction('chat.find')?.(0));
      expect(before).toHaveBeenCalledWith(false);
      expect(screen.getByTestId('thread-find-input')).toHaveFocus();
    } finally {
      unsubscribe();
      act(() => useFindInChatStore.getState().close());
    }
  });
});
