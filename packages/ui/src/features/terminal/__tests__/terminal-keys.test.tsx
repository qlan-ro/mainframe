/** Which Ctrl chords a real xterm leaves to the app, and which it sends to the shell. */
import { fireEvent, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useShortcutAction } from '@/features/shortcuts/action-store';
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
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each<[string, KeyboardEventInit, app: string[], shell: string[]]>([
  ['⌃⇥', { key: 'Tab', code: 'Tab', keyCode: 9, ctrlKey: true }, ['next'], []],
  ['⌃⇧⇥', { key: 'Tab', code: 'Tab', keyCode: 9, ctrlKey: true, shiftKey: true }, ['prev'], []],
  ['⇥', { key: 'Tab', code: 'Tab', keyCode: 9 }, [], ['\t']],
  ['⇧⇥', { key: 'Tab', code: 'Tab', keyCode: 9, shiftKey: true }, [], ['\x1b[Z']],
  ['⌃C', { key: 'c', code: 'KeyC', keyCode: 67, ctrlKey: true }, [], ['\x03']],
  ['⌃R', { key: 'r', code: 'KeyR', keyCode: 82, ctrlKey: true }, [], ['\x12']],
])('%s in a terminal goes to one of them', (_name, init, app, shell) => {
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
