import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('expo-router', () => ({ usePathname: () => '/' }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('../../../lib/switch-server', () => ({ switchServer: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
vi.mock('expo-secure-store', () => ({ getItemAsync: vi.fn(), setItemAsync: vi.fn(), deleteItemAsync: vi.fn() }));
vi.mock('expo-blur', () => ({ BlurView: ({ children }: { children?: React.ReactNode }) => children }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { Check: Icon, Lock: Icon, MoreHorizontal: Icon, Pencil: Icon, Plus: Icon, Server: Icon, Trash2: Icon };
});
vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const Modal = ({ visible, children, testID }: { visible?: boolean; children?: React.ReactNode; testID?: string }) =>
    visible ? React.createElement('div', { 'data-testid': testID }, children) : null;
  const ScrollView = ({ children, testID }: { children?: React.ReactNode; testID?: string }) =>
    React.createElement('div', { 'data-testid': testID }, children);
  return { ...actual, Modal, ScrollView };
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
vi.mock('../../ui/sheet', () => ({
  Sheet: ({
    visible,
    header,
    overlay,
    children,
    testID,
  }: {
    visible: boolean;
    header?: React.ReactNode;
    overlay?: React.ReactNode;
    children?: React.ReactNode;
    testID?: string;
  }) => (visible ? React.createElement('div', { 'data-testid': testID }, header, children, overlay) : null),
  SheetTitle: ({ title, testID }: { title: string; testID?: string }) =>
    React.createElement('div', { 'data-testid': testID }, title),
}));

import { useServersStore } from '../../../store/servers';
import { switchServer } from '../../../lib/switch-server';
import { DaemonSheet } from '../DaemonSheet';

describe('DaemonSheet', () => {
  beforeEach(() => {
    vi.mocked(switchServer).mockClear();
    useServersStore.setState({
      servers: [
        { id: 's1', label: 'Studio', host: 'studio.mainframe.dev', pairedAt: 0 },
        { id: 's2', label: 'Beast', host: 'daemon.example.ts.net', pairedAt: 0 },
      ],
      activeId: 's1',
      status: { s1: 'connected', s2: 'unreachable' },
    });
  });

  it('renders one row per server', () => {
    const { getByTestId } = render(<DaemonSheet visible onClose={vi.fn()} onAddServer={vi.fn()} />);
    expect(getByTestId('daemon-sheet-row-s1')).toBeTruthy();
    expect(getByTestId('daemon-sheet-row-s2')).toBeTruthy();
  });

  it('shows the empty state and wires "Add your first worker" to onAddServer', () => {
    useServersStore.setState({ servers: [], activeId: null, status: {} });
    const onAddServer = vi.fn();
    const { getByTestId } = render(<DaemonSheet visible onClose={vi.fn()} onAddServer={onAddServer} />);
    expect(getByTestId('daemon-sheet-empty')).toBeTruthy();
    expect(getByTestId('daemon-sheet-pair-first').textContent).toBe('Add your first worker');
    fireEvent.click(getByTestId('daemon-sheet-pair-first'));
    expect(onAddServer).toHaveBeenCalled();
  });

  it('closes the sheet after tapping an inactive server row', () => {
    const onClose = vi.fn();
    const { getByTestId } = render(<DaemonSheet visible onClose={onClose} onAddServer={vi.fn()} />);
    const row = getByTestId('daemon-sheet-row-s2');
    expect(row).toHaveAccessibleName(/Beast.*daemon.example.ts.net/);
    fireEvent.contextMenu(row);
    expect(row).toHaveAttribute('aria-expanded', 'true');
    expect(onClose).not.toHaveBeenCalled();
    expect(switchServer).not.toHaveBeenCalled();
    fireEvent.click(row);
    expect(onClose).toHaveBeenCalled();
  });

  it('routes the manage menu actions to the callback props', () => {
    const onRename = vi.fn();
    const onRepair = vi.fn();
    const onRemove = vi.fn();
    const { getByTestId } = render(
      <DaemonSheet
        visible
        onClose={vi.fn()}
        onAddServer={vi.fn()}
        onRename={onRename}
        onRepair={onRepair}
        onRemove={onRemove}
      />,
    );
    fireEvent.click(getByTestId('daemon-sheet-row-s1-manage'));
    fireEvent.click(getByTestId('daemon-sheet-menu-row-Rename'));
    expect(onRename).toHaveBeenCalledWith('s1');

    fireEvent.click(getByTestId('daemon-sheet-row-s1-manage'));
    fireEvent.click(getByTestId('daemon-sheet-menu-row-Pair again'));
    expect(onRepair).toHaveBeenCalledWith('s1');

    fireEvent.click(getByTestId('daemon-sheet-row-s2-manage'));
    fireEvent.click(getByTestId('daemon-sheet-menu-row-Remove'));
    expect(onRemove).toHaveBeenCalledWith('s2');
  });

  it('calls switchServer with the tapped id and closes the sheet', () => {
    const onClose = vi.fn();
    const { getByTestId } = render(<DaemonSheet visible onClose={onClose} onAddServer={vi.fn()} />);
    fireEvent.click(getByTestId('daemon-sheet-row-s2'));
    expect(switchServer).toHaveBeenCalledWith('s2');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('puts the manage button beside its row, where a screen reader reaches it', () => {
    const { getAllByRole } = render(<DaemonSheet visible onClose={vi.fn()} onAddServer={vi.fn()} />);
    const [manage] = getAllByRole('button', { name: /^Manage / });
    expect(manage!.parentElement!.closest('button')).toBeNull();
  });

  it('does not call switchServer when tapping the already-active row', () => {
    const { getByTestId } = render(<DaemonSheet visible onClose={vi.fn()} onAddServer={vi.fn()} />);
    fireEvent.click(getByTestId('daemon-sheet-row-s1'));
    expect(switchServer).not.toHaveBeenCalled();
  });

  it('renders the correct status word for each of the four connection states', () => {
    useServersStore.setState({
      servers: [
        { id: 's1', label: 'Studio', host: 'studio.mainframe.dev', pairedAt: 0 },
        { id: 's2', label: 'Beast', host: 'daemon.example.ts.net', pairedAt: 0 },
        { id: 's3', label: 'Lab', host: 'lab.mainframe.dev', pairedAt: 0 },
        { id: 's4', label: 'Rig', host: 'rig.mainframe.dev', pairedAt: 0 },
      ],
      activeId: 's1',
      status: { s1: 'connected', s2: 'connecting', s3: 'unreachable', s4: 'needs-repair' },
    });
    const { getByTestId } = render(<DaemonSheet visible onClose={vi.fn()} onAddServer={vi.fn()} />);
    expect(getByTestId('daemon-sheet-row-s1').textContent).toContain('Connected');
    expect(getByTestId('daemon-sheet-row-s2').textContent).toContain('Connecting…');
    expect(getByTestId('daemon-sheet-row-s3').textContent).toContain('Offline');
    expect(getByTestId('daemon-sheet-row-s4').textContent).toContain('Pair again');
  });

  it('routes "Add worker…" to onAddServer', () => {
    const onAddServer = vi.fn();
    const { getByTestId } = render(<DaemonSheet visible onClose={vi.fn()} onAddServer={onAddServer} />);
    fireEvent.click(getByTestId('daemon-sheet-add'));
    expect(onAddServer).toHaveBeenCalled();
  });
});
