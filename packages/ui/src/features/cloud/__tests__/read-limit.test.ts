import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { restoreCloudSession, signOutOfCloud, useCloudAccount } from '../account';

const ORIGIN = 'http://127.0.0.1:43090';
const OUT_OF_REACH = 'Couldn’t reach Mainframe Cloud. Check your connection and try again.';
const never = () => new Promise<Response>(() => {});
const data = (value: unknown) => Response.json({ data: value });
let answer: (path: string, token: string | null) => Response | Promise<Response>;

async function open(accessUntil: number) {
  const host = new FakeHostBridge();
  setHostForTesting(host);
  const profile = { id: 'j', name: 'James' };
  const stored = { profile, accessToken: 'access-1', refreshToken: 'refresh-1', accessUntil };
  await host.cloudSession.set(ORIGIN, JSON.stringify(stored));
  await restoreCloudSession();
  return useCloudAccount.getState().account!;
}

/** Fake timers don't reach the real `AbortSignal.timeout`. */
function fakeTimeout(ms: number) {
  const controller = new AbortController();
  setTimeout(() => controller.abort(new DOMException('Timed out', 'TimeoutError')), ms);
  return controller.signal;
}

function outcome(work: Promise<unknown>) {
  const settled = { done: false, message: '' };
  void work.then(
    () => (settled.done = true),
    (error: Error) => Object.assign(settled, { done: true, message: error.message }),
  );
  return settled;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('VITE_MAINFRAME_CLOUD_URL', ORIGIN);
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(fakeTimeout);
  vi.stubGlobal('fetch', (url: string, { headers, signal }: RequestInit) => {
    const stopped = new Promise<never>((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));
    const token = new Headers(headers).get('Authorization');
    return Promise.race([Promise.resolve(answer(new URL(url).pathname, token)), stopped]);
  });
});
afterEach(async () => {
  answer = () => data(null);
  await signOutOfCloud();
  resetHostForTesting();
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('gives up on a read Cloud does not answer, waits for a change, and allows more time where asked', async () => {
  answer = never;
  const account = await open(Date.now() + 900_000);
  const read = outcome(account.api.projects());
  const change = outcome(account.api.promote({ id: 'p', name: 'P' }));
  const long = outcome(account.transport({ path: '/v1/projects', method: 'GET', timeoutMs: 60_000 }));
  await vi.advanceTimersByTimeAsync(4900);
  expect(read.done).toBe(false);
  await vi.advanceTimersByTimeAsync(200);
  expect(read).toEqual({ done: true, message: OUT_OF_REACH });
  expect([change.done, long.done]).toEqual([false, false]);
  expect(useCloudAccount.getState().account).toBe(account);
});

it('stops waiting for a renewal that hangs, without cancelling it', async () => {
  let renewed!: (response: Response) => void;
  answer = () => new Promise((resolve) => (renewed = resolve));
  const account = await open(0);
  const read = outcome(account.api.projects());
  await vi.advanceTimersByTimeAsync(5100);
  expect(read).toEqual({ done: true, message: OUT_OF_REACH });
  renewed(data({ accessToken: 'access-2', refreshToken: 'refresh-2', expiresIn: 900, refreshExpiresIn: 7776000 }));
  await vi.advanceTimersByTimeAsync(0);
  answer = (_, token) => (token === 'Bearer access-2' ? data([]) : Response.json({}, { status: 401 }));
  expect(await account.api.projects()).toEqual([]);
});
