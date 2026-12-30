import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { ActionCatalogEntry, AutomationStep, AutomationTrigger } from '../../contract';
import { DetailsOverview } from '../DetailsOverview';

const CATALOG: ActionCatalogEntry[] = [
  { id: 'run_command', title: 'Run a command', group: 'builtin', auth: 'none', paramsSchema: {}, outputs: [] },
];

const TODAY = { stepId: 'builtin', output: 'today' };
const notify = (id: string): AutomationStep => ({ id, kind: 'notify', message: [] });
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
];

it('renders the description, the triggers, and every step with its verb and a one-line summary', () => {
  const definition = { triggers: [NIGHTLY], steps: ROWS.map(([step]) => step) };
  render(
    <DetailsOverview automationId="auto-1" description="Sums up the day" definition={definition} catalog={CATALOG} />,
  );
  expect(screen.getByText('Sums up the day')).toBeInTheDocument();
  const nine = new Date(2026, 0, 1, 21, 0).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  expect(screen.getByText(`Every day at ${nine}`)).toBeInTheDocument();
  const shown = ROWS.map(([step]) => screen.getByTestId(`automations-details-step-${step.id}`).textContent);
  expect(shown).toEqual(ROWS.map(([, verb, summary]) => verb + summary));
});

const PRS = { stepId: 'list', output: 'prs' };
const LIST_CATALOG: ActionCatalogEntry[] = [
  { ...CATALOG[0]!, id: 'list', title: 'List PRs', outputs: [{ name: 'prs', type: 'list' }] },
  { ...CATALOG[0]!, id: 'status', title: 'Build status', outputs: [{ name: 'status', type: 'text' }] },
];
const LIST: AutomationStep = { id: 'list', kind: 'run_action', actionId: 'list', params: {} };

it.each<[string, AutomationStep, string]>([
  [
    'an if, with both arms',
    {
      id: 'b',
      kind: 'if',
      match: 'any',
      conditions: [
        { token: PRS, comparator: 'is_empty' },
        { token: TODAY, comparator: 'is_one_of', value: ['Mon', 'Tue'] },
      ],
      then: [notify('x')],
      otherwise: [notify('y')],
    },
    'If … otherwise|Open PRs|is empty|or|Today|is one of|Mon, Tue|Then|Notify me|No message yet|Otherwise|Notify me|No message yet',
  ],
  [
    'an if that is still empty',
    { id: 'b', kind: 'if', match: 'all', conditions: [], then: [], otherwise: [] },
    'If … otherwise|No condition yet|Then|No steps yet.',
  ],
  [
    'a loop, whose condition reads a step inside it',
    {
      id: 'b',
      kind: 'loop',
      mode: 'until',
      match: 'all',
      conditions: [{ token: { stepId: 'poll', output: 'status' }, comparator: 'is', value: 'green' }],
      maxIterations: 20,
      steps: [{ id: 'poll', kind: 'run_action', actionId: 'status', params: {} }],
    },
    'Repeat while / until|until|Status|is|green|· at most 20 times|Run an action|Build status',
  ],
  [
    'a repeat, whose steps use the current item',
    {
      id: 'b',
      kind: 'repeat',
      items: PRS,
      steps: [{ id: 'x', kind: 'notify', message: [{ token: { stepId: 'current', output: 'item' } }] }],
    },
    'Repeat for each|For each item in|Open PRs|Notify me|Current item',
  ],
  [
    'a retry around a parallel block',
    {
      id: 'b',
      kind: 'retry',
      maxAttempts: 3,
      steps: [{ id: 'split', kind: 'parallel', branches: [[notify('x')], [notify('y')]] }],
    },
    'Retry on failure|Tried up to 3 times|Run in parallel|2 branches running at once|Branch 1|Notify me|No message yet|Branch 2|Notify me|No message yet',
  ],
])('spells out %s', (_name, step, text) => {
  render(
    <DetailsOverview automationId="auto-1" definition={{ triggers: [], steps: [LIST, step] }} catalog={LIST_CATALOG} />,
  );
  const walker = document.createTreeWalker(screen.getByTestId('automations-details-step-b'), NodeFilter.SHOW_TEXT);
  const words: string[] = [];
  let line = '';
  let parent: Node | null = null;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.parentNode === parent) line += node.textContent;
    else {
      if (line) words.push(line.trim());
      line = node.textContent!;
    }
    parent = node.parentNode;
  }
  expect([...words, line.trim()].join('|')).toBe(text);
});
