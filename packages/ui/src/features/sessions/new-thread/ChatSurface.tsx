import { CenteredState } from '@/features/shared/CenteredState';
import { errorMessage } from '@/lib/error-message';
import { useContext, useEffect } from 'react';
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
import { OpenedBot, SharedBotMain } from '@/features/shared-bots';
import { usePreload } from '@/lib/load-on-open';
import { VisitContext } from '@/lib/ui/put-away';
import { cn } from '@/lib/utils';
import { useAwaySession } from './away-session';
import { AwaySession } from './AwaySession';
import { useColumnGuest } from './column-guest';
import { BotWorkspace } from '../../projects/BotWorkspace';
import { KeptChats } from './kept-chats/KeptChats';
import { ChatThread } from '../../chat/thread/ChatThread';

import { useSideChatTab } from '@/features/side-chat/use-side-chat-tab';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { BotEmptyState } from './BotEmptyState';
import { ChatEmptyState } from './ChatEmptyState';
import { useNoProjects } from './use-no-projects';
import { useDraftConfigStore } from '../runtime/draft-config';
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
  const noProjects = useNoProjects();
  const switchPending = useIsNewThreadSwitchPending();
  const initialization = useNewThreadReady((s) =>
    mainThreadId ? s.getInitialization(mainThreadId) : IDLE_INITIALIZATION,
  );

  const isNewLocal =
    mainThreadId != null && mainThreadId.startsWith('__LOCALID_') && itemStatus === 'new' && messageCount === 0;

  const isInitializing = switchPending || initialization.status === 'initializing';
  const initializationFailed = initialization.status === 'error';
  const waiting = isNewLocal && (isInitializing || initializationFailed);
  const firstRun = isNewLocal && noProjects && draftCfg?.projectId == null && !isInitializing && !initializationFailed;
  return { firstRun, waiting, initialization, isNewLocal };
}

function DraftInitializationView({ initialization }: Pick<ReturnType<typeof useDraftSurface>, 'initialization'>) {
  if (initialization.status !== 'error')
    return <CenteredState state="loading" message="Starting the session…" onRetry={null} />;
  return (
    <CenteredState
      state="failed"
      message="Couldn’t start the session"
      reason={errorMessage(initialization.error)}
      onRetry={async () => initialization.retry?.()}
      testId="new-session-initialization-retry"
    />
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
  usePreload(OpenedBot);
  const guest = useColumnGuest();
  const hasGuest = guest != null;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className={cn('flex min-h-0 flex-1 flex-col', hasGuest && 'invisible')} inert={hasGuest}>
        <OpenSession />
      </div>
      {hasGuest && (
        <MfErrorBoundary part="the chat" resetKey={guest.row}>
          <ColumnGuest />
        </MfErrorBoundary>
      )}
    </div>
  );
}

function SessionView() {
  const onScreen = useContext(VisitContext) !== null;
  const itemId = useAuiState((s) => s.threadListItem?.id);
  const conversation = useAuiState((s) => s.threadListItem?.remoteId ?? s.threadListItem?.id);
  const { firstRun, isNewLocal } = useDraftSurface(itemId);
  const empty = isNewLocal ? <ChatEmptyState variant={firstRun ? 'firstrun' : 'welcome'} /> : <BotEmptyState />;
  return (
    <MfErrorBoundary part="the chat" resetKey={conversation}>
      <BotWorkspace conversation={conversation}>
        <ChatThread
          emptyState={empty}
          header={
            onScreen && (
              <>
                <FindBar />
                <DaemonFind />
              </>
            )
          }
        />
      </BotWorkspace>
    </MfErrorBoundary>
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
  const { firstRun, waiting, initialization } = useDraftSurface(mainThreadId);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={firstRun || waiting ? undefined : panelState.hostRef}
        data-chat-column
        {...conversationProps(conversation)}
        className="relative flex min-h-0 flex-1 overflow-hidden"
      >
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {waiting && <DraftInitializationView initialization={initialization} />}
          <PanelColumnContext.Provider value="main">
            <KeptChats open={waiting ? null : (mainThreadId ?? null)}>
              <SessionView />
            </KeptChats>
          </PanelColumnContext.Provider>
        </div>
        {!firstRun && !waiting && (
          <MfErrorBoundary part="the session panel" resetKey={conversation}>
            <SessionPanel state={panelState} />
          </MfErrorBoundary>
        )}
      </div>
    </div>
  );
}
