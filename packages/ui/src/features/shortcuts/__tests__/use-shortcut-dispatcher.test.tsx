/**
 * Keystroke → shortcut id, over the shipped registry. The id → real action half
 * belongs to the app-root, session-tab and workspace-chat suites.
 */
import { act, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// jsdom reports a Linux-ish platform; the dispatcher reads this once at mount.
let isMac = true;
vi.mock('@/features/shortcuts/platform', () => ({ isMacPlatform: () => isMac }));

import { useShortcutAction } from '../action-store';
import { useKeybindingsStore, type Overrides } from '../keybindings-store';
import { SHORTCUTS, type ShortcutId } from '../registry';
import type { Chord } from '../shortcut-types';
import { useShortcutDispatcher } from '../use-shortcut-dispatcher';

const TARGETS = {
  window: '',
  div: '<div data-target></div>',
  input: '<input data-target />',
  textarea: '<textarea data-target></textarea>',
  contenteditable: '<div contenteditable="true" data-target></div>',
  editor: '<div class="cm-editor"><span data-target></span></div>',
  terminal: '<div class="xterm"><textarea class="xterm-helper-textarea" data-target></textarea></div>',
};
type Target = keyof typeof TARGETS;

const cmd = (code: string, more: KeyboardEventInit = {}): KeyboardEventInit => ({ code, metaKey: true, ...more });
const cmdShift = (code: string, key?: string) => cmd(code, { shiftKey: true, key });
const ctrl = (code: string, more: KeyboardEventInit = {}): KeyboardEventInit => ({ code, ctrlKey: true, ...more });

let fired: Array<[id: string, chordIndex: number]> = [];

/** The dispatcher, with every shipped id bound to a handler that records its call. */
function mountAll() {
  renderHook(() => {
    useShortcutDispatcher();
    // eslint-disable-next-line react-hooks/rules-of-hooks -- a fixed registry: the hook order never changes
    for (const { id } of SHORTCUTS) useShortcutAction(id, (chordIndex) => void fired.push([id, chordIndex]));
  });
}

/** True when the dispatcher took the keystroke from the browser. */
function press(where: Target, init: KeyboardEventInit): boolean {
  document.body.insertAdjacentHTML('beforeend', TARGETS[where]);
  return !fireEvent.keyDown(document.querySelector('[data-target]') ?? window, init);
}

const rebind = (overrides: Overrides) => act(() => useKeybindingsStore.setState({ overrides }));

beforeEach(() => {
  isMac = true;
  fired = [];
});

afterEach(() => {
  rebind({});
  document.body.innerHTML = '';
  vi.unstubAllEnvs();
});

it.each<[name: string, where: Target, init: KeyboardEventInit, id: ShortcutId, chordIndex?: number]>([
  ['⌘N', 'editor', cmd('KeyN'), 'sessions.new'],
  ['⌘K', 'window', cmd('KeyK'), 'app.search-palette'],
  ['⌘⇧R', 'window', cmdShift('KeyR'), 'app.review'],
  ['⌘F', 'terminal', cmd('KeyF'), 'chat.find'],
  ['⌘L', 'textarea', cmd('KeyL'), 'chat.focus-composer'],
  ['⌘.', 'textarea', cmd('Period'), 'chat.stop'],
  ['⌘=', 'terminal', cmd('Equal', { key: '=' }), 'chat.text-larger'],
  ['⌘−', 'editor', cmd('Minus', { key: '-' }), 'chat.text-smaller'],
  ['⌘− of a German keyboard, where ⌘/ stands on others,', 'window', cmd('Slash', { key: '-' }), 'chat.text-smaller'],
  ['⌘− of a French Mac, where ⌘= stands on others,', 'window', cmd('Equal', { key: '-' }), 'chat.text-smaller'],
  ['⌘0', 'textarea', cmd('Digit0', { key: '0' }), 'chat.text-reset'],
  ['⌘;', 'textarea', cmd('Semicolon'), 'chat.project-picker'],
  ['⌘,', 'textarea', cmd('Comma'), 'app.settings'],
  ['⌘/', 'terminal', cmd('Slash'), 'app.cheat-sheet'],
  ['⌘⇧C', 'textarea', cmdShift('KeyC'), 'workspace.toggle-chat'],
  ['⌘⇧W', 'textarea', cmdShift('KeyW'), 'workspace.toggle-workspace'],
  ['⌘J', 'window', cmd('KeyJ'), 'workspace.new-terminal'],
  ['⌘T', 'window', cmd('KeyT'), 'workspace.new-url-tab'],
  ['⌘B', 'textarea', cmd('KeyB'), 'sessions.toggle-sidebar'],
  ['⌘⇧T, printed as T', 'window', cmdShift('KeyT', 'T'), 'app.quick-task'],
  ['⌘⇧A in dev', 'window', cmdShift('KeyA'), 'app.automations'],
  ['⌘\\', 'window', cmd('Backslash'), 'sessions.close-beside'],
  ['⌘⇧\\, printed as |', 'window', cmdShift('Backslash', '|'), 'sessions.open-beside'],
  ['⌃⇥', 'textarea', ctrl('Tab'), 'sessions.tab-next'],
  ['⌃⇥', 'terminal', ctrl('Tab'), 'sessions.tab-next'],
  ['⌃⇧⇥', 'textarea', ctrl('Tab', { shiftKey: true }), 'sessions.tab-prev'],
  ['⌘1', 'textarea', cmd('Digit1'), 'sessions.tab-by-index', 0],
  ['⌘9', 'terminal', cmd('Digit9'), 'sessions.tab-by-index', 8],
])('%s from the %s is taken from the browser and fires its id', (_name, where, init, id, chordIndex = 0) => {
  vi.stubEnv('DEV', true);
  mountAll();
  expect(press(where, init)).toBe(true);
  expect(fired).toEqual([[id, chordIndex]]);
});

it.each<[name: string, where: Target, init: KeyboardEventInit]>([
  ['bare N', 'textarea', { code: 'KeyN' }],
  ['bare 1', 'textarea', { code: 'Digit1' }],
  ['⌘⇧N', 'window', cmdShift('KeyN')],
  ['⌘⇧K', 'window', cmdShift('KeyK')],
  ['⌘⇧F', 'window', cmdShift('KeyF')],
  ['⌘⇧,', 'window', cmdShift('Comma')],
  ['⌘⌥N', 'window', cmd('KeyN', { altKey: true })],
  ['⌘⌃⇥', 'window', cmd('Tab', { ctrlKey: true })],
  ['⌘M, which no entry claims', 'window', cmd('KeyM')],
  ['⌘F, the editor’s own find,', 'editor', cmd('KeyF')],
  ['⌘/, the editor’s own comment,', 'editor', cmd('Slash')],
  ['⌘I, the editor’s own selection,', 'editor', cmd('KeyI')],
  ['⌥↵, the composer’s own key,', 'textarea', { code: 'Enter', altKey: true }],
  ['⇧⇥, the composer’s own key,', 'textarea', { code: 'Tab', shiftKey: true }],
  ['⌘⇧A outside dev', 'window', cmdShift('KeyA')],
])('%s from the %s stays with the browser', (_name, where, init) => {
  vi.stubEnv('DEV', false);
  mountAll();
  expect(press(where, init)).toBe(false);
  expect(fired).toEqual([]);
});

it.each<[name: string, open: string, fires: boolean]>([
  ['a dialog', '<div data-slot="dialog-overlay" data-state="open"></div>', false],
  ['an alert dialog', '<div data-slot="alert-dialog-overlay" data-state="open"></div>', false],
  ['a dialog on its way out', '<div data-slot="dialog-overlay" data-state="closed"></div>', true],
  ['the session panel', '<div role="dialog" data-state="open"></div>', true],
])('with %s open (%s), the shortcuts that leave the session fire: %s', (_name, open, fires) => {
  mountAll();
  document.body.insertAdjacentHTML('beforeend', open);
  const leaving = [cmd('KeyN'), cmd('Digit2'), ctrl('Tab'), ctrl('Tab', { shiftKey: true })];
  expect(leaving.map((init) => press('window', init))).toEqual(leaving.map(() => fires));
  expect(fired).toHaveLength(fires ? 4 : 0);
  expect(press('window', cmd('KeyB'))).toBe(true);
});

it('off macOS Ctrl stands in for ⌘, and a literal Ctrl chord keeps its key', () => {
  isMac = false;
  mountAll();
  press('window', ctrl('KeyN'));
  press('window', ctrl('Tab'));
  press('window', cmd('KeyN'));
  expect(fired).toEqual([
    ['sessions.new', 0],
    ['sessions.tab-next', 0],
  ]);
});

const BARE: Chord = { code: 'KeyY' };
it.each<[name: string, chord: Chord, where: Target, fires: boolean]>([
  ['a bare key', BARE, 'input', false],
  ['a bare key', BARE, 'contenteditable', false],
  ['a bare key', BARE, 'terminal', false],
  ['a bare key', BARE, 'div', true],
  ['a bare key', BARE, 'window', true],
  ['Shift alone', { ...BARE, shift: true }, 'input', false],
  ['⌥', { ...BARE, alt: true }, 'textarea', true],
  ['⌘', { ...BARE, mod: true }, 'contenteditable', true],
])('a shortcut bound to %s (%o) from the %s: fires %s', (_name, chord, where, fires) => {
  rebind({ 'app.review': chord });
  mountAll();
  const init = { code: chord.code, metaKey: chord.mod, altKey: chord.alt, shiftKey: chord.shift };
  expect(press(where, init)).toBe(fires);
  expect(fired).toEqual(fires ? [['app.review', 0]] : []);
});

it('follows a rebind and an unassignment made while mounted', () => {
  mountAll();
  rebind({ 'app.review': { code: 'KeyY', mod: true }, 'sessions.new': null });
  expect(press('window', cmd('KeyY'))).toBe(true);
  expect(press('window', cmdShift('KeyR'))).toBe(false);
  expect(press('window', cmd('KeyN'))).toBe(false);
  expect(fired).toEqual([['app.review', 0]]);
});

it('a held chord repeats, except the guarded ones, which still keep the repeat from the browser', () => {
  mountAll();
  for (const code of ['KeyN', 'Period', 'KeyK', 'KeyK']) {
    expect(press('window', cmd(code, { repeat: true })), code).toBe(true);
  }
  expect(fired.map(([id]) => id)).toEqual(['app.search-palette', 'app.search-palette']);
});

it('calls the newest mounted owner with its latest callback, then the one left, then nobody', () => {
  renderHook(() => useShortcutDispatcher());
  const calls: string[] = [];
  const owner = (initial: string) =>
    renderHook(({ tag }) => useShortcutAction('chat.find', () => void calls.push(tag)), {
      initialProps: { tag: initial },
    });
  const left = owner('left');
  const right = owner('right');

  press('window', cmd('KeyF'));
  right.rerender({ tag: 'right, re-rendered' });
  press('window', cmd('KeyF'));
  right.unmount();
  press('window', cmd('KeyF'));
  expect(calls).toEqual(['right', 'right, re-rendered', 'left']);

  left.unmount();
  expect(press('window', cmd('KeyF'))).toBe(false);
  expect(calls).toHaveLength(3);
});
