import { expect, it } from 'vitest';
import type { ChatDelegation } from '@qlan-ro/mainframe-types';
import {
  delegatedByValue,
  delegatedTasksOf,
  outboxHeadline,
  startedByTitle,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/agent-provenance';
import {
  forkCount,
  lineageRelation,
  parentLineageText,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/fork-lineage';
import { item } from './fork-lineage-fixtures';

const task = (taskId: string, status: ChatDelegation['status'] = 'running'): ChatDelegation => ({
  taskId,
  role: 'review',
  status,
});
const child = (id: string, overrides: Parameters<typeof item>[1] = {}) =>
  item(id, { parentChatId: 'p', delegation: task(`task_${id}`), ...overrides });

it('a delegated child is named as one and is not a fork', () => {
  const [fork, delegated] = [item('fork', { parentChatId: 'p' }), child('kid')];
  expect(forkCount([item('p'), fork, delegated], 'p')).toBe(1);
  expect([fork, delegated].map(({ custom }) => lineageRelation(custom))).toEqual(['fork', 'delegated']);
  expect(parentLineageText({ kind: 'linked', title: 'Ship it' }, 'delegated')).toBe('Delegated by "Ship it"');
  expect(delegatedByValue('"Ship it"', task('t', 'interrupted'))).toBe('"Ship it" · review · interrupted');
});

it('counts forks and lists delegated tasks for a parent that still has its local thread id', () => {
  const parent = { ...item('__LOCALID_x'), remoteId: 'p' };
  const items = [parent, item('fork', { parentChatId: 'p' }), child('kid')];

  expect(forkCount(items, parent.id)).toBe(1);
  expect(delegatedTasksOf(items, parent.id).map((row) => row.itemId)).toEqual(['kid']);
});

it('names the creator of a launched chat by its remote id, and of no other chat', () => {
  const items = [{ ...item('local', { title: 'Boss' }), remoteId: 'boss' }];
  expect(startedByTitle(items, { createdByChatId: 'boss' })).toBe('"Boss"');
  expect(startedByTitle([], { createdByChatId: 'gone' })).toBe('"Untitled session"');
  expect(startedByTitle(items, {})).toBeUndefined();
  expect(startedByTitle(items, { createdByChatId: 'boss', delegation: task('t') })).toBeUndefined();
});

it('lists a chat’s delegated children, latest first, each once and waiting while it or a task below it waits', () => {
  const items = [
    item('p'),
    item('fork', { parentChatId: 'p' }),
    { ...child('__LOCALID_done', { updatedAt: 9 }), remoteId: 'done' },
    child('nested', { updatedAt: 0, delegatedWaiting: true }),
    child('done', { updatedAt: 1, status: 'archived', delegation: task('task_done', 'completed') }),
    child('gate', { updatedAt: 2, hasPending: true }),
    child('busy', { updatedAt: 3 }),
  ];
  expect(delegatedTasksOf(items, 'p').map((row) => [row.itemId, row.taskId, row.status, row.waiting])).toEqual([
    ['busy', 'task_busy', 'running', false],
    ['gate', 'task_gate', 'running', true],
    ['done', 'task_done', 'completed', false],
    ['nested', 'task_nested', 'running', true],
  ]);
});

it.each([
  [['a'], '1 message from "A" after this turn'],
  [['a', 'a'], '2 messages from "A" after this turn'],
  [['a', 'b'], '2 messages from 2 sessions after this turn'],
])('sums up the messages held from %j', (senders, headline) => {
  const entries = senders.map((fromChatId, index) => ({ entryId: `ob${index}`, fromChatId, preview: 'x' }));
  expect(outboxHeadline(entries, (id) => `"${id.toUpperCase()}"`)).toBe(headline);
});
