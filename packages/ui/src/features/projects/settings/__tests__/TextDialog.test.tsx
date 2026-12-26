import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TextDialog } from '../TextDialog';

it('replaces a failed save with the reason the edited text cannot be saved', async () => {
  render(
    <TextDialog
      title="Memory"
      description="Private notes"
      value=""
      maxBytes={4}
      testId="memory"
      save={vi.fn().mockRejectedValue(new Error('Offline'))}
      close={vi.fn()}
    />,
  );
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: 'note' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Offline')).toBeVisible();
  fireEvent.change(input, { target: { value: 'notes' } });
  expect(screen.queryByText('Offline')).toBeNull();
  expect(screen.getByText(/Too long to save/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
});
