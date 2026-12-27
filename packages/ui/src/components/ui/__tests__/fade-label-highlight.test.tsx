import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { Command, CommandInput, CommandItem, CommandList } from '../command';
import { FadeLabel } from '../fade-label';
import { Hint } from '../hint';

const tooltip = () => screen.queryByRole('tooltip');

afterEach(() => vi.restoreAllMocks());

it('opens the cut-off name of the row the arrow keys highlight in a list with a search field', async () => {
  const user = userEvent.setup();
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(50);
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(100);
  render(
    <Command>
      <CommandInput />
      <CommandList>
        {['reconcile-november-export', 'review-the-december-invoices'].map((name) => (
          <CommandItem key={name}>
            <FadeLabel>{name}</FadeLabel>
            <FadeLabel>What it does</FadeLabel>
          </CommandItem>
        ))}
      </CommandList>
    </Command>,
  );
  await user.click(screen.getByRole('combobox'));
  expect(tooltip()).toBeNull();
  await user.keyboard('{ArrowDown}');
  expect(tooltip()).toHaveTextContent('review-the-december-invoices');
  await user.keyboard('{ArrowUp}');
  expect(tooltip()).toHaveTextContent('reconcile-november-export');
  expect(screen.getByRole('combobox')).toHaveFocus();
  await user.keyboard('re');
  expect(tooltip()).toBeNull();
});

it.each([
  ['Start storybook-preview', 'storybook-preview', 'Start storybook-preview'],
  ['Branch and worktree', 'fix/checkout-totals', 'fix/checkout-totals Branch and worktree'],
])('opens one tooltip for a control labelled "%s" whose name is cut off', async (label, name, text) => {
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(200);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(100);
  const user = userEvent.setup();
  render(
    <Hint label={label}>
      <button>
        <FadeLabel>{name}</FadeLabel>
      </button>
    </Hint>,
  );
  await user.hover(screen.getByText(name));
  await screen.findAllByRole('tooltip');
  expect(screen.getAllByRole('tooltip').map((tip) => tip.textContent)).toEqual([text]);
});

it('fades a cut-off name inside a part that passes its own ref, as a dialog description does', () => {
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(200);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(100);
  const outer = createRef<HTMLSpanElement>();
  render(<FadeLabel ref={outer}>fix/checkout-totals</FadeLabel>);
  expect(outer.current).toBe(screen.getByText('fix/checkout-totals'));
  expect(outer.current).toHaveAttribute('data-truncated');
});
