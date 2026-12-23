import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('expo-secure-store', () => ({
  getItemAsync: async (name: string) => name.replace('daemon_token_', 'token of '),
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));

const { useServersStore } = await import('../../../store/servers');
const { createPhoneVoiceApi } = await import('../voice-api');

type Voice = 'key' | 'no key' | 'offline' | 'voice_access_denied';
let workers: Record<string, Voice>;
let calls: string[];

const reply = (status: number, body: object) => new Response(JSON.stringify(body), { status });

/** The paired workers, each at its own address. An offline one never answers, so only the time limit ends the call. */
async function network(url: string, init: RequestInit): Promise<Response> {
  const { hostname, pathname } = new URL(url);
  const id = hostname.split('.')[0]!;
  const sent = new Headers(init.headers).get('Authorization');
  calls.push(`${init.method} ${pathname} at ${id}`);
  expect(sent).toBe(`Bearer token of ${id}`);
  const voice = workers[id]!;
  if (voice === 'offline')
    return new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(new Error('timed out'))));
  if (voice === 'voice_access_denied') return reply(403, { success: false, error: 'No', code: voice });
  if (pathname.endsWith('/status')) return reply(200, { success: true, data: { hasKey: voice === 'key' } });
  return reply(200, { success: true, data: { sessionId: `session at ${id}`, text: 'words' } });
}

function pair(next: Record<string, Voice>, disconnected: string[] = []) {
  workers = next;
  const servers = Object.keys(next).map((id) => ({ id, label: id, host: `${id}.example`, pairedAt: 0 }));
  useServersStore.setState({ servers, activeId: servers[0]?.id ?? null, disconnected });
}

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  vi.stubGlobal('fetch', network);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each<[string, Record<string, Voice>, string]>([
  ['the chat’s worker, though another one has a key too', { studio: 'key', laptop: 'key' }, 'laptop'],
  ['another worker when the chat’s has none', { studio: 'key', laptop: 'no key' }, 'studio'],
  ['another worker when the chat’s belongs to a project', { studio: 'key', laptop: 'voice_access_denied' }, 'studio'],
  ['another worker when the chat’s is offline', { studio: 'key', laptop: 'offline' }, 'studio'],
])('uses the key of %s', async (_, paired, holder) => {
  pair(paired);
  const api = createPhoneVoiceApi(() => 'laptop');
  const status = api.status();
  await vi.advanceTimersByTimeAsync(8_000);
  expect(await status).toMatchObject({ hasKey: true });
  calls = [];
  await api.transcribe({ audio: '', mediaType: 'audio/mp4', durationMs: 1 });
  await api.startLive({ sdp: 'offer' });
  expect(calls).toEqual([`POST /api/voice/transcriptions at ${holder}`, `POST /api/voice/live at ${holder}`]);
});

it('starts at once when the chat’s worker has a key, whoever else is offline', async () => {
  pair({ laptop: 'offline', studio: 'key' });
  let ready = false;
  void createPhoneVoiceApi(() => 'studio')
    .status()
    .then(() => (ready = true));
  await vi.advanceTimersByTimeAsync(100);
  expect(ready).toBe(true);
});

it('says that no key was found when a worker without one answers', async () => {
  pair({ laptop: 'offline', studio: 'no key' });
  const status = createPhoneVoiceApi(() => 'laptop').status();
  await vi.advanceTimersByTimeAsync(8_000);
  expect(await status).toMatchObject({ hasKey: false });
});

it.each<[string, Record<string, Voice>, object]>([
  ['the worker’s own reason', { laptop: 'offline', studio: 'voice_access_denied' }, { code: 'voice_access_denied' }],
  ['that nobody answered', { laptop: 'offline' }, { message: 'No worker answered.' }],
  ['that nobody answered when nothing is paired', {}, { message: 'No worker answered.' }],
])('gives %s when no worker can offer voice', async (_, paired, reason) => {
  pair(paired);
  const failed = expect(createPhoneVoiceApi(() => null).status()).rejects.toMatchObject(reason);
  await vi.advanceTimersByTimeAsync(8_000);
  await failed;
});

it('never asks a worker the person disconnected', async () => {
  pair({ studio: 'key', laptop: 'no key' }, ['studio']);
  expect(await createPhoneVoiceApi(() => 'studio').status()).toMatchObject({ hasKey: false });
  expect(calls).toEqual(['GET /api/voice/status at laptop']);
});

it('ends a session at the worker that started it, though another one holds the key by then', async () => {
  pair({ studio: 'key', laptop: 'no key' });
  let chatWorker = 'studio';
  const api = createPhoneVoiceApi(() => chatWorker);
  await api.status();
  const { sessionId } = await api.startLive({ sdp: 'offer' });
  workers.laptop = 'key';
  chatWorker = 'laptop';
  await api.status();
  calls = [];
  await api.endLive(sessionId);
  expect(calls).toEqual(['DELETE /api/voice/live/session%20at%20studio at studio']);
});
