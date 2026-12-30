'use client';

/**
 * Surfaces the requests of delegated tasks, and of bots, in the chat that asked
 * them (G5). One that waits on the user has its session attached (the same hold a split zone
 * takes) for as long as it waits, and its requests join the parent's queue.
 */
import { useContext, useEffect } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { useChatController } from '@/features/sessions/runtime/use-chat-controller';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { waitingTasks, type WaitingTask } from '@/features/sessions/view-model/agent-provenance';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { useSessionItems } from '../orchestration/use-session-items';
import { useControllerState } from '../runtime/use-chat-thread-runtime';
import { DelegatedGateSessions } from './delegated-gate-sessions';
import { useDelegatedGates } from './delegated-gates-store';

function DelegatedGateProbe({
  parentChatId,
  row,
  topTaskId,
  parentTitle,
  chatId,
}: WaitingTask & { parentChatId: string }) {
  const port = useDaemonPort();
  const controller = useChatController(chatId, port);
  const embedChatId = useContext(DelegatedGateSessions)?.chatId;
  useEffect(() => {
    const release = controller.holdActive();
    return () => {
      release();
      // The open embed transcript owns a separate controller.
      if (embedChatId && embedChatId !== chatId && chatControllerRegistry.get(chatId) === controller) {
        chatControllerRegistry.dispose(chatId);
      }
    };
  }, [controller, chatId, embedChatId]);
  const state = useControllerState(controller);
  const permissions = state.interactions.permissions;
  const mode = state.chatConfig?.permissionMode;
  const clocks = state.chatConfig?.questionClocks;
  const { taskId, title, adapterId, bot } = row;

  useEffect(() => {
    const entries = Object.values(permissions).filter((entry) => entry != null);
    if (entries.length === 0) {
      useDelegatedGates.getState().clear(parentChatId, taskId);
      return;
    }
    useDelegatedGates.getState().report({
      parentChatId,
      chatId,
      taskId,
      topTaskId,
      title,
      bot,
      parentTitle,
      adapterId,
      mode,
      clocks,
      entries,
      reply: (response, selectedOptionId) => controller.replyToPermission(response, selectedOptionId),
    });
  }, [
    permissions,
    controller,
    parentChatId,
    chatId,
    taskId,
    topTaskId,
    title,
    bot,
    parentTitle,
    adapterId,
    mode,
    clocks,
  ]);
  useEffect(() => () => useDelegatedGates.getState().clear(parentChatId, taskId), [parentChatId, taskId]);
  return null;
}

function DesktopDelegatedGateProbes() {
  const chatId = useAuiState((s) => s.threadListItem?.remoteId ?? null);
  const items = useSessionItems();
  return chatId == null ? null : <WaitingGateProbes chatId={chatId} items={items} />;
}

function WaitingGateProbes({ chatId, items }: { chatId: string; items: readonly SessionItem[] }) {
  return waitingTasks(items, chatId).map((task) => (
    <DelegatedGateProbe key={task.row.taskId} parentChatId={chatId} {...task} />
  ));
}

export function DelegatedGateProbes() {
  const embedded = useContext(DelegatedGateSessions);
  return embedded ? <WaitingGateProbes {...embedded} /> : <DesktopDelegatedGateProbes />;
}
