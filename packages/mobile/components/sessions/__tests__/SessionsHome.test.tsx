import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FlatList } from 'react-native';
import { useTabScroll } from '../../../store/tab-scroll';
import { SessionsHome, type SessionsHomeProps } from '../SessionsHome';

const renderSession = vi.hoisted(() => vi.fn());

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = () => null;
  return {
    Search: Icon,
    Plus: Icon,
    PlayCircle: Icon,
    Archive: Icon,
    Pin: Icon,
    PinOff: Icon,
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
vi.mock('../../ui/nav-bar', () => ({
  NavBar: ({ compact }: { compact?: boolean }) => <h1>{compact ? 'small title' : 'large title'}</h1>,
  NavBarChrome: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('expo-router', () => ({ useIsFocused: () => true, usePathname: () => '/' }));
vi.mock('../SessionPeekCard', () => ({ SessionPeekCard: () => null }));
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

const parent = { id: 'parent', title: 'Inventory', time: 'now' };
const recent = { id: 'recent', title: 'Restock', time: '1m' };
const props: SessionsHomeProps = {
  activeSessions: [parent],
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
      activeSessions={[{ ...parent, title: 'Updated inventory' }]}
      recentSessions={[{ ...recent }]}
    />,
  );

  expect(screen.getByText('Updated inventory')).toBeTruthy();
  expect(renderSession.mock.calls).toEqual([['parent']]);
});

describe('with no rows', () => {
  const empty = { ...props, activeSessions: [], recentSessions: [] };
  const show = (extra: Partial<SessionsHomeProps>) => render(<SessionsHome {...empty} {...extra} />);

  it.each([
    ['No worker paired', { paired: false, failed: true }],
    ['Couldn’t load sessions', { failed: true, filtered: true }],
    ['No sessions match these filters.', { filtered: true }],
    ['No sessions yet', {}],
  ])('says "%s"', (title, extra) => {
    show(extra);
    expect(screen.getByText(title)).toBeTruthy();
  });

  it('loads again after a failure and clears the filters that hide everything', () => {
    const onRefresh = vi.fn();
    const onClearFilters = vi.fn();
    const { rerender } = show({ failed: true, onRefresh });
    fireEvent.click(screen.getByTestId('sessions-home-retry'));
    expect(onRefresh).toHaveBeenCalledOnce();
    rerender(<SessionsHome {...empty} filtered onClearFilters={onClearFilters} />);
    fireEvent.click(screen.getByTestId('sessions-home-clear-filters'));
    expect(onClearFilters).toHaveBeenCalledOnce();
  });
});

it('keeps the words until Cancel', () => {
  const onSearchChange = vi.fn();
  render(<SessionsHome {...props} search="inv" onSearchChange={onSearchChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Search sessions' }));
  expect(onSearchChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onSearchChange).toHaveBeenCalledWith('');
});

it('shows the tabs and the large title again when search replaces the list, and goes to the top of what it shows', () => {
  const lists = FlatList as unknown as {
    lastProps: { onScroll: (event: object) => void };
    scrolls: { kind: string }[];
  };
  const down = () =>
    act(() =>
      lists.lastProps.onScroll({
        nativeEvent: { contentOffset: { y: 300 }, contentSize: { height: 2000 }, layoutMeasurement: { height: 600 } },
      }),
    );
  const found = { groups: [{ label: '', rows: [] }], reading: false, partial: false };
  const { rerender } = render(<SessionsHome {...props} />);
  down();
  expect([useTabScroll.getState().folded, screen.getByRole('heading').textContent]).toEqual([true, 'small title']);
  fireEvent.click(screen.getByRole('button', { name: 'Search sessions' }));
  rerender(<SessionsHome {...props} search="inv" found={found} />);
  expect(useTabScroll.getState().folded).toBe(false);
  useTabScroll.getState().toTop.sessions?.();
  expect(lists.scrolls.at(-1)).toMatchObject({ kind: 'results' });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('heading')).toHaveTextContent('large title');
});
