/** The shipped registry, and the override layer the settings pane and the dispatcher both read through. */
import { afterEach, expect, it, vi } from 'vitest';
import { chordHint } from '../chord-hint';
import { findChordConflicts } from '../conflicts';
import { bindWithSteal, chordHolder, effectiveBindings } from '../effective-bindings';
import { useKeybindingsStore, type Overrides } from '../keybindings-store';
import { SHORTCUTS } from '../registry';
import type { ShortcutDescriptor } from '../shortcut-types';

const cmd = (code: string) => ({ code, mod: true });
const ENTRIES: ShortcutDescriptor[] = [
  { id: 'one', chord: cmd('KeyO'), label: 'One', group: 'App' },
  { id: 'two', chord: cmd('KeyT'), label: 'Two', group: 'App' },
  { id: 'family', chord: [cmd('Digit1'), cmd('Digit2')], label: 'Family', group: 'Sessions' },
  { id: 'fixed', chord: { code: 'Enter', alt: true }, label: 'Fixed', group: 'Chat', fixed: true },
];

afterEach(() => {
  useKeybindingsStore.setState({ overrides: {} });
  vi.unstubAllGlobals();
});

it('ships unique, labelled ids with no chord claimed twice, and only the chords of a field fixed', () => {
  const entries: readonly ShortcutDescriptor[] = SHORTCUTS;
  expect(new Set(entries.map((entry) => entry.id)).size).toBe(entries.length);
  expect(entries.filter((entry) => entry.label.trim() === '')).toEqual([]);
  expect(entries.filter((entry) => entry.fixed).map((entry) => entry.id)).toEqual([
    'composer.send-other-way',
    'composer.ask-side',
    'composer.cycle-permission',
    'workspace.comment',
  ]);
  expect(findChordConflicts(entries, true)).toEqual([]);
  expect(findChordConflicts(entries, false)).toEqual([]);
  expect(findChordConflicts([...ENTRIES, { ...ENTRIES[0]!, id: 'twin' }], true)).toEqual([['one', 'twin']]);
});

it.each([
  ['a default', 'one', {}, { chord: cmd('KeyO'), isDefault: true, rebindable: true }],
  ['a rebind', 'one', { one: cmd('KeyK') }, { chord: cmd('KeyK'), isDefault: false, rebindable: true }],
  ['an unassigned action', 'one', { one: null }, { chord: null, isDefault: false, rebindable: true }],
  [
    'a multi-chord family, which no override reaches',
    'family',
    { family: cmd('KeyZ') },
    { chord: [cmd('Digit1'), cmd('Digit2')], isDefault: true, rebindable: false },
  ],
  [
    'a fixed entry, which no override reaches',
    'fixed',
    { fixed: cmd('KeyZ') },
    { chord: { code: 'Enter', alt: true }, isDefault: true, rebindable: false },
  ],
])('resolves %s', (_name, id, overrides, expected) => {
  const binding = effectiveBindings(ENTRIES, overrides).find(({ entry }) => entry.id === id);
  expect(binding).toMatchObject(expected);
});

it.each([
  ['the action answering to a chord', cmd('KeyT'), 'two'],
  ['a holder inside a multi-chord family', cmd('Digit2'), 'family'],
  ['nobody when only the asking action holds it', cmd('KeyO'), undefined],
  ['nobody for a free chord', { ...cmd('KeyT'), shift: true }, undefined],
])('names %s', (_name, chord, holder) => {
  expect(chordHolder(effectiveBindings(ENTRIES, {}), chord, true, 'one')?.id).toBe(holder);
});

it('binds a free chord alone, and leaves the loser of a stolen one unassigned rather than on its default', () => {
  expect(bindWithSteal({}, ENTRIES, 'one', cmd('KeyQ'), true)).toEqual({ one: cmd('KeyQ') });
  expect(bindWithSteal({}, ENTRIES, 'one', cmd('KeyT'), true)).toEqual({ one: cmd('KeyT'), two: null });
});

it.each<[name: string, overrides: Overrides, hint: string | null]>([
  ['the shipped chord', {}, '⌘⇧R'],
  ['a rebind', { 'app.review': cmd('KeyY') }, '⌘Y'],
  ['nothing once unassigned', { 'app.review': null }, null],
])('a menu or tooltip hint shows %s', (_name, overrides, hint) => {
  vi.stubGlobal('navigator', { platform: 'MacIntel' });
  useKeybindingsStore.setState({ overrides });
  expect(chordHint('app.review')).toBe(hint);
});
