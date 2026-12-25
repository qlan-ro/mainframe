import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { Button } from '../button';
it('explains why a button cannot submit on focus and on press', async () => {
  const user = userEvent.setup();
  const submit = vi.fn((e) => e.preventDefault());
  render(
    <form onSubmit={submit}>
      <Button type="submit" disabledReason="Choose a project first">
        Add client
      </Button>
    </form>,
  );
  const button = screen.getByRole('button');
  await user.tab();
  expect(button).toHaveAccessibleDescription('Choose a project first');
  await user.keyboard('{Enter} ');
  await user.click(button);
  expect(screen.getByRole('tooltip')).toHaveTextContent('Choose a project first');
  expect(submit).not.toHaveBeenCalled();
});

it('blocks repeat presses while saving and lets the user retry a failure', async () => {
  const user = userEvent.setup();
  const click = vi.fn();
  const { rerender } = render(
    <Button busy onClick={click}>
      Save
    </Button>,
  );
  const button = screen.getByRole('button', { name: 'Save', busy: true });
  await user.click(button);
  expect(click).not.toHaveBeenCalled();
  rerender(
    <Button error="Connection lost" onClick={click}>
      Save
    </Button>,
  );
  expect(screen.getByRole('alert')).toHaveTextContent('Connection lost');
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(click).toHaveBeenCalledOnce();
  rerender(<Button saved>Save</Button>);
  expect(screen.getByRole('button', { name: 'Saved' })).toBeInTheDocument();
});
