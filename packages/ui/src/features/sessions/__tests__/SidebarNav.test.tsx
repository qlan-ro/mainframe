/** The fixed rows above the projects, and what Home says is waiting. */
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { ConnectionStatusProvider } from '@/app/ConnectionStatusContext';
import { SidebarProvider } from '@/components/ui/sidebar';
import { useUiPrefs } from '@/store/ui-prefs';

const open = vi.hoisted(() => vi.fn());
vi.mock('../../projects/bot-directory', () => ({
  useOpenBot: () => open,
  useBotDirectory: () => ({ data: { bots: [{ chatId: 'home-chat' }] } }),
}));
vi.mock('../../needs-you/use-needs-you', () => ({ useNeedsYou: () => [{}, {}] }));
vi.mock('../new-thread/use-start-new-session', () => ({ useStartNewSession: () => vi.fn() }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (s: unknown) => unknown) => select({ threadListItem: { remoteId: 'home-chat' } }),
}));

import { SidebarNav } from '../SidebarNav';

const show = (state: 'connected' | 'disconnected') =>
  render(
    <ConnectionStatusProvider value={{ state, daemonStatus: '' }}>
      <SidebarProvider>
        <SidebarNav />
      </SidebarProvider>
    </ConnectionStatusProvider>,
  );

it('lists Home, Tasks and New session, in that order', () => {
  show('connected');
  const rows = screen.getAllByTestId(/^sidebar-action-/);
  expect(rows.map((row) => row.dataset.testid?.replace('sidebar-action-', ''))).toEqual([
    'home',
    'tasks',
    'new-thread',
  ]);
  expect(rows[0]).toHaveAttribute('data-active', 'true');
  fireEvent.click(rows[0]!);
  expect(open).toHaveBeenCalledExactlyOnceWith(MY_WORK);
  fireEvent.click(rows[1]!);
  expect(useUiPrefs.getState().sidebarView).toBe('tasks');
});

it.each([
  ['connected', 'Home2 waiting'],
  ['disconnected', 'Home'],
] as const)('counts what waits only on a worker it can reach: %s', (state, text) => {
  show(state);
  expect(screen.getByTestId('sidebar-action-home').textContent).toBe(text);
});
