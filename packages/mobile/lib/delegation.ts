import { isTerminalTaskStatus, type Chat } from '@qlan-ro/mainframe-types';
import { isNestedTaskChat } from '@qlan-ro/mainframe-client-core/sessions/view-model/task-chats';
import type { DelegatedTaskRow } from '@qlan-ro/mainframe-client-core/sessions/view-model/agent-provenance';
import type { Href } from 'expo-router';

export function backHref(chat: Chat | undefined, chats: readonly Chat[]): Href {
  if (chat && chat.parentChatId !== chat.id && isNestedTaskChat(chat, new Set(chats.map((item) => item.id)))) {
    return `/chat/${chat.parentChatId}`;
  }
  return '/(tabs)/sessions';
}

export interface TaskCounts {
  running: number;
  waiting: number;
  done: number;
}

export function countTasks(rows: readonly DelegatedTaskRow[]): TaskCounts {
  const counts: TaskCounts = { running: 0, waiting: 0, done: 0 };
  for (const row of rows) {
    if (row.resumedState === 'waiting') counts.waiting++;
    else if (row.resumedState === 'running') counts.running++;
    else if (isTerminalTaskStatus(row.status)) counts.done++;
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
