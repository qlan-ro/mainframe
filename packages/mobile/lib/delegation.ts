import { isTerminalTaskStatus, type Chat, type TaskStatus } from '@qlan-ro/mainframe-types';
import { isNestedTaskChat, isReplaced } from '@qlan-ro/mainframe-client-core/sessions/view-model/task-chats';
import type { DelegatedTaskRow } from '@qlan-ro/mainframe-client-core/sessions/view-model/agent-provenance';
import type { Href } from 'expo-router';

export function backHref(chat: Chat | undefined, chats: readonly Chat[]): Href {
  const listed = new Set(chats.filter((item) => !isReplaced(item)).map((item) => item.id));
  if (chat && chat.parentChatId !== chat.id && isNestedTaskChat(chat, listed)) {
    return `/chat/${chat.parentChatId}`;
  }
  return '/(tabs)/sessions';
}

export type TaskActivity = 'running' | 'waiting' | 'done';

export function taskActivity(row: DelegatedTaskRow): TaskActivity {
  if (row.resumedState) return row.resumedState;
  if (isTerminalTaskStatus(row.status)) return 'done';
  return row.waiting ? 'waiting' : 'running';
}

export function activeTasks(rows: readonly DelegatedTaskRow[]): DelegatedTaskRow[] {
  return rows.filter((row) => taskActivity(row) !== 'done');
}

function tasks(n: number): string {
  return `${n} ${n === 1 ? 'sub-agent' : 'sub-agents'}`;
}

/** `N sub-agents running · M waiting` over open tasks; finished ones are not counted. */
export function activeTasksLabel(rows: readonly DelegatedTaskRow[]): string {
  const waiting = rows.filter((row) => taskActivity(row) === 'waiting').length;
  const running = rows.filter((row) => taskActivity(row) === 'running').length;
  if (running === 0) return `${tasks(waiting)} waiting`;
  const head = `${tasks(running)} running`;
  return waiting > 0 ? `${head} · ${waiting} waiting` : head;
}

export function taskOutcome(status: TaskStatus): string {
  if (status === 'completed') return 'Done';
  if (status === 'failed') return 'Failed';
  return 'Stopped';
}
