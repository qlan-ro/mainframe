import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { Sidebar, SidebarProvider, SidebarTrigger } from '..';

it('asks its caller to toggle on the trigger, not on ⌘B, and collapses only when the caller does', async () => {
  const user = userEvent.setup();
  const onOpenChange = vi.fn();
  const sidebar = (open: boolean) => (
    <SidebarProvider open={open} onOpenChange={onOpenChange}>
      <Sidebar data-testid="panel" />
      <SidebarTrigger />
    </SidebarProvider>
  );
  const { rerender } = render(sidebar(true));
  const panel = screen.getByTestId('panel');

  // The chord belongs to the shortcut registry: answering it here too would toggle twice.
  await user.keyboard('{Meta>}b{/Meta}');
  expect(onOpenChange).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Toggle Sidebar' }));
  expect(onOpenChange.mock.calls).toEqual([[false]]);
  expect(panel).toHaveAttribute('data-state', 'expanded');
  // Descendants style themselves off the collapse mode, so it is there only while collapsed.
  expect(panel).toHaveAttribute('data-collapsible', '');
  expect(panel.style.width).toBe('var(--sidebar-width)');

  rerender(sidebar(false));
  expect(panel).toHaveAttribute('data-state', 'collapsed');
  expect(panel).toHaveAttribute('data-collapsible', 'offcanvas');
  expect(panel.style.width).toBe('0px');
  await user.click(screen.getByRole('button', { name: 'Toggle Sidebar' }));
  expect(onOpenChange).toHaveBeenLastCalledWith(true);
});
