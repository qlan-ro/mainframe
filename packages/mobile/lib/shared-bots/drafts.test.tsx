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
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock('expo/fetch', () => ({ fetch: (...args: Parameters<typeof fetch>) => globalThis.fetch(...args) }));

let cloud: ReturnType<typeof fakeCloud>;
let online: boolean;
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(3000)));

/** A cold start: memory is gone, what the phone stores stays. */
async function launch() {
  vi.resetModules();
  const drafts = await import('./drafts');
  const { restoreCloudAccount, signOutOfCloud, useCloudAccount } = await import('../cloud/account');
  const { startCloudSignIn } = await import('../cloud/sign-in');
  const { refreshSharedDirectory } = await import('./directory');
  const id = 'james';
  const text = (botId = 'atlas') =>
    renderHook(() => drafts.useDraft(drafts.draftKey(id, 'garden', 'm-james', botId))).result.current;
  return {
    ...drafts,
    signIn: startCloudSignIn,
    restore: restoreCloudAccount,
    signOut: signOutOfCloud,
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

it('leaves nothing on the phone when the saved session ended while the app was closed', async () => {
  await writing();
  secure.clear();
  const app = await relaunch();
  expect(app.profile()).toBeUndefined();
  expect(disk.get('shared-bot-drafts')).not.toContain('basil');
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
