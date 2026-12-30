import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { mfToast } from '@/lib/toast';
import { resetHostForTesting, setHostForTesting, type HostBridge } from '@/lib/host';
import { createShelf } from '@/lib/unsent-shelf';
import { memoryKey } from '../../projects/PrivateMemory';
import { readLocalKnowledge } from '../../projects/knowledge-command';
import { readGlobalMemory, readToday, writeGlobalMemory, writeToday } from '../../my-work/my-work-storage';
import {
  beginCloudSignIn,
  notesOwner,
  restoreCloudSession,
  signOutEverywhere,
  signOutOfCloud,
  useCloudAccount,
} from '../account';
import { clearKnownCloud, rememberProjects, useKnownCloud } from '../known';

const ORIGIN = 'http://127.0.0.1:43090';
const challenge = {
  deviceCode: 'test-device',
  userCode: 'AABB',
  verificationUri: 'https://login.example.com',
  interval: 1,
  expiresIn: 60,
};
const profile = { id: 'j', name: 'James' };
const session = (n: number) => ({
  accessToken: 'access-' + n,
  refreshToken: 'refresh-' + n,
  expiresIn: 900,
  refreshExpiresIn: 7776000,
});
const unauthenticated = () => Response.json({ code: 'unauthenticated', error: 'Sign in.' }, { status: 401 });

type Handler = (body: unknown, token: string | null) => Response | Promise<Response>;
let routes: Record<string, Handler>;
let calls: { path: string; body: unknown; token: string | null }[];
let host: HostBridge;
const data = (value: unknown) => Response.json({ data: value });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('VITE_MAINFRAME_CLOUD_URL', ORIGIN);
  host = new FakeHostBridge();
  setHostForTesting(host);
  calls = [];
  let issued = 0;
  routes = {
    '/v1/auth/device': () => data(challenge),
    '/v1/auth/token': () => data(session(++issued)),
    '/v1/auth/refresh': () => data(session(++issued)),
    '/v1/auth/sign-out': () => data(null),
    '/v1/auth/sign-out-everywhere': () => data(null),
    '/v1/me': () => data(profile),
    '/v1/projects': (_, token) => (token === 'Bearer access-' + issued ? data([]) : unauthenticated()),
  };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { pathname } = new URL(url);
    const body: unknown = init.body ? JSON.parse(init.body as string) : undefined;
    const token = new Headers(init.headers).get('Authorization');
    calls.push({ path: pathname, body, token });
    return routes[pathname]!(body, token);
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await signOutOfCloud();
  clearKnownCloud();
  localStorage.clear();
  resetHostForTesting();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const SAVED = JSON.stringify({ profile, accessToken: 'access-1', refreshToken: 'refresh-1', accessUntil: Date.now() });

async function signIn() {
  const { finish } = await beginCloudSignIn();
  const done = finish();
  await vi.advanceTimersByTimeAsync(1000);
  await done;
  rememberProjects(profile, []);
  return useCloudAccount.getState().account!;
}

it('cancelling while the profile loads prevents a late sign-in', async () => {
  let resolve!: (response: Response) => void;
  routes['/v1/me'] = () => new Promise((done) => (resolve = done));
  const { finish, cancel } = await beginCloudSignIn();
  const result = finish().catch(() => null);
  await vi.advanceTimersByTimeAsync(1000);
  cancel();
  resolve(data(profile));
  await result;
  expect(useCloudAccount.getState().account).toBeNull();
  expect(await host.cloudSession.get(ORIGIN)).toBeNull();
});

it('keeps polling with the same code through lost connections, cut-off answers and an outage', async () => {
  const answers: Handler[] = [
    () => Promise.reject(new TypeError('Failed to fetch')),
    () => Response.json({ code: 'identity_unavailable', error: 'Try again.' }, { status: 503 }),
    () => new Response('{"data":{"acc'),
    () => data(session(1)),
  ];
  routes['/v1/auth/token'] = (...args) => answers.shift()!(...args);
  const { finish } = await beginCloudSignIn();
  const done = finish();
  await vi.advanceTimersByTimeAsync(4000);
  await done;
  expect(useCloudAccount.getState().account?.profile).toEqual(profile);
  const polls = calls.filter((call) => call.path === '/v1/auth/token');
  expect(polls.map((call) => call.body)).toEqual(Array(4).fill({ deviceCode: 'test-device' }));
});

it('gives up on an outage once the code expires', async () => {
  routes['/v1/auth/token'] = () =>
    Response.json({ code: 'identity_unavailable', error: 'Try again.' }, { status: 503 });
  const { finish } = await beginCloudSignIn();
  const done = expect(finish()).rejects.toThrow('The code expired.');
  await vi.advanceTimersByTimeAsync(60_000);
  await done;
});

it.each(['access_denied', 'expired_token'])('stops polling on %s', async (code) => {
  routes['/v1/auth/token'] = () => Response.json({ code, error: 'Refused.' }, { status: 400 });
  const { finish } = await beginCloudSignIn();
  const done = expect(finish()).rejects.toThrow('Refused.');
  await vi.advanceTimersByTimeAsync(1000);
  await done;
});

it('refreshes once for simultaneous requests after the access token runs out', async () => {
  const { api } = await signIn();
  await vi.advanceTimersByTimeAsync(900_000);
  await expect(Promise.all([api.projects(), api.projects(), api.projects()])).resolves.toEqual([[], [], []]);
  expect(calls.filter((call) => call.path === '/v1/auth/refresh')).toEqual([
    { path: '/v1/auth/refresh', body: { refreshToken: 'refresh-1' }, token: null },
  ]);
});

it('stays signed in when a refresh fails for lack of a connection, and carries on later', async () => {
  const { api } = await signIn();
  const refresh = routes['/v1/auth/refresh']!;
  await vi.advanceTimersByTimeAsync(900_000);
  routes['/v1/auth/refresh'] = () => Promise.reject(new TypeError('Failed to fetch'));
  await expect(api.projects()).rejects.toThrow('Couldn’t reach Mainframe Cloud. Check your connection and try again.');
  expect(useCloudAccount.getState().account?.profile).toEqual(profile);
  routes['/v1/auth/refresh'] = refresh;
  await expect(api.projects()).resolves.toEqual([]);
});

it.each([
  ['the connection drops', () => Promise.reject(new TypeError('Failed to fetch'))],
  ['the answer is cut short', () => new Response('{"data":')],
])('asks once more with the same secret when %s during a refresh', async (_name, lost) => {
  const { api } = await signIn();
  const refresh = routes['/v1/auth/refresh']!;
  await vi.advanceTimersByTimeAsync(900_000);
  routes['/v1/auth/refresh'] = () => {
    routes['/v1/auth/refresh'] = refresh;
    return lost();
  };
  await expect(api.projects()).resolves.toEqual([]);
  expect(calls.filter((call) => call.path === '/v1/auth/refresh').map((call) => call.body)).toEqual([
    { refreshToken: 'refresh-1' },
    { refreshToken: 'refresh-1' },
  ]);
});

it.each([
  ['a proxy answers for it', () => new Response('<h1>Bad gateway</h1>', { status: 502 })],
  ['its answer is cut short', () => new Response('{"data":')],
])('says that Cloud can’t be reached when %s', async (_name, answer) => {
  const { api } = await signIn();
  routes['/v1/projects'] = answer;
  await expect(api.projects()).rejects.toThrow('Couldn’t reach Mainframe Cloud. Check your connection and try again.');
});

it('signs out and clears saved content when Cloud refuses the refresh', async () => {
  const { api } = await signIn();
  await vi.advanceTimersByTimeAsync(900_000);
  routes['/v1/auth/refresh'] = unauthenticated;
  await expect(api.projects()).rejects.toThrow();
  expect(useCloudAccount.getState().account).toBeNull();
  expect(useKnownCloud.getState().known).toBeNull();
  await vi.waitFor(async () => expect(await host.cloudSession.get(ORIGIN)).toBeNull());
});

const callPrinter = { kind: 'personal', id: 't', done: false, title: 'Call the printer', projectId: null } as const;
const shown = () => {
  const owner = notesOwner();
  return {
    today: readToday(owner).map((item) => item.id),
    memory: readGlobalMemory(owner),
    projectMemory: localStorage.getItem(memoryKey(owner, 'p')),
    notes: readLocalKnowledge('p'),
  };
};

it('takes notes written signed out into the first account, keeps them through an ended sign-in, and gives no other account any', async () => {
  writeToday(null, [callPrinter]);
  writeGlobalMemory(null, 'Metric');
  localStorage.setItem(memoryKey(null, 'p'), 'One paragraph');
  localStorage.setItem(memoryKey(null, 'p').replace('"local"', '"studio"'), 'On the server');
  localStorage.setItem('mf:local-knowledge:' + JSON.stringify([null, 'local', 'p']), '["Launch in March"]');
  const written = { today: ['t'], memory: 'Metric', projectMemory: 'One paragraph', notes: ['Launch in March'] };
  expect(shown()).toEqual(written);

  const { api } = await signIn();
  expect(shown()).toEqual(written);
  expect(localStorage.getItem(memoryKey('j', 'p').replace('"local"', '"studio"'))).toBe('On the server');

  await vi.advanceTimersByTimeAsync(900_000);
  const refresh = routes['/v1/auth/refresh']!;
  routes['/v1/auth/refresh'] = unauthenticated;
  await expect(api.projects()).rejects.toThrow();
  expect(useCloudAccount.getState().account).toBeNull();
  expect(shown()).toEqual(written);

  routes['/v1/auth/refresh'] = refresh;
  await signIn();
  await signOutOfCloud();
  const none = { today: [], memory: '', projectMemory: null, notes: [] };
  expect(shown()).toEqual(none);
  routes['/v1/me'] = () => data({ id: 'o', name: 'Olivia' });
  await signIn();
  expect(notesOwner()).toBe('o');
  expect(shown()).toEqual(none);
});

it('leaves an account’s own notes alone when others were written signed out', async () => {
  writeGlobalMemory('j', 'Imperial');
  writeGlobalMemory(null, 'Metric');
  await signIn();
  expect(readGlobalMemory(notesOwner())).toBe('Imperial');
  expect(readGlobalMemory(null)).toBe('Metric');
});

const halfWritten = createShelf<string>();
it.each<[string, () => Promise<unknown>, string | undefined]>([
  ['drops', () => signOutOfCloud(), undefined],
  ['drops', () => signOutEverywhere(), undefined],
  [
    'keeps, when the session only expired,',
    async () => {
      const { api } = useCloudAccount.getState().account!;
      await vi.advanceTimersByTimeAsync(900_000);
      routes['/v1/auth/refresh'] = unauthenticated;
      await api.projects().catch(() => undefined);
    },
    'for the team',
  ],
])('%s what was written on a project worker, and never what is on the person’s own', async (_, end, left) => {
  await signIn();
  halfWritten.keep('workspace:aB01', 'chat', 'for the team');
  halfWritten.keep('local', 'chat', 'for me');
  await end();
  expect(useCloudAccount.getState().account).toBeNull();
  expect(halfWritten.peek('workspace:aB01', 'chat')).toBe(left);
  expect(halfWritten.peek('local', 'chat')).toBe('for me');
});

it('starts signed in from the keychain without a request', async () => {
  await signIn();
  const stored = (await host.cloudSession.get(ORIGIN))!;
  await signOutOfCloud();
  await vi.waitFor(async () => expect(await host.cloudSession.get(ORIGIN)).toBeNull());
  await host.cloudSession.set(ORIGIN, stored);
  calls = [];
  await restoreCloudSession();
  expect(useCloudAccount.getState().account?.profile).toEqual(profile);
  expect(calls).toEqual([]);
});

it('says so when the keychain can’t be read, keeps what is saved, and signs in on Try again', async () => {
  await host.cloudSession.set(ORIGIN, SAVED);
  rememberProjects(profile, []);
  const read = vi.spyOn(host.cloudSession, 'get').mockRejectedValueOnce({ code: 'keychain-unavailable' });
  const told = vi.spyOn(mfToast, 'error');
  await restoreCloudSession();
  expect(useCloudAccount.getState()).toMatchObject({ account: null, restoring: false });
  expect(useKnownCloud.getState().known).not.toBeNull();
  read.mockRestore();
  told.mock.lastCall![1]!.action!.onClick();
  await vi.waitFor(() => expect(useCloudAccount.getState().account?.profile).toEqual(profile));
});

it('says nothing when no session is saved', async () => {
  const told = vi.spyOn(mfToast, 'error');
  await restoreCloudSession();
  expect(told).not.toHaveBeenCalled();
  expect(useCloudAccount.getState().account).toBeNull();
});

it('signing out clears the keychain even while another copy of the app holds the session', async () => {
  await signIn();
  vi.spyOn(host.cloudSession, 'lock').mockRejectedValue({ code: 'session-busy' });
  await signOutOfCloud();
  await vi.waitFor(async () => expect(await host.cloudSession.get(ORIGIN)).toBeNull());
});

it.each([
  ['Cloud answers', () => data(null)],
  ['there is no connection', () => Promise.reject(new TypeError('Failed to fetch'))],
] as [string, Handler][])('tells Cloud before signing out here, and clears this device when %s', async (_, answer) => {
  const { api } = await signIn();
  let signedInWhenTold = false;
  routes['/v1/auth/sign-out'] = (...args) => {
    signedInWhenTold = !!useCloudAccount.getState().account;
    return answer(...args);
  };
  await signOutOfCloud();
  expect(signedInWhenTold).toBe(true);
  expect(calls[calls.length - 1]).toMatchObject({ path: '/v1/auth/sign-out', token: 'Bearer access-1' });
  expect(useCloudAccount.getState().account).toBeNull();
  expect(useKnownCloud.getState().known).toBeNull();
  await vi.waitFor(async () => expect(await host.cloudSession.get(ORIGIN)).toBeNull());
  await expect(api.projects()).rejects.toThrow();
  expect(calls[calls.length - 1]?.path).toBe('/v1/auth/sign-out');
});

it('signs out everywhere only after Cloud confirms it', async () => {
  await signIn();
  routes['/v1/auth/sign-out-everywhere'] = () => Promise.reject(new TypeError('Failed to fetch'));
  await expect(signOutEverywhere()).rejects.toThrow();
  expect(useCloudAccount.getState().account).not.toBeNull();
  routes['/v1/auth/sign-out-everywhere'] = () => data(null);
  await signOutEverywhere();
  expect(useCloudAccount.getState().account).toBeNull();
});
