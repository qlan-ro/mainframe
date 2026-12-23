import { setStringAsync } from 'expo-clipboard';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Alert, AppState, Linking } from 'react-native';
import ProjectsScreen from '../../app/(tabs)/projects';
import CloudScreen from '../../app/cloud';
import SharedBotScreen from '../../app/shared-bot';
import { signOutOfCloud } from '../../lib/cloud/account';
import { useServersStore } from '../../store/servers';
import { CLOUD } from '../../lib/cloud/__tests__/fake-auth';
import { BOT_HOST, fakeCloud } from './fake-cloud';

const route = vi.hoisted(() => ({ params: {} as Record<string, string> }));
const stored = vi.hoisted(() => ({ writes: [] as unknown[][] }));
vi.mock('expo-router', async () => ({
  router: { push: ({ params }: typeof route) => (route.params = params ?? {}), back() {} },
  useIsFocused: () => true,
  useFocusEffect: (await import('react')).useEffect,
  useLocalSearchParams: () => route.params,
}));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('expo-blur', () => ({ BlurView: ({ children }: React.PropsWithChildren) => children }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('react-native', async (original) => ({ ...(await original<object>()), RefreshControl: () => null }));
vi.mock('react-native-reanimated', () => ({ default: {} }));
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn(async () => true) }));
vi.mock('expo-haptics', () => ({
  notificationAsync: vi.fn(async () => undefined),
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
vi.mock('../../lib/daemon-client', () => ({
  daemonClient: { disconnect() {}, connect: async () => {}, connectTo: async () => {} },
}));
vi.mock('../../lib/provider-info', () => ({ loadProviderInfo() {}, resetProviderInfo() {} }));

const personal = (url: string) => {
  const projects = new URL(url).pathname === '/api/projects';
  const data = projects
    ? [{ id: 'p', name: 'Private garden' }]
    : new URL(url).pathname === '/api/chats'
      ? []
      : { bots: [{ id: 'iris', name: 'Iris', chatId: 'ideas' }] };
  const body = JSON.stringify({ success: true, data });
  return { ok: true, status: 200, url, json: async () => JSON.parse(body), text: async () => body };
};

let cloud: ReturnType<typeof fakeCloud>;
const Stack = () => (
  <>
    <ProjectsScreen />
    <CloudScreen />
    <SharedBotScreen />
  </>
);

beforeEach(() => {
  vi.stubEnv('EXPO_PUBLIC_MAINFRAME_CLOUD_URL', CLOUD);
  vi.stubEnv('EXPO_PUBLIC_MAINFRAME_WORKER_DOMAIN', 'bots.example');
  cloud = fakeCloud();
  route.params = {};
  stored.writes = [];
  useServersStore.setState({
    servers: [{ id: 'north', label: 'north', host: 'https://north.example', pairedAt: 1 }],
    activeId: 'north',
    disconnected: [],
    status: { north: 'connected' },
  });
  vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
    url.startsWith('https://north.example') ? personal(url) : cloud.fetch(url, init),
  );
});
afterEach(async () => {
  await act(async () => void (await signOutOfCloud()));
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function signIn() {
  const view = render(<Stack />);
  fireEvent.click(await screen.findByText('Sign in to Mainframe Cloud'));
  expect(await screen.findByText('WXYZ-1234')).toBeVisible();
  await screen.findByText('Signed in as', undefined, { timeout: 3000 });
  return view;
}

async function openRow(name: RegExp) {
  fireEvent.click(await screen.findByRole('button', { name }));
}

it('connects Cloud through device sign-in without touching personal workers, and clears it on sign-out', async () => {
  const open = vi.spyOn(Linking, 'openURL');
  const view = render(<Stack />);
  expect(await screen.findByText('Private garden')).toBeVisible();
  expect(cloud.state.calls).toHaveLength(0);
  fireEvent.click(screen.getByText('Sign in to Mainframe Cloud'));
  fireEvent.click(await screen.findByRole('button', { name: 'Open sign-in page' }));
  await waitFor(() => expect(open).toHaveBeenCalledWith(`${CLOUD}/device`));
  expect(setStringAsync).toHaveBeenCalledWith(screen.getByTestId('cloud-sign-in-code').textContent);
  expect(
    await screen.findByRole(
      'button',
      { name: /^Garden, Atlas, Shared bot · Start your conversation/ },
      { timeout: 3000 },
    ),
  ).toBeVisible();
  expect(screen.getByText('Garden · Shared')).toBeVisible();
  expect(JSON.stringify(stored.writes)).not.toMatch(/access-|ticket-/);
  fireEvent.click(screen.getByText('Sign out'));
  expect(screen.queryByText('Garden · Shared')).toBeNull();
  expect(screen.getByRole('button', { name: 'Sign in to Mainframe Cloud' })).toBeVisible();
  await waitFor(() => expect(cloud.state.auth.refresh).toBe(''));
  expect(screen.getByText('Private garden')).toBeVisible();
  route.params = { projectId: 'garden', membershipId: 'm-james', botId: 'atlas' };
  view.rerender(<Stack />);
  expect(screen.getByText('Sign in to Mainframe Cloud from Projects to open shared bots.')).toBeVisible();
});

it('sends in your own direct chat behind the audience notice and retries with the same request ID', async () => {
  const view = await signIn();
  await openRow(/^Garden, Atlas, Shared bot/);
  view.rerender(<Stack />);
  expect(
    await screen.findByText('Everyone with access to Studio worker: Olivia and James can read this conversation.'),
  ).toBeVisible();
  fireEvent.change(screen.getByLabelText('Message Atlas'), { target: { value: 'Check the build' } });
  cloud.state.dropReplies = 2;
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByTestId('shared-bot-send-error')).toBeVisible();
  expect(screen.getByLabelText('Message Atlas')).toHaveValue('Check the build');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(screen.getByLabelText('Message Atlas')).toHaveValue(''));
  const sends = cloud.state.calls.filter((c) => c.url === `${BOT_HOST}/shared-bot/messages`);
  expect(sends).toHaveLength(3);
  expect(sends[0]?.body?.audienceRevision).toBe(3);
  expect(new Set(sends.map((c) => c.body?.requestId)).size).toBe(1);
  expect(sends.every((c) => c.body?.kind === 'direct' && c.auth?.startsWith('Bearer ticket-'))).toBe(true);
  const transcript = await screen.findByTestId('shared-bot-transcript');
  expect(within(transcript).getAllByText('Check the build')).toHaveLength(1);
});

it('does not offer to start a conversation on a worker that did not answer', async () => {
  cloud.state.botOffline = true;
  await signIn();
  expect(await screen.findByRole('button', { name: /^Garden, Atlas, Offline · Shared bot$/ })).toBeVisible();
  expect(screen.queryByRole('button', { name: /Start your conversation/ })).toBeNull();
});

it('copies any finished message of the conversation', async () => {
  const setString = vi.spyOn(await import('expo-clipboard'), 'setStringAsync');
  cloud.state.sessions.push({
    id: 'mine',
    membershipId: 'm-james',
    kind: 'direct',
    updatedAt: '2026-12-19T09:00:00Z',
    running: true,
    waiting: false,
    rows: [
      { role: 'user', text: 'Deploy staging', complete: true },
      { role: 'assistant', text: 'On it', complete: false },
    ],
  });
  const view = await signIn();
  await openRow(/Shared bot · Your conversation/);
  view.rerender(<Stack />);
  fireEvent.click(await screen.findByRole('button', { name: 'Copy message' }));
  await waitFor(() => expect(setString).toHaveBeenCalledWith('Deploy staging'));
});

it('shows a peer’s run read-only without send, stop or approval controls', async () => {
  cloud.state.sessions.push({
    id: 'olivia-1',
    membershipId: 'm-olivia',
    kind: 'direct',
    updatedAt: '2026-12-19T09:00:00Z',
    running: true,
    waiting: true,
    permission: { id: 'ask1', toolName: 'Bash' },
    rows: [{ role: 'user', text: 'Deploy staging', complete: true }],
  });
  const view = await signIn();
  await openRow(/Conversation · Started by Olivia · Read only/);
  view.rerender(<Stack />);
  expect(await screen.findByText('Deploy staging')).toBeVisible();
  expect(screen.getByTestId('shared-bot-readonly')).toHaveTextContent('Started by Olivia · Read only');
  expect(screen.getByText('Waiting for Olivia to answer a request from the bot.')).toBeVisible();
  for (const name of ['Stop', 'Allow once', 'Deny', 'Send']) expect(screen.queryByRole('button', { name })).toBeNull();
  expect(screen.queryByLabelText('Message Atlas')).toBeNull();
  expect(cloud.state.calls.filter((c) => c.url.startsWith(BOT_HOST) && c.method === 'POST')).toHaveLength(0);
});

it('marks the question whose run was stopped', async () => {
  cloud.state.sessions.push({
    id: 'olivia-1',
    membershipId: 'm-olivia',
    kind: 'direct',
    updatedAt: '2026-12-19T09:00:00Z',
    running: false,
    waiting: false,
    rows: [
      { role: 'user', text: 'Deploy staging', complete: true, stopped: true },
      { role: 'user', text: 'Deploy production', complete: true },
    ],
  });
  const view = await signIn();
  await openRow(/Conversation · Started by Olivia · Read only/);
  view.rerender(<Stack />);
  expect(await screen.findByTestId('shared-bot-row-0')).toHaveTextContent('Stopped');
  expect(screen.getByTestId('shared-bot-row-1')).not.toHaveTextContent('Stopped');
});

it('lets the initiator allow only after the exact tool input loads, and stop the run', async () => {
  let release!: () => void;
  cloud.state.hold = new Promise<void>((resolve) => (release = resolve));
  cloud.state.sessions.push({
    id: 'consult-1',
    membershipId: 'm-james',
    kind: 'consult',
    updatedAt: '2026-12-19T09:00:00Z',
    running: true,
    waiting: true,
    permission: { id: 'ask1', toolName: 'Bash' },
    rows: [],
  });
  const view = await signIn();
  await openRow(/Consult · Started by you/);
  view.rerender(<Stack />);
  expect(await screen.findByText('You asked Atlas this from a session.')).toBeVisible();
  expect(await screen.findByText('Loading tool input…')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Allow once' })).toBeDisabled();
  release();
  expect(await screen.findByText(/"command": "rm -rf build"/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Allow once' }));
  await waitFor(() => expect(screen.queryByText('Allow Bash to run once?')).toBeNull());
  const decision = cloud.state.calls.find((c) => c.url.endsWith('/consult-1/permission') && c.method === 'POST');
  expect(decision?.body).toEqual({ permissionId: 'ask1', decision: 'allow' });
  expect(screen.queryByLabelText('Message Atlas')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull());
});

it('closes the conversation and drops its draft when access to the bot ends', async () => {
  const view = await signIn();
  await openRow(/^Garden, Atlas, Shared bot/);
  view.rerender(<Stack />);
  fireEvent.change(await screen.findByLabelText('Message Atlas'), { target: { value: 'secret plan' } });
  cloud.state.botAccess = false;
  await act(async () => (AppState as unknown as { emit: (s: string) => void }).emit('active'));
  expect(await screen.findByText('You no longer have access to this shared bot. Go back to Projects.')).toBeVisible();
  expect(screen.queryByLabelText('Message Atlas')).toBeNull();
  cloud.state.botAccess = true;
  await act(async () => (AppState as unknown as { emit: (s: string) => void }).emit('active'));
  expect(await screen.findByLabelText('Message Atlas')).toHaveValue('');
});

it('names only the chosen people as readers of a bot meant for them', async () => {
  cloud.state.bot = { audience: 'selected', membershipIds: ['m-james'] };
  const view = await signIn();
  await openRow(/^Garden, Atlas, Shared bot/);
  view.rerender(<Stack />);
  expect(await screen.findByText('Olivia and James can read this conversation.')).toBeVisible();
});

it('keeps a removed bot’s conversation open to read, and lists it under Projects', async () => {
  const updatedAt = '2026-12-19T09:00:00Z';
  const rows = [{ role: 'user' as const, text: 'Deploy staging', complete: true }];
  cloud.state.sessions.push({
    id: 'mine',
    membershipId: 'm-james',
    kind: 'direct',
    updatedAt,
    running: false,
    waiting: false,
    rows,
  });
  const view = await signIn();
  await openRow(/^Garden, Atlas, Shared bot/);
  view.rerender(<Stack />);
  expect(await screen.findByLabelText('Message Atlas')).toBeVisible();
  cloud.state.removed = true;
  await act(async () => (AppState as unknown as { emit: (s: string) => void }).emit('active'));
  expect(
    await screen.findByText('The project owner removed Atlas. You can still read this conversation.'),
  ).toBeVisible();
  expect(await screen.findByText('Deploy staging')).toBeVisible();
  expect(screen.queryByLabelText('Message Atlas')).toBeNull();
  expect(await screen.findByRole('button', { name: /Atlas, Removed · Conversation · Started by you/ })).toBeVisible();
});

it('shows a chat someone handed over, and declines it', async () => {
  const offer = { projectId: 'garden', ownerId: 'm-olivia', recipientId: 'm-james', title: 'Fix the pump' };
  cloud.state.offers = [
    { ...offer, id: 'o1', status: 'pending' },
    { ...offer, id: 'o2', status: 'pending', title: 'Not mine', recipientId: 'm-olivia' },
  ] as typeof cloud.state.offers;
  const alert = vi.spyOn(Alert, 'alert');
  await signIn();
  await openRow(/Garden, Fix the pump, Olivia handed you this chat/);
  expect(screen.queryByText('Not mine')).toBeNull();
  const [title, message, buttons] = alert.mock.lastCall as unknown as [
    string,
    string,
    { text: string; onPress?: () => void }[],
  ];
  expect(title).toBe('Fix the pump');
  expect(message).toBe('Olivia handed you this chat. To take it over, open Mainframe on your computer.');
  buttons.find(({ text }) => text === 'Decline')?.onPress?.();
  await waitFor(() => expect(screen.queryByText('Fix the pump')).toBeNull());
  expect(cloud.state.offers[0]?.status).toBe('declined');
});
