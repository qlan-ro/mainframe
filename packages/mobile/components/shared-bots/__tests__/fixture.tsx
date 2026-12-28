import { useSharedDirectoryPolling } from '../../../hooks/useSharedBots';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import ProjectScreen from '../../../app/(tabs)/projects/[project]';
import ProjectsScreen from '../../../app/(tabs)/projects';
import CloudScreen from '../../../app/cloud';
import SharedBotScreen from '../../../app/shared-bot';
import { signOutOfCloud } from '../../../lib/cloud/account';
import { useServersStore } from '../../../store/servers';
import { CLOUD } from '../../../lib/cloud/__tests__/fake-auth';
import { fakeCloud } from '../fake-cloud';

const route = vi.hoisted(() => ({ params: {} as Record<string, string> }));
const stored = vi.hoisted(() => ({ writes: [] as unknown[][] }));
vi.mock('expo-router', async () => ({
  router: {
    push: ({ params }: typeof route) => (route.params = { ...route.params, ...params }),
    back() {
      route.params = {};
    },
  },
  usePathname: () => '/conversation',
  useIsFocused: () => true,
  useFocusEffect: (await import('react')).useEffect,
  useLocalSearchParams: () => route.params,
}));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('expo-blur', () => ({ BlurView: ({ children }: React.PropsWithChildren) => children }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const sheet = vi.hoisted(() => vi.fn<(options: { options: string[] }, choose: (index: number) => void) => void>());
vi.mock('react-native', async (original) => ({
  ...(await original<object>()),
  RefreshControl: () => null,
  ActionSheetIOS: { showActionSheetWithOptions: sheet },
}));
vi.mock('react-native-webview', () => import('./fake-page'));
vi.mock('../../../lib/transcript-assets', () => ({
  transcriptDocument: async () => 'http://127.0.0.1:39827/transcript.html',
}));
vi.mock('../../../lib/voice/read-aloud', async (original) => ({ ...(await original<object>()), readAloud: vi.fn() }));
vi.mock('react-native-reanimated', () => ({ default: {} }));
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn(async () => true) }));
vi.mock('expo-haptics', () => ({
  notificationAsync: vi.fn(async () => undefined),
  selectionAsync: vi.fn(async () => undefined),
  NotificationFeedbackType: { Success: 'success' },
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => `req-${Math.random().toString(36).slice(2, 10)}` }));
vi.mock('expo/fetch', () => ({ fetch: (...args: Parameters<typeof fetch>) => globalThis.fetch(...args) }));
vi.mock('expo-secure-store', () => ({
  deleteItemAsync: async () => {},
  getItemAsync: async (key: string) => (key.startsWith('daemon_token') ? key : null),
  setItemAsync: async (...args: unknown[]) => void stored.writes.push(args),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async (...args: unknown[]) => void stored.writes.push(args) },
}));
vi.mock('../../../lib/daemon-client', () => ({
  daemonClient: { disconnect() {}, connect: async () => {}, connectTo: async () => {} },
}));
vi.mock('../../../lib/provider-info', () => ({ loadProviderInfo() {}, resetProviderInfo() {} }));

const personal = (url: string) => {
  const projects = new URL(url).pathname === '/api/projects';
  const linked = world.linked;
  const data = projects
    ? [{ id: 'p', name: linked ? 'Garden' : 'Private garden' }]
    : linked && url.endsWith('/cloud-link')
      ? { cloudProjectId: 'garden' }
      : new URL(url).pathname === '/api/chats'
        ? []
        : { bots: [{ id: 'iris', name: 'Iris', chatId: 'ideas' }] };
  const body = JSON.stringify({ success: true, data });
  return { ok: true, status: 200, url, json: async () => JSON.parse(body), text: async () => body };
};

/** Set anew before each test. */
export const world = {} as { cloud: ReturnType<typeof fakeCloud>; linked?: boolean };
export const Stack = () => {
  useSharedDirectoryPolling();
  return (
    <>
      {route.params.project ? <ProjectScreen /> : <ProjectsScreen />}
      <CloudScreen />
      <SharedBotScreen />
    </>
  );
};

beforeEach(() => {
  vi.stubEnv('EXPO_PUBLIC_MAINFRAME_CLOUD_URL', CLOUD);
  vi.stubEnv('EXPO_PUBLIC_MAINFRAME_WORKER_DOMAIN', 'bots.example');
  world.linked = false;
  world.cloud = fakeCloud();
  route.params = {};
  stored.writes = [];
  useServersStore.setState({
    servers: [{ id: 'north', label: 'north', host: 'https://north.example', pairedAt: 1 }],
    activeId: 'north',
    disconnected: [],
    status: { north: 'connected' },
  });
  vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
    url.startsWith('https://north.example') ? personal(url) : world.cloud.fetch(url, init),
  );
});
afterEach(async () => {
  await act(async () => void (await signOutOfCloud()));
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

export async function signIn(open = true) {
  const view = render(<Stack />);
  fireEvent.click(await screen.findByText('Sign in to Mainframe Cloud'));
  expect(await screen.findByText('WXYZ-1234')).toBeVisible();
  await screen.findByText('Signed in as', undefined, { timeout: 3000 });
  if (open) {
    fireEvent.click(await screen.findByText('Garden'));
    view.rerender(<Stack />);
  }
  return view;
}

export async function openRow(name: RegExp) {
  fireEvent.click(await screen.findByRole('button', { name }));
}

export { route, sheet, stored };
