import type {
  AutomationRunSummary,
  AutomationStep,
  AutomationSummary,
  AutomationTimelineEntry,
} from '@qlan-ro/mainframe-types';
import { expect, it } from 'vitest';
import { runSteps } from '../run-steps';

const notify = (id: string): AutomationStep => ({ id, kind: 'notify', message: [] }) as unknown as AutomationStep;
const http: AutomationStep = { id: 'h', kind: 'run_action', actionId: 'http.request', params: {} } as AutomationStep;
const agent = { id: 'a', kind: 'ask_agent' } as AutomationStep;
const catalog = [{ id: 'http.request', title: 'HTTP request' }] as never;
const run = { status: 'failed', startedAt: 10, finishedAt: 99, error: 'refused\nHTTP 422' } as AutomationRunSummary;
const recipe = (steps: AutomationStep[], updatedAt = 1) =>
  ({ updatedAt, definition: { steps } }) as unknown as AutomationSummary;
const entry = (stepId: string, kind: AutomationStep['kind'], patch: Partial<AutomationTimelineEntry> = {}) =>
  ({ stepRef: stepId, stepId, kind, status: 'succeeded', ...patch }) as AutomationTimelineEntry;
const failed = { status: 'failed', error: run.error } as const;

it('lists what ran, why it stopped and what it never got to', () => {
  const timeline = [
    entry('a', 'ask_agent', {
      outputPreview: JSON.stringify({ result: '## Updated 12 packages\nAll tests pass', chatId: 'c' }),
      chatId: 'c',
      startedAt: 0,
      finishedAt: 60_000,
    }),
    entry('h', 'run_action', failed),
  ];
  expect(runSteps(run, timeline, recipe([agent, http, notify('n')]), catalog)).toMatchObject([
    { label: 'Ask agent', state: 'succeeded', text: 'Updated 12 packages', duration: '1m', chatId: 'c' },
    { label: 'HTTP request', state: 'failed', text: 'refused' },
    { label: 'Notify me', state: 'unstarted' },
  ]);
});

it('shows one row for a step that ran many times: the pass that ended the run', () => {
  const each = { id: 'r', kind: 'repeat', steps: [http] } as unknown as AutomationStep;
  const pass = (n: number, patch = {}) => entry('h', 'run_action', { stepRef: `h#${n}`, startedAt: n, ...patch });
  const timeline = [entry('r', 'repeat', failed), pass(0), pass(1, failed), pass(2)];
  const rows = runSteps(run, timeline, recipe([each]), catalog);
  expect(rows.map(({ id, state }) => [id, state])).toEqual([['h', 'failed']]);
});

it('keeps a step deleted since, and claims nothing about later steps of an edited recipe', () => {
  const rows = runSteps(run, [entry('old', 'run_action', failed)], recipe([notify('n')], 50), catalog);
  expect(rows).toMatchObject([{ id: 'old', label: 'A step deleted since', text: 'refused' }]);
});
