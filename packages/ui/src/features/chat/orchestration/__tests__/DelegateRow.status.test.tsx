/** What a delegated task's row says about how the task is doing. */
import { LISTED, delivered, f, list, listed, returned, row } from './delegate-row-fixture';
import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { TaskResultMarker } from '@qlan-ro/mainframe-client-core/transcript/markers/agent-message';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';

interface Case {
  child?: Partial<SessionCustom>;
  delivered?: TaskResultMarker;
  result?: string;
  live?: boolean;
  /** The row's status, its words, and whether it offers Stop. */
  reads: [status: string, words: string, stop?: 'stop'];
}
const FAILED = delivered('failed', 'Out of budget');
it.each<[string, Case]>([
  ['queued', { child: listed('queued'), reads: ['queued', 'queued', 'stop'] }],
  ['running', { child: listed('running'), reads: ['running', 'running', 'stop'] }],
  ['waiting', { child: listed('waiting'), reads: ['needs-you', 'waiting on you', 'stop'] }],
  ['completed', { child: listed('completed'), reads: ['success', 'completed'] }],
  ['failed', { child: listed('failed'), reads: ['failed', 'failed'] }],
  ['cancelled', { child: listed('cancelled'), reads: ['stopped', 'stopped'] }],
  ['interrupted', { child: listed('interrupted'), reads: ['interrupted', 'interrupted'] }],
  ['completed and resumed', { child: listed('completed', { isRunning: true }), reads: ['running', 'running'] }],
  [
    'delivered, before the list says so',
    { child: listed('running'), delivered: delivered('completed', 'Done'), reads: ['success', 'completed'] },
  ],
  [
    'delivered failed, still listed as running',
    { child: listed('running'), delivered: FAILED, reads: ['failed', 'failed'] },
  ],
  [
    'delivered failed, listed as completed',
    { child: listed('completed'), delivered: FAILED, reads: ['failed', 'failed'] },
  ],
  [
    'failed, whose chat winds down',
    { child: listed('failed', { isRunning: true }), delivered: FAILED, reads: ['failed', 'failed'] },
  ],
  [
    'returned failed by a call that waited, not listed',
    { result: returned({ status: 'failed' }), live: false, reads: ['failed', 'failed'] },
  ],
  ['launched, not listed yet', { reads: ['running', 'running'] }],
  ['launched, which nothing reports on any more', { live: false, reads: ['unknown', 'no result'] }],
])('reads a task that is %s', (_how, { child, result = returned(), live, reads: [status, words, stop], ...rest }) => {
  f.delivered = rest.delivered;
  list(child);
  render(row({ result }, live));
  const receipt = screen.getByTestId('chat-tool-delegate-task-card-receipt').querySelector('[data-status]')!;
  expect([receipt.getAttribute('data-status'), receipt.textContent]).toEqual([status, words]);
  expect(screen.queryAllByRole('button', { name: 'Stop Race review' })).toHaveLength(stop ? 1 : 0);
});

const MINUTE = 60_000;
const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE).toISOString();
it.each<[string, Partial<SessionCustom> | undefined, object, string]>([
  ['a running task since it was created', listed('running'), { createdAt: ago(5) }, 'running · 5m 00s'],
  ['one whose return has no start since the call', listed('running'), {}, 'running · 9m 00s'],
  [
    'what a call that waited says it took',
    listed('completed'),
    { status: 'completed', createdAt: ago(8), completedAt: ago(5) },
    'completed · 3m 00s',
  ],
  [
    'one that finished later by when its chat says it ended',
    listed('completed', { delegation: { ...LISTED, status: 'completed', completedAt: ago(1) } }),
    { createdAt: ago(5) },
    'completed · 4m 00s',
  ],
  ['nothing for one with no end on record', listed('completed'), { createdAt: ago(5) }, 'completed'],
  [
    'nothing for one resumed after it finished',
    listed('completed', { isRunning: true }),
    { createdAt: ago(5) },
    'running',
  ],
])('times %s, never the call that started it', (_what, child, result, words) => {
  list(child);
  const startedAt = Date.now() - 9 * MINUTE;
  render(row({ result: returned(result), timing: { startedAt, completedAt: startedAt + 400 } }));
  expect(screen.getByTestId('chat-tool-delegate-task-card-receipt')).toHaveTextContent(new RegExp(`^${words}$`));
});
