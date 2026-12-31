import { act } from '@testing-library/react';
import { afterAll, beforeEach, vi } from 'vitest';
import { useServersStore, type ServerStatus } from '../../../store/servers';
import { useTokenRevisions } from '../../../lib/token-store';

const route = vi.hoisted(() => ({ params: {} }));
vi.mock('expo-router', async () => ({
  router: {
    back: () => {
      route.params = {};
    },
    push: ({ params }: typeof route) => {
      route.params = params;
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
vi.mock('react-native', async (original) => ({ ...(await original<object>()), RefreshControl: () => null }));
vi.mock('react-native-reanimated', () => ({ default: {} }));
vi.mock('expo-crypto', () => ({}));
vi.mock('expo/fetch', () => ({ fetch: (...args: Parameters<typeof fetch>) => globalThis.fetch(...args) }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => (key === `daemon_token_${world.unpaired}` ? null : key),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));
vi.mock('../../../lib/daemon-client', () => ({
  daemonClient: { disconnect() {}, reconnect: vi.fn(), connect: async () => {}, connectTo: async () => {} },
}));
vi.mock('../../../lib/provider-info', () => ({ loadProviderInfo() {}, resetProviderInfo() {} }));
vi.mock('../../chat/embed/EmbeddedChat', async () => {
  const { useChatsStore } = await import('../../../store/chats');
  const { ChatHeader } = await import('../../chat/ChatHeader');
  return {
    EmbeddedChat: ({ chatId }: { chatId: string }) => (
      <>
        <ChatHeader
          chat={useChatsStore((s) => s.chats.find((c) => c.id === chatId))}
          isWorking={false}
          onSearch={() => {}}
        />
        <p>Transcript {chatId}</p>
      </>
    ),
  };
});

const servers = ['north', 'south'].map((id) => ({ id, label: id, host: `https://${id}.example`, pairedAt: 1 }));
export const status = (id: string, value: ServerStatus) =>
  act(async () => {
    useServersStore.getState().setStatus(id, value);
  });
export const ok = (data: unknown) => ({
  ok: true,
  status: 200,
  json: async () => ({ success: true, data }),
  text: async () => JSON.stringify({ success: true, data }),
});
export const session =
  (id: string, title: string, minute: number, more: object = {}) =>
  (worker: string) => ({
    id,
    title,
    projectId: `p-${worker}`,
    adapterId: 'claude',
    status: 'active',
    temporary: false,
    noProject: false,
    createdAt: '2026-12-20T10:00:00Z',
    updatedAt: new Date(Date.UTC(2026, 11, 20, 10, minute)).toISOString(),
    ...more,
  });
const defaults = {
  home: 'home',
  /** What each project's coordinator is called. */
  coordinator: 'Coordinator',
  sameName: false,
  /** A second project, with nothing in it. */
  empty: null as string | null,
  /** Pins and hidden projects as the workers keep them, by project. */
  places: {} as Record<string, { pinnedAt?: string; hidden?: boolean }>,
  sessions: [] as ReturnType<typeof session>[],
  homeWaits: false,
  proposals: [] as object[],
  /** Each worker's bots without a project. */
  projectless: [] as { chatId: string; [field: string]: unknown }[],
  offline: null as string | null,
  unpaired: null as string | null,
};
/** What the two fake workers answer. Reset before each test. */
export const world = { ...defaults };
export const fetchWorker = vi.fn(async (url: string, init: RequestInit) => {
  const { hostname, pathname } = new URL(url);
  const worker = hostname.split('.')[0];
  if (worker === world.offline) throw new Error('offline');
  if (pathname === '/api/projects')
    return ok([
      { id: `p-${worker}`, name: world.sameName ? 'Garden' : `Garden ${worker}`, ...world.places[`p-${worker}`] },
      ...(world.empty ? [{ id: 'p-empty', name: world.empty, ...world.places['p-empty'] }] : []),
    ]);
  const placed = /^\/api\/projects\/([^/]+)\/place$/.exec(pathname)?.[1];
  if (placed) {
    const { pinned, hidden } = JSON.parse(String(init.body)) as { pinned?: boolean; hidden?: boolean };
    const { [placed]: before } = world.places;
    const pinnedAt = pinned === undefined ? before?.pinnedAt : pinned ? '2026-12-20T10:00:00Z' : undefined;
    world.places = { ...world.places, [placed]: { pinnedAt, hidden: hidden ?? before?.hidden } };
    return ok(null);
  }
  if (pathname === '/api/projects/mainframe-no-project/bots')
    return ok({ bots: [{ id: 'aide', name: 'Aide', coordinator: true, chatId: 'aide' }, ...world.projectless] });
  if (pathname === '/api/projects/p-empty/bots') return ok({ bots: [] });
  if (pathname === '/api/chats')
    return ok(
      [
        session('home', 'Home chat', 9, { decisionWaiting: world.homeWaits }),
        session(`plan-${worker}`, `Plan from ${worker}`, worker === 'north' ? 1 : 2),
        ...world.sessions,
      ].map((make) => make(worker!)),
    );
  if (pathname === `/api/projects/p-${worker}/bots`)
    return ok({
      bots: [
        { id: 'coordinator', name: world.coordinator, coordinator: true, chatId: world.home },
        { id: 'iris', name: 'Iris', chatId: 'ideas' },
        { id: 'new', name: 'No thread', chatId: null },
      ],
    });
  if (pathname === `/api/projects/p-${worker}/bots/handoffs`) return ok(world.proposals);
  if (pathname.startsWith('/api/chats/')) {
    const id = pathname.split('/').pop();
    return ok({
      id,
      projectId: world.projectless.some(({ chatId }) => chatId === id) ? 'mainframe-no-project' : `p-${worker}`,
      status: 'active',
      updatedAt: '2026-12-20T11:00:00Z',
      branchName: `fix-${worker}`,
    });
  }
  return ok([]);
});

let pairing = 0;
beforeEach(() => {
  pairing += 1;
  Object.assign(world, defaults);
  useServersStore.setState({
    servers: servers.map((server) => ({ ...server, pairedAt: pairing })),
    activeId: 'north',
    disconnected: [],
    status: { north: 'connected', south: 'connected' },
  });
  useTokenRevisions.setState({}, true);
  fetchWorker.mockClear();
  vi.stubGlobal('fetch', fetchWorker);
});
afterAll(() => vi.unstubAllGlobals());
