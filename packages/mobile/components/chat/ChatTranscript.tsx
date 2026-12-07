import { useCallback, useMemo, type ComponentProps } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useAdaptersStore } from '../../store/adapters';
import { canForkChat, forkChatAt } from '../../lib/fork-chat';
import type { ForkPoint } from '../../lib/fork-point';
import { useChatSession } from '../../hooks/useChatSession';
import { getChatSession } from '../../lib/acp/sessions';
import { ChatHeader } from './ChatHeader';
import { ChatFindBar } from './ChatFindBar';
import { useChatFind } from '../../hooks/useChatFind';
import { MessageList } from './MessageList';
import { QueueResume } from './composer/QueueResume';
import { ChatQuotaPill } from './ChatQuotaPill';
import { Spin } from '../ui/spin';
import { ChatLoadError } from './ChatLoadError';
import { PermissionCardRouter } from './PermissionCardRouter';
import { DelegatedTasksBar } from './DelegatedTasksBar';
import { AgentOutboxChip } from './AgentOutboxChip';

interface ChatTranscriptProps {
  chatId: string;
  chat: ComponentProps<typeof ChatHeader>['chat'];
  adapterId?: string;
  projectPath?: string;
  isDraft: boolean;
  readOnly: boolean;
  openedTask?: boolean;
  isStopping: boolean;
  onEditQueued: ComponentProps<typeof MessageList>['onEditQueued'];
  onCopyQueued: ComponentProps<typeof MessageList>['onCopyQueued'];
  onCancelQueued: ComponentProps<typeof MessageList>['onCancelQueued'];
}

export function ChatTranscript({
  chatId,
  chat,
  adapterId,
  projectPath,
  isDraft,
  readOnly,
  openedTask,
  isStopping,
  onEditQueued,
  onCopyQueued,
  onCancelQueued,
}: ChatTranscriptProps) {
  const session = useChatSession(chatId);
  const listActions = useTranscriptActions(chatId, chat, isDraft, session.loadOlder);
  const find = useChatFind(chatId, session.messages, session.loadOlder);
  const canSearch = !isDraft && session.history !== undefined && getChatSession(chatId).canSearchHistory;

  return (
    <>
      <ChatHeader
        chat={chat}
        openedTask={openedTask}
        isWorking={session.isWorking}
        title={isDraft ? 'New session' : undefined}
        onSearch={canSearch ? find.open : undefined}
      />
      {find.isOpen && <ChatFindBar find={find} />}
      {!isDraft && <DelegatedTasksBar chatId={chatId} />}
      <View className="flex-1">
        <MessageList
          messages={session.messages}
          chatId={isDraft ? undefined : chatId}
          history={session.history}
          {...listActions}
          jumpTo={find.jumpTo}
          highlightId={find.highlightId}
          highlightItemId={find.highlightItemId}
          chatAdapterId={adapterId}
          isWorking={session.isWorking}
          isStopping={isStopping}
          onEditQueued={onEditQueued}
          onCopyQueued={onCopyQueued}
          onCancelQueued={onCancelQueued}
          pendingToolItemId={session.pendingToolItemId}
          backgroundAgent={chat?.backgroundActivity?.tasks.some((task) => task.kind === 'agent') ?? false}
        />
        <ChatQuotaPill adapterId={adapterId} />
        {session.messages.length === 0 && <TranscriptLoadState session={session} />}
      </View>
      <TranscriptPermission session={session} adapterId={chat?.adapterId} projectPath={projectPath} />
      {!readOnly && <TranscriptTail chatId={chatId} isDraft={isDraft} messages={session.messages} />}
    </>
  );
}

type ChatSession = ReturnType<typeof useChatSession>;

function useTranscriptActions(
  chatId: string,
  chat: ChatTranscriptProps['chat'],
  isDraft: boolean,
  loadOlder: ChatSession['loadOlder'],
) {
  const handleLoadOlder = useCallback(() => void loadOlder(), [loadOlder]);
  const earlierSteps = useMemo(
    () => ({
      isPartial: (taskId: string) => getChatSession(chatId).isHistoryContext(taskId),
      load: (taskId: string) => loadOlder(taskId),
    }),
    [chatId, loadOlder],
  );

  const adapters = useAdaptersStore((s) => s.adapters);
  const canFork = !isDraft && canForkChat(adapters, chat);
  const handleFork = useCallback(
    async (point: ForkPoint) => {
      const forked = await forkChatAt(chatId, point);
      if (forked) router.push(`/chat/${forked.id}`);
    },
    [chatId],
  );

  return {
    onLoadOlder: handleLoadOlder,
    earlierSteps: isDraft ? undefined : earlierSteps,
    onFork: canFork ? handleFork : undefined,
  };
}

function TranscriptLoadState({ session }: { session: ChatSession }) {
  if (session.loadError !== null) {
    return <ChatLoadError reason={session.loadError} onRetry={session.retryLoad} />;
  }
  if (!session.messagesLoading) return null;
  return (
    <View testID="chat-messages-loading" pointerEvents="none" className="absolute inset-0 items-center justify-center">
      <Spin size={22} testID="chat-messages-loading-spinner" />
    </View>
  );
}

function TranscriptPermission({
  session,
  adapterId,
  projectPath,
}: {
  session: ChatSession;
  adapterId?: string;
  projectPath?: string;
}) {
  if (!session.pendingPermission) return null;
  return (
    <PermissionCardRouter
      request={session.pendingPermission}
      onRespond={session.respondToPermission}
      options={session.pendingOptions ?? undefined}
      onSelectOption={session.selectPermissionOption}
      adapterId={adapterId}
      projectDir={projectPath?.replace(/\/+$/, '').split('/').pop()}
    />
  );
}

function TranscriptTail({
  chatId,
  isDraft,
  messages,
}: {
  chatId: string;
  isDraft: boolean;
  messages: ChatSession['messages'];
}) {
  return (
    <>
      {!isDraft && <AgentOutboxChip chatId={chatId} />}
      <QueueResume chatId={chatId} messages={messages} />
    </>
  );
}
