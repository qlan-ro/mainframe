/** The five block kinds, each edited inside a recipe: what the user changes and the block that comes out. */
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { requestConfirm } from '@/lib/confirm-bridge';
import type { AutomationStep } from '../../contract';
import type { TokenDescriptor } from '../../domain/tokens';
import { action, click, renderRecipe, TODAY } from './recipe-harness';

vi.mock('@/lib/confirm-bridge', () => ({ requestConfirm: vi.fn() }));

type Block<K extends AutomationStep['kind']> = Extract<AutomationStep, { kind: K }>;

const listToken = (stepId: string, label: string, fields?: string[]): TokenDescriptor => ({
  ref: { stepId, output: 'items' },
  label,
  type: 'list',
  sourceKind: 'action',
  source: 'An action',
  fields,
});
const OPEN_PRS = listToken('prs', 'Open PRs', ['url']);
const ISSUES = listToken('issues', 'My issues');

const ifBlock = (patch: Partial<Block<'if'>> = {}): Block<'if'> => ({
  id: 'b1',
  kind: 'if',
  match: 'all',
  conditions: [],
  then: [],
  otherwise: [],
  ...patch,
});
const repeat = (patch: Partial<Block<'repeat'>> = {}): Block<'repeat'> => ({
  id: 'b1',
  kind: 'repeat',
  items: OPEN_PRS.ref,
  steps: [],
  ...patch,
});
const retry = (...actionIds: string[]): Block<'retry'> => ({
  id: 'b1',
  kind: 'retry',
  maxAttempts: 3,
  steps: actionIds.map((actionId, i) => ({ id: `s${i}`, kind: 'run_action', actionId, params: {} })),
});
const parallel = (...branches: AutomationStep[][]): Block<'parallel'> => ({ id: 'b1', kind: 'parallel', branches });
const LOOP: Block<'loop'> = {
  id: 'b1',
  kind: 'loop',
  mode: 'until',
  match: 'all',
  conditions: [],
  maxIterations: 20,
  steps: [],
};

const query = (id: string) => screen.queryByTestId(`automations-${id}`);
const field = (id: string) => screen.getByTestId(`automations-${id}`);

it.each<[string, AutomationStep, string[]]>([
  ['If … otherwise', ifBlock(), ['recipe-b1-then']],
  ['Repeat for each', repeat(), ['recipe-b1-steps']],
  ['Repeat while / until', LOOP, ['loop-recipe-b1']],
  ['Retry on failure', retry(), ['retry-recipe-b1']],
  ['Run in parallel', parallel([], []), ['parallel-recipe-b1-0', 'parallel-recipe-b1-1']],
])('"%s" frames its own steps', (label, block, recipes) => {
  renderRecipe([block]);
  expect(field('step-b1')).toHaveTextContent(label);
  for (const recipe of recipes) expect(field('step-b1')).toContainElement(field(recipe));
});

it('If: conditions start from a value in scope, and joining them with and/or appears from the second on', async () => {
  const steps = renderRecipe([ifBlock()]);
  expect(query('recipe-b1-otherwise')).not.toBeInTheDocument();
  const condition = { token: TODAY.ref, comparator: 'is' };
  await click('automations-if-add-condition-b1');
  expect(steps()).toEqual([ifBlock({ conditions: [condition] as never })]);
  expect(screen.queryByText('and')).not.toBeInTheDocument();
  expect(query('if-match-any')).not.toBeInTheDocument();

  await click('automations-if-add-condition-b1');
  expect(screen.getByText('and')).toBeInTheDocument();
  await click('automations-if-match-any');
  expect(screen.getByText('or')).toBeInTheDocument();
  expect(steps()).toEqual([ifBlock({ match: 'any', conditions: [condition, condition] as never })]);
});

it('If: Otherwise shows when it has steps, and opening an empty one changes nothing', async () => {
  const steps = renderRecipe([ifBlock({ otherwise: [{ id: 'n1', kind: 'notify', message: [] }] })]);
  expect(field('recipe-b1-otherwise')).toContainElement(field('step-n1'));
  expect(screen.getByText('Otherwise')).toBeInTheDocument();

  await click('automations-if-remove-otherwise-b1');
  expect(steps()).toEqual([ifBlock()]);
  expect(query('recipe-b1-otherwise')).not.toBeInTheDocument();

  const before = steps();
  await click('automations-if-add-otherwise-b1');
  expect(field('recipe-b1-otherwise')).toBeInTheDocument();
  expect(steps()).toBe(before);
});

// The engine fails a loop that uses up its passes, so the ceiling must be visible and a cleared one must reach validation as 0.
it('Loop: edits the mode and the pass ceiling', async () => {
  const steps = renderRecipe([LOOP]);
  expect(field('loop-mode-b1-until')).toHaveAttribute('aria-pressed', 'true');
  expect(field('loop-mode-b1-while')).toHaveAttribute('aria-pressed', 'false');
  await click('automations-loop-mode-b1-while');
  expect(steps()).toEqual([{ ...LOOP, mode: 'while' }]);

  expect(field('loop-max-b1')).toHaveValue(20);
  await userEvent.clear(field('loop-max-b1'));
  expect(steps()).toEqual([{ ...LOOP, mode: 'while', maxIterations: 0 }]);
  await userEvent.type(field('loop-max-b1'), '5');
  expect(steps()).toEqual([{ ...LOOP, mode: 'while', maxIterations: 5 }]);
});

it('Retry: names the actions a retry would run twice, counting one it cannot look up', () => {
  const catalog = [action('create_pr', 'Open a pull request', false), action('read', 'Read a file', true)];
  renderRecipe([retry('create_pr', 'read', 'deleted.action')], { catalog });
  expect(field('retry-warning-b1').textContent).toBe(
    'Retrying will run these again: Open a pull request, deleted.action.',
  );
});

it('Retry: stays quiet when every action is safe to repeat, and edits the attempt count', async () => {
  const steps = renderRecipe([retry('read')], { catalog: [action('read', 'Read a file', true)] });
  expect(query('retry-warning-b1')).not.toBeInTheDocument();

  await userEvent.clear(field('retry-attempts-b1'));
  expect(steps()).toEqual([{ ...retry('read'), maxAttempts: 0 }]);
  await userEvent.type(field('retry-attempts-b1'), '1');
  expect(steps()).toEqual([{ ...retry('read'), maxAttempts: 1 }]);
  expect(screen.getByText('time (no retry)')).toBeInTheDocument();
});

it('Repeat: runs over a list picked from scope, and its steps can read the fields of the current item', async () => {
  const check = (field?: string) =>
    ifBlock({ id: 'c1', conditions: [{ token: { stepId: 'current', output: 'item', field }, comparator: 'is' }] });
  const steps = renderRecipe([repeat({ steps: [check()] })], { tokens: [TODAY, OPEN_PRS, ISSUES] });
  expect(field('repeat-items-b1')).toHaveTextContent('Open PRs');
  expect(field('condition-c1-0-token')).toHaveTextContent('Current item');
  expect(query('repeat-concurrency-b1')).not.toBeInTheDocument();

  await click('automations-condition-c1-0-token-picker');
  await click('automations-condition-c1-0-token-picker-option-current-item');
  await click('automations-condition-c1-0-token-picker-option-current-item-url');
  const inner = check('url');
  expect(steps()).toEqual([repeat({ steps: [inner] })]);

  await click('automations-repeat-items-picker-b1');
  expect(query('repeat-items-picker-b1-option-prs-items')).toBeInTheDocument();
  expect(query('repeat-items-picker-b1-option-builtin-today')).not.toBeInTheDocument();
  await click('automations-repeat-items-picker-b1-option-issues-items');
  expect(steps()).toEqual([repeat({ items: ISSUES.ref, steps: [inner] })]);
});

it('Repeat: a step in a Repeat inside another can read the outer item as well as its own', async () => {
  const nested = (output: string, field?: string) => {
    const check = ifBlock({
      id: 'c1',
      conditions: [{ token: { stepId: 'current', output, field }, comparator: 'is' }],
    });
    return repeat({ steps: [repeat({ id: 'b2', items: ISSUES.ref, steps: [check] })] });
  };
  const steps = renderRecipe([nested('item')], { tokens: [OPEN_PRS, ISSUES] });

  await click('automations-condition-c1-0-token-picker');
  await click('automations-condition-c1-0-token-picker-option-current-outer_item');
  await click('automations-condition-c1-0-token-picker-option-current-outer_item-url');
  expect(steps()).toEqual([nested('outer_item', 'url')]);
  expect(field('condition-c1-0-token')).toHaveTextContent('Outer item');
});

it('Repeat: runs one at a time unless told how many may overlap', async () => {
  const mode = (id: string) => field(`repeat-concurrency-mode-b1-${id}`);
  const steps = renderRecipe([repeat({ concurrency: 5 })], { tokens: [OPEN_PRS] });
  expect(mode('concurrent')).toHaveAttribute('aria-pressed', 'true');
  expect(field('repeat-concurrency-b1')).toHaveValue(5);

  await userEvent.click(mode('sequential'));
  expect(steps()).toEqual([repeat()]);
  expect(query('repeat-concurrency-b1')).not.toBeInTheDocument();

  await userEvent.click(mode('concurrent'));
  expect(steps()).toEqual([repeat({ concurrency: 2 })]);
  expect(field('repeat-concurrency-caveat-b1')).toHaveTextContent(
    'Steps that wait — agents, forms, waits — genuinely overlap.',
  );
  await userEvent.clear(field('repeat-concurrency-b1'));
  await userEvent.type(field('repeat-concurrency-b1'), '9');
  expect(steps()).toEqual([repeat({ concurrency: 9 })]);
});

it('Parallel: keeps at least two branches, and drops an empty one without asking', async () => {
  const steps = renderRecipe([parallel([], [])]);
  expect(query('parallel-branch-remove-b1-0')).not.toBeInTheDocument();
  await click('automations-parallel-add-branch-b1');
  expect(steps()).toEqual([parallel([], [], [])]);
  await click('automations-parallel-branch-remove-b1-2');
  expect(steps()).toEqual([parallel([], [])]);
  expect(requestConfirm).not.toHaveBeenCalled();
});

// The one click in this editor that destroys work with no undo.
it('Parallel: asks before dropping a branch that holds steps', async () => {
  const agent: AutomationStep = { id: 'a1', kind: 'ask_agent', prompt: [] };
  const steps = renderRecipe([parallel([agent], [], [])]);
  vi.mocked(requestConfirm).mockResolvedValueOnce(false).mockResolvedValueOnce(true);

  await click('automations-parallel-branch-remove-b1-0');
  expect(requestConfirm).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ title: 'Remove this branch?', destructive: true }),
  );
  expect(steps()).toEqual([parallel([agent], [], [])]);

  await click('automations-parallel-branch-remove-b1-0');
  await waitFor(() => expect(steps()).toEqual([parallel([], [])]));
});
