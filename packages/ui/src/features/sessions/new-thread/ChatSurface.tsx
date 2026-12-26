/**
 * ChatSurface — chooses what the right pane shows for the active thread.
 *
 * - Zero projects on any worker, once the daemon has said so → the first-run hero (no
 *   ChatThread, no composer) — there is nowhere to send a message yet. Gated on
 *   `listed` so neither a cold boot nor a failed request (after a daemon switch,
 *   say) takes a draft's composer away.
 * - A brand-new local thread (__LOCALID_* / status 'new' / no messages) whose
 *   draft already resolved a project (explicitly scoped by a project action or
 *   picked in the welcome picker) shows the ChatThread with the Welcome
 *   empty-state in its message column; the composer stays live so the first send
 *   still flows through onNew → coordinator → ONE `session/new` (no chat is
 *   created until the first send, D3).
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
import { SessionPanel } from '@/features/session-panel/SessionPanel';
import { useSessionPanelState } from '@/features/session-panel/use-session-panel-state';
import { PanelColumnContext } from '@/features/session-panel/panel-control-store';
import { useConversationShortcuts } from '@/features/workspace-chat/use-conversation-shortcuts';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { conversationProps } from '@/lib/conversation-focus';
import { focusVisibleComposer } from '@/features/chat/composer/focus-composer';
import { flushSync } from 'react-dom';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { MfErrorBoundary } from '@/features/shared/MfErrorBoundary';
import { FindBar } from '@/features/chat/find/FindBar';
import { DaemonFind } from '@/features/chat/find/DaemonFind';
import { useFindInChatStore } from '@/features/chat/find/find-in-chat-store';
import { SharedSessionPane } from '@/features/branch-view/SharedSessionPane';
import { useFollowedShare } from '@/features/branch-view/navigation';
import { SharedBotMain } from '@/features/shared-bots';
import { OfflineWorker } from '@/features/daemon/OfflineWorker';
import { cn } from '@/lib/utils';
import { useAwaySession } from './away-session';
import { AwaySession } from './AwaySession';
import { useColumnGuest } from './column-guest';
import { BotWorkspace } from '../../projects/BotWorkspace';
import { ChatThread } from '../../chat/thread/ChatThread';

import { useSideChatTab } from '@/features/side-chat/use-side-chat-tab';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { BotEmptyState } from './BotEmptyState';
import { ChatEmptyState } from './ChatEmptyState';
import { useProjects } from '../use-projects';
import { useDraftConfigStore } from '../runtime/draft-config';
import { elsewhere, useWorkerSessions } from '../runtime/worker-sessions';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { IDLE_INITIALIZATION, useNewThreadReady } from '../runtime/new-thread-ready-store';
import { useIsNewThreadSwitchPending } from './new-thread-switch-pending';

function useChatBindings() {
  const aui = useAui();
  useConversationShortcuts(aui);
  const hasGuest = useColumnGuest() != null;
  useShortcutAction('chat.find', () => {
    // Find belongs to the open session, which is out of sight.
    if (hasGuest) return;
    flushSync(() => emitSurfaceIntent({ type: 'activate-surface', surface: 'chat' }));
    useFindInChatStore.getState().open();
    document.querySelector<HTMLElement>('[data-chat-column] [data-testid="thread-find-input"]')?.focus();
  });
  useShortcutAction('chat.focus-composer', focusVisibleComposer);
  // The daemon's id for the conversation, which is also its workspace's key. Absent for a draft.
  const chatId = useChatExtrasSelector((extras) => extras?.state.chatConfig?.id ?? null);
  useSideChatTab({ parentChatId: chatId, sessionId: chatId });
}

function useDraftSurface(mainThreadId: string | null | undefined) {
  const itemStatus = useAuiState((s) => s.threadListItem?.status);
  const messageCount = useAuiState((s) => s.thread.messages.length);
  const draftCfg = useDraftConfigStore((s) => (mainThreadId ? s.drafts.get(mainThreadId) : undefined));
  const { projects, listed } = useProjects();
  const projectsElsewhere = useWorkerSessions((s) => elsewhere(s, getActiveDaemon().id, 'projects'));
  const switchPending = useIsNewThreadSwitchPending();
  const initialization = useNewThreadReady((s) =>
    mainThreadId ? s.getInitialization(mainThreadId) : IDLE_INITIALIZATION,
  );

  const isNewLocal =
    mainThreadId != null && mainThreadId.startsWith('__LOCALID_') && itemStatus === 'new' && messageCount === 0;

  const isInitializing = switchPending || initialization.status === 'initializing';
  const initializationFailed = initialization.status === 'error';
  const waiting = isNewLocal && (isInitializing || initializationFailed);
  const firstRun =
    isNewLocal &&
    listed &&
    projects.length === 0 &&
    !projectsElsewhere &&
    draftCfg?.projectId !== null &&
    !isInitializing &&
    !initializationFailed;
  return { firstRun, waiting, initialization, isNewLocal };
}

function DraftInitializationView({ initialization }: Pick<ReturnType<typeof useDraftSurface>, 'initialization'>) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto p-6">
        <p>{initialization.status !== 'error' ? 'Initializing session…' : 'Couldn’t initialize session'}</p>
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

function FirstRunChat() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto p-6">
        <ChatEmptyState variant="firstrun" />
      </div>
    </div>
  );
}

/** What has the column in place of the open session. */
function ColumnGuest() {
  const followed = useFollowedShare((s) => s.followed);
  const away = useAwaySession((s) => s.away);
  return (
    <div data-testid="column-guest" className="absolute inset-0 flex min-h-0 flex-col *:min-h-0 *:flex-1">
      <SharedBotMain>
        {away ? <AwaySession away={away} /> : followed && <SharedSessionPane {...followed} />}
      </SharedBotMain>
    </div>
  );
}

/** The main column. The open session stays mounted behind a guest: its draft, find and place in the transcript wait there. */
export function ChatSurface() {
  useChatBindings();
  const hasGuest = useColumnGuest() != null;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className={cn('flex min-h-0 flex-1 flex-col', hasGuest && 'invisible')} inert={hasGuest}>
        <OpenSession />
      </div>
      {hasGuest && <ColumnGuest />}
    </div>
  );
}

function OpenSession() {
  const panelState = useSessionPanelState('main');

  const mainThreadId = useAuiState((s) => s.threads.mainThreadId);
  // The conversation's chat: a draft's own id until it has one.
  const conversation = useAuiState((s) => s.threadListItem?.remoteId ?? s.threads.mainThreadId);
  // Find state is one global store, but its query and matches belong to the
  // chat it was opened in: switching chats (or starting a draft) closes it.
  useEffect(() => {
    useFindInChatStore.getState().close();
  }, [mainThreadId]);
  const { firstRun, waiting, initialization, isNewLocal } = useDraftSurface(mainThreadId);
  if (firstRun) return <FirstRunChat />;
  if (waiting) return <DraftInitializationView initialization={initialization} />;
  const empty = isNewLocal ? <ChatEmptyState variant="welcome" /> : <BotEmptyState />;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={panelState.hostRef}
        data-chat-column
        {...conversationProps(conversation)}
        className="relative flex min-h-0 flex-1 overflow-hidden"
      >
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <PanelColumnContext.Provider value="main">
            <MfErrorBoundary part="the chat" resetKey={conversation}>
              <BotWorkspace conversation={conversation}>
                <OfflineWorker>
                  <ChatThread
                    emptyState={empty}
                    header={
                      <>
                        <FindBar />
                        <DaemonFind />
                      </>
                    }
                  />
                </OfflineWorker>
              </BotWorkspace>
            </MfErrorBoundary>
          </PanelColumnContext.Provider>
        </div>
        <MfErrorBoundary part="the session panel" resetKey={conversation}>
          <SessionPanel state={panelState} />
        </MfErrorBoundary>
      </div>
    </div>
  );
}
