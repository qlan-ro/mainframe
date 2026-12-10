import { expect, it } from 'vitest';
import { delegatedEntries, type ActivityEntry } from '@/features/session-panel/activity-model';
import type { DelegatedTaskRow } from '@/features/sessions/view-model/agent-provenance';
import { stripItems, stripSummary } from '../activity-strip-model';

const entry = (id: string, startedAt: number, overrides: Partial<ActivityEntry> = {}): ActivityEntry => ({
  id,
  kind: 'subagent',
  title: id,
  detail: '',
  state: 'running',
  startedAt,
  ...overrides,
});
const delegated = (taskId: string, overrides: Partial<DelegatedTaskRow> = {}): DelegatedTaskRow => ({
  taskId,
  itemId: taskId,
  title: 'Task',
  status: 'running',
  waiting: false,
  updatedAt: 0,
  ...overrides,
});
const call = (toolCallId: string) => ({ source: { messageId: 'm1', toolCallId } });

it('lists what needs the user, then the newest running work, then the queue, and counts the first two', () => {
  const items = stripItems(
    [
      entry('queued, new', 7000, { state: 'queued' }),
      entry('queued, old', 6000, { state: 'queued' }),
      entry('running, old', 1000, call('call-a')),
      entry('needs you, new', 5000, { state: 'needs-you' }),
      entry('running, new', 3000),
      entry('needs you, old', 2000, { state: 'needs-you' }),
      entry('its call has a request', 4000, call('call-b')),
      // Its request flag has not cleared yet.
      entry('stopped', 1, { state: 'stopped', delegated: delegated('t1', { waiting: true }) }),
      entry('wake-up', 1, { kind: 'scheduled', state: 'scheduled' }),
      entry('completed', 1, { state: 'completed' }),
      entry('failed', 1, { state: 'failed' }),
      entry('removed', 1, { state: 'removed' }),
    ],
    new Set(['call-b']),
  );

  expect(items.map((item) => [item.entry.id, item.needsYou, item.queued])).toEqual([
    ['needs you, old', true, false],
    ['its call has a request', true, false],
    ['needs you, new', true, false],
    ['running, new', false, false],
    ['running, old', false, false],
    ['queued, old', false, true],
    ['queued, new', false, true],
  ]);
  expect(stripSummary(items)).toEqual({ running: '2 running', waiting: '3 more need you' });
});

it('shows a task that is over only when its chat resumed, however it ended', () => {
  const rows = (['completed', 'failed', 'interrupted', 'cancelled'] as const).flatMap((status) => [
    delegated(`${status}, over`, { status }),
    delegated(`${status}, resumed`, { status, resumedState: 'running' }),
  ]);
  expect(stripItems(delegatedEntries(rows, []), new Set()).map((item) => item.entry.id)).toEqual([
    'delegated:completed, resumed',
    'delegated:failed, resumed',
    'delegated:interrupted, resumed',
    'delegated:cancelled, resumed',
  ]);
});
