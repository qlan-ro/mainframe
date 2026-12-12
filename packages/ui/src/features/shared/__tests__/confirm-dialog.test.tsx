import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ConfirmDialog } from '../ConfirmDialog';

it('routes confirm and cancel to their own handlers only, with no checkbox unless asked for one', async () => {
  const user = userEvent.setup();
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(<ConfirmDialog open title="Delete session?" onConfirm={onConfirm} onCancel={onCancel} />);
  expect(screen.queryByTestId('confirm-dialog-suppress')).toBeNull();

  await user.click(screen.getByTestId('confirm-dialog-confirm'));
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(onCancel).not.toHaveBeenCalled();

  await user.click(screen.getByTestId('confirm-dialog-cancel'));
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(onCancel).toHaveBeenCalledTimes(1);
});

it.each([true, false])('labels the suppress checkbox and reports it turning %s', async (next) => {
  const onChange = vi.fn();
  const suppress = { label: "Don't warn again", checked: !next, onChange };
  render(<ConfirmDialog open title="Change model?" onConfirm={vi.fn()} onCancel={vi.fn()} suppress={suppress} />);

  await userEvent.setup().click(screen.getByLabelText("Don't warn again"));
  expect(onChange).toHaveBeenCalledExactlyOnceWith(next);
});
