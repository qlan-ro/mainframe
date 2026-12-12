import { render, screen } from '@testing-library/react';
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
  return () => current;
}

export const click = (testId: string) => userEvent.click(screen.getByTestId(testId));
