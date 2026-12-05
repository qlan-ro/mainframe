import { describe, it, expect } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { buildSessionTree, visibleRows } from '../session-tree';

function chat(id: string, minute: number, extra: Record<string, unknown> = {}): Chat {
  return { id, updatedAt: new Date(2026, 9, 20, 12, minute).toISOString(), ...extra } as unknown as Chat;
}
const task = (taskId: string, status = 'running') => ({ taskId, role: 'review', status });
const idle = () => false;
const ids = (rows: { chat: Chat }[]) => rows.map((r) => r.chat.id);

describe('buildSessionTree', () => {
  it('nests a fork under its parent, ahead of newer unrelated chats only by freshness', () => {
    const tree = buildSessionTree(
      [chat('other', 50), chat('fork', 40, { parentChatId: 'parent' }), chat('parent', 10)],
      idle,
    );
    expect(ids(tree.recent)).toEqual(['other', 'parent', 'fork']);
    expect(tree.recent[2]).toMatchObject({ depth: 1, relation: 'fork', parentId: 'parent' });
  });

  it('nests a delegated task chat under the chat that created it and counts it', () => {
    const tree = buildSessionTree(
      [
        chat('parent', 10),
        chat('t1', 30, { createdByChatId: 'parent', parentChatId: 'parent', delegation: task('a', 'running') }),
        chat('t2', 20, { createdByChatId: 'parent', parentChatId: 'parent', delegation: task('b', 'completed') }),
      ],
      idle,
    );
    expect(ids(tree.recent)).toEqual(['parent', 't1', 't2']);
    expect(tree.recent[0]).toMatchObject({ depth: 0, relation: 'root', taskCount: 2, taskRunning: 1 });
    expect(tree.recent[1]).toMatchObject({ depth: 1, relation: 'task', parentId: 'parent' });
  });

  it('does not nest a chat an agent launched without delegating it', () => {
    const tree = buildSessionTree([chat('a', 10), chat('b', 5, { createdByChatId: 'a' })], idle);
    expect(tree.recent.map((r) => r.depth)).toEqual([0, 0]);
  });

  it('keeps a child top-level when its parent is not in the visible set', () => {
    const tree = buildSessionTree([chat('fork', 10, { parentChatId: 'gone' })], idle);
    expect(tree.recent[0]).toMatchObject({ depth: 0, relation: 'root' });
  });

  it('caps indentation at two levels', () => {
    const tree = buildSessionTree(
      [
        chat('a', 40),
        chat('b', 30, { parentChatId: 'a' }),
        chat('c', 20, { parentChatId: 'b' }),
        chat('d', 10, { parentChatId: 'c' }),
      ],
      idle,
    );
    expect(tree.recent.map((r) => r.depth)).toEqual([0, 1, 2, 2]);
  });

  it('lets an active child lift its idle parent into Active', () => {
    const tree = buildSessionTree(
      [chat('parent', 10), chat('fork', 40, { parentChatId: 'parent' }), chat('lone', 50)],
      (c) => c.id === 'fork',
    );
    expect(ids(tree.active)).toEqual(['parent', 'fork']);
    expect(ids(tree.recent)).toEqual(['lone']);
  });

  it('terminates on a parent cycle and still lists every chat once', () => {
    const tree = buildSessionTree([chat('a', 20, { parentChatId: 'b' }), chat('b', 10, { parentChatId: 'a' })], idle);
    expect(ids(tree.recent).sort()).toEqual(['a', 'b']);
  });
});

describe('visibleRows', () => {
  const rows = [
    { id: 'p', relation: 'root' },
    { id: 't', relation: 'task', parentId: 'p' },
    { id: 'tf', relation: 'fork', parentId: 't' },
    { id: 'f', relation: 'fork', parentId: 'p' },
  ];

  it('hides task rows, and anything nested in them, until their parent is expanded', () => {
    expect(visibleRows(rows, new Set()).map((r) => r.id)).toEqual(['p', 'f']);
  });

  it('shows the task rows once expanded', () => {
    expect(visibleRows(rows, new Set(['p'])).map((r) => r.id)).toEqual(['p', 't', 'tf', 'f']);
  });
});
