import type { AdapterInfo, BackgroundTask } from '@qlan-ro/mainframe-types';
import { parseDelegateResult } from '@qlan-ro/mainframe-client-core/transcript/orchestration/delegate-result';
import { toolKind } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';
import { subAgentName } from '@/lib/sub-agent-name';
import { resolveResultText } from '@/features/chat/tools/shared';
import type { DelegatedTaskRow } from '@/features/sessions/view-model/agent-provenance';
import { resultRecord, string, type ToolRef } from './activity-tools';

export type ActivityKind = 'workflow' | 'subagent' | 'delegated' | 'monitor' | 'scheduled' | 'command' | 'background';
/** `needs-you`, `running`, `queued` and `scheduled` are ongoing; the rest are finished. */
export type ActivityState =
  'needs-you' | 'running' | 'queued' | 'scheduled' | 'completed' | 'failed' | 'stopped' | 'removed';
export interface ActivitySource {
  /** Absent while the call's message isn't loaded; the jump loads the history that holds it. */
  messageId?: string;
  toolCallId?: string;
  /** What to go to within the message, when it still says so. */
  words?: string;
  /** The message nearest the start, for work that names no call. */
  approximate?: boolean;
}
export interface ActivityEntry {
  id: string;
  kind: ActivityKind;
  title: string;
  detail: string;
  state: ActivityState;
  /** Why it ended, where the state alone doesn't say. */
  outcome?: string;
  startedAt: number;
  endedAt?: number;
  nextAt?: number;
  prompt?: string;
  schedule?: string;
  /** A schedule that runs more than once. */
  recurring?: boolean;
  command?: string;
  summary?: string;
  usage?: { totalTokens: number; toolUses: number; durationMs: number };
  source?: ActivitySource;
  task?: BackgroundTask;
  delegated?: DelegatedTaskRow;
}

function taskKind(task: BackgroundTask): ActivityKind {
  if (task.kind === 'workflow') return 'workflow';
  if (task.kind === 'agent') return 'subagent';
  if (task.toolName === 'Monitor') return 'monitor';
  if (task.kind === 'bash') return 'command';
  return 'background';
}

function monitorTarget(args: Record<string, unknown>, fallback: string): string {
  const server = string(args.server) || string(args.serverName) || string(args.mcp_server);
  const tool = string(args.tool) || string(args.toolName) || string(args.mcp_tool);
  return (
    string(args.command) ||
    string(args.url) ||
    string(args.websocketUrl) ||
    string(args.websocket_url) ||
    [server, tool].filter(Boolean).join(' / ') ||
    fallback
  );
}

export function taskEntries(tasks: readonly BackgroundTask[], tools: readonly ToolRef[]): ActivityEntry[] {
  const byCall = new Map(tools.map((tool) => [tool.toolCallId, tool]));
  return tasks.flatMap((task) => {
    const kind = taskKind(task);
    const tool = byCall.get(task.toolUseId);
    if (kind === 'command' && task.status !== 'running' && tool?.args.run_in_background !== true) return [];
    const args = tool?.args ?? {};
    const source = task.toolUseId ? { messageId: tool?.messageId, toolCallId: task.toolUseId } : undefined;
    const command = kind === 'monitor' ? monitorTarget(args, task.command) : task.command;
    const title = kind === 'workflow' ? task.workflowName || task.description : task.description || command;
    const detail =
      kind === 'subagent'
        ? [
            tool?.toolName === 'CollabAgent'
              ? string(args.agentName) || 'Codex agent'
              : string(args.subagent_type) || 'Agent',
            string(args.model),
          ]
            .filter(Boolean)
            .join(' · ')
        : kind === 'monitor'
          ? command
          : kind === 'command'
            ? command
            : kind === 'background'
              ? 'Background work'
              : 'Workflow';
    return [
      {
        id: `task:${task.id}`,
        kind,
        title: title || (kind === 'background' ? 'Background work' : kind),
        detail,
        state: task.status,
        startedAt: task.startedAt,
        endedAt: task.endedAt ?? undefined,
        prompt: string(args.prompt) || undefined,
        command,
        summary: task.summary ?? undefined,
        usage: task.usage ?? undefined,
        source,
        task,
      },
    ];
  });
}

const ONGOING: readonly ActivityState[] = ['needs-you', 'running', 'queued', 'scheduled'];
export const isOngoing = (state: ActivityState): boolean => ONGOING.includes(state);

function delegatedState(row: DelegatedTaskRow): ActivityState {
  if (row.resumedState) return row.resumedState === 'waiting' ? 'needs-you' : 'running';
  switch (row.status) {
    case 'completed':
    case 'failed':
      return row.status;
    case 'cancelled':
    case 'interrupted':
      return 'stopped';
    default:
      if (row.waiting) return 'needs-you';
      return row.status === 'queued' ? 'queued' : 'running';
  }
}

export function delegatedEntries(
  rows: readonly DelegatedTaskRow[],
  tools: readonly ToolRef[],
  adapters: Readonly<Record<string, Pick<AdapterInfo, 'name'>>> = {},
): ActivityEntry[] {
  const sources = new Map<string, ToolRef>();
  for (const tool of tools) {
    if (toolKind(tool.toolName) !== 'delegate') continue;
    const parsed = parseDelegateResult(resolveResultText(tool.result).text);
    if (parsed) sources.set(parsed.taskId, tool);
  }
  return rows.map((row) => {
    const tool = sources.get(row.taskId);
    const source = tool && { messageId: tool.messageId, toolCallId: tool.toolCallId };
    const state = delegatedState(row);
    return {
      id: `delegated:${row.taskId}`,
      kind: 'delegated',
      title: row.title,
      detail: [
        subAgentName(adapters[row.adapterId ?? '']?.name),
        row.model,
        row.resumedState && `resumed, earlier ${row.status}`,
      ]
        .filter(Boolean)
        .join(' · '),
      state,
      startedAt: tool?.createdAt ?? row.createdAt ?? row.updatedAt,
      endedAt: isOngoing(state) ? undefined : row.updatedAt,
      prompt: string(tool?.args.task) || string(tool?.args.goal) || undefined,
      source,
      delegated: row,
    };
  });
}

function scheduledEntry(tool: ToolRef): ActivityEntry | null {
  if (tool.isError || tool.result === undefined) return null;
  const name = tool.toolName.split('__').pop();
  if (name !== 'CronCreate' && name !== 'ScheduleWakeup') return null;
  const output = resultRecord(tool.result);
  const prompt = string(tool.args.prompt);
  const delay = Number(tool.args.delaySeconds);
  const nextRaw = output.nextRunAt ?? output.nextRunAtMs ?? output.scheduledAt;
  const parsedNext = typeof nextRaw === 'number' ? nextRaw : Date.parse(string(nextRaw));
  const nextAt = Number.isFinite(parsedNext)
    ? parsedNext
    : name === 'ScheduleWakeup' && delay > 0
      ? tool.createdAt + delay * 1000
      : undefined;
  const schedule = name === 'CronCreate' ? string(output.humanSchedule || tool.args.cron) : '';
  const id = string(output.id) || tool.toolCallId;
  const recurring = Boolean(output.recurring ?? tool.args.recurring);
  const cadence = recurring ? 'Every' : 'Once';
  const detail =
    name === 'ScheduleWakeup'
      ? 'Once · wakeup'
      : schedule.toLowerCase().startsWith(cadence.toLowerCase())
        ? schedule
        : `${cadence} ${schedule}`.trim();
  return {
    id: `schedule:${id}`,
    kind: 'scheduled',
    title: prompt || string(tool.args.reason) || 'Scheduled work',
    detail,
    state: 'scheduled',
    recurring,
    startedAt: tool.createdAt,
    nextAt,
    prompt: prompt || undefined,
    schedule: schedule || undefined,
    source: { messageId: tool.messageId, toolCallId: tool.toolCallId },
  };
}

export function scheduledEntries(tools: readonly ToolRef[]): ActivityEntry[] {
  const rows = new Map<string, ActivityEntry>();
  for (const tool of tools) {
    const entry = scheduledEntry(tool);
    if (entry) {
      rows.set(entry.id, entry);
      continue;
    }
    if (tool.toolName.split('__').pop() === 'CronDelete' && !tool.isError && tool.result !== undefined) {
      const previous = rows.get(`schedule:${string(tool.args.id)}`);
      if (previous) rows.set(previous.id, { ...previous, state: 'removed', endedAt: tool.createdAt });
    }
  }
  return [...rows.values()];
}

/** A running agent with a request open above the composer needs you. */
export function markNeedsYou(entries: ActivityEntry[], awaiting: ReadonlySet<string>): ActivityEntry[] {
  if (awaiting.size === 0) return entries;
  return entries.map((entry) =>
    entry.kind === 'subagent' && entry.state === 'running' && entry.task && awaiting.has(entry.task.toolUseId)
      ? { ...entry, state: 'needs-you' }
      : entry,
  );
}
