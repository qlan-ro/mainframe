import { ForkScope } from '@/features/chat/thread/ForkHistory';
import { exportConversation } from '@/features/chat/messages/transcript-markdown';
import { ConversationExportButton } from './ConversationExportButton';
import { useEffect, useRef, useState } from 'react';
import { isTerminalTaskStatus } from '@qlan-ro/mainframe-types';
import { AuiProvider, useAui, useAuiState } from '@assistant-ui/react';
import { ArrowLeftToLine } from 'lucide-react';
import { useIsConnected } from '@/app/ConnectionStatusContext';
import { Button } from '@/components/ui/button';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { ConversationMenu } from './ConversationMenu';
import { SessionTabMenu } from './SessionTabMenu';
import { agentOutcome } from '@/features/chat/messages/turn/agent-outcome';
import { findByChatId, findSession, useSessionItems } from '@/features/chat/orchestration/use-session-items';
import { TaskChatSteps } from '@/features/chat/orchestration/TaskChatSteps';
import { ChatSelectionToolbar } from '@/features/chat/thread/ChatSelectionToolbar';
import { ChatThread } from '@/features/chat/thread/ChatThread';
import { ConsultScope } from '@/features/projects/consults/ConsultScope';
import { useSessionListLoadState } from '@/features/sessions/runtime/list-load-state';
import { useChatController } from '@/features/sessions/runtime/use-chat-controller';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { delegatedStopKey, useStop } from '@/features/session-panel/use-stop';
import { useSideChatTab } from '@/features/side-chat/use-side-chat-tab';
import { cancelDelegatedTask } from '@/lib/api/background-tasks';
import { useLayoutStore } from '@/store/layout';
import type { RunTab } from '@/store/run-pane';
import { ConversationFooter, StopButton } from './ConversationFooter';

import { DraftKeeper } from './DraftKeeper';
import { useDeclareConversation } from './mounted-conversations';
import { useCaretToColumn } from './tab-focus';
import { listedTaskStatus, TaskStatusLabel, taskTime, useTaskFacts, useUnlistedTask } from './task-tab';
import { useConversationThread } from './use-conversation-thread';
import { OwnFiles } from './OwnFiles';
import { takeTurn } from '@/features/sessions/navigation-turn';

/** How long a chat may take to reach a loaded session list (a new fork's reload) before its tab calls it gone. */
const LISTING_GRACE_MS = 5_000;

export interface ChatTabBodyProps {
  tab: RunTab;
  chatId: string;
  active: boolean;
}

function Notice({ chatId, text, children }: { chatId: string; text: string; children?: React.ReactNode }) {
  return (
    <div
      data-testid={`workspace-chat-unlisted-${chatId}`}
      className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-sm text-muted-foreground"
    >
      <p role="status">{text}</p>
      {children}
    </div>
  );
}

/** Whether the chat had its time to reach a list that was loaded. A reload on the way changes nothing. */
function useOverdue(listed: boolean): boolean {
  const [overdue, setOverdue] = useState(false);
  useEffect(() => {
    if (!listed) return undefined;
    const timer = setTimeout(() => setOverdue(true), LISTING_GRACE_MS);
    return () => clearTimeout(timer);
  }, [listed]);
  return overdue;
}

function Missing({ chatId }: { chatId: string }) {
  const aui = useAui();
  const { loaded, failed } = useSessionListLoadState();
  const overdue = useOverdue(loaded && !failed);
  if (overdue) return <Notice chatId={chatId} text="This session is no longer here." />;
  if (!failed) return <Notice chatId={chatId} text="Opening the session…" />;
  return (
    <Notice chatId={chatId} text="The session list could not be loaded.">
      <Button
        data-testid={`workspace-chat-retry-${chatId}`}
        variant="outline"
        size="xs"
        onClick={() => void aui.threads.reload()}
      >
        Try again
      </Button>
    </Notice>
  );
}

/** A chat the list does not hold. The list is asked again on reconnecting, and the chat gets its time again. */
function Unlisted({ chatId }: { chatId: string }) {
  if (!useIsConnected()) return <Notice chatId={chatId} text="Waiting for the connection…" />;
  return <Missing chatId={chatId} />;
}

function TaskControls({ chatId, title, custom }: { chatId: string; title: string; custom: SessionCustom }) {
  const { delegation, parentChatId } = custom;
  const { onStop, stopping } = useStop(
    title,
    delegation != null && parentChatId != null && !isTerminalTaskStatus(delegation.status)
      ? () => cancelDelegatedTask(parentChatId, delegation.taskId)
      : undefined,
    delegatedStopKey(parentChatId, delegation?.taskId),
  );
  return (
    <>
      <TaskStatusLabel
        chatId={chatId}
        status={listedTaskStatus(custom)}
        timing={custom.createdAt === undefined ? undefined : taskTime(custom.createdAt, delegation)}
      />
      {onStop && <StopButton title={title} busy={stopping} onStop={onStop} testId={`workspace-chat-stop-${chatId}`} />}
    </>
  );
}

type MenuItemKind = typeof ContextMenuItem | typeof DropdownMenuItem;

function PromoteChat({
  chatId,
  itemId,
  menuItem: MenuItem,
}: {
  chatId: string;
  itemId: string;
  menuItem: MenuItemKind;
}) {
  const aui = useAui();
  return (
    <MenuItem
      data-testid={`workspace-chat-promote-${chatId}`}
      onSelect={() => {
        takeTurn();
        aui.threads.switchToThread(itemId);
      }}
    >
      <ArrowLeftToLine />
      Open in the chat column
    </MenuItem>
  );
}

interface ThreadActionsProps {
  tab: RunTab;
  chatId: string;
  itemId: string;
  controller: ReturnType<typeof useChatController>;
}

/** A session has the chat column's menu. One that was archived only opens and exports. */
function ThreadMenu({ tab, chatId, itemId, controller }: ThreadActionsProps) {
  const item = findSession(useSessionItems(), chatId);
  const session = item?.status === 'regular' ? item : undefined;
  const menuItem = session ? ContextMenuItem : DropdownMenuItem;
  const promote = <PromoteChat chatId={chatId} itemId={itemId} menuItem={menuItem} />;
  const save = (
    <ConversationExportButton
      menuItem={menuItem}
      label="Export session as Markdown"
      testId="workspace-chat-export"
      load={() => exportConversation(controller)}
      name="session"
    />
  );
  if (session) return <SessionTabMenu tabId={tab.id} item={session} first={promote} last={save} />;
  return (
    <ConversationMenu tabId={tab.id}>
      {promote}
      {save}
    </ConversationMenu>
  );
}

function ThreadActions(props: ThreadActionsProps) {
  const { tab, chatId } = props;
  const title = useAuiState((s) => s.threadListItem?.title) || tab.title;
  const custom = useAuiState((s) => s.threadListItem?.custom as SessionCustom | undefined);
  const facts = useTaskFacts(custom?.delegation ? custom : undefined);
  return (
    <>
      <ThreadMenu {...props} />
      {custom?.delegation && (
        <ConversationFooter testId={`workspace-chat-footer-${chatId}`} title={title} facts={facts}>
          <TaskControls chatId={chatId} title={title} custom={custom} />
        </ConversationFooter>
      )}
    </>
  );
}

/** The chat's own side chat opens beside it, in the workspace it is shown in. */
function SideChatFollower({ chatId }: { chatId: string }): null {
  const sessionId = useLayoutStore((s) => s.activeSessionId);
  useSideChatTab({ parentChatId: chatId, sessionId });
  return null;
}

function WorkspaceThread() {
  const createdAt = useAuiState((s) => {
    const custom = s.threadListItem?.custom as SessionCustom | undefined;
    return custom?.parentChatId && !custom.delegation ? custom.createdAt : undefined;
  });
  return (
    <ForkScope createdAt={createdAt}>
      <ChatThread />
    </ForkScope>
  );
}

function Conversation({ tab, chatId, itemId, active }: ChatTabBodyProps & { itemId: string }) {
  const aui = useAui();
  const controller = useChatController(itemId, useDaemonPort());
  const config = useConversationThread(controller, itemId);
  useDeclareConversation(itemId, chatId, active);
  const threadRef = useRef<HTMLDivElement>(null);
  useCaretToColumn(threadRef, aui.threads, itemId);
  return (
    <AuiProvider extends={aui} config={config}>
      <DraftKeeper chatId={itemId} />
      <SideChatFollower chatId={chatId} />
      <ThreadActions controller={controller} tab={tab} chatId={chatId} itemId={itemId} />
      <OwnFiles chatId={chatId}>
        <div ref={threadRef} className="min-h-0 flex-1">
          <ConsultScope conversation={chatId}>
            <WorkspaceThread />
          </ConsultScope>
        </div>
      </OwnFiles>
    </AuiProvider>
  );
}

function UnlistedTask({ tab, chatId }: ChatTabBodyProps) {
  const { status, chat } = useUnlistedTask(chatId);
  const facts = useTaskFacts(chat);
  const root = useRef<HTMLDivElement>(null);
  if (!useIsConnected()) return <Notice chatId={chatId} text="Waiting for the connection…" />;
  return (
    <>
      <ConversationFooter testId={`workspace-chat-footer-${chatId}`} title={tab.title} facts={facts}>
        {status !== 'unknown' && (
          <TaskStatusLabel
            chatId={chatId}
            status={status}
            timing={chat ? taskTime(Date.parse(chat.createdAt), chat.delegation) : undefined}
          />
        )}
        <ConversationMenu tabId={tab.id}>
          <PromoteChat chatId={chatId} itemId={chatId} menuItem={DropdownMenuItem} />
        </ConversationMenu>
      </ConversationFooter>
      <div ref={root} className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <TaskChatSteps
          chatId={chatId}
          taskId={chatId}
          messageId={tab.id}
          toolCallId={tab.id}
          outcome={agentOutcome(status)}
          fullTranscript
        />
      </div>
      <ChatSelectionToolbar scopeRef={root} />
    </>
  );
}

export function ChatTabBody(props: ChatTabBodyProps) {
  const { chatId } = props;
  const itemId = useAuiState((s) => findByChatId(s.threads.threadItems, chatId)?.id ?? null);
  const isConversation = useAuiState((s) => itemId != null && s.threads.mainThreadId === itemId);
  if (isConversation) return null;
  if (itemId == null) {
    return props.tab.role === 'task' ? <UnlistedTask key={chatId} {...props} /> : <Unlisted chatId={chatId} />;
  }
  return <Conversation key={itemId} {...props} itemId={itemId} />;
}
