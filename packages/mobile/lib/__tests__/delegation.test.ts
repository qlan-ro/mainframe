import { describe, it, expect } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import {
  backHref,
  canCancelTask,
  countTasks,
  delegatedTasksOf,
  isTaskChat,
  nestingParentId,
  taskChipLabel,
  taskDisclosureLabel,
  taskStatusLabel,
} from '../delegation';

function chat(id: string, minute: number, extra: Record<string, unknown> = {}): Chat {
  return {
    id,
    title: `T-${id}`,
    updatedAt: new Date(2026, 9, 20, 12, minute).toISOString(),
    ...extra,
  } as unknown as Chat;
}
const child = (id: string, minute: number, status: string, extra: Record<string, unknown> = {}) =>
  chat(id, minute, {
    parentChatId: 'p',
    createdByChatId: 'p',
    delegation: { taskId: `task-${id}`, role: 'review', status },
    ...extra,
  });

describe('delegatedTasksOf', () => {
  it('lists a parent delegated children newest first with their task ids', () => {
    const rows = delegatedTasksOf(
      [chat('p', 1), child('a', 10, 'running'), child('b', 20, 'completed'), chat('x', 30)],
      'p',
    );
    expect(rows.map((r) => [r.taskId, r.chatId, r.status, r.title])).toEqual([
      ['task-b', 'b', 'completed', 'T-b'],
      ['task-a', 'a', 'running', 'T-a'],
    ]);
  });

  it('marks a task waiting when its child holds a permission gate', () => {
    const rows = delegatedTasksOf([child('a', 10, 'running')], 'p', (id) => id === 'a');
    expect(rows[0]!.waiting).toBe(true);
  });

  it('ignores forks of the parent', () => {
    expect(delegatedTasksOf([chat('f', 5, { parentChatId: 'p' })], 'p')).toEqual([]);
  });
});

describe('labels and counts', () => {
  it('counts running, waiting and done tasks', () => {
    const rows = delegatedTasksOf(
      [child('a', 1, 'running'), child('b', 2, 'running', { delegatedWaiting: true }), child('c', 3, 'failed')],
      'p',
    );
    expect(countTasks(rows)).toEqual({ running: 1, waiting: 1, done: 1 });
  });

  it('words the header chip', () => {
    expect(taskChipLabel({ running: 2, waiting: 1, done: 0 })).toBe('2 tasks running · 1 waiting');
    expect(taskChipLabel({ running: 0, waiting: 1, done: 3 })).toBe('1 task waiting');
    expect(taskChipLabel({ running: 0, waiting: 0, done: 1 })).toBe('1 task done');
  });

  it('words the list disclosure and statuses', () => {
    expect(taskDisclosureLabel(3, 1)).toBe('3 delegated tasks · 1 running');
    expect(taskDisclosureLabel(1, 0)).toBe('1 delegated task');
    expect(taskStatusLabel('waiting_for_children')).toBe('waiting for children');
  });

  it('only offers cancel for unfinished tasks', () => {
    expect(canCancelTask('running')).toBe(true);
    expect(canCancelTask('queued')).toBe(true);
    expect(canCancelTask('completed')).toBe(false);
    expect(canCancelTask('cancelled')).toBe(false);
  });
});

describe('task chat detection', () => {
  it('identifies task chats by their delegation', () => {
    expect(isTaskChat(child('a', 1, 'running'))).toBe(true);
    expect(isTaskChat(chat('b', 1, { createdByChatId: 'p' }))).toBe(false);
  });

  it('resolves the nesting parent', () => {
    expect(nestingParentId(child('a', 1, 'running'))).toBe('p');
    expect(nestingParentId(chat('f', 1, { parentChatId: 'p' }))).toBe('p');
    expect(nestingParentId(chat('s', 1, { parentChatId: 's' }))).toBeUndefined();
  });
});

describe('backHref', () => {
  it('returns a task chat to the chat that delegated it', () => {
    expect(backHref(child('a', 10, 'running'), [chat('p', 1), child('a', 10, 'running')])).toBe('/chat/p');
  });

  it('sends a task chat whose parent is not in the list to Sessions', () => {
    expect(backHref(child('a', 10, 'running'), [child('a', 10, 'running')])).toBe('/(tabs)/sessions');
  });

  it('sends a fork and a plain chat to Sessions', () => {
    const fork = chat('f', 5, { parentChatId: 'p' });
    expect(backHref(fork, [chat('p', 1), fork])).toBe('/(tabs)/sessions');
    expect(backHref(chat('x', 2), [chat('x', 2)])).toBe('/(tabs)/sessions');
  });

  it('sends a draft with no chat yet to Sessions', () => {
    expect(backHref(undefined, [chat('p', 1)])).toBe('/(tabs)/sessions');
  });
});
