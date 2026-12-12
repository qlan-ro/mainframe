/**
 * WaitConfig — amount + unit over a canonical `seconds` wire field, so what matters is the round
 * trip: what a given `seconds` displays as, and what an edit stores back.
 */
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WaitStep } from '../../contract';
import { WaitConfig } from '../WaitConfig';

function renderWait(seconds: number) {
  const onSeconds = vi.fn();
  function Host() {
    const [step, setStep] = useState<WaitStep>({ id: 'pause', kind: 'wait', seconds });
    return (
      <WaitConfig
        step={step}
        onChange={(next) => {
          setStep(next);
          onSeconds(next.seconds);
        }}
        testId="wait"
      />
    );
  }
  render(<Host />);
  return onSeconds;
}

const amount = () => screen.getByTestId('wait-amount');
const unit = () => screen.getByRole('button', { pressed: true }).textContent;

it.each([
  [7200, 2, 'hr'],
  [300, 5, 'min'],
  [90, 90, 'sec'],
  [0, null, 'sec'],
])('shows %i seconds as %s %s', (seconds, shown, shownUnit) => {
  renderWait(seconds);
  expect(amount()).toHaveValue(shown);
  expect(unit()).toBe(shownUnit);
});

it('keeps the unit across a clear-and-retype, and the amount across a unit change', async () => {
  const user = userEvent.setup();
  const onSeconds = renderWait(300);

  // Zero is left for validation to report, rather than clamped.
  await user.clear(amount());
  expect(onSeconds).toHaveBeenLastCalledWith(0);
  expect(unit()).toBe('min');
  await user.type(amount(), '2');
  expect(onSeconds).toHaveBeenLastCalledWith(120);

  await user.click(screen.getByTestId('wait-unit-hours'));
  expect(onSeconds).toHaveBeenLastCalledWith(7200);
  expect(amount()).toHaveValue(2);
});
