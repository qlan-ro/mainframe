import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import BotListScreen from '../../app/bots';
import BotChatScreen from '../../app/bot';
import { useServersStore, type ServerStatus } from '../../store/servers';
import { useChatsStore } from '../../store/chats';
import { useTokenRevisions } from '../../lib/token-store';

const route = vi.hoisted(() => ({ params: {} }));
vi.mock('expo-router', async () => ({
  router: {
    push: ({ params }: typeof route) => {
      route.params = params;
    },
  },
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
vi.mock('lucide-react-native', async (original) => ({
  ...(await original<object>()),
  MessageSquare: () => null,
  Server: () => null,
}));
vi.mock('react-native-reanimated', () => ({ default: {} }));
vi.mock('expo-crypto', () => ({}));
vi.mock('expo/fetch', () => ({ fetch: (...args: Parameters<typeof fetch>) => globalThis.fetch(...args) }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => (key === `daemon_token_${unpaired}` ? null : key),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));
vi.mock('../../lib/daemon-client', () => ({
  daemonClient: { disconnect() {}, connectTo: async () => {} },
}));
vi.mock('../../lib/provider-info', () => ({ loadProviderInfo() {}, resetProviderInfo() {} }));
vi.mock('../chat/embed/EmbeddedChat', async () => {
  const { ChatHeader } = await import('../chat/ChatHeader');
  return {
    EmbeddedChat: ({ chatId }: { chatId: string }) => (
      <>
        <ChatHeader chat={undefined} isWorking={false} />
        <p>Transcript {chatId}</p>
      </>
    ),
  };
});

const servers = ['north', 'south'].map((id) => ({ id, label: id, host: `https://${id}.example`, pairedAt: 1 }));
const status = (id: string, value: ServerStatus) =>
  act(async () => {
    useServersStore.getState().setStatus(id, value);
  });
const ok = (data: unknown) => ({
  ok: true,
  status: 200,
  json: async () => ({ success: true, data }),
  text: async () => JSON.stringify({ success: true, data }),
});
let home: string | null;
let offline: string | null;
let unpaired: string | null;
const fetchWorker = vi.fn(async (url: string, _init: RequestInit) => {
  const { hostname, pathname } = new URL(url);
  const worker = hostname.split('.')[0];
  if (worker === offline) throw new Error('offline');
  if (pathname === '/api/projects') return ok([{ id: 'p', name: `Garden ${worker}` }]);
  if (pathname === '/api/projects/p/bots')
    return ok({
      bots: [
        { id: 'atlas', name: 'Atlas', coordinator: true, chatId: home },
        { id: 'iris', name: 'Iris', chatId: 'ideas' },
        { id: 'new', name: 'No thread', chatId: null },
      ],
    });
  if (pathname.startsWith('/api/chats/'))
    return ok({ id: pathname.split('/').pop(), projectId: 'p', status: 'active' });
  return ok([]);
});

let pairing = 0;
beforeEach(() => {
  pairing += 1;
  home = 'home';
  offline = null;
  unpaired = null;
  useServersStore.setState({
    servers: servers.map((server) => ({ ...server, pairedAt: pairing })),
    activeId: 'north',
    status: { north: 'connected', south: 'connected' },
  });
  useTokenRevisions.setState({}, true);
  fetchWorker.mockClear();
  vi.stubGlobal('fetch', fetchWorker);
});
afterAll(() => vi.unstubAllGlobals());

it('lists both paired workers without switching and opens only the selected worker', async () => {
  const view = render(<BotListScreen />);
  await screen.findByText('Garden north');
  const row = await screen.findByRole('button', { name: /Garden south, Home .*south/ });
  expect(screen.queryByText('No thread')).toBeNull();
  expect(useServersStore.getState().activeId).toBe('north');
  fireEvent.click(row);
  view.rerender(<BotChatScreen />);
  await screen.findByText('Connecting to south…');
  expect(screen.queryByText('Transcript home')).toBeNull();
  await waitFor(() => expect(useServersStore.getState().activeId).toBe('south'));
  await status('south', 'connected');
  expect(await screen.findByText('Garden south · south')).toBeVisible();
  expect(screen.getByText('Transcript home')).toBeVisible();
  expect(useChatsStore.getState().focusedChatId).toBe('home');
  for (const [url, init] of fetchWorker.mock.calls) {
    const worker = new URL(url).hostname.split('.')[0];
    expect(init.method).toBe('GET');
    expect(init.headers).toMatchObject({ Authorization: `Bearer daemon_token_${worker}` });
    if (url.endsWith('/chats/home')) expect(worker).toBe('south');
  }
  await act(async () => useServersStore.getState().setActive('north'));
  expect(screen.queryByText('Transcript home')).toBeNull();
  expect(await screen.findByText(/conversation is unavailable on south/)).toBeVisible();
});

it('resumes the same specialist after disconnect and drops the directory after new pairing', async () => {
  const view = render(<BotListScreen />);
  fireEvent.click(await screen.findByRole('button', { name: /Garden north, Iris, north .*Available/ }));
  view.rerender(<BotChatScreen />);
  expect(await screen.findByText('Transcript ideas')).toBeVisible();
  await status('north', 'unreachable');
  expect(screen.queryByText('Transcript ideas')).toBeNull();
  await status('north', 'connected');
  expect(await screen.findByText('Transcript ideas')).toBeVisible();
  await act(async () => useTokenRevisions.setState({ north: 1 }));
  expect(screen.queryByText('Transcript ideas')).toBeNull();
});

it('refuses to open a replacement thread when the directory changes', async () => {
  const view = render(<BotListScreen />);
  const row = await screen.findByRole('button', { name: /Garden north, Home .*Available/ });
  home = 'replacement';
  fireEvent.click(row);
  view.rerender(<BotChatScreen />);
  expect(await screen.findByText(/conversation is unavailable/)).toBeVisible();
  expect(fetchWorker.mock.calls.some(([url]) => url.includes('/chats/'))).toBe(false);
});

it('ignores a directory response from a superseded pairing', async () => {
  let complete!: () => void;
  fetchWorker.mockImplementationOnce(
    async () =>
      new Promise((resolve) => {
        complete = () => resolve(ok([{ id: 'stale', name: 'Old project' }]));
      }),
  );
  render(<BotListScreen />);
  await waitFor(() => expect(complete).toBeDefined());
  expect(await screen.findByText('Garden south')).toBeVisible();
  await act(async () => {
    useTokenRevisions.setState({ north: 1 });
    complete();
  });
  expect(await screen.findByText('Garden north')).toBeVisible();
  expect(fetchWorker.mock.calls.some(([url]) => url.includes('/stale/'))).toBe(false);
});

it('lists a healthy worker while another needs pairing', async () => {
  unpaired = 'south';
  render(<BotListScreen />);
  expect(await screen.findByText('Garden north')).toBeVisible();
  expect(await screen.findByText('Pair again')).toBeVisible();
  expect(useServersStore.getState().activeId).toBe('north');
  expect(fetchWorker.mock.calls.some(([url]) => url.includes('south.example'))).toBe(false);
});

it('keeps known conversations visible offline while another worker remains usable', async () => {
  const view = render(<BotListScreen />);
  await screen.findByText('Garden north');
  offline = 'north';
  view.unmount();
  const next = render(<BotListScreen />);
  const row = await screen.findByRole('button', { name: /Garden north, Iris, north .*Offline/ });
  expect(await screen.findByRole('button', { name: /Garden south, Iris, south .*Available/ })).toBeEnabled();
  fireEvent.click(row);
  next.rerender(<BotChatScreen />);
  expect(await screen.findByText('north is offline. Iris opens when it reconnects.')).toBeVisible();
  expect(screen.queryByText('Transcript ideas')).toBeNull();
  expect(useServersStore.getState().activeId).toBe('north');
  offline = null;
  fireEvent.click(screen.getByText('Retry'));
  expect(await screen.findByText('Transcript ideas')).toBeVisible();
});

it('opens an offline conversation when the active worker reconnects, without going back', async () => {
  const view = render(<BotListScreen />);
  const row = await screen.findByRole('button', { name: /Garden north, Iris, north .*Available/ });
  offline = 'north';
  await status('north', 'unreachable');
  fireEvent.click(row);
  view.rerender(<BotChatScreen />);
  expect(await screen.findByText('north is offline. Iris opens when it reconnects.')).toBeVisible();
  await waitFor(() => expect(fetchWorker.mock.calls.some(([url]) => url.includes('north.example'))).toBe(true));
  offline = null;
  await status('north', 'connected');
  expect(await screen.findByText('Transcript ideas')).toBeVisible();
  expect(useChatsStore.getState().focusedChatId).toBe('ideas');
});

it.each([
  {
    name: 'opens it on that worker when its conversation is unchanged',
    change: () => {},
    expectResult: async () => {
      await waitFor(() => expect(useServersStore.getState().activeId).toBe('south'));
      await status('south', 'connected');
      expect(await screen.findByText('Garden south · south')).toBeVisible();
      expect(screen.getByText('Transcript home')).toBeVisible();
    },
  },
  {
    name: 'stays put when its conversation changed',
    change: () => (home = 'replacement'),
    expectResult: async () => {
      expect(await screen.findByText(/conversation is unavailable on south/)).toBeVisible();
      expect(screen.queryByText('Retry')).toBeNull();
      expect(useServersStore.getState().activeId).toBe('north');
      expect(fetchWorker.mock.calls.some(([url]) => url.includes('/chats/'))).toBe(false);
    },
  },
])('revalidates an offline non-active worker on retry and $name', async ({ change, expectResult }) => {
  const view = render(<BotListScreen />);
  const row = await screen.findByRole('button', { name: /Garden south, Home .*south .*Available/ });
  offline = 'south';
  fireEvent.click(row);
  view.rerender(<BotChatScreen />);
  fireEvent.click(await screen.findByText('Retry'));
  expect(await screen.findByText('south is offline. Retry when it is back online.')).toBeVisible();
  offline = null;
  change();
  fireEvent.click(screen.getByText('Retry'));
  await expectResult();
});

it.each([
  ['denied', () => (unpaired = 'north')],
  ['replaced', () => useTokenRevisions.setState({ north: 1 })],
])('asks to pair again when the pairing is %s, with no retry or fallback', async (_name, breakPairing) => {
  const view = render(<BotListScreen />);
  const row = await screen.findByRole('button', { name: /Garden north, Iris, north .*Available/ });
  offline = 'north';
  await status('north', 'unreachable');
  fireEvent.click(row);
  view.rerender(<BotChatScreen />);
  await screen.findByText('Retry');
  offline = null;
  await act(async () => breakPairing());
  fireEvent.click(screen.queryByText('Retry') ?? document.body);
  await status('north', 'connected');
  expect(await screen.findByText('Pair north again, then open this conversation from Bots.')).toBeVisible();
  expect(screen.queryByText('Retry')).toBeNull();
  expect(screen.queryByText('Transcript ideas')).toBeNull();
  expect(useServersStore.getState().activeId).toBe('north');
  expect(fetchWorker.mock.calls.some(([url]) => url.includes('/chats/'))).toBe(false);
});

it('offers a retry when a directory fails and restores the list on success', async () => {
  offline = 'north';
  render(<BotListScreen />);
  const retry = await screen.findByRole('button', { name: /retry/ });
  expect(await screen.findByText('Garden south')).toBeVisible();
  offline = null;
  fireEvent.click(retry);
  expect(await screen.findByRole('button', { name: /Garden north, Iris/ })).toBeEnabled();
});
