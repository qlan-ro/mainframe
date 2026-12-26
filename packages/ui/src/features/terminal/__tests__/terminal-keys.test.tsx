/** Which Ctrl chords a real xterm leaves to the app, and which it sends to the shell. */
import { fireEvent, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { useKeybindingsStore, type Overrides } from '@/features/shortcuts/keybindings-store';
import { useShortcutDispatcher } from '@/features/shortcuts/use-shortcut-dispatcher';
import { disposeCachedTerminal, getOrCreate } from '../terminal-cache';

vi.mock('@xterm/xterm/css/xterm.css', () => ({}));

beforeEach(() => {
  const context = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 7 }) : () => undefined) });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
  vi.stubGlobal('matchMedia', () =>
    Object.assign(new EventTarget(), { matches: false, addListener() {}, removeListener() {} }),
  );
});
afterEach(() => {
  disposeCachedTerminal('keys');
  useKeybindingsStore.setState({ overrides: {} });
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const REBOUND: Overrides = { 'sessions.tab-next': { code: 'BracketRight', ctrl: true } };

it.each<[string, KeyboardEventInit, app: string[], shell: string[], Overrides?]>([
  ['⌃⇥', { key: 'Tab', code: 'Tab', keyCode: 9, ctrlKey: true }, ['next'], []],
  ['⌃⇧⇥', { key: 'Tab', code: 'Tab', keyCode: 9, ctrlKey: true, shiftKey: true }, ['prev'], []],
  ['⇥', { key: 'Tab', code: 'Tab', keyCode: 9 }, [], ['\t']],
  ['⇧⇥', { key: 'Tab', code: 'Tab', keyCode: 9, shiftKey: true }, [], ['\x1b[Z']],
  ['⌃C', { key: 'c', code: 'KeyC', keyCode: 67, ctrlKey: true }, [], ['\x03']],
  ['⌃R', { key: 'r', code: 'KeyR', keyCode: 82, ctrlKey: true }, [], ['\x12']],
  [
    '⌃], bound to switch chats,',
    { key: ']', code: 'BracketRight', keyCode: 221, ctrlKey: true },
    ['next'],
    [],
    REBOUND,
  ],
  ['⌃⇥, freed by that,', { key: 'Tab', code: 'Tab', keyCode: 9, ctrlKey: true }, [], ['\t'], REBOUND],
])('%s in a terminal goes to one of them', (_name, init, app, shell, overrides = {}) => {
  useKeybindingsStore.setState({ overrides });
  const ran: string[] = [];
  const sent: string[] = [];
  renderHook(() => {
    useShortcutDispatcher();
    useShortcutAction('sessions.tab-next', () => void ran.push('next'));
    useShortcutAction('sessions.tab-prev', () => void ran.push('prev'));
  });
  const { wrapper, term } = getOrCreate('keys');
  document.body.append(wrapper);
  term.onData((data) => sent.push(data));
  fireEvent.keyDown(term.textarea!, init);
  expect({ ran, sent }).toEqual({ ran: app, sent: shell });
});
