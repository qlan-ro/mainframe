import type { Chat, TaskStatus } from '@qlan-ro/mainframe-types';
import type { Href } from 'expo-router';

const TERMINAL: ReadonlySet<TaskStatus> = new Set(['completed', 'failed', 'cancelled', 'interrupted']);

export function isTerminalTaskStatus(status: TaskStatus): boolean {
  return TERMINAL.has(status);
}

/** `waiting_for_children` → `waiting for children`. */
export function taskStatusLabel(status: string): string {
  return status.replace(/_/g, ' ');
}

/** A task chat: a child an agent delegated through `delegate_task`. Read-only on mobile. */
export function isTaskChat(chat: Chat): boolean {
  return chat.delegation != null;
}

/** The chat a row nests under: a fork's parent, or a task chat's parent. */
export function nestingParentId(chat: Chat): string | undefined {
  const parent = chat.parentChatId ?? (chat.delegation != null ? chat.createdByChatId : undefined);
  return parent != null && parent !== chat.id ? parent : undefined;
}

/**
 * Where the chat header's back button goes: a task chat returns to the chat that delegated it,
 * every other chat to Sessions. A parent the list no longer holds (archived, another project's
 * filter) falls back to Sessions rather than opening a chat that cannot load.
 */
export function backHref(chat: Chat | undefined, chats: readonly Chat[]): Href {
  const parentId = chat && isTaskChat(chat) ? nestingParentId(chat) : undefined;
  if (parentId && chats.some((c) => c.id === parentId)) return `/chat/${parentId}`;
  return '/(tabs)/sessions';
}

export interface DelegatedTaskRow {
  taskId: string;
  chatId: string;
  title: string;
  status: TaskStatus;
  /** The child, or a task below it, waits on a permission or question gate. */
  waiting: boolean;
  updatedAt: number;
}

/** A parent's delegated children, most recently active first. */
export function delegatedTasksOf(
  chats: readonly Chat[],
  parentChatId: string,
  hasPendingGate: (chatId: string) => boolean = () => false,
): DelegatedTaskRow[] {
  const rows: DelegatedTaskRow[] = [];
  for (const chat of chats) {
    if (chat.delegation == null || nestingParentId(chat) !== parentChatId) continue;
    rows.push({
      taskId: chat.delegation.taskId,
      chatId: chat.id,
      title: chat.title ?? 'Untitled session',
      status: chat.delegation.status,
      waiting: chat.delegation.status === 'waiting' || chat.delegatedWaiting === true || hasPendingGate(chat.id),
      updatedAt: new Date(chat.updatedAt).getTime(),
    });
  }
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

export interface TaskCounts {
  running: number;
  waiting: number;
  done: number;
}

export function countTasks(rows: readonly DelegatedTaskRow[]): TaskCounts {
  const counts: TaskCounts = { running: 0, waiting: 0, done: 0 };
  for (const row of rows) {
    if (isTerminalTaskStatus(row.status)) counts.done++;
    else if (row.waiting) counts.waiting++;
    else counts.running++;
  }
  return counts;
}

function tasks(n: number): string {
  return `${n} ${n === 1 ? 'task' : 'tasks'}`;
}

/** `N tasks running · M waiting`; once nothing is open, `N tasks done`. */
export function taskChipLabel(counts: TaskCounts): string {
  if (counts.running === 0 && counts.waiting === 0) return `${tasks(counts.done)} done`;
  if (counts.running === 0) return `${tasks(counts.waiting)} waiting`;
  const head = `${tasks(counts.running)} running`;
  return counts.waiting > 0 ? `${head} · ${counts.waiting} waiting` : head;
}

/** A task is cancellable until it reaches a terminal status. */
export function canCancelTask(status: TaskStatus): boolean {
  return !isTerminalTaskStatus(status);
}

/** The sessions list's disclosure under a parent: `2 delegated tasks · 1 running`. */
export function taskDisclosureLabel(count: number, running: number): string {
  const base = `${count} delegated ${count === 1 ? 'task' : 'tasks'}`;
  return running > 0 ? `${base} · ${running} running` : base;
}
