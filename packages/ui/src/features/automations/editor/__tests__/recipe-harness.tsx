import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { ActionCatalogEntry, AutomationStep } from '../../contract';
import type { TokenDescriptor } from '../../domain/tokens';
import type { ValidationIssue } from '../../domain/validate';
import { Recipe } from '../Recipe';

export const TODAY: TokenDescriptor = {
  ref: { stepId: 'builtin', output: 'today' },
  label: 'Today',
  type: 'date',
  sourceKind: 'builtin',
  source: 'Built-in',
};

export const action = (id: string, title: string, idempotent?: boolean): ActionCatalogEntry => ({
  id,
  title,
  group: 'builtin',
  auth: 'none',
  paramsSchema: {},
  outputs: [],
  idempotent,
});

interface RecipeOptions {
  tokens?: TokenDescriptor[];
  catalog?: ActionCatalogEntry[];
  issues?: ValidationIssue[];
}

/** Renders a recipe that feeds every edit back in, as the editor does. The returned getter reads the steps as they now stand. */
export function renderRecipe(initial: AutomationStep[], options: RecipeOptions = {}): () => AutomationStep[] {
  let current = initial;
  function Host() {
    const [steps, setSteps] = useState(initial);
    return (
      <Recipe
        steps={steps}
        onChange={(next) => {
          current = next;
          setSteps(next);
        }}
        tokens={options.tokens ?? [TODAY]}
        catalog={options.catalog ?? []}
        issues={options.issues ?? []}
        testId="root"
      />
    );
  }
  render(<Host />);
  for (const step of initial) expand(step);
  function expand(step: AutomationStep) {
    const nested =
      step.kind === 'if'
        ? [...step.then, ...step.otherwise]
        : step.kind === 'parallel'
          ? step.branches.flat()
          : 'steps' in step
            ? step.steps
            : null;
    if (!nested) return;
    fireEvent.click(screen.getByTestId('automations-step-setup-' + step.id));
    nested.forEach(expand);
  }
  return () => current;
}

export async function click(testId: string) {
  if (testId.startsWith('automations-step-delete-'))
    await userEvent.click(screen.getByTestId(testId.replace('delete', 'menu')));
  if (testId.startsWith('automations-editor-project-'))
    await userEvent.click(screen.getByTestId('automations-editor-project'));
  await userEvent.click(screen.getByTestId(testId));
}
