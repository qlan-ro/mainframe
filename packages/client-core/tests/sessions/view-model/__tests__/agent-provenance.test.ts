import { describe, it, expect } from 'vitest';
import type { ChatDelegation } from '@qlan-ro/mainframe-types';
import type {
  SessionItem,
  SessionCustom,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import {
  forkCount,
  lineageRelation,
  nestForks,
  parentLineageText,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/fork-lineage';
import {
  delegatedByValue,
  delegatedTasksOf,
  outboxHeadline,
  startedByTitle,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/agent-provenance';
import { sessionStatus } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-status';
import { withoutTaskChats } from '@qlan-ro/mainframe-client-core/sessions/view-model/task-chats';

function item(
  id: string,
  overrides: Partial<SessionCustom> & { title?: string; status?: 'regular' | 'archived'; remoteId?: string } = {},
): SessionItem {
  const { title, status, remoteId, ...custom } = overrides;
  return {
    id,
    remoteId,
    title: title ?? `Session ${id}`,
    status: status ?? 'regular',
    custom: {
      projectId: 'proj-a',
      adapterId: 'claude',
      tags: [],
      pinned: false,
      temporary: false,
      noProject: false,
      status: 'active',
      displayStatus: 'idle',
      hasPending: false,
      detectedPrs: [],
      worktreeMissing: false,
      transcriptMissing: false,
      updatedAt: 1_780_000_000_000,
      ...custom,
    },
  };
}

function task(taskId: string, status: ChatDelegation['status'] = 'running'): ChatDelegation {
  return { taskId, role: 'review', status };
}

describe('task chats in the fork lineage', () => {
  const items = [
    item('parent'),
    item('fork', { parentChatId: 'parent' }),
    item('kid', { parentChatId: 'parent', delegation: task('task_kid') }),
  ];

  it('nests only the fork: the task chat has no row to nest', () => {
    expect(nestForks(withoutTaskChats(items)).map((r) => [r.item.id, r.depth])).toEqual([
      ['parent', 0],
      ['fork', 1],
    ]);
  });

  it('never counts a delegated child as a fork', () => {
    expect(forkCount(items, 'parent')).toBe(1);
  });

  it('reads "Delegated by" for a delegated child and "Forked from" otherwise', () => {
    expect(lineageRelation(items[2]!.custom)).toBe('delegated');
    expect(lineageRelation(items[1]!.custom)).toBe('fork');
    expect(parentLineageText({ kind: 'linked', title: 'Ship it' }, 'delegated')).toBe('Delegated by "Ship it"');
    expect(parentLineageText({ kind: 'linked', title: 'Ship it' })).toBe('Forked from "Ship it"');
  });
});

describe('parent waiting state', () => {
  it('a waiting delegated child makes the parent need you, ahead of running', () => {
    const parent = item('p', { delegatedWaiting: true, displayStatus: 'working' }).custom;
    expect(sessionStatus(parent)).toBe('needs-you');
  });
});

describe('startedByTitle', () => {
  const items = [item('local', { remoteId: 'boss', title: 'Boss' })];

  it('names a launched chat’s creator by its remote id', () => {
    expect(startedByTitle(items, { createdByChatId: 'boss' })).toBe('"Boss"');
    expect(startedByTitle([], { createdByChatId: 'gone' })).toBe('"Untitled session"');
  });

  it('is absent for the user’s own chats and for delegated children', () => {
    expect(startedByTitle(items, {})).toBeUndefined();
    expect(startedByTitle(items, { createdByChatId: 'boss', delegation: task('t') })).toBeUndefined();
  });
});

describe('delegatedTasksOf', () => {
  const items = [
    item('p'),
    item('a', { parentChatId: 'p', delegation: task('task_a'), updatedAt: 3 }),
    item('b', { parentChatId: 'p', delegation: task('task_b'), hasPending: true, updatedAt: 2 }),
    item('c', { parentChatId: 'p', delegation: task('task_c', 'completed'), updatedAt: 1, status: 'archived' }),
    item('fork', { parentChatId: 'p' }),
  ];

  it('uses the completed canonical child instead of its stale running alias', () => {
    const alias = item('__LOCALID_child', { remoteId: 'child', parentChatId: 'p', delegation: task('t') });
    const child = item('child', { parentChatId: 'p', delegation: task('t', 'completed') });

    expect(delegatedTasksOf([alias, child], 'p').map(({ itemId, status }) => [itemId, status])).toEqual([
      ['child', 'completed'],
    ]);
  });

  it('lists only delegated children, most recently active first, with live waiting', () => {
    const rows = delegatedTasksOf(items, 'p');
    expect(rows.map((r) => [r.taskId, r.waiting])).toEqual([
      ['task_a', false],
      ['task_b', true],
      ['task_c', false],
    ]);
  });

  it('counts a task as waiting while a task below it waits on a gate', () => {
    const nested = [item('d', { parentChatId: 'p', delegation: task('task_d'), delegatedWaiting: true })];
    expect(delegatedTasksOf(nested, 'p').map((r) => r.waiting)).toEqual([true]);
  });

  it('formats the hover card’s delegated-by value', () => {
    expect(delegatedByValue('"Ship it"', task('t', 'interrupted'))).toBe('"Ship it" · review · interrupted');
  });
});

describe('outboxHeadline', () => {
  const titleOf = (id: string) => `"${id.toUpperCase()}"`;

  it('names a single sender and counts its messages', () => {
    expect(outboxHeadline([{ entryId: 'ob1', fromChatId: 'a', preview: 'x' }], titleOf)).toBe(
      '1 message from "A" after this turn',
    );
    const two = [
      { entryId: 'ob1', fromChatId: 'a', preview: 'x' },
      { entryId: 'ob2', fromChatId: 'a', preview: 'y' },
    ];
    expect(outboxHeadline(two, titleOf)).toBe('2 messages from "A" after this turn');
  });

  it('counts senders when several are waiting', () => {
    const mixed = [
      { entryId: 'ob1', fromChatId: 'a', preview: 'x' },
      { entryId: 'ob2', fromChatId: 'b', preview: 'y' },
    ];
    expect(outboxHeadline(mixed, titleOf)).toBe('2 messages from 2 chats after this turn');
  });
});
