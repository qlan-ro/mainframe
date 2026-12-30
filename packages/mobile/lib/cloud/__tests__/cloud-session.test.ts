import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLOUD, fakeAuth, LINK } from './fake-auth';

const vault = vi.hoisted(() => new Map<string, string>());
vi.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => vault.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void vault.set(key, value),
  deleteItemAsync: async (key: string) => void vault.delete(key),
}));
vi.mock('expo/fetch', () => ({ fetch: (...args: Parameters<typeof fetch>) => globalThis.fetch(...args) }));

const TOKEN = '/v1/auth/token';
const seconds = (count: number) => vi.advanceTimersByTimeAsync(count * 1000);
let cloud: ReturnType<typeof fakeAuth>;

/** A cold start: memory is gone, secure storage stays. */
async function launch() {
  vi.resetModules();
  const account = await import('../account');
  const signIn = await import('../sign-in');
  const { useInvitationLink } = await import('../invitation');
  return {
    ...account,
    ...signIn,
    invitation: useInvitationLink,
    name: () => account.useCloudAccount.getState().account?.profile.name,
    status: () => signIn.useCloudSignIn.getState().status,
  };
}

async function signedIn() {
  const app = await launch();
  void app.startCloudSignIn();
  await seconds(2);
  expect(app.name()).toBe('James');
  return app;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('EXPO_PUBLIC_MAINFRAME_CLOUD_URL', CLOUD);
  vault.clear();
  cloud = fakeAuth();
  vi.stubGlobal('fetch', cloud.fetch);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('sign-in polling', () => {
  it('keeps the same device code through a 503, a dropped connection and pending answers', async () => {
    cloud.auth.polls = ['pending', 'unavailable', 'offline', 'pending'];
    const app = await launch();
    void app.startCloudSignIn();
    await seconds(4.5);
    expect(app.status()).toBe('waiting');
    await seconds(1);
    expect(app.name()).toBe('James');
    expect(cloud.sent(TOKEN).map(({ body }) => body?.deviceCode)).toEqual(Array(5).fill('device-1'));
  });

  it('waits five more seconds between polls after slow_down', async () => {
    cloud.auth.polls = ['slow_down'];
    const app = await launch();
    void app.startCloudSignIn();
    await seconds(6.5);
    expect(cloud.sent(TOKEN)).toHaveLength(1);
    await seconds(1);
    expect(app.name()).toBe('James');
  });

  it.each([
    ['access_denied', 'Refused: access_denied'],
    ['expired_token', 'The code expired. Start sign-in again.'],
  ] as const)('stops on %s', async (answer, error) => {
    cloud.auth.polls = [answer];
    const app = await launch();
    void app.startCloudSignIn();
    await seconds(30);
    expect(app.useCloudSignIn.getState()).toMatchObject({ status: 'failed', error });
    expect(cloud.sent(TOKEN)).toHaveLength(1);
  });

  it('stops when the code expires while Cloud stays unreachable', async () => {
    const app = await launch();
    void app.startCloudSignIn();
    await seconds(1.5);
    await app.signOutOfCloud();
    cloud.auth.polls = Array(700).fill('offline');
    void app.startCloudSignIn();
    await seconds(601);
    expect(app.useCloudSignIn.getState().error).toBe('The code expired. Start sign-in again.');
    const polls = cloud.sent(TOKEN).length;
    await seconds(60);
    expect(cloud.sent(TOKEN)).toHaveLength(polls);
  });

  it('continues with the same code and invitation after iOS closed the app, and stops once cancelled', async () => {
    cloud.auth.polls = Array(20).fill('pending');
    const before = await launch();
    before.invitation.setState({ link: LINK });
    void before.startCloudSignIn();
    await seconds(1.5);
    vi.clearAllTimers();

    const after = await launch();
    expect(await after.restoreCloud()).toBe(true);
    expect(after.invitation.getState().link).toBe(LINK);
    expect(after.useCloudSignIn.getState()).toMatchObject({ status: 'waiting', code: 'WXYZ-1234' });
    await seconds(1.5);
    expect(cloud.sent(TOKEN).map(({ body }) => body?.deviceCode)).toEqual(['device-1', 'device-1']);
    after.cancelCloudSignIn();
    await seconds(5);
    expect(cloud.sent(TOKEN)).toHaveLength(2);
    expect(vault.size).toBe(0);
  });
});

describe('session', () => {
  it('stays signed in past the access lifetime, renewing once for requests made together', async () => {
    const app = await signedIn();
    const { api } = app.useCloudAccount.getState().account!;
    await seconds(16 * 60);
    await Promise.all([api.me(), api.projects(), api.me()]);
    expect(cloud.auth.refreshes).toBe(1);
    expect(app.name()).toBe('James');
    expect(vault.get('cloud_session')).toContain('refresh-2');
    expect(vault.get('cloud_session')).not.toContain('access-');
  });

  it('restores the session after a restart, offline too, and renews it on the first request', async () => {
    await signedIn();
    cloud.auth.down = true;
    const app = await launch();
    expect(await app.restoreCloud()).toBe(true);
    expect(app.name()).toBe('James');
    const { api } = app.useCloudAccount.getState().account!;
    await expect(api.projects()).rejects.toThrow('Network request failed');
    expect(app.name()).toBe('James');
    cloud.auth.down = false;
    await api.projects();
    expect(cloud.auth.refreshes).toBe(1);
  });

  it('ends when Cloud revoked the session, and forgets the secret', async () => {
    const app = await signedIn();
    const { api } = app.useCloudAccount.getState().account!;
    cloud.auth.access = '';
    cloud.auth.refresh = '';
    await expect(api.projects()).rejects.toThrow();
    expect(app.useCloudAccount.getState()).toMatchObject({ account: null, ended: true });
    await seconds(0);
    expect(vault.size).toBe(0);
  });

  it('tells Cloud on sign-out, even when access has to be renewed first', async () => {
    const app = await signedIn();
    await seconds(16 * 60);
    const done = app.signOutOfCloud();
    expect(app.name()).toBeUndefined();
    expect(await done).toBe(true);
    expect(cloud.sent('/v1/auth/sign-out')).toHaveLength(1);
    expect(cloud.auth.refresh).toBe('');
    await seconds(0);
    expect(vault.size).toBe(0);
  });

  it('signs out on the phone when Cloud is unreachable, but not from everywhere', async () => {
    const app = await signedIn();
    cloud.auth.down = true;
    await expect(app.signOutEverywhere()).rejects.toThrow();
    expect(app.name()).toBe('James');
    expect(await app.signOutOfCloud()).toBe(false);
    expect(app.name()).toBeUndefined();
  });
});
