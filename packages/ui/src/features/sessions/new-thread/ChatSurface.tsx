/**
 * ChatSurface — chooses what the right pane shows for the active thread.
 *
 * - Zero projects, once the daemon has said so → the first-run hero (no
 *   ChatThread, no composer) — there is nowhere to send a message yet. Gated on
 *   `listed` so neither a cold boot nor a failed request (after a daemon switch,
 *   say) takes a draft's composer away.
 * - A brand-new local thread (__LOCALID_* / status 'new' / no messages) whose
 *   draft already resolved a project (seeded by useNewThreadAutoConfig when a
 *   project pill is active, or by the ChatEmptyState welcome flow itself —
 *   Tasks 11-13) shows the ChatThread with the Welcome empty-state in its
 *   message column; the composer stays live so the first send still flows
 *   through onNew → coordinator → ONE createChat (no chat is created until the
 *   first send, D3).
 * - A new local thread with NO project resolved shows the same Welcome
 *   empty-state in its choose-project form: the welcome screen owns the
 *   project picker (the old anchored "NEW SESSION IN…" popover is gone), and
 *   ChatThread hides the composer until a project is picked — the first send
 *   needs one to create the chat in.
 * - Everything else (a sent local thread or a pre-existing chat) shows the
 *   plain ChatThread.
 *
 * Always ONE conversation: every secondary chat opens as a workspace tab (W9).
 *
 * The session panel DOCKS beside the thread column in the last two cases (or
 * overlays it when the column is too narrow to share). Its state machine
 * lives here because the column is the width the panel follows — it needs the
 * column's TOTAL width, before the panel takes its own, which the panel
 * measuring its own box would never see.
 */
import { useEffect } from 'react';
import { useAui, useAuiState } from '@assistant-ui/react';
import { soleProjectId, useSessionFilters } from '@/store/session-filters';
import { SessionPanel } from '@/features/session-panel/SessionPanel';
import { useSessionPanelState } from '@/features/session-panel/use-session-panel-state';
import { PanelColumnContext } from '@/features/session-panel/panel-control-store';
import { SessionDropLayer } from '@/features/workspace-chat/SessionDropLayer';
import { useConversationShortcuts } from '@/features/workspace-chat/use-conversation-shortcuts';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { conversationProps } from '@/lib/conversation-focus';
import { focusVisibleComposer } from '@/features/chat/composer/focus-composer';
import { flushSync } from 'react-dom';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { FindBar } from '@/features/chat/find/FindBar';
import { DaemonFind } from '@/features/chat/find/DaemonFind';
import { useFindInChatStore } from '@/features/chat/find/find-in-chat-store';
import { ChatThread } from '../../chat/thread/ChatThread';
import { ChatColumnHeader } from '../../chat/thread/ChatColumnHeader';
import { useSideChatTab } from '@/features/side-chat/use-side-chat-tab';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { ChatEmptyState } from './ChatEmptyState';
import { useNewThreadAutoConfig } from './use-new-thread-auto-config';
import { useProjects } from '../use-projects';
import { useDraftConfigStore } from '../runtime/draft-config';
import { IDLE_INITIALIZATION, useNewThreadReady } from '../runtime/new-thread-ready-store';
import { usePendingDraftProject } from './pending-draft-project';

export function ChatSurface() {
  // Seeds the draft + marks-ready when a project pill is active (skips the picker).
  useNewThreadAutoConfig();
  const aui = useAui();
  useConversationShortcuts(aui);
  useShortcutAction('chat.find', () => {
    flushSync(() => emitSurfaceIntent({ type: 'activate-surface', surface: 'chat' }));
    useFindInChatStore.getState().open();
    document.querySelector<HTMLElement>('[data-chat-column] [data-testid="thread-find-input"]')?.focus();
  });
  useShortcutAction('chat.focus-composer', focusVisibleComposer);
  // The daemon's id for the conversation, which is also its workspace's key. Absent for a draft.
  const chatId = useChatExtrasSelector((extras) => extras?.state.chatConfig?.id ?? null);
  useSideChatTab({ parentChatId: chatId, sessionId: chatId });

  const panelState = useSessionPanelState('main');

  const mainThreadId = useAuiState((s) => s.threads.mainThreadId);
  // The conversation's chat: a draft's own id until it has one.
  const conversation = useAuiState((s) => s.threadListItem?.remoteId ?? s.threads.mainThreadId);
  // Find state is one global store, but its query and matches belong to the
  // chat it was opened in: switching chats (or starting a draft) closes it.
  useEffect(() => {
    useFindInChatStore.getState().close();
  }, [mainThreadId]);
  // s.threadListItem is the native active ThreadListItemState; its `status`
  // ('new' | 'regular' | 'archived' | 'deleted') is read directly — the
  // SessionItem projection would collapse 'new' to 'regular' and break the
  // new-thread surface, so it is NOT used here.
  const itemStatus = useAuiState((s) => s.threadListItem?.status);
  const messageCount = useAuiState((s) => s.thread.messages.length);
  const draftCfg = useDraftConfigStore((s) => (mainThreadId ? s.drafts.get(mainThreadId) : undefined));
  const { projects, listed } = useProjects();
  // Paired with use-new-thread-auto-config's seed condition: both read the SOLE
  // scoped project, so a multi-project scope can never show "Initializing…" for
  // a seed that will not fire.
  const filterProjectId = useSessionFilters((s) => soleProjectId(s.filterProjectIds));
  // Set by useStartNewSession's no-pill path between the switch and
  // initializeDraft's synchronous ready-flip — without it that gap would show
  // the choose-a-project welcome for a target that is already resolved.
  const pendingProjectId = usePendingDraftProject((s) => s.projectId);
  const initialization = useNewThreadReady((s) =>
    mainThreadId ? s.getInitialization(mainThreadId) : IDLE_INITIALIZATION,
  );
  const isReady = useNewThreadReady((s) => (mainThreadId ? s.readyIds.has(mainThreadId) : false));

  const isNewLocal =
    mainThreadId != null && mainThreadId.startsWith('__LOCALID_') && itemStatus === 'new' && messageCount === 0;

  // A draft explicitly set to "No project" (the firstrun hero's secondary CTA)
  // must fall through to the normal welcome + live composer below, even with
  // zero real projects — the hero is only for a draft that hasn't been
  // pointed at "No project" (undecided, or resolved to a real project id).
  if (isNewLocal && listed && projects.length === 0 && draftCfg?.projectId !== null) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto p-6">
          <ChatEmptyState variant="firstrun" />
        </div>
      </div>
    );
  }

  const isInitializing =
    initialization.status === 'initializing' ||
    (initialization.status === 'idle' && (filterProjectId ?? pendingProjectId) != null && draftCfg == null && !isReady);

  if (isNewLocal && (isInitializing || initialization.status === 'error')) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto p-6">
          <p>{isInitializing ? 'Initializing session…' : 'Couldn’t initialize session'}</p>
          {initialization.status === 'error' && (
            <button
              type="button"
              data-testid="new-session-initialization-retry"
              className="rounded-md border px-3 py-1.5 text-sm"
              onClick={() => void initialization.retry?.().catch(() => undefined)}
            >
              Retry
            </button>
          )}
        </div>
      </div>
    );
  }

  const welcome = isNewLocal ? <ChatEmptyState variant="welcome" /> : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* The chat's title row (ChatColumnHeader) sits INSIDE the transcript
          column, so the docked panel runs the full height beside it. Its old controls
          live in the title bar (D7). `hostRef` is the hook's state-backed
          callback ref: on a cold boot the initializing branch renders first and
          this row arrives on a later commit, so a RefObject would measure null
          once and leave the panel hidden for good. The row is measured BEFORE
          the docked panel takes its width; `data-chat-column` is where the
          footer publishes its height for the overlay. */}
      <div
        ref={panelState.hostRef}
        data-chat-column
        {...conversationProps(conversation)}
        className="relative flex min-h-0 flex-1 overflow-hidden"
      >
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <ChatColumnHeader />
          {/* The thread is h-full: it needs a box that is "the rest", not the column. The
              box is a column of its own and the thread FLEXES to fill it: `h-full` alone is
              a percentage of a flex item, which WebKit can resolve to auto on an early layout
              pass, collapsing the transcript viewport to nothing and drawing the composer
              (the viewport's sticky footer) right under the header. */}
          <PanelColumnContext.Provider value="main">
            <div className="flex min-h-0 flex-1 flex-col *:min-h-0 *:flex-1">
              <ChatThread
                emptyState={welcome}
                header={
                  <>
                    <FindBar />
                    <DaemonFind />
                  </>
                }
              />
            </div>
          </PanelColumnContext.Provider>
        </div>
        <SessionPanel state={panelState} />
        <SessionDropLayer />
      </div>
    </div>
  );
}
