import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SidebarProvider } from '@/components/ui/sidebar';
import { onSurfaceIntent } from '@/store/surface-intents';

vi.mock('../UpdateButton', () => ({ UpdateButton: () => null }));

import { SidebarToggle, TitleBar } from '../TitleBar';

it('keeps the sidebar switch before the menu, search and theme in both layouts', () => {
  const receive = vi.fn();
  const unsubscribe = onSurfaceIntent(receive);
  const change = vi.fn();
  const bar = (open: boolean) => (
    <SidebarProvider open={open} onOpenChange={change}>
      <TitleBar />
      <main>
        <SidebarToggle />
      </main>
    </SidebarProvider>
  );
  const labels = (part: HTMLElement) =>
    within(part)
      .getAllByRole('button')
      .map((button) => button.ariaLabel);
  const { rerender } = render(bar(true));
  expect(labels(screen.getByTestId('title-bar'))).toEqual([
    'Hide sidebar',
    'Automations, Setup Advisor and keyboard shortcuts',
    'Search',
    'Switch to dark',
  ]);
  expect(screen.getByTestId('title-bar-actions').parentElement).toHaveStyle({ paddingLeft: '84px' });
  expect(within(screen.getByRole('main')).queryByRole('button')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(receive).toHaveBeenCalledWith({ type: 'open-search-palette' });
  unsubscribe();
  fireEvent.click(screen.getByRole('button', { name: 'Hide sidebar' }));
  expect(change).toHaveBeenLastCalledWith(false);

  rerender(bar(false));
  expect(within(screen.getByTestId('title-bar')).queryByRole('button')).toBeNull();
  expect(labels(screen.getByRole('main'))).toEqual([
    'Show sidebar',
    'Automations, Setup Advisor and keyboard shortcuts',
    'Search',
    'Switch to dark',
  ]);
  const show = screen.getByRole('button', { name: 'Show sidebar' });
  expect(show.parentElement).toHaveStyle({ paddingLeft: '80px' });
  fireEvent.click(show);
  expect(change).toHaveBeenLastCalledWith(true);
});
