/** What the leaf panes share: the "More options" disclosure with the keep-going switch, and the notify message. */
import { useState, type ReactElement } from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ACTION_CATALOG_FIXTURE } from '../../fixtures/action-catalog';
import type { AskMeStep, NotifyStep, RunActionStep } from '../../contract';
import { ActionConfig } from '../ActionConfig';
import { AskMeConfig } from '../AskMeConfig';
import { NotifyConfig } from '../NotifyConfig';

type SharedStep = RunActionStep | AskMeStep | NotifyStep;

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
    if (step.kind === 'run_action') return <ActionConfig {...props} step={step} catalog={ACTION_CATALOG_FIXTURE} />;
    if (step.kind === 'ask_me') return <AskMeConfig {...props} step={step} />;
    return <NotifyConfig {...props} step={step} />;
  }
  render(<Pane />);
  return onChange;
}

it.each<[SharedStep['kind'], SharedStep]>([
  ['run_action', { id: 'a', kind: 'run_action', actionId: 'files.read', params: {} }],
  ['ask_me', { id: 'a', kind: 'ask_me', title: 'Check-in', fields: [] }],
  ['notify', { id: 'a', kind: 'notify', message: [] }],
])('%s keeps "Keep going" under More options, off until switched on', async (_kind, step) => {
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
