/** The step list: what each step can read from the ones before it, adding and removing steps, and the leaf step card. */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import type { AutomationStep } from '../../contract';
import { action, click, renderRecipe, TODAY } from './recipe-harness';

const CATALOG = [action('run_command', 'Run a command'), action('create_pr', 'Create a pull request')];
const agent = (id: string, ...prompt: Extract<AutomationStep, { kind: 'ask_agent' }>['prompt']): AutomationStep => ({
  id,
  kind: 'ask_agent',
  prompt,
});

const step = (id: string) => screen.getByTestId(`automations-step-${id}`);

it('a step can read what earlier steps produce, never its own value or a later one', async () => {
  renderRecipe([
    agent('a1'),
    { id: 'v1', kind: 'set_variable', name: 'headline', value: ['Release day'] },
    { id: 'n1', kind: 'notify', message: [] },
  ]);
  const offered: Record<string, unknown> = {};
  for (const field of ['a1-prompt', 'v1-value', 'n1-message']) {
    await click(`automations-step-setup-${field.slice(0, 2)}`);
    await click(`automations-step-config-${field}-var-picker`);
    const option = `automations-step-config-${field}-var-picker-option-`;
    offered[field] = screen
      .getAllByTestId(new RegExp(`^${option}`))
      .map((el) => el.dataset.testid!.replace(option, ''));
  }
  expect(offered).toEqual({
    'a1-prompt': ['today'],
    'v1-value': ['today', 'agent_result', 'agent_chat_id'],
    'n1-message': ['today', 'agent_result', 'agent_chat_id', 'headline'],
  });

  const message = screen.getByTestId('automations-step-config-n1-message');
  fireEvent.change(message, { target: { value: '$', selectionStart: 1, selectionEnd: 1 } });
  expect(screen.getByTestId('automations-step-config-n1-message-variable-item-headline')).toBeInTheDocument();
});

it('a value produced inside an If branch can be read after the block', () => {
  const branch = [agent('inner', 'Use ', { token: { stepId: 'a1', output: 'result' } })];
  renderRecipe([
    agent('a1'),
    { id: 'if1', kind: 'if', match: 'all', conditions: [], then: branch, otherwise: [] },
    agent('after', 'Use ', { token: { stepId: 'inner', output: 'result' } }),
  ]);
  expect(step('inner')).toHaveTextContent('Use Result');
  expect(step('after')).toHaveTextContent('Use Result');
});

it('adds each kind of step at the end, ready to fill in', async () => {
  const steps = renderRecipe([], { catalog: CATALOG });
  const kinds = ['ask_agent', 'ask_me', 'set_variable', 'notify', 'if', 'repeat', 'parallel'];
  for (const kind of kinds) {
    await click('root-add');
    await click(`root-add-verb-${kind}`);
  }
  const id = expect.any(String);
  expect(steps()).toEqual([
    { id, kind: 'ask_agent', prompt: [] },
    {
      id,
      kind: 'ask_me',
      title: 'Ask me',
      fields: [{ key: 'answer', label: 'Answer', type: 'text', required: false }],
    },
    { id, kind: 'set_variable', name: '', value: [''] },
    { id, kind: 'notify', message: [] },
    { id, kind: 'if', match: 'all', conditions: [], then: [], otherwise: [] },
    { id, kind: 'repeat', items: TODAY.ref, steps: [] },
    { id, kind: 'parallel', branches: [[], []] },
  ]);
  expect(new Set(steps().map((added) => added.id)).size).toBe(kinds.length);
});

it('finds a step or an action by its words and adds the action already picked', async () => {
  const steps = renderRecipe([], { catalog: CATALOG });
  await click('root-add');
  expect(screen.getByTestId('root-add-action-run_command')).toBeInTheDocument();
  await userEvent.type(screen.getByTestId('root-add-search'), 'my answer');
  expect(screen.getAllByRole('option').map((row) => row.dataset.testid)).toEqual(['root-add-verb-ask_me']);
  await userEvent.clear(screen.getByTestId('root-add-search'));
  await userEvent.type(screen.getByTestId('root-add-search'), 'pull');
  expect(screen.queryByTestId('root-add-action-run_command')).not.toBeInTheDocument();
  await click('root-add-action-create_pr');
  expect(steps()).toEqual([{ id: expect.any(String), kind: 'run_action', actionId: 'create_pr', params: {} }]);
});

it('an action that cannot run here says why and cannot be picked', async () => {
  const REASON = 'The GitHub CLI isn’t signed in.';
  const catalog = CATALOG.map((entry) =>
    entry.id === 'create_pr' ? { ...entry, available: false, unavailableReason: REASON } : entry,
  );
  const steps = renderRecipe([], { catalog });
  await click('root-add');
  const row = screen.getByRole('option', { name: new RegExp(REASON) });
  for (let i = 0; i < 20 && row.getAttribute('aria-selected') !== 'true'; i++) await userEvent.keyboard('{ArrowDown}');
  expect(row).toHaveAttribute('aria-selected', 'true');
  await userEvent.keyboard('{Enter}');
  fireEvent.click(row);
  expect(steps()).toEqual([]);
});

it('Change puts another action in the same step, or another kind of step in its place', async () => {
  const steps = renderRecipe([{ id: 'r1', kind: 'run_action', actionId: 'create_pr', params: { title: ['Hi'] } }], {
    catalog: CATALOG,
  });
  await click('automations-step-setup-r1');
  await click('automations-step-config-r1-change');
  await click('automations-step-config-r1-change-action-create_pr');
  expect(steps()).toMatchObject([{ actionId: 'create_pr', params: { title: ['Hi'] } }]);
  await waitFor(() => expect(screen.getByTestId('automations-step-config-r1-change')).toHaveFocus());

  await click('automations-step-config-r1-change');
  await click('automations-step-config-r1-change-action-run_command');
  expect(steps()).toEqual([{ id: 'r1', kind: 'run_action', actionId: 'run_command', params: {} }]);
  expect(screen.getByTestId('automations-step-config-r1-header')).toHaveTextContent('Run a command');

  await click('automations-step-config-r1-change');
  await click('automations-step-config-r1-change-verb-notify');
  expect(steps()).toEqual([{ id: expect.any(String), kind: 'notify', message: [] }]);
  expect(document.activeElement).toHaveAttribute('placeholder', 'What should the notification say?');
});

it('offers to stop the loop only where a loop can be stopped', async () => {
  const inside = (id: string, block: object): AutomationStep =>
    ({ id, steps: [], ...block }) as unknown as AutomationStep;
  renderRecipe([
    inside('l1', { kind: 'loop', mode: 'until', match: 'all', conditions: [], maxIterations: 5 }),
    inside('c1', { kind: 'repeat', items: TODAY.ref, concurrency: 3 }),
  ]);
  for (const [menu, offered] of [
    ['automations-loop-recipe-l1-add', true],
    ['automations-recipe-c1-steps-add', false],
    ['root-add', false],
  ] as const) {
    await click(menu);
    expect(screen.queryByTestId(`${menu}-verb-break`) !== null, menu).toBe(offered);
    await userEvent.keyboard('{Escape}');
  }
});

it('removes the step or block asked for', async () => {
  const block: AutomationStep = { id: 'if1', kind: 'if', match: 'all', conditions: [], then: [], otherwise: [] };
  const steps = renderRecipe([agent('a1'), block, agent('a2')]);
  await click('automations-step-delete-a1');
  expect(steps()).toEqual([block, agent('a2')]);
  await click('automations-step-delete-if1');
  expect(steps()).toEqual([agent('a2')]);
});

// A warning leaves Save enabled, so only an error gets the blocking treatment.
it('pins each issue to its own step, as a warning until one of them blocks saving', () => {
  const block: AutomationStep = { id: 'if1', kind: 'if', match: 'all', conditions: [], then: [], otherwise: [] };
  renderRecipe([agent('a1'), agent('a2'), agent('a3'), block], {
    issues: [
      { stepId: 'a1', level: 'warning', msg: 'Check a1.' },
      { stepId: 'a2', level: 'warning', msg: 'Check a2.' },
      { stepId: 'a2', level: 'error', msg: 'Fix a2.' },
      { stepId: 'if1', level: 'error', msg: 'Fix the block.' },
    ],
  });
  const strip = (id: string) => {
    const el = screen.queryByTestId(`automations-step-issues-${id}`);
    return el && [el.dataset.level, el.textContent];
  };
  expect(strip('a1')).toEqual(['warning', 'Check a1.']);
  expect(strip('a2')).toEqual(['error', 'Check a2. Fix a2.']);
  expect(strip('a3')).toBeNull();
  expect(step('if1')).toHaveTextContent('Fix the block.');
  expect(step('if1')).not.toHaveTextContent('a2.');
});

it('clicking a row opens the step for edits and clicking again closes it', async () => {
  const form: AutomationStep = { id: 'q1', kind: 'ask_me', title: 'Daily check-in', fields: [] };
  const steps = renderRecipe(
    [form, { id: 'r1', kind: 'run_action', actionId: '', params: {} }, { id: 'n1', kind: 'notify', message: [] }],
    { catalog: CATALOG },
  );
  // The question stands in the Title field alone.
  expect(step('q1')).toHaveTextContent(/^Ask me/);
  expect(screen.queryByRole('textbox')).toBeNull();
  await click('automations-step-setup-q1');
  expect(step('n1')).toHaveTextContent('Notify me');
  await userEvent.type(screen.getByRole('textbox', { name: 'Title' }), '!');

  for (const id of ['r1', 'n1']) await click(`automations-step-setup-${id}`);
  expect(screen.getByTestId('automations-step-config-q1-add')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Choose an action' })).toBeInTheDocument();
  await userEvent.type(screen.getByTestId('automations-step-config-n1-message'), 'Ready');
  await userEvent.tab();
  expect(steps()).toMatchObject([{ title: 'Daily check-in!' }, { actionId: '' }, { message: ['Ready'] }]);

  await click('automations-step-setup-n1');
  expect(screen.queryByTestId('automations-step-config-n1')).not.toBeInTheDocument();
});

it('moves a step and inserts a message above it with focus in the new field', async () => {
  const steps = renderRecipe([agent('a1'), agent('a2')]);
  await click('automations-step-menu-a2');
  await click('automations-step-up-a2');
  await click('automations-step-menu-a1');
  await click('automations-step-above-a1');
  await click('root-above-a1-verb-notify');
  await userEvent.keyboard('Ready');
  expect(steps()).toMatchObject([{ id: 'a2' }, { kind: 'notify', message: ['Ready'] }, { id: 'a1' }]);
});

it('gives the focus back to the menu it came from when no step is picked', async () => {
  renderRecipe([agent('a1')]);
  await click('root-add');
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.getByTestId('root-add')).toHaveFocus());

  await click('automations-step-menu-a1');
  await click('automations-step-above-a1');
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Step actions' })).toHaveFocus());
});
