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
vi.mock('expo-secure-store', () => ({ getItemAsync: async (key: string) => key }));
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
  act(() => {
    useServersStore.getState().setStatus(id, value);
  });
const ok = (data: unknown) => ({ ok: true, status: 200, json: async () => ({ success: true, data }) });
let home: string | null;
const fetchWorker = vi.fn(async (url: string, _init: RequestInit) => {
  const { hostname, pathname } = new URL(url);
  const worker = hostname.split('.')[0];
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

it('connects back to the original worker for a cached Home even when IDs match', async () => {
  const view = render(<BotListScreen />);
  await screen.findByText('Garden north');
  expect(screen.queryByText('No thread')).toBeNull();
  expect(fetchWorker.mock.calls.every(([url]) => url.startsWith('https://north.example/'))).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'south, Disconnected, Connect' }));
  status('south', 'connected');
  await screen.findByText('Garden south');
  fireEvent.click(screen.getByRole('button', { name: /Garden north, Home .*north .*Disconnected, Connect/ }));
  view.rerender(<BotChatScreen />);
  expect(screen.getByText('Connecting to north…')).toBeVisible();
  expect(screen.queryByText('Transcript home')).toBeNull();
  status('north', 'connected');
  expect(await screen.findByText('Garden north · north')).toBeVisible();
  expect(screen.getByText('Transcript home')).toBeVisible();
  expect(useChatsStore.getState().focusedChatId).toBe('home');
  for (const [url, init] of fetchWorker.mock.calls) {
    const worker = new URL(url).hostname.split('.')[0];
    expect(init.method).toBe('GET');
    expect(init.headers).toMatchObject({ Authorization: `Bearer daemon_token_${worker}` });
    if (url.endsWith('/chats/home')) expect(worker).toBe('north');
  }
  act(() => {
    useServersStore.getState().setActive('south');
  });
  expect(screen.queryByText('Transcript home')).toBeNull();
});

it('resumes the same specialist after disconnect and drops the directory after new pairing', async () => {
  const view = render(<BotListScreen />);
  fireEvent.click(await screen.findByRole('button', { name: /Garden north, Iris, north .*Connected/ }));
  view.rerender(<BotChatScreen />);
  expect(await screen.findByText('Transcript ideas')).toBeVisible();
  status('north', 'unreachable');
  expect(screen.queryByText('Transcript ideas')).toBeNull();
  status('north', 'connected');
  expect(await screen.findByText('Transcript ideas')).toBeVisible();
  act(() => useTokenRevisions.setState({ north: 1 }));
  expect(screen.queryByText('Transcript ideas')).toBeNull();
});

it('refuses to open a replacement thread when the directory changes', async () => {
  const view = render(<BotListScreen />);
  const row = await screen.findByRole('button', { name: /Garden north, Home .*Connected/ });
  home = 'replacement';
  fireEvent.click(row);
  view.rerender(<BotChatScreen />);
  expect(await screen.findByText(/conversation is unavailable/)).toBeVisible();
  expect(fetchWorker.mock.calls.some(([url]) => url.includes('/chats/'))).toBe(false);
});

it('drops an old project list after a switch away and back', async () => {
  let complete!: () => void;
  fetchWorker.mockImplementationOnce(
    async () =>
      new Promise((resolve) => {
        complete = () => resolve(ok([{ id: 'stale', name: 'Old project' }]));
      }),
  );
  render(<BotListScreen />);
  await waitFor(() => expect(complete).toBeDefined());
  await act(async () => {
    useServersStore.getState().setActive('south');
    useServersStore.getState().setActive('north');
    complete();
  });
  expect(fetchWorker.mock.calls.some(([url]) => url.includes('/stale/'))).toBe(false);
});

it('offers a retry when the directory fails and restores the list on success', async () => {
  fetchWorker.mockRejectedValueOnce(new Error('offline'));
  render(<BotListScreen />);
  fireEvent.click(await screen.findByRole('button', { name: /retry/ }));
  expect(await screen.findByRole('button', { name: /Garden north, Iris/ })).toBeEnabled();
});

it('keeps known conversations visible offline and offers a reconnect to that worker', async () => {
  const view = render(<BotListScreen />);
  await screen.findByText('Garden north');
  status('north', 'unreachable');
  fireEvent.click(screen.getByRole('button', { name: /Garden north, Iris, north .*Offline, Reconnect/ }));
  view.rerender(<BotChatScreen />);
  expect(screen.queryByText('Transcript ideas')).toBeNull();
  status('north', 'connected');
  expect(await screen.findByText('Transcript ideas')).toBeVisible();
});
