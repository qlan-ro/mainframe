/** Each bin in the editor: what it removes gives its place to the next one, which a double click must not remove too. */
import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { requestConfirm } from '@/lib/confirm-bridge';
import type { AutomationFormField, AutomationStep, ConditionRow } from '../../contract';
import { renderRecipe, TODAY } from './recipe-harness';

vi.mock('@/lib/confirm-bridge', () => ({ requestConfirm: vi.fn() }));
vi.mock('@/lib/api/skills', () => ({ getSkills: vi.fn(async () => []) }));

const note = (id: string): AutomationStep => ({ id, kind: 'notify', message: [] });
const on = (value: string): ConditionRow => ({ token: TODAY.ref, comparator: 'is', value });
const DAYS = [on('2026-12-24'), on('2026-12-25'), on('2026-12-26')];
const field = (key: string): AutomationFormField => ({ key, label: key, type: 'text' });
const ifBlock = (conditions: ConditionRow[], then: AutomationStep[] = []): AutomationStep => ({
  id: 'b1',
  kind: 'if',
  match: 'all',
  conditions,
  then,
  otherwise: [],
});
const loop = (conditions: ConditionRow[]): AutomationStep => ({
  id: 'b1',
  kind: 'loop',
  mode: 'until',
  match: 'all',
  conditions,
  maxIterations: 20,
  steps: [],
});
const parallel = (count: number): AutomationStep => ({
  id: 'b1',
  kind: 'parallel',
  branches: Array.from({ length: count }, () => []),
});
const askMe = (...fields: AutomationFormField[]): AutomationStep => ({
  id: 'q1',
  kind: 'ask_me',
  title: 'Ask',
  fields,
});
const choice = (...options: string[]) => askMe({ key: 'mood', label: 'Mood', type: 'choice', options });

const press = (id: string, detail: number) =>
  act(async () => void fireEvent.click(screen.getByTestId(`automations-${id}`), { detail }));

beforeEach(() => void vi.mocked(requestConfirm).mockReset());

it.each<[string, AutomationStep[], string, string, AutomationStep[]]>([
  ['step', [note('n1'), note('n2')], 'step-delete-n1', 'step-delete-n2', [note('n2')]],
  [
    'step above a filled block',
    [note('n1'), ifBlock([], [note('n2')])],
    'step-delete-n1',
    'step-delete-b1',
    [ifBlock([], [note('n2')])],
  ],
  ['empty block', [ifBlock([]), note('n1')], 'step-delete-b1', 'step-delete-n1', [note('n1')]],
  ['condition of an If', [ifBlock(DAYS)], 'condition-remove-b1-0', 'condition-remove-b1-0', [ifBlock(DAYS.slice(1))]],
  ['condition of a Loop', [loop(DAYS)], 'condition-remove-b1-0', 'condition-remove-b1-0', [loop(DAYS.slice(1))]],
  ['empty branch', [parallel(4)], 'parallel-branch-remove-b1-0', 'parallel-branch-remove-b1-0', [parallel(3)]],
  [
    'form field',
    [askMe(field('a'), field('b'))],
    'step-config-q1-field-0-remove',
    'step-config-q1-field-0-remove',
    [askMe(field('b'))],
  ],
  [
    'option',
    [choice('Good', 'OK')],
    'step-config-q1-field-0-options-remove-0',
    'step-config-q1-field-0-options-remove-0',
    [choice('OK')],
  ],
])('a double click on the bin: %s removes one', async (_name, before, first, second, after) => {
  const steps = renderRecipe(before);
  if (first.startsWith('step-config-')) await press('step-setup-q1', 1);
  await press(first, 1);
  await press(second, 2);
  expect(steps()).toEqual(after);
  expect(requestConfirm).not.toHaveBeenCalled();
});

it.each([
  ['separate clicks', 1],
  ['the keyboard', 0],
])('%s can remove one step after another', async (_name, detail) => {
  const steps = renderRecipe([note('n1'), note('n2')]);
  await press('step-delete-n1', detail);
  await press('step-delete-n2', detail);
  expect(steps()).toEqual([]);
});
