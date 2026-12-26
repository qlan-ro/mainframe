import type { ReactNode } from 'react';
import { act, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { compile } from 'tailwindcss';
import { afterEach, expect, it, vi } from 'vitest';
import { Button, RowActions } from '../button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../dropdown-menu';
import { Hint } from '../hint';

afterEach(() => vi.useRealTimers());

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

it('keeps the keyboard on the button while it works, fails, saves and has nothing left to do', async () => {
  const user = userEvent.setup();
  const save = vi.fn();
  const { rerender } = render(<Button onClick={save}>Save</Button>);
  await user.tab();
  const button = screen.getByRole('button');
  await user.keyboard('{Enter}');
  expect(save).toHaveBeenCalledOnce();
  const steps = [
    { busy: true },
    { error: 'Offline' },
    { busy: true },
    { saved: true },
    { disabledReason: 'No changes' },
    {},
  ];
  for (const step of steps) {
    rerender(
      <Button onClick={save} {...step}>
        Save
      </Button>,
    );
    expect(button, JSON.stringify(step)).toHaveFocus();
    if (step.busy || step.disabledReason) await user.keyboard('{Enter} ');
  }
  expect(save).toHaveBeenCalledOnce();
  await user.keyboard('{Enter}');
  expect(save).toHaveBeenCalledTimes(2);
});

it('says Saved for a moment, then reads as before', () => {
  vi.useFakeTimers();
  const { rerender } = render(<Button saved>Save</Button>);
  expect(screen.getByRole('button')).toHaveTextContent('Saved');
  act(() => vi.advanceTimersByTime(1600));
  expect(screen.getByRole('button')).toHaveTextContent(/^Save$/);
  rerender(<Button>Save</Button>);
  rerender(<Button saved>Save</Button>);
  expect(screen.getByRole('button')).toHaveTextContent('Saved');
});

it('opens the reason after resting on the button, and closes it on leaving', async () => {
  const user = userEvent.setup();
  render(<Button disabledReason="Choose a project first">Add client</Button>);
  await user.hover(screen.getByRole('button'));
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Choose a project first');
  for (const x of [400, 500]) await user.pointer({ target: document.body, coords: { x, y: 500 } });
  expect(screen.queryByRole('tooltip')).toBeNull();
});

it('shows one label on a hinted button: its reason while blocked, its name after', async () => {
  const user = userEvent.setup();
  const toolbar = (disabledReason?: string) => (
    <Hint label="Add an external client">
      <Button disabledReason={disabledReason}>Add</Button>
    </Hint>
  );
  const { rerender } = render(toolbar('Choose a project first'));
  await user.tab();
  expect(screen.getByRole('tooltip')).toHaveTextContent('Choose a project first');
  expect(screen.getByRole('button')).toHaveAccessibleDescription('Choose a project first');
  await user.click(screen.getByRole('button'));
  expect(screen.getByRole('tooltip')).toHaveTextContent('Choose a project first');
  rerender(toolbar());
  expect(screen.getByRole('button')).toHaveFocus();
  expect(screen.getByRole('tooltip')).toHaveTextContent('Add an external client');
});

it.each([{ busy: true }, { disabledReason: 'No branches yet' }])(
  'keeps a menu closed while its button has %o',
  async (state) => {
    const user = userEvent.setup();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button {...state}>Branch</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>main</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    await user.click(screen.getByRole('button'));
    await user.keyboard('{Enter} {ArrowDown}');
    expect(screen.queryByRole('menu')).toBeNull();
  },
);

it('keeps row actions in view while one is open, working or failed', async () => {
  const actions = (content: ReactNode) => <RowActions data-testid="actions">{content}</RowActions>;
  const { rerender } = render(actions(<Button>Edit</Button>));
  const row = screen.getByTestId('actions');
  const sheet = document.createElement('style');
  const { build } = await compile('@tailwind utilities;');
  // jsdom has no pointer, so the rule that hides them at rest is applied without its media query.
  sheet.textContent = build([...row.classList, 'opacity-0']);
  row.classList.add('opacity-0');
  document.head.append(sheet);
  expect(row).toHaveStyle({ opacity: '0' });
  for (const state of [{ busy: true }, { error: 'Offline' }, { 'data-state': 'open' }]) {
    rerender(actions(<Button {...state}>Edit</Button>));
    expect(row, JSON.stringify(state)).toHaveStyle({ opacity: '1' });
  }
  sheet.remove();
});
