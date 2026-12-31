import { expect, it } from 'vitest';
import type { ActionCatalogEntry, AutomationStep, AutomationTrigger, ChipText } from '../../contract';
import { FEATURE_SPIKE_FIXTURE, RELEASE_DIGEST_FIXTURE } from '../../fixtures/fixtures';
import { validate, type ValidationIssue } from '../validate';

const CATALOG: ActionCatalogEntry[] = [
  {
    id: 'list_items',
    title: 'List items',
    group: 'builtin',
    auth: 'none',
    paramsSchema: {},
    outputs: [{ name: 'items', type: 'list' }],
  },
];

const agent = (id: string): AutomationStep => ({ id, kind: 'ask_agent', prompt: [] });
const listItems: AutomationStep = { id: 'src', kind: 'run_action', actionId: 'list_items', params: {} };
const value = (id: string, name: string): AutomationStep => ({ id, kind: 'set_variable', name, value: [] });
const notify = (id: string, ...message: ChipText): AutomationStep => ({ id, kind: 'notify', message });
const token = (stepId: string, output: string) => ({ token: { stepId, output } });
const repeat = (id: string, stepId: string, output: string, ...steps: AutomationStep[]): AutomationStep => ({
  id,
  kind: 'repeat',
  items: { stepId, output },
  steps,
});

const untilAgentIsDone = (id: string, ...steps: AutomationStep[]): AutomationStep => ({
  id,
  kind: 'loop',
  mode: 'until',
  match: 'all',
  conditions: [{ token: { stepId: 'agent', output: 'result' }, comparator: 'is', value: 'done' }],
  maxIterations: 3,
  steps,
});

const error = (stepId: string | null, msg: string): ValidationIssue => ({ stepId, level: 'error', msg });
const taken = (stepId: string, name: string) =>
  error(stepId, `Another value in this automation is already called $${name} — rename one of them.`);

const webhook: AutomationTrigger = { id: 't1', kind: 'webhook', hookId: 'h1' };

it.each([FEATURE_SPIKE_FIXTURE, RELEASE_DIGEST_FIXTURE])(
  'the reference automation "$name" has no issues',
  (fixture) => {
    expect(validate(fixture.name, fixture.definition, [])).toEqual([]);
  },
);

it('an automation needs a name and at least one step', () => {
  expect(validate('', { triggers: [], steps: [] }, [])).toEqual([
    error(null, 'Give your automation a name.'),
    error(null, 'Add at least one step.'),
  ]);
});

it.each<[string, AutomationStep[], ValidationIssue[]]>([
  [
    'a token used before the step that produces it',
    [notify('n1', token('later', 'result')), agent('later')],
    [error('n1', 'This step uses "Result" from "Ask agent", which isn\'t available here.')],
  ],
  ['a loop condition about a step in its own body', [untilAgentIsDone('l1', agent('agent'))], []],
  [
    'a loop condition about a step one block deeper',
    [untilAgentIsDone('l1', untilAgentIsDone('l2', agent('agent')))],
    [error('l1', 'This step uses "Result" from "Ask agent", which isn\'t available here.')],
  ],
  [
    'a Current-item token outside its Repeat, whose own list token is fine',
    [listItems, repeat('r1', 'src', 'items', agent('inner')), notify('after', token('current', 'item'))],
    [error('after', 'This step uses a value that no longer exists — pick a new one.')],
  ],
  [
    'a token whose producer is gone',
    [notify('n1', token('deleted', 'result'))],
    [error('n1', 'This step uses a value that no longer exists — pick a new one.')],
  ],
  [
    'a Repeat over a value that is not a list',
    [agent('src'), repeat('r1', 'src', 'result')],
    [error('r1', '"Result" isn\'t a list — pick a value that produces a list to repeat over.')],
  ],
  [
    'only the choice field with no options',
    [
      {
        id: 'form',
        kind: 'ask_me',
        title: 'Ask me',
        fields: [
          { key: 'mood', type: 'choice', label: 'Mood' },
          { key: 'size', type: 'choice', label: 'Size', options: ['s', 'm'] },
        ],
      },
    ],
    [error('form', '"Mood" is a choice with no options.')],
  ],
  [
    'only the action step with no action picked',
    [listItems, { id: 'unpicked', kind: 'run_action', actionId: '', params: {} }],
    [error('unpicked', 'Choose an action for this step.')],
  ],
  [
    'only the $name no earlier step defines, and only as a warning',
    [
      notify('dotted', 'See $trigger_payload.pr.title'),
      notify('early', 'Ship $notes'),
      value('v1', 'notes'),
      notify('late', 'Ship $notes'),
    ],
    [{ stepId: 'early', level: 'warning', msg: 'This step uses $notes, but no earlier step defines it.' }],
  ],
  [
    'value names that are missing or not identifiers',
    [value('blank', '  '), value('prose', 'Release Notes')],
    [
      error('blank', 'Give this value a name.'),
      error('prose', 'Use lowercase letters, numbers and underscores for a value name, starting with a letter.'),
    ],
  ],
  [
    'both steps claiming one name',
    [value('v1', 'notes'), value('v2', 'notes')],
    [taken('v1', 'notes'), taken('v2', 'notes')],
  ],
  [
    'a value named like an earlier step output',
    [agent('a1'), value('v1', 'agent_result')],
    [taken('v1', 'agent_result')],
  ],
  ['a value named like a later step output', [value('v1', 'agent_result'), agent('a1')], [taken('v1', 'agent_result')]],
  // Both arms leak into scope after the block, where `$summary` binds to the `then` arm even when `otherwise` ran.
  [
    'one name defined in each If branch',
    [
      {
        id: 'if1',
        kind: 'if',
        match: 'all',
        conditions: [],
        then: [value('v1', 'summary')],
        otherwise: [value('v2', 'summary')],
      },
    ],
    [taken('v1', 'summary'), taken('v2', 'summary')],
  ],
  [
    'nothing for one name in two isolated Repeat bodies',
    [listItems, repeat('r1', 'src', 'items', value('v1', 'notes')), repeat('r2', 'src', 'items', value('v2', 'notes'))],
    [],
  ],
])('flags %s', (_name, steps, issues) => {
  expect(validate('Name', { triggers: [webhook], steps }, CATALOG)).toEqual(issues);
});
