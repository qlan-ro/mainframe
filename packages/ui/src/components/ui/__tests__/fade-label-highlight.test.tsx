import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { Command, CommandInput, CommandItem, CommandList } from '../command';
import { FadeLabel } from '../fade-label';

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
