import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { Lock: Icon, Server: Icon, X: Icon };
});
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
vi.mock('expo-secure-store', () => ({ getItemAsync: vi.fn(), setItemAsync: vi.fn(), deleteItemAsync: vi.fn() }));
vi.mock('react-native-reanimated', () => ({
  default: { View: 'div' },
  useSharedValue: (v: number) => ({ value: v }),
  useAnimatedStyle: (fn: () => unknown) => fn(),
  withTiming: (v: number) => v,
  withRepeat: (v: number) => v,
  Easing: { linear: (v: number) => v },
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('../../ui/sheet', () => ({
  Sheet: ({ visible, children, testID }: { visible: boolean; children?: React.ReactNode; testID?: string }) =>
    visible ? React.createElement('div', { 'data-testid': testID }, children) : null,
  SheetTitle: ({ title, testID }: { title: string; testID?: string }) =>
    React.createElement('div', { 'data-testid': testID }, title),
}));

import { useServersStore } from '../../../store/servers';
import { RenameSheet } from '../RenameSheet';

const SERVER = { id: 's1', label: 'Studio', host: 'studio.mainframe.dev', pairedAt: 0 };

describe('RenameSheet', () => {
  beforeEach(() => {
    useServersStore.setState({ servers: [SERVER], activeId: 's1', status: { s1: 'connected' } });
  });

  it('pre-fills the input with the server label', () => {
    const { getByTestId } = render(<RenameSheet visible server={SERVER} onClose={vi.fn()} />);
    expect((getByTestId('rename-sheet-input') as unknown as HTMLInputElement).value).toBe('Studio');
  });

  it('saves the trimmed label and closes on Save', () => {
    const onClose = vi.fn();
    const { getByTestId } = render(<RenameSheet visible server={SERVER} onClose={onClose} />);
    fireEvent.change(getByTestId('rename-sheet-input'), { target: { value: '  Home Rig  ' } });
    fireEvent.click(getByTestId('rename-sheet-save'));
    expect(useServersStore.getState().servers[0]!.label).toBe('Home Rig');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not rename when the input is blank', () => {
    const onClose = vi.fn();
    const { getByTestId } = render(<RenameSheet visible server={SERVER} onClose={onClose} />);
    fireEvent.change(getByTestId('rename-sheet-input'), { target: { value: '   ' } });
    fireEvent.click(getByTestId('rename-sheet-save'));
    expect(useServersStore.getState().servers[0]!.label).toBe('Studio');
  });

  it('renders nothing when there is no target server', () => {
    const { queryByTestId } = render(<RenameSheet visible server={null} onClose={vi.fn()} />);
    expect(queryByTestId('rename-sheet-input')).toBeNull();
  });
});
