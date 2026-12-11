import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { ActionCatalogEntry, AutomationStep, AutomationTrigger } from '../../contract';
import { DetailsOverview } from '../DetailsOverview';

const CATALOG: ActionCatalogEntry[] = [
  { id: 'run_command', title: 'Run a command', group: 'builtin', auth: 'none', paramsSchema: {}, outputs: [] },
];

const TODAY = { stepId: 'builtin', output: 'today' };
const STEP: AutomationStep = { id: 'inner', kind: 'notify', message: [] };
const EMPTY_IF: Extract<AutomationStep, { kind: 'if' }> = {
  id: 'if-empty',
  kind: 'if',
  match: 'all',
  conditions: [],
  then: [],
  otherwise: [],
};
const NIGHTLY: AutomationTrigger = {
  id: 't1',
  kind: 'schedule',
  schedule: { type: 'daily', at: '21:00' },
  onMissed: 'skip',
};

const ROWS: Array<[step: AutomationStep, verb: string, summary: string]> = [
  [{ id: 'no-prompt', kind: 'ask_agent', prompt: [] }, 'Ask agent', 'No prompt yet'],
  [{ id: 'prompt', kind: 'ask_agent', prompt: ['Say hi to ', { token: TODAY }] }, 'Ask agent', 'Say hi to Today'],
  [{ id: 'no-message', kind: 'notify', message: [] }, 'Notify me', 'No message yet'],
  [
    {
      id: 'form',
      kind: 'ask_me',
      title: 'Daily check-in',
      fields: [
        { key: 'mood', label: 'Mood', type: 'text' },
        { key: 'notes', label: 'Notes', type: 'textarea' },
      ],
    },
    'Ask me',
    '2 fields · Mood, Notes',
  ],
  [{ id: 'action', kind: 'run_action', actionId: 'run_command', params: {} }, 'Run an action', 'Run a command'],
  [{ id: 'no-action', kind: 'run_action', actionId: '', params: {} }, 'Run an action', 'Pick an action'],
  [{ id: 'value', kind: 'set_variable', name: 'headline', value: [] }, 'Set value', 'Set $headline'],
  [{ id: 'split', kind: 'parallel', branches: [[], []] }, 'Run in parallel', '2 branches running at once'],
  [EMPTY_IF, 'If … otherwise', 'No steps yet'],
  [
    { ...EMPTY_IF, id: 'if', then: [STEP, STEP], otherwise: [STEP] },
    'If … otherwise',
    '2 steps in "then", 1 step in "otherwise"',
  ],
  [{ id: 'repeat', kind: 'repeat', items: TODAY, steps: [STEP] }, 'Repeat for each', '1 step per item'],
  [
    { id: 'retry', kind: 'retry', maxAttempts: 3, steps: [STEP, STEP] },
    'Retry on failure',
    '2 steps, tried up to 3 times',
  ],
  [
    { id: 'loop', kind: 'loop', mode: 'until', match: 'all', conditions: [], maxIterations: 20, steps: [] },
    'Repeat while / until',
    '0 steps, repeated until the condition holds (max 20)',
  ],
];

it('renders the description, the triggers, and every step with its verb and a one-line summary', () => {
  const definition = { triggers: [NIGHTLY], steps: ROWS.map(([step]) => step) };
  render(<DetailsOverview description="Sums up the day" definition={definition} catalog={CATALOG} />);
  expect(screen.getByText('Sums up the day')).toBeInTheDocument();
  expect(screen.getByText('Every day at 21:00')).toBeInTheDocument();
  const shown = ROWS.map(([step]) => screen.getByTestId(`automations-details-step-${step.id}`).textContent);
  expect(shown).toEqual(ROWS.map(([, verb, summary]) => verb + summary));
});
