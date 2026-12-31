/**
 * Late results (`view-model/turn/completions.ts`): work that outlived the turn which started it, once it ended.
 *
 * - `CompletedRow`: "Completed: <task>" (or Failed, Stopped) in the turn that started the work, under its launching
 *   step, inside that turn's record.
 * - `FinishedOpener`: the line a turn the end woke opens with, "Agent finished: <task>" or "Command finished:
 *   <description>", in place of the hidden prompt or the delivered result, which never draw as the viewer's message.
 */
import type { ReactNode } from 'react';
import { Bot, Check, CircleStop, CircleX, ListChecks, SquareTerminal, type LucideIcon } from 'lucide-react';
import type { CompletionStatus, TurnCompletion } from '@qlan-ro/mainframe-types';
import { TraceIcon, TraceLine, TraceTitle, type TraceStatus } from '@/components/ui/trace';
import { MarkerPill } from '../../tools/markers/MarkerPill';
import { parseDelegateResult } from '@qlan-ro/mainframe-client-core/transcript/orchestration/delegate-result';
import { useChatTitle } from '../../orchestration/use-session-items';
import { subagentFact } from '@qlan-ro/mainframe-client-core/transcript/view-model/subagent-facts';
import { toolKind } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';
import { argText, toolTarget } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { useMessageSelector } from '../../view-model/message-data';
import { taskResultsIn } from '@qlan-ro/mainframe-client-core/transcript/markers/task-results';
import type { TaskResultMarker } from '@qlan-ro/mainframe-client-core/transcript/markers/agent-message';
import { Checkpoint } from '../Checkpoint';
import { Prose } from './Prose';
import { useTurnSelector } from './turn-context';

const WORDS: Record<CompletionStatus, string> = { completed: 'Completed', failed: 'Failed', stopped: 'Stopped' };
const ENDED: Record<CompletionStatus, string> = { completed: 'finished', failed: 'failed', stopped: 'stopped' };
const GLYPHS: Record<CompletionStatus, { icon: LucideIcon; tone?: string }> = {
  completed: { icon: Check, tone: 'text-mf-tr-ok' },
  failed: { icon: CircleX },
  stopped: { icon: CircleStop },
};
const TONES: Record<CompletionStatus, TraceStatus | undefined> = {
  completed: undefined,
  failed: 'error',
  stopped: 'stopped',
};

/** A command's work is a command; an agent's, a delegated task's and a workflow's is an agent's. */
const isCommand = (part?: ToolPart) => part !== undefined && toolKind(part.toolName) === 'shell';

/** What the work was, as its own row names it: the task's chat, the agent's task, the command's description. */
export function useWorkTitle(part: ToolPart | undefined): string | undefined {
  const delegated = part && toolKind(part.toolName) === 'delegate' ? parseDelegateResult(resultText(part)) : null;
  const chatTitle = useChatTitle(delegated?.childChatId ?? '');
  if (!part) return undefined;
  switch (toolKind(part.toolName)) {
    case 'delegate':
      return chatTitle || delegated?.title || argText(part, 'title') || argText(part, 'task') || undefined;
    case 'subagent':
      return (
        subagentFact(part)?.title ||
        argText(part, 'description') ||
        argText(part, 'subagent_type') ||
        toolTarget(part).target ||
        undefined
      );
    case 'shell':
      return argText(part, 'description') || argText(part, 'command') || undefined;
    default:
      return toolTarget(part).target || undefined;
  }
}

function resultText(part: ToolPart): string {
  return typeof part.result === 'string' ? part.result : '';
}

/** "Completed: Review the diff", under the step that started the work. */
export function CompletedRow({ call }: { call: string }) {
  const status = useTurnSelector(({ model }) => model.completions.get(call)?.status, undefined);
  const part = useTurnSelector(({ model }) => model.completions.get(call)?.part, undefined);
  const title = useWorkTitle(part);
  if (!status) return null;
  const { icon: Icon, tone } = GLYPHS[status];
  return (
    <div data-testid={`chat-completed-${call}`} data-status={status} className="flex min-h-6 min-w-0 items-center">
      {/* The words say how it ended: Trace speaks no status of its own before them. */}
      <TraceLine status={TONES[status]} statusLabel="">
        <TraceIcon>
          <Icon aria-hidden className={tone} />
        </TraceIcon>
        <TraceTitle>
          <span className="font-medium">{WORDS[status]}:</span> {title ?? 'background work'}
        </TraceTitle>
      </TraceLine>
    </div>
  );
}

interface OpenerProps {
  end: TurnCompletion;
  fallback?: string;
  stoppedByYou?: boolean;
  /** What came back, when no loaded row shows it. */
  children?: ReactNode;
}

/**
 * One end the opening line names. With its launching call loaded, the call's own row decides what the work was and
 * what it is called; without it (outside the loaded window), the end's stamp says, so the line reads the same before
 * and after the call loads.
 */
function Opener({ end, fallback, stoppedByYou, children }: OpenerProps) {
  const part = useTurnSelector(({ model }) => model.completions.get(end.call)?.part, undefined);
  const title = useWorkTitle(part) ?? end.label ?? fallback;
  const command = part ? isCommand(part) : end.kind === 'command';
  const icon = stoppedByYou
    ? CircleStop
    : command
      ? SquareTerminal
      : part && toolKind(part.toolName) === 'delegate'
        ? ListChecks
        : Bot;
  return (
    <MarkerPill
      rowKey={`finished:${end.call}`}
      testId={`chat-finished-${end.call}`}
      icon={icon}
      label={stoppedByYou ? 'You stopped' : `${command ? 'Command' : 'Agent'} ${ENDED[end.status]}:`}
      target={title}
      state={end.status === 'failed' ? 'failed' : 'done'}
      activityId={end.call}
    >
      {children}
    </MarkerPill>
  );
}

const resultStatus = (status: string): CompletionStatus =>
  status === 'failed' ? 'failed' : status === 'cancelled' || status === 'interrupted' ? 'stopped' : 'completed';

/** The launching call of a delegated task, while it is loaded. */
function useTaskCall(taskId: string): string | undefined {
  return useTurnSelector(({ model }) => {
    for (const [call, { part }] of model.completions)
      if (part && toolKind(part.toolName) === 'delegate' && parseDelegateResult(resultText(part))?.taskId === taskId)
        return call;
    return undefined;
  }, undefined);
}

function DeliveredResult({ result }: { result: TaskResultMarker }) {
  const call = useTaskCall(result.taskId);
  const chat = useChatTitle(result.chatId);
  const end = { call: call ?? `task:${result.taskId}`, status: resultStatus(result.status) };
  // With its task's row not loaded, the line keeps what came back.
  // The main agent asks for its own cancellations, so only the person's Stop is delivered.
  const stoppedByYou = result.status === 'cancelled';
  return (
    <Opener end={end} fallback={chat ?? result.chatId} stoppedByYou={stoppedByYou}>
      {!call && result.body && !stoppedByYou ? <Prose text={result.body} /> : undefined}
    </Opener>
  );
}

/**
 * A delivered task result: the turn it opens starts with "Agent finished: <task>", never with the viewer's message.
 * Its task's own row, when loaded, shows what came back. An automation's run opens with its name.
 */
export function TaskResultOpener() {
  const results = useMessageSelector(taskResultsIn);
  return (
    <div data-testid="chat-finished-opener" className="mf-tr-finished flex min-w-0 flex-col gap-1 py-[3px]">
      {results.map((result) =>
        result.automation ? (
          <Checkpoint
            key={result.taskId}
            data-testid={`chat-automation-ran-${result.taskId}`}
            className="mf-tr-divider"
          >
            {result.status === 'failed' ? `${result.automation}: failed` : result.automation}
          </Checkpoint>
        ) : (
          <DeliveredResult key={result.taskId} result={result} />
        ),
      )}
    </div>
  );
}

/** Whether a user message is made of delivered task results. */
export const isDeliveredResult = (message: Parameters<typeof taskResultsIn>[0]) => taskResultsIn(message).length > 0;

/**
 * The line a turn an end woke opens with. `fallback` names the work when its launching call is not loaded (the
 * hidden prompt's own words, a delivered result's chat).
 */
export function FinishedOpener({ ends, fallback }: { ends: readonly TurnCompletion[]; fallback?: string }) {
  return (
    <div data-testid="chat-finished-opener" className="mf-tr-finished flex min-w-0 flex-col gap-1 py-[3px]">
      {ends.map((end) => (
        <Opener key={end.call} end={end} fallback={fallback} />
      ))}
    </div>
  );
}

/** How a call's work ended once it outlived its turn, for its own row (a background command's). */
export function useLateEnd(call: string): CompletionStatus | undefined {
  return useTurnSelector(({ model }) => model.completions.get(call)?.status, undefined);
}
