/** How a delegated task stands in its own tab, in the words of its row in the parent's transcript (T1c). */
import type { ToolTiming } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { isTerminalTaskStatus, type Chat, type ChatDelegation } from '@qlan-ro/mainframe-types';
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
import { subAgentName } from '@/lib/sub-agent-name';
import { AgentStatusLabel, type AgentStatus } from './ConversationFooter';
import { useProviderName } from './ModelFact';
import { useChatBranch } from './use-chat-branch';

const TONE: Partial<Record<RowStatus, AgentStatus>> = {
  queued: 'queued',
  running: 'running',
  'needs-you': 'needs-you',
  success: 'completed',
  failed: 'failed',
};

interface TaskStatusLabelProps {
  chatId: string;
  status: RowStatus;
  timing?: ToolTiming;
}

export function TaskStatusLabel({ chatId, status, timing }: TaskStatusLabelProps) {
  return (
    <AgentStatusLabel
      status={TONE[status] ?? 'stopped'}
      label={status === 'running' || status === 'success' ? undefined : TASK_LABELS[status]}
      timing={timing}
      testId={`workspace-chat-status-${chatId}`}
    />
  );
}

type TaskChat = Pick<SessionCustom, 'adapterId' | 'branchName' | 'worktreePath' | 'projectId'>;

/** Whose sub-agent it is and on which branch it works. */
export function useTaskFacts(chat: TaskChat | null | undefined): (string | undefined)[] {
  return [subAgentName(useProviderName(chat?.adapterId)), useChatBranch(chat), 'read-only'];
}

/** A task going again after its end has no start of its own, so it gets no time. */
export function taskTime(createdAt: number, delegation: ChatDelegation | undefined): ToolTiming | undefined {
  if (!delegation || !isTerminalTaskStatus(delegation.status)) return { startedAt: createdAt };
  return delegation.completedAt ? { startedAt: createdAt, completedAt: Date.parse(delegation.completedAt) } : undefined;
}

export function listedTaskStatus(custom: SessionCustom): RowStatus {
  const { delegation, hasPending, delegatedWaiting, isRunning } = custom;
  return taskRowStatus(delegation?.status ?? 'completed', hasPending || delegatedWaiting === true, isRunning === true);
}

/** A task the session list leaves out: its chat's own record says how it stands, and the result its parent got. */
export function useUnlistedTask(chatId: string): { status: RowStatus; chat: Chat | null | undefined } {
  const state = useControllerState(useChatController(chatId, useDaemonPort()));
  const delegation = state.chatConfig?.delegation;
  const delivered = useTaskResult(delegation?.taskId)?.status;
  const task = taskStatusOf({
    delivered: isTaskStatus(delivered) ? delivered : undefined,
    listed: delegation?.status,
  });
  const status = task ? taskRowStatus(task, hasPendingGate(state), isRunningFromState(state)) : 'unknown';
  return { status, chat: state.chatConfig };
}
