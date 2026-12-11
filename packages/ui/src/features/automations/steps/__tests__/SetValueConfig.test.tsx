/** SetValueConfig — the `set_variable` pane: the name later steps type as `$name`, and its value. */
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SetVariableStep } from '../../contract';
import type { TokenDescriptor } from '../../domain/tokens';
import { SetValueConfig } from '../SetValueConfig';

const HEADLINE: TokenDescriptor = {
  ref: { stepId: 'v0', output: 'value' },
  label: 'headline',
  type: 'text',
  sourceKind: 'variable',
  source: 'Set value',
};

function renderPane(name: string, tokens: TokenDescriptor[] = []) {
  const step: SetVariableStep = { id: 'v1', kind: 'set_variable', name, value: [''] };
  const onChange = vi.fn();
  function Pane() {
    const [current, setCurrent] = useState(step);
    return (
      <SetValueConfig
        step={current}
        tokens={tokens}
        testId="cfg"
        onChange={(next) => {
          setCurrent(next);
          onChange(next);
        }}
      />
    );
  }
  render(<Pane />);
  return { step, onChange, nameInput: screen.getByTestId('cfg-name') };
}

it('shows the $name later steps will type, and visiting the field without a change edits nothing', async () => {
  const user = userEvent.setup();
  const { onChange, nameInput } = renderPane('headline');
  expect(nameInput).toHaveValue('headline');
  await user.click(nameInput);
  await user.tab();
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByTestId('cfg-reference')).toHaveTextContent('Later steps use $headline.');
});

it.each(['{Enter}', '{Tab}'])('commits a typed name once, on %s and not before', async (key) => {
  const user = userEvent.setup();
  const { step, onChange, nameInput } = renderPane('');
  expect(screen.getByTestId('cfg-reference').textContent).toBe('Name it to use it in later steps.');
  await user.type(nameInput, 'headline');
  expect(onChange).not.toHaveBeenCalled();
  await user.keyboard(key);
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...step, name: 'headline' });
});

it.each([
  [
    'that cannot be typed as $name',
    'Head Line',
    'Use lowercase letters, numbers and underscores for a value name, starting with a letter.',
  ],
  ['that is empty', '', 'Give this value a name.'],
  ['already in scope', 'headline', 'Another value in this automation is already called $headline'],
])('refuses a name %s until it is fixed', async (_why, typed, message) => {
  const user = userEvent.setup();
  const { step, onChange, nameInput } = renderPane('draft', [HEADLINE]);
  await user.clear(nameInput);
  await user.keyboard(`${typed}{Enter}`);
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByTestId('cfg-name-error')).toHaveTextContent(message);

  await user.clear(nameInput);
  await user.keyboard('subtitle{Enter}');
  expect(screen.queryByTestId('cfg-name-error')).not.toBeInTheDocument();
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...step, name: 'subtitle' });
});

it('builds the value from typed text and values in scope', async () => {
  const user = userEvent.setup();
  const { step, onChange } = renderPane('summary', [HEADLINE]);
  await user.type(screen.getByTestId('cfg-value'), 'Today: ');
  await user.click(screen.getByTestId('cfg-value-var-picker'));
  await user.click(screen.getByTestId('cfg-value-var-picker-option-headline'));
  expect(onChange).toHaveBeenLastCalledWith({ ...step, value: ['Today: $headline'] });
});
