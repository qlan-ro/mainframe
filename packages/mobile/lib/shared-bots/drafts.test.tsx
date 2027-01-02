import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CLOUD } from '../cloud/__tests__/fake-auth';
import { fakeCloud } from '../../components/shared-bots/fake-cloud';

const secure = vi.hoisted(() => new Map<string, string>());
const disk = vi.hoisted(() => new Map<string, string>());
vi.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => secure.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void secure.set(key, value),
  deleteItemAsync: async (key: string) => void secure.delete(key),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => disk.get(key) ?? null,
    setItem: async (key: string, value: string) => void disk.set(key, value),
  },
}));
vi.mock('expo-router', () => ({ router: {} }));
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock('expo/fetch', () => ({ fetch: (...args: Parameters<typeof fetch>) => globalThis.fetch(...args) }));

let cloud: ReturnType<typeof fakeCloud>;
let online: boolean;
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(3000)));

/** A cold start: memory is gone, what the phone stores stays. */
async function launch() {
  vi.resetModules();
  const drafts = await import('./drafts');
  const { restoreCloudAccount, signOutOfCloud, signOutEverywhere, useCloudAccount } = await import('../cloud/account');
  const { startCloudSignIn } = await import('../cloud/sign-in');
  const { refreshSharedDirectory } = await import('./directory');
  const id = 'james';
  const text = (profile = id) =>
    renderHook(() => drafts.useDraft(drafts.draftKey(profile, 'garden', 'm-james', 'atlas'))).result.current;
  return {
    ...drafts,
    signIn: startCloudSignIn,
    restore: restoreCloudAccount,
    signOut: signOutOfCloud,
    signOutEverywhere,
    refresh: refreshSharedDirectory,
    profile: () => useCloudAccount.getState().account?.profile.id,
    text,
    key: drafts.draftKey(id, 'garden', 'm-james', 'atlas'),
  };
}

async function writing(text = 'Water the basil') {
  const app = await launch();
  void app.signIn();
  await settle();
  expect(app.profile()).toBe('james');
  act(() => app.setDraft(app.key, text));
  await settle();
  return app;
}

async function relaunch() {
  const app = await launch();
  await app.restore();
  await settle();
  return app;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('EXPO_PUBLIC_MAINFRAME_CLOUD_URL', CLOUD);
  secure.clear();
  disk.clear();
  online = true;
  cloud = fakeCloud();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!online) throw new TypeError('Network request failed');
    return cloud.fetch(url, init);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('brings an unsent message back after a restart, through an offline launch and an access check', async () => {
  await writing();
  online = false;
  const offline = await relaunch();
  await act(() => offline.refresh());
  expect(offline.text()).toBe('Water the basil');
  online = true;
  const app = await relaunch();
  await act(() => app.refresh());
  expect(app.text()).toBe('Water the basil');
});

it('keeps the request ID of a try that got no answer, so sending again after a restart is not a second question', async () => {
  const app = await writing();
  const first = app.attemptId(app.key);
  await settle();
  expect((await relaunch()).attemptId(app.key)).toBe(first);
});

it('forgets a sent message, and keeps what was typed since', async () => {
  const app = await writing();
  act(() => app.clearDraft(app.key, 'Water the basil'));
  await settle();
  expect((await relaunch()).text()).toBe('');
  expect(disk.get('shared-bot-drafts')).not.toContain('basil');

  const next = await writing('And the mint');
  act(() => next.clearDraft(next.key, 'Water the basil'));
  await settle();
  expect((await relaunch()).text()).toBe('And the mint');
});

it('leaves nothing on the phone after a sign-out', async () => {
  const app = await writing();
  await act(async () => void (await app.signOut()));
  await settle();
  expect(disk.get('shared-bot-drafts')).not.toContain('basil');
  void app.signIn();
  await settle();
  expect(app.text()).toBe('');
});

function loseNextReply() {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    await cloud.fetch(url, init);
    vi.stubGlobal('fetch', cloud.fetch);
    throw new TypeError('Network request failed');
  });
}

it('clears drafts when retrying a sign-out everywhere whose answer was lost', async () => {
  const app = await writing();
  loseNextReply();
  await expect(app.signOutEverywhere()).rejects.toThrow();
  expect(app.text()).toBe('Water the basil');
  await act(async () => void (await app.signOutEverywhere().catch(() => {})));
  expect(app.profile()).toBeUndefined();
  expect((await relaunch()).text()).toBe('');
});

it('stays signed in after losing the first renewal reply', async () => {
  const app = await writing();
  await vi.advanceTimersByTimeAsync(16 * 60_000);
  loseNextReply();
  await act(() => app.refresh());
  await vi.advanceTimersByTimeAsync(61_000);
  await act(() => app.refresh());
  expect(app.profile()).toBe('james');
  expect(app.text()).toBe('Water the basil');
});

it.each([
  ['sign-out', ''],
  ['session expiry', 'Water the basil\n\nAnd the mint'],
])('handles a voice draft arriving after %s', async (reason, expected) => {
  const app = await writing();
  await act(() => app.refresh());
  const { useSharedDirectory } = await import('./directory');
  const { sharedBotSubject } = await import('../voice/shared-bot-subject');
  const { account, projects } = useSharedDirectory.getState();
  const entry = projects[0]!;
  const voice = sharedBotSubject(account!, entry, entry.bots[0]!, app.key);
  if (reason === 'sign-out') await app.signOut();
  else {
    cloud.state.auth.access = '';
    cloud.state.auth.refresh = '';
    await act(() => app.refresh());
  }
  expect(app.profile()).toBeUndefined();
  act(() => voice.keepDraft('And the mint'));
  expect((await relaunch()).text()).toBe(expected);
});

it('restores a draft only to its author after a lost refresh reply and a late retry', async () => {
  const app = await writing();
  await vi.advanceTimersByTimeAsync(16 * 60_000);
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (online) await cloud.fetch(url, init);
    online = false;
    throw new TypeError('Network request failed');
  });
  await act(() => app.refresh());
  expect(cloud.state.auth.refreshes).toBe(1);
  expect(app.profile()).toBe('james');
  expect(app.text()).toBe('Water the basil');

  vi.stubGlobal('fetch', cloud.fetch);
  await vi.advanceTimersByTimeAsync(61_000);
  await act(() => app.refresh());
  expect(app.profile()).toBeUndefined();
  expect(disk.get('shared-bot-drafts')).toContain('basil');

  const next = await relaunch();
  cloud.state.auth.profile = { id: 'olivia', name: 'Olivia' };
  void next.signIn();
  await settle();
  expect(next.profile()).toBe('olivia');
  await act(() => next.refresh());
  expect(next.text(next.profile())).toBe('');
  await next.signOut();

  cloud.state.auth.profile = { id: 'james', name: 'James' };
  void next.signIn();
  await settle();
  await act(() => next.refresh());
  expect(next.text()).toBe('Water the basil');
});

it('keeps drafts for the same person when the saved session ended while the app was closed', async () => {
  await writing();
  secure.clear();
  const app = await relaunch();
  expect(app.profile()).toBeUndefined();
  void app.signIn();
  await settle();
  expect(app.text()).toBe('Water the basil');
});

it('does not bring drafts back when the sign-out came before they were read', async () => {
  await writing();
  const app = await launch();
  const restored = app.restore();
  await restored;
  void app.signOut();
  await settle();
  expect(app.text()).toBe('');
  expect(disk.get('shared-bot-drafts')).not.toContain('basil');
});

it.each([
  ['the bot is no longer shared with the person', () => (cloud.state.botAccess = false)],
  ['the person left the project', () => (cloud.state.member = false)],
  ['the owner removed the bot', () => (cloud.state.removed = true)],
])('forgets the message when %s', async (_why, end) => {
  await writing();
  end();
  const app = await relaunch();
  await act(() => app.refresh());
  await settle();
  expect(app.text()).toBe('');
  expect(disk.get('shared-bot-drafts')).not.toContain('basil');
});
