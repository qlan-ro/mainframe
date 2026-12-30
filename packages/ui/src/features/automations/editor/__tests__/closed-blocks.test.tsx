/** What a step or block still says while it is closed. */
import { fireEvent, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { AutomationStep } from '../../contract';
import type { ValidationIssue } from '../../domain/validate';
import { renderRecipe } from './recipe-harness';

const notify = (id: string): AutomationStep => ({ id, kind: 'notify', message: [] });
const INNER: AutomationStep = { id: 'inner', kind: 'retry', maxAttempts: 2, steps: [notify('deep')] };
const BLOCK: AutomationStep = {
  id: 'b1',
  kind: 'if',
  match: 'all',
  conditions: [{ token: { stepId: 'builtin', output: 'today' }, comparator: 'is', value: '2026-12-24' }],
  then: [notify('n1'), INNER],
  otherwise: [],
};
const issue = (stepId: string, level: ValidationIssue['level']): ValidationIssue => ({ stepId, level, msg: 'Fix it.' });

function close(issues: ValidationIssue[] = []) {
  renderRecipe([BLOCK], { issues });
  fireEvent.click(screen.getByTestId('automations-step-setup-b1'));
  return screen.getByTestId('automations-step-b1');
}

it('says its condition and how many steps it holds', () => {
  const block = close();
  expect(block).toHaveTextContent('Today');
  expect(block).toHaveTextContent('2026-12-24');
  expect(block).toHaveTextContent('2 steps');
  expect(block).not.toHaveTextContent('inside');
});

it.each<[string, ValidationIssue[], string]>([
  ['errors at any depth', [issue('n1', 'error'), issue('deep', 'error'), issue('n1', 'warning')], '2 to fix inside'],
  ['only warnings', [issue('deep', 'warning')], '1 to check inside'],
])('counts %s among the steps it hides', (_name, issues, text) => {
  expect(close(issues)).toHaveTextContent(text);
  fireEvent.click(screen.getByTestId('automations-step-setup-b1'));
  expect(screen.queryByTestId('automations-step-inside-b1')).not.toBeInTheDocument();
});

it('shows a value inside a closed step’s text by its name, not as typed', () => {
  renderRecipe([{ id: 'a1', kind: 'ask_agent', prompt: ['Report for ${today} and $nothing'] } as AutomationStep]);
  expect(screen.getByTestId('automations-step-a1')).toHaveTextContent('Report for Today and $nothing');
});
