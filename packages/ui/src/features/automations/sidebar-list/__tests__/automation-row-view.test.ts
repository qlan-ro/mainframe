/** automation-row-view — the sidebar's derived rows: trigger kind, status, last run, and their order. */
import { expect, it } from 'vitest';
import type { AutomationInteractionSummary, AutomationRunSummary, AutomationSummary } from '../../contract';
import { deriveAutomationRows, formatLastRun } from '../automation-row-view';

function definition(id: string, over: Partial<AutomationSummary> = {}): AutomationSummary {
  return {
    id,
    name: `The ${id} one`,
    scope: 'global',
    projectId: null,
    enabled: true,
    definition: { triggers: [], steps: [] },
    createdAt: 1,
    updatedAt: 1,
    ...over,
  };
}

function run(automationId: string, over: Partial<AutomationRunSummary> = {}): AutomationRunSummary {
  return {
    id: `run-${automationId}`,
    automationId,
    status: 'succeeded',
    trigger: { kind: 'manual' },
    startedAt: 1000,
    finishedAt: 2000,
    error: null,
    ...over,
  };
}

function interaction(runId: string, status: AutomationInteractionSummary['status']): AutomationInteractionSummary {
  return {
    id: `i-${runId}`,
    runId,
    stepRef: 's1',
    title: 'Approve?',
    fields: [],
    status,
    createdAt: 1,
    resolvedAt: null,
  };
}

it("reads the first trigger's kind and the latest of the automation's own runs", () => {
  const scheduled = definition('scheduled', {
    definition: {
      triggers: [{ id: 't1', kind: 'schedule', schedule: { type: 'daily', at: '09:00' }, onMissed: 'skip' }],
      steps: [],
    },
  });
  const runs = [
    run('scheduled'),
    run('scheduled', { startedAt: 5000 }),
    run('scheduled'),
    run('b', { startedAt: 9000 }),
  ];
  expect(deriveAutomationRows([scheduled, definition('never-ran')], runs, [], {})).toEqual([
    {
      id: 'scheduled',
      name: 'The scheduled one',
      projectId: null,
      trigger: 'schedule',
      status: 'idle',
      lastRunAt: 5000,
    },
    { id: 'never-ran', name: 'The never-ran one', projectId: null, trigger: 'manual', status: 'idle', lastRunAt: null },
  ]);
});

it('sorts needs-you, running, idle, then disabled, keeping the library order within a status', () => {
  const rows = deriveAutomationRows(
    [
      definition('off', { enabled: false }),
      definition('idle-b'),
      definition('idle-a'),
      definition('answered'),
      definition('agent-working'),
      definition('asking'),
    ],
    [
      run('idle-a'),
      run('answered', { status: 'running' }),
      run('agent-working', { status: 'waiting' }),
      run('asking', { status: 'waiting' }),
    ],
    [interaction('run-answered', 'answered'), interaction('run-asking', 'pending')],
    { 'chat-of-a-finished-run': 'run-idle-a' },
  );
  expect(rows.map((row) => [row.id, row.status])).toEqual([
    ['asking', 'needs-you'],
    ['answered', 'running'],
    ['agent-working', 'running'],
    ['idle-b', 'idle'],
    ['idle-a', 'idle'],
    ['off', 'disabled'],
  ]);
});

const MIN = 60_000;
const HOUR = 60 * MIN;
it.each([
  [MIN - 1, 'now'],
  [MIN, '1m'],
  [HOUR - 1, '59m'],
  [HOUR, '1h'],
  [24 * HOUR - 1, '23h'],
  [49 * HOUR, '2d'],
])('a run %i ms ago reads %s', (ago, text) => {
  expect(formatLastRun(1000, 1000 + ago)).toBe(text);
});
