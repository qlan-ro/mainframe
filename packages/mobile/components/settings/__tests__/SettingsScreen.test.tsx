import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, fireEvent, screen } from '@testing-library/react';
import React from 'react';

const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
const settings = vi.hoisted(() => vi.fn(() => new Promise<unknown>(() => {})));
const route = vi.hoisted(() => ({ params: { id: 's1' } as { id: string; section?: string } }));

vi.mock('expo-notifications', () => ({ getPermissionsAsync: async () => ({ status: 'denied' }) }));
vi.mock('expo-device', () => ({ isDevice: true }));
vi.mock('expo/fetch', () => ({ fetch: vi.fn() }));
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
vi.mock('expo-constants', () => ({
  default: { expoConfig: { version: '2.0.0', extra: { eas: { projectId: 'eas' } } } },
}));
vi.mock('expo-router', () => ({
  useLocalSearchParams: () => route.params,
  Redirect: () => null,
  useIsFocused: () => false,
  router: { push },
  useRouter: () => ({ replace, back: vi.fn() }),
  usePathname: () => '/',
  useFocusEffect: (run: () => void) => React.useEffect(run, [run]),
}));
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
vi.mock('../../../lib/api', () => ({
  getGeneralSettings: settings,
  updateGeneralSettings: vi.fn(),
}));
vi.mock('../../../lib/switch-server', () => ({
  disconnectWorker: (id: string) => useServersStore.getState().setDisconnected(id, true),
  switchServer: async (id: string) => {
    useServersStore.getState().setDisconnected(id, false);
    useServersStore.getState().setActive(id);
  },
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
import { GENERAL_DEFAULTS } from '@qlan-ro/mainframe-types';
import WorkerSettings from '../../../app/(tabs)/settings/worker/[id]';
import WorkerSection from '../../../app/(tabs)/settings/worker/[id]/[section]';
import { SettingsScreen } from '../SettingsScreen';

describe('SettingsScreen', () => {
  beforeEach(() => {
    resetProviderCliStatuses();
    resetQuota();
    route.params = { id: 's1' };
    useSettingsStore.setState({
      appearance: 'dark',
      showRunningSteps: false,
      showMentionedFiles: false,
    });
    useServersStore.setState({
      servers: [{ id: 's1', label: 'Studio', host: 'studio.mainframe.dev', pairedAt: 0 }],
      activeId: 's1',
      disconnected: [],
      status: { s1: 'connected' },
    });
  });

  it('reports blocked notifications with no active worker', async () => {
    useServersStore.setState({ activeId: null });
    render(<SettingsScreen />);
    expect(await screen.findByText('Notifications blocked')).toBeVisible();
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

  it('lists paired workers and opens settings for the selected worker', () => {
    useServersStore.setState({
      servers: [
        { id: 's1', label: 'Studio', host: 'studio.mainframe.dev', pairedAt: 0 },
        { id: 's2', label: 'Beast', host: 'daemon.example.ts.net', pairedAt: 0 },
      ],
      activeId: 's1',
      status: { s1: 'connected', s2: 'unreachable' },
    });
    const { getByTestId } = render(<SettingsScreen />);
    expect(getByTestId('settings-worker-s1')).toHaveTextContent('Studio');
    expect(getByTestId('settings-worker-s2')).toHaveTextContent('Beast');
    fireEvent.click(getByTestId('settings-worker-s2'));
    expect(useServersStore.getState().activeId).toBe('s1');
    expect(push).toHaveBeenCalledWith({ pathname: '/(tabs)/settings/worker/[id]', params: { id: 's2' } });
  });

  it('opens repair on the worker page', () => {
    useServersStore.getState().setStatus('s1', 'needs-repair');
    render(<WorkerSettings />);
    fireEvent.click(screen.getByRole('button', { name: 'Pair again Studio' }));
    expect(screen.getByTestId('repair-address')).toHaveValue('studio.mainframe.dev');
  });

  it('stops and starts using a worker with one switch on its page', () => {
    render(<WorkerSettings />);
    const use = () => screen.getByRole('switch', { name: 'Use on this phone' });
    expect(use()).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(use());
    expect(useServersStore.getState().disconnected).toEqual(['s1']);
    expect(use()).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByRole('button', { name: /connect/i })).toBeNull();

    useServersStore.setState({ activeId: null });
    fireEvent.click(use());
    expect(useServersStore.getState()).toMatchObject({ activeId: 's1', disconnected: [] });
    expect(use()).toHaveAttribute('aria-checked', 'true');
  });

  it('opens Mainframe Cloud from Settings when configured', () => {
    vi.stubEnv('EXPO_PUBLIC_MAINFRAME_CLOUD_URL', 'https://cloud.example');
    try {
      render(<SettingsScreen />);
      fireEvent.click(screen.getByText('Mainframe Cloud'));
      expect(push).toHaveBeenCalledWith('/cloud');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('keeps phone settings and retry available offline', () => {
    useServersStore.getState().setStatus('s1', 'unreachable');
    const { getByRole, getByTestId } = render(<SettingsScreen />);
    expect(getByRole('button', { name: 'Retry Studio' })).toBeVisible();
    fireEvent.click(getByTestId('settings-appearance-segmented-Light'));
    expect(useSettingsStore.getState().appearance).toBe('light');
  });

  it('says it removes the worker, and leaves for the welcome screen only when none is left', async () => {
    const alert = vi.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      buttons?.find(({ text }) => text === 'Remove')?.onPress?.();
    });
    const { getByTestId } = render(<WorkerSettings />);
    const row = getByTestId('settings-disconnect-row');
    expect(row.textContent).toBe('Remove Studio');
    await act(async () => void fireEvent.click(row));
    expect(alert).toHaveBeenCalledWith('Remove worker?', expect.stringMatching(/^Studio\n/), expect.any(Array));
    expect(replace).not.toHaveBeenCalled();

    vi.mocked(removeWorker).mockResolvedValueOnce(false);
    await act(async () => void fireEvent.click(row));
    expect(replace).toHaveBeenCalledWith('/welcome');
  });

  it('sums up notifications, usage and updates on one line each, and opens the page of the one tapped', async () => {
    const stored = structuredClone(GENERAL_DEFAULTS);
    stored.notifications.chat.sessionError = false;
    settings.mockResolvedValueOnce(stored);
    const cli = { installMethod: 'npm', updateCommand: '', canUpdate: true, checkFailed: false } as const;
    applyProviderCliStatus({ ...cli, adapterId: 'claude', installedVersion: '2.1.0', updateAvailable: false });
    applyProviderCliStatus({
      ...cli,
      adapterId: 'codex',
      installedVersion: '0.97.0',
      latestVersion: '0.98.0',
      updateAvailable: true,
    });
    const week = { kind: 'weekly', resetsAt: Date.now() + 3_600_000 } as const;
    const quota = { status: 'ok', observedAt: Date.now(), modelWindows: [] } as const;
    applyProviderQuota('codex', { ...quota, modelWindows: [], weekly: { ...week, usedPercent: 20 } });
    applyProviderQuota('claude', { ...quota, modelWindows: [], weekly: { ...week, usedPercent: 61 } });

    render(<WorkerSettings />);

    expect(await screen.findByText('2 of 3 on')).toBeVisible();
    expect(screen.getByRole('button', { name: /^Usage\s*Claude 61% used$/ })).toBeVisible();
    expect(screen.getAllByRole('switch')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /^Updates\s*Codex 0\.98\.0 ready$/ }));
    expect(push).toHaveBeenCalledWith({
      pathname: '/(tabs)/settings/worker/[id]/[section]',
      params: { id: 's1', section: 'updates' },
    });
  });

  it('leaves out usage and updates that the worker never reported', () => {
    render(<WorkerSettings />);
    expect(screen.getByText('Push to phone')).toBeVisible();
    expect(screen.queryByText('Usage')).toBeNull();
    expect(screen.queryByText('Updates')).toBeNull();
  });

  it.each([
    ['push', 'settings-push-group'],
    ['usage', 'settings-usage-group'],
    ['updates', 'settings-provider-cli-group'],
  ])('shows only the %s settings on their own page', (section, group) => {
    route.params = { id: 's1', section };
    applyProviderCliStatus({
      adapterId: 'claude',
      installedVersion: '2.1.0',
      updateAvailable: false,
      installMethod: 'npm',
      updateCommand: '',
      canUpdate: true,
      checkFailed: false,
    });
    applyProviderQuota('claude', { status: 'ok', observedAt: Date.now(), modelWindows: [] });
    render(<WorkerSection />);
    const groups = ['settings-push-group', 'settings-usage-group', 'settings-provider-cli-group'];
    expect(groups.filter((id) => screen.queryByTestId(id))).toEqual([group]);
  });
});
