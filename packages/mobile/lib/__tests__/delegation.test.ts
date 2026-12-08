import { describe, it, expect } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { backHref, taskChipLabel } from '../delegation';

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

it('words the header chip', () => {
  expect(taskChipLabel({ running: 2, waiting: 1, done: 0 })).toBe('2 tasks running · 1 waiting');
  expect(taskChipLabel({ running: 0, waiting: 1, done: 3 })).toBe('1 task waiting');
  expect(taskChipLabel({ running: 0, waiting: 0, done: 1 })).toBe('1 task done');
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
