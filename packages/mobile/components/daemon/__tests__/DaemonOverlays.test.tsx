import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, fireEvent } from '@testing-library/react';
import { Keyboard } from 'react-native';
import React from 'react';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return {
    Lock: Icon,
    RefreshCw: Icon,
    Server: Icon,
    Check: Icon,
    MoreHorizontal: Icon,
    Pencil: Icon,
    Plus: Icon,
    Trash2: Icon,
    ChevronLeft: Icon,
    ChevronRight: Icon,
    ChevronDown: Icon,
    Shield: Icon,
    X: Icon,
  };
});
vi.mock('expo/fetch', () => ({ fetch: vi.fn() }));
vi.mock('expo-blur', () => ({ BlurView: ({ children }: { children?: React.ReactNode }) => children }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
vi.mock('expo-secure-store', () => ({ getItemAsync: vi.fn(), setItemAsync: vi.fn(), deleteItemAsync: vi.fn() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('react-native-reanimated', () => {
  const AnimatedView = ({
    testID,
    style,
    children,
  }: {
    testID?: string;
    style?: unknown;
    children?: React.ReactNode;
  }) => {
    const flat = Array.isArray(style) ? Object.assign({}, ...style) : style;
    return React.createElement('div', { 'data-testid': testID, style: flat }, children);
  };
  return {
    default: { View: AnimatedView },
    useSharedValue: (v: number) => ({ value: v }),
    useAnimatedStyle: (fn: () => unknown) => fn(),
    withTiming: (v: number) => v,
    withRepeat: (v: number) => v,
    Easing: { linear: (v: number) => v },
  };
});
vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const Modal = ({ visible, children, testID }: { visible?: boolean; children?: React.ReactNode; testID?: string }) =>
    visible ? React.createElement('div', { 'data-testid': testID }, children) : null;
  const ScrollView = ({ children, testID }: { children?: React.ReactNode; testID?: string }) =>
    React.createElement('div', { 'data-testid': testID }, children);
  return { ...actual, Modal, ScrollView };
});
vi.mock('../../ui/sheet', () => ({
  Sheet: ({ visible, children, testID }: { visible: boolean; children?: React.ReactNode; testID?: string }) =>
    visible ? React.createElement('div', { 'data-testid': testID }, children) : null,
  SheetTitle: ({ title, testID }: { title: string; testID?: string }) =>
    React.createElement('div', { 'data-testid': testID }, title),
}));
const { connectWorker, switchServer, listWorker } = vi.hoisted(() => ({
  connectWorker: vi.fn(),
  switchServer: vi.fn().mockResolvedValue(undefined),
  listWorker: vi.fn().mockRejectedValue(new Error('offline')),
}));
vi.mock('../../../lib/switch-server', () => ({ switchServer, connectWorker }));
vi.mock('../../../lib/worker-projects', async (original) => ({ ...(await original<object>()), listWorker }));

const { reconnect, connectTo } = vi.hoisted(() => ({
  reconnect: vi.fn(),
  connectTo: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../../lib/daemon-client', () => ({ daemonClient: { reconnect, connectTo } }));

const { pathname, navigate } = vi.hoisted(() => ({ pathname: { value: '/' }, navigate: vi.fn() }));
vi.mock('expo-router', () => ({ usePathname: () => pathname.value, router: { navigate, canDismiss: () => false } }));

import { useServersStore } from '../../../store/servers';
import { openWorkerPage } from '../../../hooks/useLostWorker';
import { DaemonOverlays } from '../DaemonOverlays';

const S1 = { id: 's1', label: 'Studio', host: 'https://studio.mainframe.dev', pairedAt: 0 };
const S2 = { id: 's2', label: 'Beast', host: 'https://daemon.example.ts.net', pairedAt: 0 };

describe('DaemonOverlays', () => {
  beforeEach(() => {
    pathname.value = '/';
    reconnect.mockClear();
    connectTo.mockClear();
    useServersStore.setState({
      servers: [S1, S2],
      activeId: 's1',
      disconnected: [],
      status: { s1: 'connected', s2: 'unreachable' },
    });
  });

  it('renders nothing when the active server is connected', () => {
    const { queryByTestId } = render(<DaemonOverlays />);
    expect(queryByTestId('daemon-overlays')).toBeNull();
  });

  it.each(['/welcome', '/settings', '/projects', '/settings/worker/s2', '/cloud', '/invite', '/shared-bot'])(
    'keeps %s usable when the worker is offline',
    (path) => {
      pathname.value = path;
      useServersStore.setState({ status: { s1: 'unreachable', s2: 'unreachable' } });
      const { queryByTestId } = render(<DaemonOverlays />);
      expect(queryByTestId('daemon-overlays')).toBeNull();
    },
  );

  it('lets the user browse Projects when the active worker needs repair', () => {
    useServersStore.setState({ status: { s1: 'needs-repair', s2: 'connected' } });
    const { getByTestId, queryByTestId, rerender } = render(<DaemonOverlays />);
    fireEvent.click(getByTestId('daemon-overlays-projects'));
    expect(navigate).toHaveBeenCalledWith('/(tabs)/projects');
    pathname.value = '/projects';
    rerender(<DaemonOverlays />);
    expect(queryByTestId('daemon-overlays')).toBeNull();
    expect(useServersStore.getState().activeId).toBe('s1');
  });

  it('renders nothing on gallery routes even when unreachable', () => {
    pathname.value = '/gallery/sessions';
    useServersStore.setState({ status: { s1: 'unreachable', s2: 'unreachable' } });
    const { queryByTestId } = render(<DaemonOverlays />);
    expect(queryByTestId('daemon-overlays')).toBeNull();
  });

  it('renders the overlay on a gallery route when forced (gallery demo pages)', () => {
    pathname.value = '/gallery/daemon-unreach';
    useServersStore.setState({ status: { s1: 'unreachable', s2: 'unreachable' } });
    const { getByTestId } = render(<DaemonOverlays force />);
    expect(getByTestId('daemon-overlays-unreachable')).toBeTruthy();
  });

  it('shows the unreachable panel and retries via daemonClient.reconnect', () => {
    useServersStore.setState({ status: { s1: 'unreachable', s2: 'unreachable' } });
    const { getByTestId } = render(<DaemonOverlays />);
    expect(getByTestId('daemon-overlays-unreachable')).toBeTruthy();
    fireEvent.click(getByTestId('daemon-overlays-retry'));
    expect(reconnect).toHaveBeenCalledTimes(1);
  });

  it('says the person disconnected the active worker and offers to connect it', () => {
    useServersStore.setState({ disconnected: ['s1'] });
    const { getByText, getByTestId } = render(<DaemonOverlays />);
    expect(getByText('Studio is disconnected')).toBeTruthy();
    fireEvent.click(getByTestId('daemon-overlays-connect'));
    expect(connectWorker).toHaveBeenCalledWith('s1');
  });

  it('shows the needs-repair panel and opens RepairSheet on Pair again', () => {
    useServersStore.setState({ status: { s1: 'needs-repair', s2: 'unreachable' } });
    const { getByTestId, queryByTestId } = render(<DaemonOverlays />);
    expect(getByTestId('daemon-overlays-needs-repair')).toBeTruthy();
    expect(queryByTestId('repair-sheet')).toBeNull();
    expect(getByTestId('daemon-overlays-repair').textContent).toBe('Pair again');
    fireEvent.click(getByTestId('daemon-overlays-repair'));
    expect(getByTestId('repair-sheet')).toBeTruthy();
  });

  it('dismisses the keyboard once when the connection drops, so recovery is not covered by it', () => {
    const dismiss = vi.spyOn(Keyboard, 'dismiss');
    const { getByTestId, rerender } = render(<DaemonOverlays />);
    expect(dismiss).not.toHaveBeenCalled();
    act(() => useServersStore.setState({ status: { s1: 'unreachable', s2: 'unreachable' } }));
    expect(getByTestId('daemon-overlays-unreachable')).toBeTruthy();
    expect(dismiss).toHaveBeenCalledTimes(1);
    rerender(<DaemonOverlays />);
    expect(dismiss).toHaveBeenCalledTimes(1);
    dismiss.mockRestore();
  });

  it('opens the DaemonSheet switcher from Switch worker', () => {
    useServersStore.setState({ disconnected: ['s1'] });
    const { getByTestId } = render(<DaemonOverlays />);
    fireEvent.click(getByTestId('daemon-overlays-switch'));
    expect(getByTestId('daemon-sheet-row-s2')).toBeTruthy();
  });

  it.each([
    ['needs-repair', { status: { s1: 'needs-repair' as const } }],
    ['disconnected', { disconnected: ['s1'] }],
  ])('leaves %s to the conversation opened from Projects, which says it itself', (_, state) => {
    pathname.value = '/conversation';
    useServersStore.setState(state);
    const { queryByTestId } = render(<DaemonOverlays />);
    act(openWorkerPage);
    expect(queryByTestId('daemon-overlays')).toBeNull();
  });

  it.each(['/sessions', '/chat/c1', '/conversation'])(
    'leaves %s and its keyboard alone until its line is tapped',
    (path) => {
      pathname.value = path;
      const dismiss = vi.spyOn(Keyboard, 'dismiss');
      const { queryByTestId, getByTestId } = render(<DaemonOverlays />);
      act(() => void useServersStore.getState().setStatus('s1', 'unreachable'));
      expect(queryByTestId('daemon-overlays')).toBeNull();
      expect(dismiss).not.toHaveBeenCalled();
      act(openWorkerPage);
      act(() => void useServersStore.getState().setStatus('s1', 'connecting'));
      expect(getByTestId('daemon-overlays-unreachable')).toBeTruthy();
      fireEvent.click(getByTestId('daemon-overlays-close'));
      expect(queryByTestId('daemon-overlays')).toBeNull();
      act(openWorkerPage);
      act(() => void useServersStore.getState().setStatus('s1', 'connected'));
      act(() => void useServersStore.getState().setStatus('s1', 'unreachable'));
      expect(queryByTestId('daemon-overlays')).toBeNull();
      dismiss.mockRestore();
    },
  );

  it('lists the workers that answer with what waits there, and opens the sessions of one', async () => {
    const session = (chatId: string, status: string) => ({ kind: 'session', chatId, status });
    listWorker.mockImplementation(async ({ id }: { id: string }) => {
      if (id === 's3') throw new Error('offline');
      return {
        listing: {
          projects: [],
          bots: { p: [session('c1', 'needs-you')] },
          sessions: [session('c1', 'needs-you'), session('c2', 'needs-you'), session('c3', 'running')],
        },
        incomplete: false,
      };
    });
    useServersStore.setState({
      servers: [S1, S2, { ...S2, id: 's3', label: 'Attic' }],
      status: { s1: 'unreachable' },
      answeredAt: { s1: Date.now() },
    });
    const { findByTestId, queryByTestId, getByText } = render(<DaemonOverlays />);
    const row = await findByTestId('daemon-overlays-open-s2');
    expect(row.textContent).toContain('2 sessions need you');
    expect(queryByTestId('daemon-overlays-open-s3')).toBeNull();
    expect(getByText(/It last answered at/)).toBeTruthy();
    fireEvent.click(row);
    expect(switchServer).toHaveBeenCalledWith('s2');
    expect(navigate).toHaveBeenLastCalledWith('/(tabs)/sessions');
  });
});
