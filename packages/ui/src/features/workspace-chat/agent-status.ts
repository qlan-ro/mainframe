/**
 * What an agent tab says of its call (W8), and the call's transcript row with it
 * (T1c). It repeats what the transcript and the daemon's task list state, and is
 * silent otherwise: there is no label for an agent that finished.
 */
import {
  callFacts,
  isBackgroundLaunch,
  isFailed,
  type AgentCallFacts,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/agent-call-facts';
import type { BackgroundTask } from '@qlan-ro/mainframe-types';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { MainframeMessageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/message-meta';
import { resumedAgentId, subagentFact } from '@qlan-ro/mainframe-client-core/transcript/view-model/subagent-facts';
import type { ToolTiming } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { AgentStatus } from './ConversationFooter';
import type { SubagentCall } from '@qlan-ro/mainframe-client-core/transcript/view-model/find-subagent-call';

/** The tasks the daemon lists for a call, which can be several. Null until it has listed them. */
export type AgentTasks = readonly BackgroundTask[] | null;

/** The tasks of one call, null while none are listed. */
export const ownTasks = (tasks: AgentTasks, toolCallId: string): AgentTasks =>
  tasks?.filter((task) => task.toolUseId === toolCallId) ?? null;

/** When the agent began and ended: its listed tasks say, then its saved facts, then the call it was started with. */
export function agentTiming(call: SubagentCall, tasks: AgentTasks): ToolTiming | undefined {
  if (tasks?.length) {
    const startedAt = Math.min(...tasks.map((task) => task.startedAt));
    const ends = tasks.flatMap((task) => task.endedAt ?? []);
    return ends.length === tasks.length ? { startedAt, completedAt: Math.max(...ends) } : { startedAt };
  }
  const saved = subagentFact(call.part)?.durationMs;
  if (saved != null) return { startedAt: 0, completedAt: saved };
  // A background call returns at once, long before its agent ends.
  return isBackgroundLaunch(call) ? undefined : call.part.timing;
}

/** Text that is not the call's own result, and where it is from. */
export interface AgentReport {
  source: 'Task summary' | 'Final answer';
  text: string;
}

interface Facts {
  call: SubagentCall;
  /** The parent chat. */
  state: ChatThreadState;
  tasks: AgentTasks;
  /** The part of the turn that holds the call can be going, and so can every agent around it. */
  partLive: boolean;
}

export interface AgentEvidence {
  readonly facts: AgentCallFacts;
  /** The call's own. */
  readonly tasks: AgentTasks;
  /** The session runs, and the call's part of it with it. */
  readonly goes: boolean;
  /** The list is the daemon's latest over a connection that still stands. */
  readonly live: boolean;
}

export interface AgentStanding {
  readonly status: Extract<AgentStatus, 'needs-you' | 'running' | 'failed' | 'stopped'>;
  readonly label?: string;
}

interface AgentPresentation {
  status: AgentStanding | null;
  /** The call's own text. */
  result: string;
  reports: AgentReport[];
}

/** The only CLI that can stop one background agent on its own. */
const STOP_ADAPTER = 'claude';

/** The task a Stop for one call ends, while a list that counts says it runs. */
export function stoppableTask(tasks: AgentTasks, live: boolean, adapterId: string | undefined) {
  if (!live || adapterId !== STOP_ADAPTER) return undefined;
  return tasks?.find((task) => task.status === 'running');
}

export const isCodexAgent = (call: SubagentCall): boolean => call.part.toolName === 'CollabAgent';

/** The text an envelope holds; an empty one holds none. */
function unwrap(result: unknown): string {
  if (typeof result === 'string') return result;
  if (Array.isArray(result)) return result.map(unwrap).join('');
  if (typeof result !== 'object' || result === null) return '';
  const { content, text, type, isError } = result as Record<string, unknown>;
  if (content !== undefined) return unwrap(content);
  if (type !== undefined) return unwrap(text);
  return isError !== undefined || Object.keys(result).length === 0 ? '' : JSON.stringify(result, null, 2);
}

const ERROR_TAGS = /^\s*<(tool_use_error|error)>([^]*)<\/\1>\s*$/;

/** Untouched, but for what an error or an answer is wrapped in. */
function resultText(call: SubagentCall): string {
  const text = unwrap(call.part.result);
  const tagged = isFailed(call) ? ERROR_TAGS.exec(text) : null;
  return tagged ? tagged[2]!.trim() : text;
}

export const sessionRuns = ({ runState }: Pick<ChatThreadState, 'runState'>): boolean =>
  runState.type === 'running' || runState.type === 'cancelling';

export const pendingCalls = ({ interactions }: Pick<ChatThreadState, 'interactions'>): ReadonlySet<string> =>
  new Set(Object.values(interactions.permissions).flatMap(({ request }) => request.toolUseId ?? []));

/** The one rule for how a call stands: its tab's and its row's. */
export function agentStanding({ facts, tasks, goes, live }: AgentEvidence): AgentStanding | null {
  const listed = tasks ?? [];
  const count = (status: BackgroundTask['status']) => listed.filter((task) => task.status === status).length;
  const show = (status: AgentStanding['status'], n = 1, several = n > 1) => ({
    status,
    label: several ? `${n} ${status}` : undefined,
  });

  if (facts.pending) return show('needs-you');
  const running = count('running');
  if (running > 0) return live ? show('running', running) : null;
  // A settled task speaks for its call, whatever the transcript still lacks.
  if (listed.length === 0 && facts.open && goes) return live ? show('running') : null;
  for (const status of ['failed', 'stopped'] as const) {
    const n = count(status);
    if (n > 0) return show(status, n, listed.length > 1);
  }
  if (facts.failed) return show('failed');
  return facts.cancelled ? show('stopped') : null;
}

function taskSummaries(tasks: AgentTasks): AgentReport[] {
  return [...(tasks ?? [])]
    .sort((a, b) => a.startedAt - b.startedAt)
    .map((task) => ({ source: 'Task summary', text: task.summary?.trim() ?? '' }));
}

/** A Codex turn id is its thread's id and its own, in JSON. */
function threadOf(turnId: string): string {
  try {
    const parsed: unknown = JSON.parse(turnId);
    return Array.isArray(parsed) ? String(parsed[0]) : turnId;
  } catch {
    return turnId;
  }
}

/** The last final answer of each Codex agent under the call. */
function finalAnswers({ part }: SubagentCall): AgentReport[] {
  const byThread = new Map<string, string>();
  for (const message of part.messages ?? []) {
    const meta = message.metadata?.custom?.mainframe as MainframeMessageMeta | undefined;
    message.content.forEach((content, index) => {
      if (content.type !== 'text') return;
      for (const { presentation, startUtf16, endUtf16 } of meta?.partSources?.[index] ?? []) {
        const { parentToolUseId, phase, state, turnId } = presentation;
        if (parentToolUseId === part.toolCallId && phase === 'final_answer' && state === 'completed')
          byThread.set(threadOf(turnId), content.text.slice(startUtf16, endUtf16).trim());
      }
    });
  }
  return [...byThread.values()].map((text) => ({ source: 'Final answer', text }));
}

/** `live`: the list is the daemon's latest over a connection that still stands. */
export function describeAgent(facts: Facts, live: boolean): AgentPresentation {
  const { call, state, tasks, partLive } = facts;
  const resumed = resumedAgentId(call.part.result);
  const summary = subagentFact(call.part)?.summary;
  const taskReports = taskSummaries(tasks);
  const result = resumed
    ? tasks?.some((task) => task.status === 'running')
      ? ''
      : (summary ?? taskReports[taskReports.length - 1]?.text ?? '')
    : (summary ?? resultText(call));
  const reports =
    !resumed && (result.trim() === '' || isBackgroundLaunch(call)) ? [...taskReports, ...finalAnswers(call)] : [];
  return {
    status: agentStanding({
      facts: callFacts(call, pendingCalls(state)),
      tasks,
      goes: sessionRuns(state) && partLive,
      live,
    }),
    result,
    reports: reports.filter(({ text }) => text !== ''),
  };
}

export {
  callFacts,
  isBackgroundLaunch,
  isFailed,
  type AgentCallFacts,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/agent-call-facts';
