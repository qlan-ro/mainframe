import type { TodoResolution } from '@qlan-ro/mainframe-types';
import type { TodoPriority, TodoStatus, TodoType } from '@/lib/api/todos';

export const STATUS_NAMES = { open: 'Open', in_progress: 'In progress', done: 'Done' } as const satisfies Record<
  TodoStatus,
  string
>;

export const TYPE_NAMES: Record<TodoType, string> = {
  bug: 'Bug',
  feature: 'Feature',
  enhancement: 'Enhancement',
  documentation: 'Documentation',
  question: 'Question',
};

export const RESOLUTION_NAMES: Record<TodoResolution, string> = {
  wont_fix: 'Won’t fix',
  duplicate: 'Duplicate',
  invalid: 'Invalid',
};

/** Least to most urgent. */
export const PRIORITY_NAMES: Record<TodoPriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  critical: 'Critical',
};

export const STATUSES = Object.keys(STATUS_NAMES) as TodoStatus[];
export const TYPES = Object.keys(TYPE_NAMES) as TodoType[];
export const PRIORITIES = Object.keys(PRIORITY_NAMES) as TodoPriority[];

export type TaskState = TodoStatus | TodoResolution;
export const STATE_NAMES = { ...STATUS_NAMES, ...RESOLUTION_NAMES };

export function statusInput(value: TaskState): { status: TodoStatus; resolution: TodoResolution | null } {
  if (value === 'open' || value === 'in_progress' || value === 'done') return { status: value, resolution: null };
  return { status: 'done', resolution: value };
}
