// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useKeybindingsStore, type Overrides } from '../keybindings-store';

const storageKey = 'mf:keybindings';
const custom = { code: 'KeyY', mod: true, shift: true };
const openDefault = { code: 'Backslash', mod: true, shift: true };
const closeDefault = { code: 'Backslash', mod: true };

const store = (overrides: object, version = 0) =>
  localStorage.setItem(storageKey, JSON.stringify({ state: { overrides }, version }));
const stored = () => JSON.parse(localStorage.getItem(storageKey)!);
const overrides = () => useKeybindingsStore.getState().overrides;

async function load(legacy: object, version?: number) {
  store(legacy, version);
  await useKeybindingsStore.persist.rehydrate();
}

afterEach(() => {
  useKeybindingsStore.getState().resetAll();
  localStorage.removeItem(storageKey);
});

it.each<[name: string, legacy: object, expected: Overrides]>([
  [
    'keeps a newer override even when it is unassigned',
    { 'sessions.open-in-split': custom, 'sessions.open-beside': null },
    { 'sessions.open-beside': null },
  ],
  [
    'keeps a pair that swapped the old defaults',
    { 'sessions.open-in-split': closeDefault, 'sessions.close-split': openDefault },
    { 'sessions.open-beside': closeDefault, 'sessions.close-beside': openDefault },
  ],
  [
    'preserves the holders of both a custom chord and a registry default',
    {
      'sessions.open-in-split': custom,
      'sessions.close-split': { code: 'KeyK', mod: true },
      'chat.find': custom,
    },
    { 'chat.find': custom, 'sessions.open-beside': null, 'sessions.close-beside': null },
  ],
  [
    'does not restore a default owned by Find after Stop blocks the carried chord',
    { 'chat.find': openDefault, 'sessions.open-in-split': { code: 'Period', mod: true } },
    { 'chat.find': openDefault, 'sessions.open-beside': null },
  ],
  [
    'discards malformed chords before checking conflicts',
    {
      'sessions.open-in-split': { code: 'Period', mod: 'false' },
      'sessions.close-split': { mac: null, other: null },
      'chat.find': { code: 42 },
      'chat.stop': custom,
    },
    { 'chat.stop': custom },
  ],
])('%s', async (_name, legacy, expected) => {
  await load(legacy);
  expect(overrides()).toEqual(expected);
});

it('carries a custom chord and an unassigned override to the new ids, and a reset before any other write sticks', async () => {
  await load({ 'sessions.open-in-split': custom, 'sessions.close-split': null });
  expect(overrides()).toEqual({ 'sessions.open-beside': custom, 'sessions.close-beside': null });

  useKeybindingsStore.getState().reset('sessions.open-beside');
  await useKeybindingsStore.persist.rehydrate();
  expect(overrides()).toEqual({ 'sessions.close-beside': null });
  expect(stored()).toEqual({ version: 0, state: { overrides: { 'sessions.close-beside': null } } });
});

it('preserves preferences across a version-0 app write and re-upgrade', async () => {
  await load({ 'sessions.open-in-split': custom });
  useKeybindingsStore.getState().setOverrides((current) => ({ ...current, 'chat.find': null }));
  const saved = { 'sessions.open-beside': custom, 'chat.find': null };
  const olderStore = create(persist(() => ({ overrides: {} as Overrides }), { name: storageKey }));
  expect(olderStore.getState().overrides).toEqual(saved);

  olderStore.setState({ overrides: { ...saved, 'sessions.close-split': null } });
  await useKeybindingsStore.persist.rehydrate();
  expect(overrides()).toEqual({ ...saved, 'sessions.close-beside': null });
});

it('recovers version 1 preferences and writes them back as version 0', async () => {
  const saved = { 'sessions.open-beside': custom, 'sessions.close-beside': null };
  await load(saved, 1);
  expect(overrides()).toEqual(saved);
  expect(stored()).toEqual({ version: 0, state: { overrides: saved } });
});

it('merges a second window write even before the storage event arrives, and follows that event', async () => {
  await load({});
  store({ 'sessions.open-in-split': custom, 'chat.stop': null });
  useKeybindingsStore.getState().setOverrides((current) => ({ ...current, 'chat.find': null }));
  expect(overrides()).toEqual({ 'sessions.open-beside': custom, 'chat.stop': null, 'chat.find': null });

  localStorage.removeItem(storageKey);
  window.dispatchEvent(new StorageEvent('storage', { key: storageKey }));
  expect(overrides()).toEqual({});
});
