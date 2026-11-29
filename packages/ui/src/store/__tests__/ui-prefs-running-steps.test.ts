// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';

const STORAGE_KEY = 'mf:ui-prefs';

async function reloadStore() {
  vi.resetModules();
  const { useUiPrefs } = await import('../ui-prefs');
  await useUiPrefs.persist.rehydrate();
  return useUiPrefs;
}

beforeEach(() => localStorage.clear());

it('opens running steps when the saved preferences predate the setting', async () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: {}, version: 9 }));
  expect((await reloadStore()).getState().showRunningSteps).toBe(true);
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({
    version: 10,
    state: { showRunningSteps: true },
  });
});

it('keeps running steps folded after reloading the preference', async () => {
  const store = await reloadStore();
  expect(store.getState().showRunningSteps).toBe(true);
  store.getState().setShowRunningSteps(false);
  expect((await reloadStore()).getState().showRunningSteps).toBe(false);
});
