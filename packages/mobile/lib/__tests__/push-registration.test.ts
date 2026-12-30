import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({
  permission: 'undetermined',
  answer: 'granted',
  asked: 0,
  stored: new Map<string, string>(),
  connection: new Set<(connected: boolean) => void>(),
}));
vi.mock('expo-notifications', () => ({
  getPermissionsAsync: async () => ({ status: phone.permission }),
  requestPermissionsAsync: async () => {
    phone.asked++;
    return { status: (phone.permission = phone.answer) };
  },
  getExpoPushTokenAsync: async () => ({ data: 'expo-token' }),
}));
vi.mock('expo-device', () => ({ isDevice: true }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { extra: { eas: { projectId: 'eas' } } } } }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'phone-1' }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => phone.stored.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void phone.stored.set(key, value),
  deleteItemAsync: async (key: string) => void phone.stored.delete(key),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('../daemon-client', () => ({
  daemonClient: {
    onConnectionChange(listener: (connected: boolean) => void) {
      phone.connection.add(listener);
      return () => void phone.connection.delete(listener);
    },
  },
}));

const offline = new Set<string>();
const posts: string[] = [];
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const connect = async () => {
  phone.connection.forEach((listener) => listener(true));
  await settle();
};
let stop = () => {};

async function start(...workers: string[]) {
  const { useServersStore } = await import('../../store/servers');
  const { setToken } = await import('../token-store');
  const { keepPushRegistered } = await import('../push-registration');
  const pair = async (id: string) => {
    if (!useServersStore.getState().servers.some((server) => server.id === id))
      useServersStore.getState().addServer({ id, label: id, host: `https://${id}.example` });
    await setToken(id, `${id}-${Math.random()}`);
  };
  for (const id of workers) await pair(id);
  stop = keepPushRegistered();
  await settle();
  return { pair, store: useServersStore };
}

beforeEach(() => {
  vi.resetModules();
  Object.assign(phone, { permission: 'undetermined', answer: 'granted', asked: 0 });
  phone.stored.clear();
  offline.clear();
  posts.length = 0;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { hostname, pathname } = new URL(url);
    const worker = hostname.split('.')[0]!;
    if (offline.has(worker)) throw new Error('offline');
    expect(pathname).toBe('/api/auth/register-push');
    expect(new Headers(init.headers).get('Authorization')).toBe(`Bearer ${phone.stored.get(`daemon_token_${worker}`)}`);
    expect(JSON.parse(String(init.body))).toEqual({ deviceId: 'mobile-phone-1', pushToken: 'expo-token' });
    posts.push(worker);
    return new Response(JSON.stringify({ success: true }));
  });
});
afterEach(() => {
  stop();
  vi.unstubAllGlobals();
});

it('never asks by itself, and registers the phone where it is paired as soon as the person allows it', async () => {
  await start('north');
  await connect();
  expect(phone.asked).toBe(0);
  expect(posts).toEqual([]);
  const { askForPush } = await import('../push-registration');
  expect(await askForPush()).toBe('granted');
  await settle();
  expect(phone.asked).toBe(1);
  expect(posts).toEqual(['north']);
});

it('registers every paired worker, once, and tries again only where it failed', async () => {
  phone.permission = 'granted';
  offline.add('south');
  await start('north', 'south');
  expect(posts).toEqual(['north']);
  offline.clear();
  await connect();
  await connect();
  expect(posts).toEqual(['north', 'south']);
});

it('registers again with a worker that was paired again', async () => {
  phone.permission = 'granted';
  const { pair } = await start('north', 'south');
  await pair('south');
  await settle();
  expect(posts).toEqual(['north', 'south', 'south']);
});

it('leaves a disconnected worker alone until it is connected again', async () => {
  phone.permission = 'granted';
  const { store } = await start('north');
  store.getState().setDisconnected('south', true);
  store.getState().addServer({ id: 'south', label: 'south', host: 'https://south.example' });
  phone.stored.set('daemon_token_south', 'south-token');
  await connect();
  expect(posts).toEqual(['north']);
  store.getState().setDisconnected('south', false);
  await settle();
  expect(posts).toEqual(['north', 'south']);
});

it('registers nowhere after a refusal', async () => {
  phone.answer = 'denied';
  await start('north');
  const { askForPush } = await import('../push-registration');
  expect(await askForPush()).toBe('denied');
  await connect();
  expect(posts).toEqual([]);
});
