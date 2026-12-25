import { act, fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { requestConfirm } from '@/lib/confirm-bridge';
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

it('ignores the second click of the double click that opened it', () => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(<ConfirmDialog open title="Remove this block?" onConfirm={onConfirm} onCancel={onCancel} />);
  for (const button of ['confirm', 'cancel'])
    fireEvent.click(screen.getByTestId(`confirm-dialog-${button}`), { detail: 2 });
  expect(onConfirm).not.toHaveBeenCalled();
  expect(onCancel).not.toHaveBeenCalled();

  fireEvent.click(screen.getByTestId('confirm-dialog-confirm'), { detail: 0 });
  expect(onConfirm).toHaveBeenCalledOnce();
});

it.each([true, false])('labels the suppress checkbox and reports it turning %s', async (next) => {
  const onChange = vi.fn();
  const suppress = { label: "Don't warn again", checked: !next, onChange };
  render(<ConfirmDialog open title="Change model?" onConfirm={vi.fn()} onCancel={vi.fn()} suppress={suppress} />);

  await userEvent.setup().click(screen.getByLabelText("Don't warn again"));
  expect(onChange).toHaveBeenCalledExactlyOnceWith(next);
});

it('waits for the action, keeps the question on failure and resolves only after retry', async () => {
  const user = userEvent.setup();
  let reject!: (error: Error) => void;
  const first = new Promise<void>((_, fail) => {
    reject = fail;
  });
  const action = vi.fn().mockReturnValueOnce(first).mockResolvedValue(undefined);
  render(<ConfirmDialogHost />);
  let result!: Promise<boolean>;
  act(() => {
    result = requestConfirm({
      title: 'Remove project?',
      name: 'ledger',
      action,
      pendingLabel: 'Removing…',
      confirmLabel: 'Remove project',
    });
  });
  expect(screen.getByText('ledger')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Remove project' }));
  await user.keyboard('{Escape}');
  expect(screen.getByRole('button', { name: 'Removing…' })).toBeDisabled();
  reject(new Error('Session is running.'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Session is running.');
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  await expect(result).resolves.toBe(true);
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it('keeps the replacement question open when a displaced action finishes', async () => {
  const user = userEvent.setup();
  let finish!: () => void;
  const action = () =>
    new Promise<void>((resolve) => {
      finish = resolve;
    });
  render(<ConfirmDialogHost />);
  let first!: Promise<boolean>;
  let next!: Promise<boolean>;
  act(() => {
    first = requestConfirm({ title: 'Remove project?', action });
  });
  await user.click(screen.getByRole('button', { name: 'Confirm' }));
  act(() => {
    next = requestConfirm({ title: 'Delete branch?' });
  });
  await expect(first).resolves.toBe(false);
  await act(async () => finish());
  expect(screen.getByRole('alertdialog', { name: 'Delete branch?' })).toBeVisible();
  await user.keyboard('{Escape}');
  await expect(next).resolves.toBe(false);
});
