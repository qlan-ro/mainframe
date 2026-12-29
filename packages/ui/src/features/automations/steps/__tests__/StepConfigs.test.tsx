/** The "More options" of an action, and the message of a notification. */
import { useState, type ReactElement } from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ACTION_CATALOG_FIXTURE } from '../../fixtures/action-catalog';
import type { NotifyStep, RunActionStep } from '../../contract';
import { ActionConfig } from '../ActionConfig';
import { NotifyConfig } from '../NotifyConfig';

type SharedStep = RunActionStep | NotifyStep;

function renderPane(initial: SharedStep) {
  const onChange = vi.fn();
  function Pane(): ReactElement {
    const [step, setStep] = useState(initial);
    const props = {
      onChange: (next: SharedStep) => {
        setStep(next);
        onChange(next);
      },
      tokens: [],
      testId: 'cfg',
    };
    if (step.kind === 'run_action')
      return (
        <ActionConfig {...props} step={step} catalog={ACTION_CATALOG_FIXTURE} onReplace={vi.fn()} inLoop={false} />
      );
    return <NotifyConfig {...props} step={step} />;
  }
  render(<Pane />);
  return onChange;
}

it('an action keeps "Keep going" under More options, off until switched on', async () => {
  const step: RunActionStep = { id: 'a', kind: 'run_action', actionId: 'files.read', params: {} };
  const user = userEvent.setup();
  const onChange = renderPane(step);
  const more = screen.getByRole('button', { name: 'More options', expanded: false });
  expect(screen.queryByTestId('cfg-keepgoing')).not.toBeInTheDocument();

  await user.click(more);
  expect(more).toHaveAttribute('aria-expanded', 'true');
  const keepGoing = screen.getByRole('switch', { name: 'Keep going if this step fails' });
  expect(keepGoing).not.toBeChecked();
  await user.click(keepGoing);
  expect(onChange).toHaveBeenLastCalledWith({ ...step, keepGoing: true });
  expect(keepGoing).toBeChecked();

  await user.click(more);
  expect(screen.queryByTestId('cfg-keepgoing')).not.toBeInTheDocument();
});

it('notify writes its message and says links are added automatically', async () => {
  const step: NotifyStep = { id: 'a', kind: 'notify', message: [] };
  const onChange = renderPane(step);
  await userEvent.type(screen.getByTestId('cfg-message'), 'Ready to review');
  expect(onChange).toHaveBeenLastCalledWith({ ...step, message: ['Ready to review'] });
  expect(screen.getByText(/links to the run/i)).toBeInTheDocument();
});
