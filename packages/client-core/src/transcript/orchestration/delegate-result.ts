/**
 * Reads the `delegate_task` tool result: the `TaskResult` object the daemon's
 * MCP server returns as the tool's text (spec "Tool results"). Tolerant of a
 * CLI that pretty-prints it or prefixes prose — the first JSON object wins.
 */
import type { TaskStatus } from '@qlan-ro/mainframe-types';

export interface DelegateResult {
  taskId: string;
  childChatId: string;
  title?: string;
  status?: TaskStatus;
  /** What a call that waited brought back; nothing delivers it again. */
  summary?: string;
  error?: string;
  /** Epoch milliseconds. The end is there only when the call waited for it. */
  createdAt?: number;
  completedAt?: number;
}

const TASK_STATUSES: ReadonlySet<string> = new Set([
  'queued',
  'running',
  'waiting',
  'completed',
  'failed',
  'cancelled',
  'interrupted',
]);

export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === 'string' && TASK_STATUSES.has(value);
}

const filled = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value : undefined);

function moment(value: unknown): number | undefined {
  const at = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isNaN(at) ? undefined : at;
}

function firstObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const value: unknown = JSON.parse(text.slice(start, end + 1));
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    /* expected: a failed call's text is prose, not a TaskResult */
    return null;
  }
}

export function parseDelegateResult(text: string): DelegateResult | null {
  const value = firstObject(text);
  if (value == null) return null;
  const { taskId, childChatId, title, status, summary, error, createdAt, completedAt } = value;
  if (typeof taskId !== 'string' || typeof childChatId !== 'string') return null;
  return {
    taskId,
    childChatId,
    title: typeof title === 'string' ? title : undefined,
    status: isTaskStatus(status) ? status : undefined,
    summary: filled(summary),
    error: filled(error),
    createdAt: moment(createdAt),
    completedAt: moment(completedAt),
  };
}
