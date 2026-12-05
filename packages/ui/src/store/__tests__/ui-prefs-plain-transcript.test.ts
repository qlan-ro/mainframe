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

it.each([
  [true, 'plain'],
  [false, 'plain'],
  [null, 'plain'],
])('migrates the old switch %s', async (stored, expected) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { plainTranscript: stored }, version: 9 }));
  expect((await reloadStore()).getState().transcriptScroller).toBe(expected);
});

it('keeps the shadcn scroller across restarts', async () => {
  const store = await reloadStore();
  store.getState().setTranscriptScroller('shadcn');
  expect((await reloadStore()).getState().transcriptScroller).toBe('shadcn');
});
