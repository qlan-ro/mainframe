import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { ChevronDown: Icon, ChevronRight: Icon, Lock: Icon, Server: Icon };
});
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
vi.mock('expo-secure-store', () => ({ getItemAsync: vi.fn(), setItemAsync: vi.fn(), deleteItemAsync: vi.fn() }));
vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const Pressable = ({
    children,
    testID,
    onPress,
  }: {
    children?: React.ReactNode;
    testID?: string;
    onPress?: () => void;
  }) => React.createElement('button', { 'data-testid': testID, onClick: onPress }, children);
  return { ...actual, Pressable };
});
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

import { useServersStore } from '../../../store/servers';
import { useWorkerPage } from '../../../hooks/useLostWorker';
import { DaemonSelectorCard } from '../DaemonSelectorCard';

describe('DaemonSelectorCard', () => {
  beforeEach(() => {
    useServersStore.setState({
      servers: [{ id: 's1', label: 'Studio', host: 'studio.mainframe.dev', pairedAt: 0 }],
      activeId: 's1',
      status: { s1: 'connected' },
    });
  });

  it('shows the active server label, status word, and host', () => {
    const { getByTestId } = render(<DaemonSelectorCard onPress={vi.fn()} />);
    expect(getByTestId('daemon-selector-label').textContent).toBe('Studio');
    expect(getByTestId('daemon-selector-status').textContent).toBe('Connected');
    expect(getByTestId('daemon-selector-host').textContent).toBe('studio.mainframe.dev');
  });

  it('shows the status word for a server that needs re-pairing', () => {
    useServersStore.setState({ status: { s1: 'needs-repair' } });
    const { getByTestId } = render(<DaemonSelectorCard onPress={vi.fn()} />);
    expect(getByTestId('daemon-selector-status').textContent).toBe('Pair again');
  });

  it('says that it reconnects, and after ten seconds opens the page about it', () => {
    vi.useFakeTimers();
    try {
      const onPress = vi.fn();
      const { getByTestId } = render(<DaemonSelectorCard onPress={onPress} />);
      act(() => void useServersStore.getState().setStatus('s1', 'unreachable'));
      act(() => vi.advanceTimersByTime(2_000));
      expect(getByTestId('daemon-selector-status').textContent).toBe('Reconnecting…');
      act(() => vi.advanceTimersByTime(8_000));
      expect(getByTestId('daemon-selector-status').textContent).toBe('Can’t be reached');
      fireEvent.click(getByTestId('daemon-selector'));
      expect(useWorkerPage.getState().open).toBe(true);
      expect(onPress).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('calls onPress when tapped', () => {
    const onPress = vi.fn();
    const { getByTestId } = render(<DaemonSelectorCard onPress={onPress} />);
    fireEvent.click(getByTestId('daemon-selector'));
    expect(onPress).toHaveBeenCalled();
  });

  it('renders nothing when there is no active server', () => {
    useServersStore.setState({ servers: [], activeId: null, status: {} });
    const { queryByTestId } = render(<DaemonSelectorCard onPress={vi.fn()} />);
    expect(queryByTestId('daemon-selector')).toBeNull();
  });
});
