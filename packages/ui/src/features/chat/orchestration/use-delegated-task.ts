/** A delegated task as its row or card reads it: its own chat's title, status and time, and the way into it. */
import { useContext } from 'react';
import { useAui } from '@assistant-ui/react';
import type { TaskStatus } from '@qlan-ro/mainframe-types';
import {
  isTaskStatus,
  parseDelegateResult,
  type DelegateResult,
} from '@qlan-ro/mainframe-client-core/transcript/orchestration/delegate-result';
import { DelegatedGateSessions } from '../gates/delegated-gate-sessions';
import { openChatTab } from '@/features/workspace-chat/conversation-tabs';
import { openTaskTab } from '@/features/workspace-chat/open-session';
import { useStepDuration } from '../messages/turn/StepClock';
import { useToolFacts, type ToolRowProps } from '../messages/turn/ToolRow';
import type { RowStatus } from '../messages/turn/tool-icons';
import { useTranscriptScope } from '../messages/turn/transcript-scope';
import { NativeSessionNavigation } from '../thread/native-session-navigation';
import { resolveResultText } from '../tools/shared';
import { TASK_ROW_STATUS, taskRowStatus, taskStatusOf, taskTiming } from './task-standing';
import { findSession, useSessionItems } from './use-session-items';
import { useTaskResult } from './use-task-result';

/**
 * The child's list row, whether it (or a task below it) waits on the user, and
 * how to open it: as a workspace tab beside the parent, which stays the
 * conversation (W8). An archived child stays archived.
 */
export function useOpenChild(
  parsed: Pick<DelegateResult, 'childChatId' | 'title'> | null,
  role: 'task' | 'session' = 'task',
) {
  const aui = useAui();
  const openNative = useContext(NativeSessionNavigation);
  const listed = useSessionItems();
  // The phone's page has no session list, only the chats below the one it shows.
  const items = useContext(DelegatedGateSessions)?.items ?? listed;
  const childChatId = parsed?.childChatId;
  const child = childChatId == null ? undefined : findSession(items, childChatId);
  const needsYou = child != null && (child.custom.hasPending || child.custom.delegatedWaiting === true);
  const openChild =
    parsed == null
      ? undefined
      : () => {
          if (openNative) {
            openNative(parsed.childChatId, 'task');
          } else if (child) {
            openTaskTab(aui.threads, child.id);
          } else {
            openChatTab({
              chatId: parsed.childChatId,
              role,
              title: parsed.title ?? 'Session',
            });
          }
        };
  return { child, needsYou, openChild, native: openNative !== null };
}

interface Standing {
  call: RowStatus;
  parsed: DelegateResult | null;
  task: TaskStatus | undefined;
  needsYou: boolean;
  /** The task's chat runs. */
  going: boolean;
  /** The turn that delegated it does. */
  live: boolean;
}

function rowStatus({ call, parsed, task, needsYou, going, live }: Standing): RowStatus {
  if (needsYou) return 'needs-you';
  if (task) return taskRowStatus(task, needsYou, going);
  if (!parsed) return call;
  // Launched, and nothing says how it stands: its chat is not listed (yet) and no result came back.
  return live ? TASK_ROW_STATUS[parsed.status ?? 'running'] : 'unknown';
}

export function useDelegatedTask({ unit, part }: Pick<ToolRowProps, 'unit' | 'part'>) {
  const facts = useToolFacts({ unit, part });
  const parsed = part.isError ? null : parseDelegateResult(resolveResultText(part.result).text);
  const { child, needsYou, openChild, native } = useOpenChild(parsed);
  const result = useTaskResult(parsed?.taskId);
  const live = useTranscriptScope().live !== false;
  const task = taskStatusOf({
    delivered: isTaskStatus(result?.status) ? result.status : undefined,
    listed: child?.custom.delegation?.status,
    launched: parsed?.status,
  });
  const going = child?.custom.isRunning === true;
  const status = rowStatus({ call: facts.status, parsed, task, needsYou, going, live });
  const running = status === 'running';
  const timing = parsed ? taskTiming(parsed, child?.custom.delegation, facts.timing, task, running) : facts.timing;
  const duration = useStepDuration({ timing, running });
  const title = child?.title ?? parsed?.title ?? (facts.target || 'Sub-agent');
  return { facts, parsed, child, needsYou, openChild, native, result, task, status, title, duration };
}
