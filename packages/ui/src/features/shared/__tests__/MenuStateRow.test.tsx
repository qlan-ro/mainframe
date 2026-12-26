import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { MenuStateRow } from '../MenuStateRow';

afterEach(() => void vi.useRealTimers());

it('becomes a menu row that retries after ten seconds, and keeps the menu open', () => {
  vi.useFakeTimers();
  const retry = vi.fn();
  render(
    <DropdownMenu open>
      <DropdownMenuTrigger>Add</DropdownMenuTrigger>
      <DropdownMenuContent>
        <MenuStateRow state="loading" message="Loading bots…" onRetry={retry} testId="bots-retry" />
      </DropdownMenuContent>
    </DropdownMenu>,
  );
  expect(screen.queryByRole('menuitem')).toBeNull();
  act(() => void vi.advanceTimersByTime(10_000));
  expect(screen.getByRole('menuitem')).toHaveTextContent('Still loading bots… 10 s');
  fireEvent.click(screen.getByRole('menuitem'));
  expect(retry).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('menu')).toBeVisible();
});
