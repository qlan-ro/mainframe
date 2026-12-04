import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SidebarProvider } from '@/components/ui/sidebar';
import { onSurfaceIntent } from '@/store/surface-intents';
import { ShowSidebar, TitleBar } from '../TitleBar';

it('puts Chat and Workspace before Search after the traffic lights', () => {
  const receive = vi.fn();
  const unsubscribe = onSurfaceIntent(receive);
  try {
    render(
      <SidebarProvider open>
        <TitleBar />
      </SidebarProvider>,
    );
    const header = screen.getByTestId('title-bar');
    const buttons = within(header).getAllByRole('button');
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual(['Chat', 'Workspace', 'Search']);
    expect(screen.getByTestId('title-bar-actions').parentElement).toHaveStyle({ paddingLeft: '80px' });
    fireEvent.click(within(header).getByRole('button', { name: 'Search' }));
    expect(receive).toHaveBeenCalledWith({ type: 'open-search-palette' });
  } finally {
    unsubscribe();
  }
});

it('hides title controls and lets the pane reopen the collapsed list', () => {
  const change = vi.fn();
  render(
    <SidebarProvider open={false} onOpenChange={change}>
      <TitleBar />
      <ShowSidebar />
    </SidebarProvider>,
  );
  expect(screen.queryByTestId('title-bar-actions')).toBeNull();
  const button = screen.getByRole('button', { name: 'Show sidebar' });
  expect(button.parentElement).toHaveStyle({ paddingLeft: '25px' });
  fireEvent.click(button);
  expect(change).toHaveBeenCalledWith(true);
});
