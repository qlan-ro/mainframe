import { expect, it } from 'vitest';
import type { AutomationInteractionSummary, AutomationRunSummary, AutomationSummary } from '../../contract';
import { deriveAutomationRows } from '../automation-row-view';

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

it('sorts failures above upcoming runs until a later success, then by scheduled time', () => {
  const rows = deriveAutomationRows(
    [definition('late', { nextRunAt: 40 }), definition('early', { nextRunAt: 10 }), definition('broken')],
    [run('broken', { status: 'failed' }), run('early', { status: 'failed' }), run('early', { startedAt: 2000 })],
    [],
    {},
  );
  expect(rows.map((r) => [r.id, r.status])).toEqual([
    ['broken', 'failed'],
    ['early', 'scheduled'],
    ['late', 'scheduled'],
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
