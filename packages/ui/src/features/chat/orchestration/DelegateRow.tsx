import { useDelegatedTask } from './use-delegated-task';
import { AgentDetail, AgentLine } from '../messages/turn/AgentLine';
import { AgentPreview } from '../messages/turn/AgentPreview';
import { useBatchedWords } from '../messages/turn/AgentBatch';
/**
 * A delegated task (T1c): the same row as a sub-agent's, with the filled robot
 * and the provider it went to. The task's own chat supplies its title, status
 * and steps; opening the row is what attaches that chat's stream. Its result
 * lands here, in place of the message the parent receives (T1f). The row opens
 * itself when the task starts waiting on you.
 */
import { lazy, Suspense, useEffect } from 'react';
import { PanelRight } from 'lucide-react';
import { COMPUTER_RUN_TOOL, isTerminalTaskStatus, type TaskStatus } from '@qlan-ro/mainframe-types';
import { delegatedStopKey, useStop } from '@/features/session-panel/use-stop';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { cancelDelegatedTask } from '@/lib/api/background-tasks';
import { useAdaptersStore } from '@/store/adapters';
import { AgentSteps } from '../messages/turn/AgentSteps';
import { RowAction, RowDisclosure, traceStatus } from '../messages/turn/RowDisclosure';
import { RowGlyph } from '../messages/turn/RowGlyph';
import { StopAction } from '../messages/turn/StopAction';
import type { ToolRowProps } from '../messages/turn/ToolRow';
import { KIND_ICONS, STATUS_WORDS, type RowStatus } from '../messages/turn/tool-icons';
import { useFailedOpen } from '../messages/turn/use-failed-open';
import { useRowOpen } from '../messages/turn/use-row-open';
import { BodyNote } from '../tools/bodies/Surface';
import { resolveResultText } from '../tools/shared';
import { computerWords } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/computer-row';
import { argText } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';
import { rowName } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-row';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import type { DelegateResult } from '@qlan-ro/mainframe-client-core/transcript/orchestration/delegate-result';
import { TASK_LABELS } from './task-standing';
import type { TaskResultMarker } from '@qlan-ro/mainframe-client-core/transcript/markers/agent-message';
import { agentOutcome } from '../messages/turn/agent-outcome';
import { ResultText } from '../tools/bodies/ResultText';

const RunningTaskPreview = lazy(() =>
  import('./TaskChatSteps').then((module) => ({ default: module.RunningTaskPreview })),
);
const RunningTaskDetail = lazy(() =>
  import('./TaskChatSteps').then((module) => ({ default: module.RunningTaskDetail })),
);
const TaskChatSteps = lazy(() => import('./TaskChatSteps').then((module) => ({ default: module.TaskChatSteps })));

const NOTES: Partial<Record<RowStatus, string>> = {
  queued: 'Starts when a slot frees up.',
  stopped: 'Stopped.',
  interrupted: 'Interrupted when the daemon restarted. Open its chat to continue.',
};

/** The task itself is live: its own stop route, as the panel's and its tab's. Not a finished one whose chat goes on. */
function useTaskStop(title: string, task: TaskStatus | undefined, taskId = '', custom?: SessionCustom) {
  const parent = custom?.delegation?.taskId === taskId ? custom.parentChatId : undefined;
  const live = parent != null && task !== undefined && !isTerminalTaskStatus(task);
  return useStop(title, live ? () => cancelDelegatedTask(parent, taskId) : undefined, delegatedStopKey(parent, taskId));
}

/** Opened again each time the task starts waiting on the user; the viewer can still close it. */
function useOpenOnNeed(rowKey: string, needsYou: boolean): void {
  const { setOpen } = useRowOpen(rowKey);
  useEffect(() => {
    if (needsYou) setOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the change opens it
  }, [needsYou]);
}

interface TaskBodyProps {
  part: ToolPart;
  parsed: DelegateResult | null;
  status: RowStatus;
  messageId: string;
  result: TaskResultMarker | undefined;
  onOpen?: () => void;
}

/** What the task brought back: delivered, returned by a call that waited, or why it was refused. */
function resultText({ part, parsed, result, status }: TaskBodyProps): string | undefined {
  if (result?.body) return result.body;
  if (parsed) return [parsed.error, parsed.summary].filter(Boolean).join('\n\n') || undefined;
  return status === 'failed' ? resolveResultText(part.result).text : undefined;
}

function TaskBody(props: TaskBodyProps) {
  const { part, parsed, status, messageId, onOpen } = props;
  const refused = !parsed && resolveResultText(part.result).truncated;
  // A goal in a Mac app can't go on in its chat, and its result says why it ended.
  const note = part.toolName === COMPUTER_RUN_TOOL && status === 'interrupted' ? undefined : NOTES[status];
  const shared = {
    messageId,
    toolCallId: part.toolCallId,
    prompt: argText(part, 'task') || argText(part, 'goal'),
    outcome: agentOutcome(status),
    result: resultText(props),
    resultBody: refused && <ResultText part={part} />,
  };
  return (
    <div data-testid={parsed ? `chat-tool-delegate-task-body-${parsed.taskId}` : 'chat-tool-delegate-task-prompt'}>
      {parsed ? (
        <Suspense fallback={null}>
          <TaskChatSteps chatId={parsed.childChatId} taskId={parsed.taskId} onOpen={onOpen} {...shared} />
        </Suspense>
      ) : (
        <AgentSteps messages={[]} {...shared} />
      )}
      {note && <BodyNote>{note}</BodyNote>}
    </div>
  );
}

export function DelegateRow({ unit, part, turnKey }: ToolRowProps) {
  const { facts, parsed, child, needsYou, openChild, native, result, task, status, title, duration } = useDelegatedTask(
    {
      unit,
      part,
    },
  );
  const adapterId = child?.custom.adapterId ?? argText(part, 'adapterId');
  const provider = useAdaptersStore((state) => state.byId[adapterId]?.name ?? adapterId);
  useOpenOnNeed(unit.key, needsYou && !native);
  const failedOpen = useFailedOpen(turnKey, part.toolCallId, unit.key, unit.messageId);
  const { open } = useRowOpen(unit.key, failedOpen);
  const { onStop, stopping } = useTaskStop(title, task, parsed?.taskId, child?.custom);
  const asked = parsed ? undefined : computerWords(part, facts.status);
  const row = asked ?? { verb: 'Delegated', target: title };
  const where = !asked && provider ? `to ${provider}` : undefined;
  const words = useBatchedWords({ ...row, where }, asked ? undefined : provider);
  const said = resultText({ part, parsed, status, messageId: unit.messageId, result }) || NOTES[status];
  if (native && parsed && openChild)
    return (
      <AgentLine
        testId="chat-tool-delegate-task-card"
        name={title}
        icon={!words.listed && <RowGlyph icon={KIND_ICONS.delegate} status={status} />}
        status={status}
        duration={duration}
        detail={
          status === 'running' ? (
            <Suspense fallback={null}>
              <RunningTaskDetail chatId={parsed.childChatId} />
            </Suspense>
          ) : (
            said && <AgentDetail text={said} />
          )
        }
        tool={part.toolName}
        toolCallId={part.toolCallId}
        onOpen={openChild}
      />
    );
  return (
    <>
      <RowDisclosure
        rowKey={unit.key}
        testId="chat-tool-delegate-task-card"
        name={rowName({ ...row, where })}
        statusWord={STATUS_WORDS[status]}
        icon={<RowGlyph icon={KIND_ICONS.delegate} status={status} />}
        {...words}
        receipt={
          <span data-status={status}>
            {asked?.receipt ?? TASK_LABELS[status] ?? facts.receipt}
            {duration && ' · ' + duration}
          </span>
        }
        status={traceStatus(status)}
        actions={
          parsed && openChild ? (
            <>
              {onStop && (
                <StopAction
                  title={title}
                  testId={`chat-tool-delegate-task-stop-${parsed.taskId}`}
                  stopping={stopping}
                  onStop={onStop}
                />
              )}
              <RowAction
                label={native ? `Open ${title}` : `Open ${title} in the workspace`}
                hoverOnly
                desktopOnly={!native}
                testId={`chat-tool-delegate-task-open-${parsed.taskId}`}
                onClick={openChild}
              >
                <PanelRight />
              </RowAction>
            </>
          ) : undefined
        }
        defaultOpen={failedOpen && !words.listed}
        tool={part.toolName}
        anchor={{ 'data-activity-id': part.toolCallId }}
      >
        <TaskBody
          part={part}
          parsed={parsed}
          status={status}
          messageId={unit.messageId}
          result={result}
          onOpen={openChild}
        />
      </RowDisclosure>
      {words.listed ? null : status === 'running' && parsed && !open ? (
        <Suspense fallback={null}>
          <RunningTaskPreview chatId={parsed.childChatId} rowKey={unit.key} failed={failedOpen} />
        </Suspense>
      ) : (
        <AgentPreview rowKey={unit.key} failed={failedOpen} status={status} text={said} />
      )}
    </>
  );
}
