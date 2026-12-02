export const state = {
  mainThreadId: '__LOCALID_1' as string | null,
  remoteId: undefined as string | undefined,
  itemStatus: 'new' as string | undefined,
  messageCount: 0,
  projects: [{ id: 'proj-a' }] as { id: string }[],
  listed: true,
  draftMap: new Map<string, { projectId: string | null; adapterId: string }>([
    ['__LOCALID_1', { projectId: 'proj-a', adapterId: 'claude' }],
  ]),
  filterProjectIds: new Set() as Set<string>,
  pendingProjectId: null as string | null,
  initialization: {
    status: 'ready',
  } as { status: 'idle' | 'initializing' | 'ready' | 'error'; retry?: () => Promise<unknown> },
  chatId: null as string | null,
  observed: [] as Element[],
};

import type { SessionPanelState } from '@/features/session-panel/use-session-panel-state';
import { shortcutAction } from '@/features/shortcuts/action-store';
import { onSurfaceIntent } from '@/store/surface-intents';
import { beforeEach, vi } from 'vitest';

vi.mock('@assistant-ui/react', () => ({
  useAuiState: (sel: (s: unknown) => unknown) =>
    sel({
      threads: {
        mainThreadId: state.mainThreadId,
        threadItems: state.mainThreadId ? [{ id: state.mainThreadId }] : [],
      },
      threadListItem: { id: state.mainThreadId, remoteId: state.remoteId, status: state.itemStatus },
      thread: { messages: { length: state.messageCount } },
    }),
  // The workspace shortcuts need the client; no case here uses them.
  useAui: () => ({ threads: { switchToThread: () => {} } }),
}));
vi.mock('../../use-projects', () => ({
  useProjects: () => ({ projects: state.projects, loading: !state.listed, listed: state.listed }),
}));
vi.mock('../../runtime/draft-config', () => ({
  useDraftConfigStore: (sel: (s: unknown) => unknown) => sel({ drafts: state.draftMap }),
}));
vi.mock('../../runtime/new-thread-ready-store', () => ({
  useNewThreadReady: (sel: (s: unknown) => unknown) =>
    sel({
      getInitialization: () => state.initialization,
      readyIds: state.initialization.status === 'ready' ? new Set(['__LOCALID_1']) : new Set(),
    }),
}));
vi.mock('@/store/session-filters', () => ({
  useSessionFilters: (sel: (s: { filterProjectIds: Set<string> }) => unknown) =>
    sel({ filterProjectIds: state.filterProjectIds }),
  soleProjectId: (ids: ReadonlySet<string>) => (ids.size === 1 ? [...ids][0]! : null),
}));
vi.mock('../pending-draft-project', () => ({
  usePendingDraftProject: (sel: (s: { projectId: string | null }) => unknown) =>
    sel({ projectId: state.pendingProjectId }),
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

vi.mock('@/features/chat/runtime/chat-extras', () => ({
  useChatExtrasSelector: (select: (extras: unknown) => unknown) =>
    select(state.chatId == null ? undefined : { state: { chatConfig: { id: state.chatId } } }),
}));

// The shared setup's ResizeObserver stub is inert; this one records what was
// state.observed so the host-row wiring is assertable.

class RecordingResizeObserver {
  observe(el: Element) {
    state.observed.push(el);
  }
  unobserve() {}
  disconnect() {}
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = RecordingResizeObserver;

import { useFindInChatStore } from '@/features/chat/find/find-in-chat-store';
import { heldConversation } from '@/lib/conversation-focus';
import { ChatSurface } from '../ChatSurface';

beforeEach(() => {
  state.chatId = null;
  state.remoteId = undefined;
  useSideChatTab.mockClear();
  state.observed = [];
  state.mainThreadId = '__LOCALID_1';
  state.itemStatus = 'new';
  state.messageCount = 0;
  state.projects = [{ id: 'proj-a' }];
  state.listed = true;
  state.filterProjectIds = new Set();
  state.pendingProjectId = null;
  state.draftMap = new Map([['__LOCALID_1', { projectId: 'proj-a', adapterId: 'claude' }]]);
  state.initialization = { status: 'ready' };
});

export { ChatSurface, heldConversation, onSurfaceIntent, shortcutAction, useFindInChatStore, useSideChatTab };
