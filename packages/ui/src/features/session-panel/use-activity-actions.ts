/**
 * use-activity-actions — what an Activity row does: its main action, the jump
 * to its transcript row, a background command's output, and Stop.
 */
import { useCallback } from 'react';
import { useAui } from '@assistant-ui/react';
import { openSubagentTab } from '@/features/workspace-chat/conversation-tabs';
import { openTaskTab } from '@/features/workspace-chat/open-session';
import { openWorkflowAgentTab } from '@/features/workspace-chat/workflow-agent-tabs';
import type { ClaudeWorkflowAgent, ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';
import { cancelDelegatedTask, readBackgroundTaskOutput, type BackgroundTaskOutput } from '@/lib/api/background-tasks';
import { isOngoing, type ActivityEntry } from './activity-model';
import { focusPendingRequest } from './activity-source';
import { usePanelControl, type PanelColumnId } from './panel-control-store';
import type { ActivityJumps } from './use-activity-jump';
import { taskStop, useTaskStops } from './task-stop';
import { backgroundStopKey, delegatedStopKey, useStop, type StopRequest } from './use-stop';

export interface ActivityActions {
  onActivate: () => void;
  onJump?: () => void;
  /** Reads a background command's output, which no transcript row shows. */
  readOutput?: () => Promise<BackgroundTaskOutput>;
  onStop?: () => void;
  /** A Stop was asked for and the work hasn't ended yet. */
  stopping: boolean;
}

/** Undefined when this work can't be stopped on its own. A caller renders again with `useTaskStops`. */
export function stopRequest(
  row: ActivityEntry,
  chatId: string,
  adapterId: string | undefined,
): StopRequest | undefined {
  if (!isOngoing(row.state)) return undefined;
  const { task, delegated } = row;
  // A resumed child is a chat of its own again; its finished task can't be cancelled.
  if (delegated) return delegated.resumedState ? undefined : () => cancelDelegatedTask(chatId, delegated.taskId);
  return task ? taskStop(adapterId, chatId, task) : undefined;
}

export const stopKeyOf = ({ delegated, task }: ActivityEntry, chatId: string): string =>
  delegated ? delegatedStopKey(chatId, delegated.taskId) : backgroundStopKey(chatId, task);

function useReadOutput(row: ActivityEntry, chatId: string) {
  const taskId = row.kind === 'command' ? row.task?.id : undefined;
  const read = useCallback(() => readBackgroundTaskOutput(chatId, taskId ?? ''), [chatId, taskId]);
  return taskId === undefined ? undefined : read;
}

export function useActivateActivity(chatId: string) {
  const { threads } = useAui();
  return (
    row: ActivityEntry,
    {
      cancel,
      jump,
      reveal,
      focusRequest,
    }: {
      cancel: () => void;
      jump?: () => void;
      reveal?: () => void;
      focusRequest?: () => boolean;
    },
  ) => {
    const childId = row.delegated?.itemId;
    const request = row.state === 'needs-you' ? focusRequest : undefined;
    const source = row.kind === 'subagent' ? row.source : undefined;
    const toolCallId = source?.toolCallId;
    if (!childId && !request && !toolCallId && !jump) return undefined;

    return () => {
      // A pending jump could move the transcript under the tab being opened.
      cancel();
      if (childId) {
        reveal?.();
        openTaskTab(threads, childId, { focus: true });
        return;
      }
      if (request) {
        reveal?.();
        if (request()) return;
      }
      if (toolCallId) {
        reveal?.();
        openSubagentTab({ chatId, toolCallId, messageId: source.messageId, title: row.title }, { focus: true });
        return;
      }
      jump?.();
    };
  };
}

/** A workflow agent row (R13): its own Agent tab, with the keyboard handed to it as Activity hands it to a sub-agent's. */
export function useOpenWorkflowAgent(chatId: string, columnId: PanelColumnId) {
  const setOverlayOpen = usePanelControl((s) => s.setOverlayOpen);
  return useCallback(
    (run: ClaudeWorkflowRun, agent: ClaudeWorkflowAgent) => {
      setOverlayOpen(columnId, false);
      openWorkflowAgentTab(
        { chatId, taskId: run.taskId, agentIndex: agent.index, title: agent.label || 'Workflow agent' },
        { focus: true },
      );
    },
    [chatId, columnId, setOverlayOpen],
  );
}

export function useActivityActions(
  row: ActivityEntry,
  {
    chatId,
    adapterId,
    columnId,
    jumps,
  }: { chatId: string; adapterId?: string; columnId: PanelColumnId; jumps: ActivityJumps },
): ActivityActions {
  const activate = useActivateActivity(chatId);
  const setOverlayOpen = usePanelControl((s) => s.setOverlayOpen);
  useTaskStops(adapterId);
  const { onStop, stopping } = useStop(row.title, stopRequest(row, chatId, adapterId), stopKeyOf(row, chatId));
  const readOutput = useReadOutput(row, chatId);
  const jump = () => jumps.jump(row);

  return {
    onActivate: () =>
      activate(row, {
        cancel: jumps.cancel,
        jump,
        reveal: () => setOverlayOpen(columnId, false),
        focusRequest: () => focusPendingRequest(chatId),
      })?.(),
    onJump: row.source ? jump : undefined,
    readOutput,
    onStop,
    stopping,
  };
}
