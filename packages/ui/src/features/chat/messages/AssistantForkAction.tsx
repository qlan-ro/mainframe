import { useContext, useMemo, type ComponentProps } from 'react';
import { useSideChatScope } from '@/features/side-chat/side-chat-scope';
import { QuoteInMainChat } from '@/features/side-chat/QuoteInMainChat';
import { NativeSessionNavigation } from '../thread/native-session-navigation';
import { useChatExtrasSelector } from '../runtime/chat-extras';
import { useAuiState } from '@assistant-ui/react';
import { Split } from 'lucide-react';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { activeSessionCustom, chatToThreadCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import type { ForkBaseInput } from '@/features/sessions/view-model/fork-availability';
import { useForkChat } from '@/features/sessions/use-fork-chat';
import { useAdaptersStore } from '@/store/adapters';
import { CoordinatorForkDialog } from './CoordinatorForkDialog';
import { useCoordinatorForks } from './CoordinatorForks';
import { ActionIconButton } from './action-icon-button';
import { assistantForkAvailability, assistantForkPoint, type AssistantForkPoint } from './assistant-fork-point';
import { useTurnSelector } from './turn/turn-context';
import { useIsNestedTranscript } from './nested-transcript-context';
import {
  useMessageId,
  useMessageSelector,
  useThreadMessages,
  useThreadMessagesSelector,
} from '../view-model/message-data';

function forkBaseInput(custom: SessionCustom, adapter?: AdapterInfo): ForkBaseInput {
  return {
    capabilityFork: adapter?.capabilities.fork ?? false,
    capabilityReason: adapter?.forkUnavailableReason,
    adapterName: adapter?.name ?? custom.adapterId,
    temporary: custom.temporary,
    noProject: custom.noProject,
    vendorSessionId: custom.vendorSessionId,
    transcriptMissing: custom.transcriptMissing,
    directoryMissing: custom.directoryMissing ?? false,
  };
}

function ForkIcon(props: Omit<ComponentProps<typeof ActionIconButton>, 'tooltip'>) {
  return (
    <ActionIconButton
      tooltip="Fork from here"
      aria-label="Fork from here"
      data-testid="chat-assistant-message-fork"
      {...props}
    >
      <Split className="rotate-90" />
    </ActionIconButton>
  );
}

function ForkButton({
  chatId,
  point,
  disabledReason,
}: {
  chatId: string;
  point: NonNullable<AssistantForkPoint>;
  disabledReason?: string;
}) {
  const fork = useForkChat();
  return (
    <ForkIcon
      disabledReason={disabledReason}
      onClick={() => void fork(chatId, point.kind === 'before' ? { fromMessageId: point.messageId } : undefined)}
    />
  );
}

function useAssistantForkAction() {
  const ownId = useMessageId();
  // The footer can sit on an earlier message of the turn than its last: the fork keeps the whole turn.
  const messageId = useTurnSelector(({ model }) => {
    const key = model.slices.get(ownId)?.turnKey;
    return (key === undefined ? undefined : model.turns.get(key)?.lastMessageId) ?? ownId;
  }, ownId);
  const ownStatus = useMessageSelector((message) => message.status?.type);
  const endStatus = useThreadMessagesSelector((messages) =>
    messageId === ownId ? undefined : messages.find(({ id }) => id === messageId)?.status?.type,
  );
  const messageStatus = messageId === ownId ? ownStatus : endStatus;
  const hasMoreHistory = useChatExtrasSelector((extras) => extras?.state.historyWindow?.hasMore);
  const messages = useThreadMessages();
  const threadRunning = useAuiState((s) => s.thread.isRunning);
  const native = useContext(NativeSessionNavigation);
  const sessionId = useAuiState((s) => s.threadListItem.remoteId);
  const sessionCustom = useAuiState((s) => activeSessionCustom(s.threadListItem, s.threads.threadItems));
  const embeddedChat = useChatExtrasSelector((extras) => (native ? extras?.state.chatConfig : undefined));
  const embeddedCustom = useMemo(() => embeddedChat && chatToThreadCustom(embeddedChat).custom, [embeddedChat]);
  const chatId = embeddedChat?.id ?? sessionId;
  const custom = embeddedCustom ?? sessionCustom;
  const adapter = useAdaptersStore((s) => (custom == null ? undefined : s.byId[custom.adapterId]));
  const point = assistantForkPoint(messages, messageId);

  if (
    messageStatus !== 'complete' ||
    chatId == null ||
    custom == null ||
    custom.temporary ||
    custom.noProject ||
    point == null ||
    (point.kind === 'current' && (threadRunning || custom.isRunning))
  )
    return null;

  const reason = assistantForkAvailability(messages, messageId, point, forkBaseInput(custom, adapter), {
    isRunning: custom.isRunning ?? false,
    hasPending: custom.hasPending,
    hasMoreHistory,
  });
  return { chatId, ownId, point, reason };
}

export function AssistantForkAction() {
  const side = useSideChatScope();
  const nested = useIsNestedTranscript();
  if (nested) return null;
  if (side) return <QuoteInMainChat parentChatId={side.parentChatId} />;
  return <ForkAction />;
}

function ForkAction() {
  const coordinator = useCoordinatorForks();
  const action = useAssistantForkAction();
  if (!action) return null;
  const { chatId, ownId, point, reason } = action;
  const disabledReason = reason.enabled ? undefined : reason.reason;
  if (coordinator?.chatId === chatId) {
    return reason.enabled ? (
      <CoordinatorForkDialog
        trigger={<ForkIcon />}
        workerId={coordinator.workerId}
        chatId={chatId}
        replyId={ownId}
        fromMessageId={point.kind === 'before' ? point.messageId : undefined}
      />
    ) : (
      <ForkIcon disabledReason={disabledReason} />
    );
  }
  return <ForkButton chatId={chatId} point={point} disabledReason={disabledReason} />;
}
