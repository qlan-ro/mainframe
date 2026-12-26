/**
 * TokenPicker — the grouped-by-source token menu. The caller only ever passes the current
 * `scopeAt(...)` result, so scoping is not this component's job.
 */
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { TokenDescriptor } from '../../domain/tokens';
import { TokenPicker } from '../TokenPicker';

const TODAY: TokenDescriptor = {
  ref: { stepId: 'builtin', output: 'today' },
  label: 'Today',
  type: 'date',
  sourceKind: 'builtin',
  source: 'Built-in',
};
const AGENT_RESULT: TokenDescriptor = {
  ref: { stepId: 'pick-feature', output: 'result' },
  label: 'Result',
  type: 'text',
  sourceKind: 'agent',
  source: 'Ask agent',
  description: "The agent's full final reply, as plain text.",
};
const PR_TOKEN: TokenDescriptor = {
  ref: { stepId: 'open-pr', output: 'prUrl' },
  label: 'PR',
  type: 'object',
  sourceKind: 'action',
  source: 'Create a pull request',
  fields: ['url', 'number'],
};

it('is disabled until something is in scope, then groups tokens by source and inserts the picked one', async () => {
  const user = userEvent.setup();
  const onInsert = vi.fn();
  const picker = (tokens: TokenDescriptor[]) => <TokenPicker tokens={tokens} onInsert={onInsert} testId="picker" />;
  const { rerender } = render(picker([]), { wrapper: TooltipProvider });
  expect(screen.getByTestId('picker')).toHaveAccessibleDescription('No earlier step gives a value yet');
  await user.click(screen.getByTestId('picker'));
  expect(screen.queryByRole('menu')).toBeNull();

  rerender(picker([TODAY, AGENT_RESULT]));
  await user.click(screen.getByTestId('picker'));
  expect(screen.getAllByRole('group').map((g) => g.textContent)).toEqual(['Built-inTodaydate', 'Ask agentResulttext']);

  // Only a token with a description carries a hint.
  await user.hover(screen.getByTestId('picker-option-pick-feature-result'));
  expect(await screen.findByRole('tooltip')).toHaveTextContent(AGENT_RESULT.description!);
  await user.hover(screen.getByTestId('picker-option-builtin-today'));
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

  await user.click(screen.getByTestId('picker-option-builtin-today'));
  expect(onInsert).toHaveBeenCalledExactlyOnceWith({ stepId: 'builtin', output: 'today' });
  expect(screen.queryByTestId('picker-menu')).not.toBeInTheDocument();
});

it('expands an object token to its fields, and a field pick inserts a ref carrying that field', async () => {
  const user = userEvent.setup();
  const onInsert = vi.fn();
  render(<TokenPicker tokens={[PR_TOKEN]} onInsert={onInsert} testId="picker" />, { wrapper: TooltipProvider });

  await user.click(screen.getByTestId('picker'));
  await user.click(screen.getByTestId('picker-option-open-pr-prUrl'));
  expect(onInsert).not.toHaveBeenCalled();
  expect(screen.getByTestId('picker-option-open-pr-prUrl-number')).toBeInTheDocument();

  await user.click(screen.getByTestId('picker-option-open-pr-prUrl-url'));
  expect(onInsert).toHaveBeenCalledExactlyOnceWith({ stepId: 'open-pr', output: 'prUrl', field: 'url' });
});
