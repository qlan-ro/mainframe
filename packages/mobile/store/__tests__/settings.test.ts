import { expect, it, vi } from 'vitest';

const saved = vi.hoisted(() => ({ value: null as string | null }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async () => saved.value),
    setItem: vi.fn(async (_key: string, value: string) => {
      saved.value = value;
    }),
    removeItem: vi.fn(),
  },
}));

async function restore(state: object | undefined) {
  saved.value = state ? JSON.stringify({ state, version: 1 }) : null;
  vi.resetModules();
  const { useSettingsStore } = await import('../settings');
  await useSettingsStore.persist.rehydrate();
  return useSettingsStore;
}

it.each([
  ['a fresh install', undefined, false],
  ['settings saved before the switch existed', { appearance: 'light' }, false],
  ['a malformed value', { showRunningSteps: 'yes' }, false],
  ['a choice to show them', { showRunningSteps: true }, true],
  ['a choice to group them', { showRunningSteps: false }, false],
])('groups running steps unless the viewer chose to show them: %s', async (_what, state, shown) => {
  const settings = await restore(state);
  expect(settings.getState()).toMatchObject({
    showRunningSteps: shown,
    ...(state && 'appearance' in state ? state : {}),
  });
});

it.each([
  ['showRunningSteps', 'setShowRunningSteps'],
  ['showMentionedFiles', 'setShowMentionedFiles'],
] as const)('keeps %s off until chosen, then across a restart', async (key, choose) => {
  const { getState } = await restore(undefined);
  expect(getState()[key]).toBe(false);
  getState()[choose](true);
  expect((await restore(JSON.parse(saved.value!).state)).getState()[key]).toBe(true);
});

it.each([
  ['a fresh install', undefined, 'system'],
  ['a look chosen earlier', { appearance: 'dark' }, 'dark'],
])("follows the phone's light or dark setting until a look is chosen: %s", async (_what, state, appearance) => {
  expect((await restore(state)).getState().appearance).toBe(appearance);
});
