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
import { delegatedTasksOf, waitingBotsOf, type WaitingAsker } from '@/features/sessions/view-model/agent-provenance';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { useSessionItems } from '../orchestration/use-session-items';
import { useControllerState } from '../runtime/use-chat-thread-runtime';
import { DelegatedGateSessions } from './delegated-gate-sessions';
import { useDelegatedGates } from './delegated-gates-store';

/** The daemon chat a thread item stands for: a canonical item's own id, else the id a local one adopted. */
function daemonChatId(items: readonly SessionItem[], itemId: string): string {
  const item = items.find((candidate) => candidate.id === itemId);
  return item?.remoteId ?? itemId;
}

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

interface WaitingTask {
  row: WaitingAsker;
  /** The asking task's own ancestor among this chat's tasks, whose row it is in the activity strip. */
  topTaskId: string;
  parentTitle: string | undefined;
  chatId: string;
}

/** The tasks and bots waiting on the user, those below them included. */
function waitingTasks(items: readonly SessionItem[], chatId: string, under?: WaitingTask): WaitingTask[] {
  const tasks: WaitingAsker[] = delegatedTasksOf(items, chatId).filter((row) => row.waiting);
  return [...tasks, ...waitingBotsOf(items, chatId)].flatMap((row) => {
    const child: WaitingTask = {
      row,
      topTaskId: under?.topTaskId ?? row.taskId,
      parentTitle: under?.row.title,
      chatId: daemonChatId(items, row.itemId),
    };
    return [child, ...waitingTasks(items, child.chatId, child)];
  });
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
