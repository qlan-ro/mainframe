import React from 'react';
import { fireEvent, render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SessionsHome, type SessionsHomeProps } from '../SessionsHome';

const renderSession = vi.hoisted(() => vi.fn());

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = () => null;
  return {
    Search: Icon,
    Plus: Icon,
    PlayCircle: Icon,
    Archive: Icon,
    FileText: Icon,
    ChevronDown: Icon,
    ChevronRight: Icon,
    ListChecks: Icon,
  };
});
vi.mock('../../SessionRow', () => ({
  SessionRow: ({ session, onPress }: { session: { id: string; title: string }; onPress: () => void }) => {
    renderSession(session.id);
    return <button onClick={onPress}>{session.title}</button>;
  },
}));
vi.mock('../../ui/nav-bar', () => ({ NavBar: () => null }));
vi.mock('../../ui/group', () => ({
  Divider: () => null,
  Group: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));
vi.mock('../../ui/menu', () => ({ Menu: () => null }));
vi.mock('../../daemon/DaemonSelectorCard', () => ({ DaemonSelectorCard: () => null }));
vi.mock('react-native', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  RefreshControl: () => null,
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0 }) }));

const parent = { id: 'parent', title: 'Inventory', adapter: 'claude', time: 'now', taskCount: 1 };
const task = {
  id: 'task',
  title: 'Recount',
  adapter: 'claude',
  time: 'now',
  relation: 'task' as const,
  parentId: 'parent',
};
const recent = { id: 'recent', title: 'Restock', adapter: 'claude', time: '1m' };
const props: SessionsHomeProps = {
  activeSessions: [parent, task],
  recentSessions: [recent],
  projectFilters: ['All'],
  activeFilter: 'All',
  onFilterChange: vi.fn(),
  search: '',
  onSearchChange: vi.fn(),
  refreshing: false,
  onRefresh: vi.fn(),
  onSessionPress: vi.fn(),
  onArchive: vi.fn(),
  onOpenSandbox: vi.fn(),
  onNewSession: vi.fn(),
  canCreate: false,
};

it('updates the changed session and reuses an equivalent unrelated row', () => {
  const screen = render(<SessionsHome {...props} />);
  renderSession.mockClear();
  screen.rerender(
    <SessionsHome
      {...props}
      activeSessions={[{ ...parent, title: 'Updated inventory' }, task]}
      recentSessions={[{ ...recent }]}
    />,
  );

  expect(screen.getByText('Updated inventory')).toBeTruthy();
  expect(renderSession.mock.calls).toEqual([['parent']]);
});

it('preserves task disclosure and shows matching task rows while searching', () => {
  const screen = render(<SessionsHome {...props} />);
  expect(screen.queryByText('Recount')).toBeNull();
  fireEvent.click(screen.getByTestId('session-tasks-toggle-parent'));
  fireEvent.click(screen.getByText('Recount'));
  expect(props.onSessionPress).toHaveBeenCalledWith('task');
  fireEvent.click(screen.getByTestId('session-tasks-toggle-parent'));
  screen.rerender(<SessionsHome {...props} search="Recount" />);
  expect(screen.getByText('Recount')).toBeTruthy();
});
