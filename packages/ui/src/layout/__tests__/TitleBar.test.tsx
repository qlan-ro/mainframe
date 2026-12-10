import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SidebarProvider } from '@/components/ui/sidebar';
import { onSurfaceIntent } from '@/store/surface-intents';
import { ShowSidebar, TitleBar } from '../TitleBar';

it('leads with Chat, Workspace and Search after the traffic lights, or with Show sidebar once collapsed', () => {
  const receive = vi.fn();
  const unsubscribe = onSurfaceIntent(receive);
  const change = vi.fn();
  const bar = (open: boolean) => (
    <SidebarProvider open={open} onOpenChange={change}>
      <TitleBar />
      <ShowSidebar />
    </SidebarProvider>
  );
  const { rerender } = render(bar(true));
  const buttons = within(screen.getByTestId('title-bar')).getAllByRole('button');
  expect(buttons.map((button) => button.ariaLabel)).toEqual(['Chat', 'Workspace', 'Search']);
  expect(screen.getByTestId('title-bar-actions').parentElement).toHaveStyle({ paddingLeft: '80px' });
  expect(screen.queryByRole('button', { name: 'Show sidebar' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(receive).toHaveBeenCalledWith({ type: 'open-search-palette' });
  unsubscribe();

  rerender(bar(false));
  expect(screen.queryByTestId('title-bar-actions')).toBeNull();
  const show = screen.getByRole('button', { name: 'Show sidebar' });
  expect(show.parentElement).toHaveStyle({ paddingLeft: '25px' });
  fireEvent.click(show);
  expect(change).toHaveBeenCalledWith(true);
});
