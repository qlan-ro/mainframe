/**
 * Agent provenance view-model (orchestration MCP server): who started a chat,
 * and the delegated tasks a parent is running. Pure — reads only the session
 * list's projection of `Chat.createdByChatId` / `Chat.delegation`.
 */
import {
  isTerminalTaskStatus,
  type AgentOutboxEntry,
  type ChatDelegation,
  type TaskStatus,
} from '@qlan-ro/mainframe-types';
import type { SessionCustom, SessionItem } from './chat-to-thread-custom';
import { isChildOf } from './fork-lineage';
import { sessionStatus } from './session-status';

const UNTITLED = 'Untitled session';

/** `waiting_for_children` → `waiting for children`. */
export function taskStatusLabel(status: TaskStatus): string {
  return status.replace(/_/g, ' ');
}

/** The hover card's delegated-by value: `"<parent>" · <role> · <status>`. */
export function delegatedByValue(parent: string, delegation: ChatDelegation): string {
  return `${parent} · ${delegation.role} · ${taskStatusLabel(delegation.status)}`;
}

/**
 * The quoted title of the chat whose agent launched this one. Absent for the
 * user's own chats and for delegated children, whose parent line already
 * names their creator.
 */
export function startedByTitle(
  allItems: readonly SessionItem[],
  custom: Pick<SessionCustom, 'createdByChatId' | 'delegation'>,
): string | undefined {
  const creator = custom.createdByChatId;
  if (creator == null || custom.delegation != null) return undefined;
  const found = allItems.find((it) => (it.remoteId ?? it.id) === creator);
  return `"${found?.title ?? UNTITLED}"`;
}

export interface DelegatedTaskRow {
  taskId: string;
  /** The thread-list item id, for switching to the child. */
  itemId: string;
  title: string;
  adapterId?: string;
  model?: string;
  status: TaskStatus;
  /** The child, or a task below it, waits on a permission or question gate. */
  waiting: boolean;
  resumedState?: 'running' | 'waiting';
  createdAt?: number;
  updatedAt: number;
}

/** A parent's delegated children, most recently active first, archived ones included. */
export function delegatedTasksOf(items: readonly SessionItem[], parentChatId: string): DelegatedTaskRow[] {
  const rows: DelegatedTaskRow[] = [];
  const byId = new Map(items.map((item) => [item.id, item]));
  const parent = byId.get(parentChatId) ?? { id: parentChatId };
  for (const it of items) {
    if (it.remoteId != null && it.remoteId !== it.id && byId.has(it.remoteId)) continue;
    const delegation = it.custom.delegation;
    if (delegation == null || !isChildOf(it, parent)) continue;
    rows.push({
      taskId: delegation.taskId,
      itemId: it.id,
      title: it.title ?? UNTITLED,
      adapterId: it.custom.adapterId,
      model: it.custom.model,
      status: delegation.status,
      waiting: delegation.status === 'waiting' || it.custom.hasPending || it.custom.delegatedWaiting === true,
      resumedState: isTerminalTaskStatus(delegation.status)
        ? it.custom.hasPending || it.custom.delegatedWaiting
          ? 'waiting'
          : it.custom.isRunning
            ? 'running'
            : undefined
        : undefined,
      createdAt: it.custom.createdAt,
      updatedAt: it.custom.updatedAt,
    });
  }
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

export type WaitingAsker = Pick<DelegatedTaskRow, 'taskId' | 'itemId' | 'title' | 'adapterId' | 'updatedAt'> & {
  bot?: boolean;
};

/** The bots a chat asked that now wait for the person. */
function waitingBotsOf(items: readonly SessionItem[], askerId: string): WaitingAsker[] {
  const ids = new Set(items.map(({ id }) => id));
  return items
    .filter(({ id, remoteId, status, custom }) => {
      const copy = remoteId != null && remoteId !== id && ids.has(remoteId);
      const asked = custom.askedByChatId === askerId && status !== 'archived';
      return asked && !copy && sessionStatus(custom) === 'needs-you';
    })
    .map(({ id, remoteId, title = UNTITLED, custom }) => ({
      taskId: remoteId ?? id,
      itemId: id,
      title: title.replace(/ consult$/, ''),
      adapterId: custom.adapterId,
      updatedAt: custom.updatedAt,
      bot: true,
    }));
}

export interface WaitingTask {
  row: WaitingAsker;
  /** The asking task's own ancestor among this chat's tasks, whose row it is in the activity strip. */
  topTaskId: string;
  parentTitle: string | undefined;
  chatId: string;
}

/** The daemon chat a thread item stands for: a canonical item's own id, else the id a local one adopted. */
function daemonChatId(items: readonly SessionItem[], itemId: string): string {
  const item = items.find((candidate) => candidate.id === itemId);
  return item?.remoteId ?? itemId;
}

/** The tasks and bots waiting on the user, those below them included. */
export function waitingTasks(items: readonly SessionItem[], chatId: string, under?: WaitingTask): WaitingTask[] {
  const tasks: WaitingAsker[] = delegatedTasksOf(items, chatId).filter((row) => row.waiting);
  return [...tasks, ...waitingBotsOf(items, chatId)].flatMap((row) => {
    const child: WaitingTask = {
      row,
      topTaskId: under?.topTaskId ?? row.taskId,
      parentTitle: under?.row.title,
      chatId: daemonChatId(items, row.itemId),
    };
    return [child, ...waitingTasks(items, child.chatId, child)];
  });
}

/**
 * The composer chip's headline over the messages held for a chat:
 * `1 message from "<sender>" after this turn`, or a count of senders when
 * several are waiting. `titleOf` returns a sender's quoted title.
 */
export function outboxHeadline(entries: readonly AgentOutboxEntry[], titleOf: (chatId: string) => string): string {
  const senders = new Set(entries.map((e) => e.fromChatId));
  const messages = `${entries.length} ${entries.length === 1 ? 'message' : 'messages'}`;
  const first = entries[0];
  const from = senders.size === 1 && first != null ? titleOf(first.fromChatId) : `${senders.size} sessions`;
  return `${messages} from ${from} after this turn`;
}
