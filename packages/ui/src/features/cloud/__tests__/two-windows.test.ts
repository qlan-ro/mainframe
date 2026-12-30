import { afterEach, expect, it, vi } from 'vitest';
import { FakeHostBridge } from '@/lib/host/fake-adapter';

afterEach(() => {
  vi.doUnmock('@/lib/host');
  vi.unstubAllGlobals();
});

/** One lock per name, shared by every window of the origin, as the browser keeps it. */
function sharedLocks() {
  let last: Promise<unknown> = Promise.resolve();
  return {
    request: (_: string, work: () => Promise<unknown>) => {
      const run = last.then(work, work);
      last = run.catch(() => undefined);
      return run;
    },
  };
}

it.each([
  ['two windows', () => ({ locks: sharedLocks() })],
  // Each running copy of the app has locks of its own, so only the native one is shared.
  ['two running copies of the app', () => ({})],
])('%s whose access runs out together spend each refresh secret once', async (_name, navigator) => {
  const host = new FakeHostBridge();
  vi.doMock('@/lib/host', () => ({ getHost: () => host }));
  vi.stubGlobal('navigator', navigator());
  const spent: string[] = [];
  const refresh = async (refreshToken: string) => {
    if (spent.includes(refreshToken)) throw new Error('Reused. Cloud ends the session.');
    spent.push(refreshToken);
    await Promise.resolve();
    const n = spent.length + 1;
    return { accessToken: 'access-' + n, refreshToken: 'refresh-' + n, expiresIn: 900, refreshExpiresIn: 7776000 };
  };
  const stored = { profile: { id: 'j', name: 'James' }, accessToken: 'access-1', refreshToken: 'refresh-1' };
  const origin = 'https://cloud.example.com';
  await host.cloudSession.set(origin, JSON.stringify({ ...stored, accessUntil: 0 }));

  async function openWindow() {
    vi.resetModules();
    const { loadSession } = await import('../session-store');
    const { createSession } = await import('../session');
    const initial = (await loadSession(origin))!;
    return createSession({ origin, initial, refresh, signal: new AbortController().signal });
  }
  const first = await openWindow();
  const second = await openWindow();

  expect(await Promise.all([first.token(), second.token()])).toEqual(['access-2', 'access-2']);
  expect(await second.renew('access-2')).toBe('access-3');
  expect(await first.renew('access-2')).toBe('access-3');
  expect(spent).toEqual(['refresh-1', 'refresh-2']);
});
