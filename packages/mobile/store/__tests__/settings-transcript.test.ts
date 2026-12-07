import { beforeEach, describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => ({
  getItem: vi.fn(),
  setItem: vi.fn().mockResolvedValue(undefined),
  removeItem: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: storage }));

import { DEFAULT_TRANSCRIPT_MODE, parseTranscriptMode, useSettingsStore } from '../settings';

const rehydrate = async (state: Record<string, unknown> | null, version = 0) => {
  storage.getItem.mockResolvedValue(state ? JSON.stringify({ state, version }) : null);
  await useSettingsStore.persist.rehydrate();
};

describe('transcript preference', () => {
  beforeEach(() => {
    storage.setItem.mockClear();
    useSettingsStore.setState({ transcript: DEFAULT_TRANSCRIPT_MODE });
  });

  it('is Detailed by default, as Verbose is on desktop', () => {
    expect(DEFAULT_TRANSCRIPT_MODE).toBe('detailed');
    expect(useSettingsStore.getState().transcript).toBe('detailed');
  });

  it('reads only the two known values', () => {
    expect(parseTranscriptMode('compact')).toBe('compact');
    expect(parseTranscriptMode('detailed')).toBe('detailed');
    for (const bad of ['verbose', 'Compact', 1, null, undefined, {}]) expect(parseTranscriptMode(bad)).toBe('detailed');
  });

  it('is saved when chosen', () => {
    useSettingsStore.getState().setTranscript('compact');

    const written = storage.setItem.mock.calls.at(-1)!;
    expect(written[0]).toBe('mainframe-settings');
    expect(JSON.parse(written[1]).state.transcript).toBe('compact');
  });

  it('survives a restart', async () => {
    await rehydrate({ transcript: 'compact', appearance: 'light' });

    expect(useSettingsStore.getState().transcript).toBe('compact');
    expect(useSettingsStore.getState().appearance).toBe('light');
  });

  it('selects Detailed for settings saved before the option existed, keeping the rest', async () => {
    await rehydrate({ appearance: 'light', notifications: { permissions: false } });

    const state = useSettingsStore.getState();
    expect(state.transcript).toBe('detailed');
    expect(state.appearance).toBe('light');
    expect(state.notifications.permissions).toBe(false);
  });

  it('selects Detailed for a malformed value without resetting unrelated settings', async () => {
    await rehydrate({ transcript: 'tiny', liveActivity: false });

    expect(useSettingsStore.getState().transcript).toBe('detailed');
    expect(useSettingsStore.getState().liveActivity).toBe(false);
  });

  it('ignores an invalid value passed to the setter', () => {
    useSettingsStore.getState().setTranscript('compact');
    useSettingsStore.getState().setTranscript('nonsense' as never);

    expect(useSettingsStore.getState().transcript).toBe('detailed');
  });
});

describe('shared transcript preference', () => {
  it.each([null, {}, { sharedTranscript: false }, { sharedTranscript: true }, { sharedTranscript: 'false' }])(
    'enables the shared transcript for new and pre-rollout settings (%j)',
    async (state) => {
      await rehydrate(state);
      expect(useSettingsStore.getState().sharedTranscript).toBe(true);
    },
  );

  it('saves the upgrade while keeping unrelated settings', async () => {
    await rehydrate({ sharedTranscript: false, appearance: 'light', transcript: 'compact' });
    const written = JSON.parse(storage.setItem.mock.calls.at(-1)![1]);
    expect(written).toMatchObject({
      version: 1,
      state: { sharedTranscript: true, appearance: 'light', transcript: 'compact' },
    });
  });

  it('restores a fallback chosen after the rollout', async () => {
    useSettingsStore.getState().setSharedTranscript(false);
    const written = JSON.parse(storage.setItem.mock.calls.at(-1)![1]);
    expect(written).toMatchObject({ version: 1, state: { sharedTranscript: false } });
    await rehydrate(written.state, written.version);
    expect(useSettingsStore.getState().sharedTranscript).toBe(false);
  });

  it('keeps a post-rollout opt-out during a later settings upgrade', async () => {
    const { persist } = useSettingsStore;
    const version = persist.getOptions().version;
    persist.setOptions({ version: 2 });
    try {
      await rehydrate({ sharedTranscript: false }, 1);
      expect(useSettingsStore.getState().sharedTranscript).toBe(false);
      const written = JSON.parse(storage.setItem.mock.calls.at(-1)![1]);
      expect(written).toMatchObject({ version: 2, state: { sharedTranscript: false } });
    } finally {
      persist.setOptions({ version });
    }
  });

  it('defaults malformed current settings to on', async () => {
    await rehydrate({ sharedTranscript: 'false' }, 1);
    expect(useSettingsStore.getState().sharedTranscript).toBe(true);
  });
});
