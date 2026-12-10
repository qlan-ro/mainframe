// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { INDEX_HINT_DELAY_MS, useIndexHintReveal, useIndexHintsStore } from '../index-hints';

const key = (type: 'keydown' | 'keyup', flags: KeyboardEventInit) => new KeyboardEvent(type, flags);
const pointer = (type: string, metaKey: boolean) => new MouseEvent(type, { bubbles: true, metaKey });
const send = (event: Event, target: EventTarget = window) => act(() => void target.dispatchEvent(event));
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const revealed = () => useIndexHintsStore.getState().revealed;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('navigator', { platform: 'MacIntel' });
  useIndexHintsStore.setState({ revealed: false });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  ['MacIntel', 'metaKey', 'ctrlKey'],
  ['Linux x86_64', 'ctrlKey', 'metaKey'],
])(
  'on %s reveals once %s was held for the whole delay, key repeat included, and ignores %s',
  (platform, mod, other) => {
    vi.stubGlobal('navigator', { platform });
    renderHook(() => useIndexHintReveal());
    send(key('keydown', { [other]: true }));
    wait(INDEX_HINT_DELAY_MS);
    expect(revealed()).toBe(false);

    send(key('keydown', { [mod]: true }));
    wait(INDEX_HINT_DELAY_MS - 1);
    send(key('keydown', { [mod]: true }));
    expect(revealed()).toBe(false);
    wait(1);
    expect(revealed()).toBe(true);
  },
);

it('never reveals when the modifier is let go inside the delay', () => {
  renderHook(() => useIndexHintReveal());
  send(key('keydown', { metaKey: true }));
  wait(100);
  send(key('keyup', { metaKey: false }));
  wait(INDEX_HINT_DELAY_MS);
  expect(revealed()).toBe(false);
});

// A chord that leaves the window (⌘⇥) swallows the keyup, so every later sign that ⌘ is up must hide them.
it.each<[name: string, event: () => Event, target: () => EventTarget, stays: boolean]>([
  ['the keyup', () => key('keyup', { metaKey: false }), () => window, false],
  ['a key pressed without ⌘', () => key('keydown', { metaKey: false }), () => window, false],
  ['window blur', () => new Event('blur'), () => window, false],
  ['a visibility change', () => new Event('visibilitychange'), () => document, false],
  ['a pointer press without ⌘', () => pointer('pointerdown', false), () => document.body, false],
  ['a pointer move without ⌘', () => pointer('pointermove', false), () => document.body, false],
  ['a pointer press with ⌘ held', () => pointer('pointerdown', true), () => document.body, true],
  ['a pointer move with ⌘ held', () => pointer('pointermove', true), () => document.body, true],
])('after %s, hints still shown: %4$s', (_name, event, target, stays) => {
  renderHook(() => useIndexHintReveal());
  send(key('keydown', { metaKey: true }));
  wait(INDEX_HINT_DELAY_MS);
  expect(revealed()).toBe(true);
  send(event(), target());
  expect(revealed()).toBe(stays);
});

it.each([0, INDEX_HINT_DELAY_MS])('an unmount %i ms into the hold leaves nothing revealed, now or later', (elapsed) => {
  const { unmount } = renderHook(() => useIndexHintReveal());
  send(key('keydown', { metaKey: true }));
  wait(elapsed);
  unmount();
  expect(revealed()).toBe(false);
  wait(INDEX_HINT_DELAY_MS);
  expect(revealed()).toBe(false);
});
