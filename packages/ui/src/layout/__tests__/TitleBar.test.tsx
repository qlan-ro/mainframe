import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SidebarProvider } from '@/components/ui/sidebar';
import { ShowSidebar, TitleBar } from '../TitleBar';

it('reserves the traffic lights before the expanded usage capsule', () => {
  render(
    <SidebarProvider open>
      <TitleBar />
    </SidebarProvider>,
  );
  expect(screen.getByTestId('title-bar')).toHaveAttribute('data-drag-region');
  expect(screen.getByTestId('usage-capsule').parentElement).toHaveStyle({ paddingLeft: '80px' });
});

it('hides usage and lets the pane reopen the collapsed list', () => {
  const change = vi.fn();
  render(
    <SidebarProvider open={false} onOpenChange={change}>
      <TitleBar />
      <ShowSidebar />
    </SidebarProvider>,
  );
  expect(screen.queryByTestId('usage-capsule')).toBeNull();
  const button = screen.getByRole('button', { name: 'Show sidebar' });
  expect(button.parentElement).toHaveStyle({ paddingLeft: '25px' });
  fireEvent.click(button);
  expect(change).toHaveBeenCalledWith(true);
});
