import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { beginCloudSignIn, signOutOfCloud, useCloudAccount } from '../account';

const auth = {
  deviceCode: 'test-device',
  userCode: 'AABB',
  verificationUri: 'https://login.example.com',
  interval: 1,
  expiresIn: 60,
};
const login = { accessToken: 'test-session', expiresIn: 1800 };
const profile = { id: 'j', name: 'James', email: 'james@example.com' };
const grant = (data: unknown) => Response.json({ data });
const fetchCloud = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', fetchCloud);
  vi.stubEnv('VITE_MAINFRAME_CLOUD_URL', 'http://127.0.0.1:43090');
});
afterEach(() => {
  signOutOfCloud();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchCloud.mockReset();
});

it('cancelling while the profile loads prevents a late sign-in', async () => {
  let resolve!: (response: Response) => void;
  const late = new Promise<Response>((done) => {
    resolve = done;
  });
  fetchCloud.mockResolvedValueOnce(grant(auth)).mockResolvedValueOnce(grant(login)).mockReturnValueOnce(late);
  const { finish, cancel } = await beginCloudSignIn();
  const result = finish().catch(() => null);
  await vi.advanceTimersByTimeAsync(1000);
  expect(fetchCloud.mock.calls[2]?.[0]).toBe('http://127.0.0.1:43090/v1/me');
  cancel();
  resolve(grant(profile));
  await result;
  expect(useCloudAccount.getState().account).toBeNull();
});
it('does not send a stale request through the next account after sign out', async () => {
  fetchCloud
    .mockResolvedValueOnce(grant(auth))
    .mockResolvedValueOnce(grant(login))
    .mockResolvedValueOnce(grant(profile));
  const attempt = await beginCloudSignIn();
  const result = attempt.finish();
  await vi.advanceTimersByTimeAsync(1000);
  await result;
  const account = useCloudAccount.getState().account!;
  expect(account.profile).toEqual(profile);
  signOutOfCloud();
  await expect(account.api.projects()).rejects.toThrow();
  expect(fetchCloud).toHaveBeenCalledTimes(3);
});

it('keeps the saved copy when a session runs out, and drops it when Cloud ends the session', async () => {
  const { rememberProjects, useKnownCloud } = await import('../known');
  const signIn = async () => {
    fetchCloud
      .mockResolvedValueOnce(grant(auth))
      .mockResolvedValueOnce(grant(login))
      .mockResolvedValueOnce(grant(profile));
    const result = (await beginCloudSignIn()).finish();
    await vi.advanceTimersByTimeAsync(1000);
    await result;
    return useCloudAccount.getState().account!;
  };
  await signIn();
  rememberProjects(profile, []);
  await vi.advanceTimersByTimeAsync(login.expiresIn * 1000);
  expect(useCloudAccount.getState().account).toBeNull();
  expect(useKnownCloud.getState().known?.profile.name).toBe('James');
  const account = await signIn();
  fetchCloud.mockResolvedValueOnce(Response.json({ code: 'unauthorized', error: 'No.' }, { status: 401 }));
  await expect(account.api.projects()).rejects.toThrow();
  expect(useKnownCloud.getState().known).toBeNull();
});
