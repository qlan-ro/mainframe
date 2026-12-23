import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, fireEvent } from '@testing-library/react';
import React from 'react';

const replace = vi.hoisted(() => vi.fn());

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return {
    ChevronLeft: Icon,
    ChevronRight: Icon,
    Check: Icon,
    Lock: Icon,
    MoreHorizontal: Icon,
    Pencil: Icon,
    Plus: Icon,
    Server: Icon,
    Shield: Icon,
    Trash2: Icon,
  };
});
vi.mock('expo-blur', () => ({ BlurView: ({ children }: { children?: React.ReactNode }) => children }));
vi.mock('expo-haptics', () => ({ notificationAsync: vi.fn(), NotificationFeedbackType: { Warning: 'warning' } }));
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn() }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '2.0.0' } } }));
vi.mock('expo-router', () => ({ useRouter: () => ({ replace }), usePathname: () => '/' }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
vi.mock('expo-secure-store', () => ({ getItemAsync: vi.fn(), setItemAsync: vi.fn(), deleteItemAsync: vi.fn() }));
vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const ScrollView = ({ children, testID }: { children?: React.ReactNode; testID?: string }) =>
    React.createElement('div', { 'data-testid': testID }, children);
  const Modal = ({ visible, children, testID }: { visible?: boolean; children?: React.ReactNode; testID?: string }) =>
    visible ? React.createElement('div', { 'data-testid': testID }, children) : null;
  return { ...actual, ScrollView, Modal };
});
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('react-native-reanimated', () => ({
  // A component, not 'div': Animated styles arrive as arrays, which a real DOM node rejects.
  default: {
    View: ({ children, testID }: { children?: React.ReactNode; testID?: string }) =>
      React.createElement('div', { 'data-testid': testID }, children),
  },
  useSharedValue: (v: number) => ({ value: v }),
  useAnimatedStyle: (fn: () => unknown) => fn(),
  withTiming: (v: number) => v,
  withRepeat: (v: number) => v,
  Easing: { linear: (v: number) => v },
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('../../../lib/auth', () => ({
  getDaemonUrl: vi.fn().mockResolvedValue('ws://localhost:31415'),
  clearToken: vi.fn().mockResolvedValue(undefined),
  setToken: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../../lib/daemon-client', () => ({
  daemonClient: { connected: true, onConnectionChange: () => () => {}, disconnect: vi.fn(), connectTo: vi.fn() },
}));
vi.mock('../../../lib/switch-server', () => ({
  switchServer: vi.fn().mockResolvedValue(undefined),
  removeWorker: vi.fn().mockResolvedValue(true),
}));
vi.mock('../../ui/sheet', () => ({
  Sheet: ({ visible, children, testID }: { visible: boolean; children?: React.ReactNode; testID?: string }) =>
    visible ? React.createElement('div', { 'data-testid': testID }, children) : null,
  SheetTitle: ({ title, testID }: { title: string; testID?: string }) =>
    React.createElement('div', { 'data-testid': testID }, title),
}));

import { Alert } from 'react-native';
import { removeWorker } from '../../../lib/switch-server';
import { useSettingsStore } from '../../../store/settings';
import { useServersStore } from '../../../store/servers';
import { applyProviderCliStatus, resetProviderCliStatuses } from '../../../store/cli-update';
import { applyProviderQuota, resetQuota } from '../../../store/quota';
import { SettingsScreen } from '../SettingsScreen';

describe('SettingsScreen', () => {
  beforeEach(() => {
    resetProviderCliStatuses();
    resetQuota();
    useSettingsStore.setState({
      notifications: {
        permissions: true,
        questions: true,
        plans: true,
        errors: true,
        taskComplete: true,
        sessionStarted: false,
      },
      liveActivity: true,
      appearance: 'dark',
      showRunningSteps: false,
      showMentionedFiles: false,
    });
    useServersStore.setState({
      servers: [{ id: 's1', label: 'Studio', host: 'studio.mainframe.dev', pairedAt: 0 }],
      activeId: 's1',
      status: { s1: 'connected' },
    });
  });

  it('selects the segment matching the current appearance', () => {
    const { getByTestId } = render(<SettingsScreen />);
    expect(getByTestId('settings-appearance-segmented').textContent).toBe('SystemLightDark');
  });

  it('writes the selected appearance to the settings store', () => {
    const { getByTestId } = render(<SettingsScreen />);
    fireEvent.click(getByTestId('settings-appearance-segmented-Light'));
    expect(useSettingsStore.getState().appearance).toBe('light');
  });

  it('writes system appearance when System is selected', () => {
    const { getByTestId } = render(<SettingsScreen />);
    fireEvent.click(getByTestId('settings-appearance-segmented-System'));
    expect(useSettingsStore.getState().appearance).toBe('system');
  });

  it('toggles a notification setting in the store', () => {
    const { getByTestId } = render(<SettingsScreen />);
    fireEvent.click(getByTestId('settings-notification-sessionStarted-toggle'));
    expect(useSettingsStore.getState().notifications.sessionStarted).toBe(true);
  });

  it.each([
    ['showRunningSteps', 'settings-show-running-steps', 'Show steps while a turn runs'],
    ['showMentionedFiles', 'settings-show-mentioned-files', 'Show files in the chat (preview)'],
  ] as const)('turns %s on, and off again', (key, testId, label) => {
    const { getByTestId } = render(<SettingsScreen />);
    expect(getByTestId(testId)).toHaveTextContent(label);
    for (const shown of [true, false]) {
      fireEvent.click(getByTestId(`${testId}-toggle`));
      expect(useSettingsStore.getState()[key]).toBe(shown);
    }
  });

  it('shows the active server and server count in the Workers group', () => {
    useServersStore.setState({
      servers: [
        { id: 's1', label: 'Studio', host: 'studio.mainframe.dev', pairedAt: 0 },
        { id: 's2', label: 'Beast', host: 'daemon.example.ts.net', pairedAt: 0 },
      ],
      activeId: 's1',
      status: { s1: 'connected', s2: 'unreachable' },
    });
    const { getByTestId } = render(<SettingsScreen />);
    expect(getByTestId('settings-servers-active-row').textContent).toContain('Studio');
    expect(getByTestId('settings-servers-manage-row').textContent).toContain('2');
  });

  it('opens the server switcher from the active server row', () => {
    const { getByTestId, queryByTestId } = render(<SettingsScreen />);
    expect(queryByTestId('settings-servers-sheet')).toBeNull();
    fireEvent.click(getByTestId('settings-servers-active-row'));
    expect(getByTestId('settings-servers-sheet')).toBeTruthy();
  });

  it('opens the server switcher from the Manage Workers row', () => {
    const { getByTestId, queryByTestId } = render(<SettingsScreen />);
    expect(queryByTestId('settings-servers-sheet')).toBeNull();
    fireEvent.click(getByTestId('settings-servers-manage-row'));
    expect(getByTestId('settings-servers-sheet')).toBeTruthy();
  });

  it('says it removes the worker, and leaves for the welcome screen only when none is left', async () => {
    const alert = vi.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      buttons?.find(({ text }) => text === 'Remove')?.onPress?.();
    });
    const { getByTestId } = render(<SettingsScreen />);
    const row = getByTestId('settings-disconnect-row');
    expect(row.textContent).toBe('Remove Studio');
    await act(async () => void fireEvent.click(row));
    expect(alert).toHaveBeenCalledWith('Remove Studio?', expect.any(String), expect.any(Array));
    expect(replace).not.toHaveBeenCalled();

    vi.mocked(removeWorker).mockResolvedValueOnce(false);
    await act(async () => void fireEvent.click(row));
    expect(replace).toHaveBeenCalledWith('/welcome');
  });

  it('hides the provider CLI and usage groups when the daemon reports neither', () => {
    const { queryByTestId } = render(<SettingsScreen />);
    expect(queryByTestId('settings-provider-cli-group')).toBeNull();
    expect(queryByTestId('settings-usage-group')).toBeNull();
  });

  it('shows the provider CLI and usage groups once the daemon reports them', () => {
    applyProviderCliStatus({
      adapterId: 'claude',
      installedVersion: '2.1.0',
      updateAvailable: false,
      installMethod: 'npm',
      updateCommand: '',
      canUpdate: true,
      checkFailed: false,
    });
    applyProviderQuota('claude', {
      status: 'ok',
      observedAt: Date.now(),
      modelWindows: [],
      weekly: { kind: 'weekly', usedPercent: 20, resetsAt: Date.now() + 3_600_000 },
    });
    const { getByTestId } = render(<SettingsScreen />);
    expect(getByTestId('settings-provider-cli-group')).toBeTruthy();
    expect(getByTestId('settings-usage-group')).toBeTruthy();
  });
});
