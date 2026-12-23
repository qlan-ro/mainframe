/** How a delegated task stands in its own tab, in the words of its row in the parent's transcript (T1c). */
import { isTaskStatus } from '@qlan-ro/mainframe-client-core/transcript/orchestration/delegate-result';
import type { RowStatus } from '@/features/chat/messages/turn/tool-icons';
import { TASK_LABELS, taskRowStatus, taskStatusOf } from '@/features/chat/orchestration/task-standing';
import { useTaskResult } from '@/features/chat/orchestration/use-task-result';
import { isRunningFromState } from '@/features/chat/runtime/chat-extras';
import { useControllerState } from '@/features/chat/runtime/use-chat-thread-runtime';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useChatController } from '@/features/sessions/runtime/use-chat-controller';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { hasPendingGate } from '@/features/side-chat/use-side-chat-controller';
import { AgentStatusLabel, type AgentStatus } from './ConversationHeader';

const TONE: Partial<Record<RowStatus, AgentStatus>> = {
  queued: 'queued',
  running: 'running',
  'needs-you': 'needs-you',
  success: 'completed',
  failed: 'failed',
};

export function TaskStatusLabel({ chatId, status }: { chatId: string; status: RowStatus }) {
  return (
    <AgentStatusLabel
      status={TONE[status] ?? 'stopped'}
      label={TASK_LABELS[status]}
      testId={`workspace-chat-status-${chatId}`}
    />
  );
}

export function listedTaskStatus(custom: SessionCustom): RowStatus {
  const { delegation, hasPending, delegatedWaiting, isRunning } = custom;
  return taskRowStatus(delegation?.status ?? 'completed', hasPending || delegatedWaiting === true, isRunning === true);
}

/** A task the session list leaves out: its chat's own record says how it stands, and the result its parent got. */
export function useUnlistedTaskStatus(chatId: string): RowStatus {
  const state = useControllerState(useChatController(chatId, useDaemonPort()));
  const delegation = state.chatConfig?.delegation;
  const delivered = useTaskResult(delegation?.taskId)?.status;
  const task = taskStatusOf({
    delivered: isTaskStatus(delivered) ? delivered : undefined,
    listed: delegation?.status,
  });
  return task ? taskRowStatus(task, hasPendingGate(state), isRunningFromState(state)) : 'unknown';
}
