/**
 * Chord resolution and matching — the platform-independent core the dispatcher
 * and the cheat sheet both build on. `resolveChord` turns a platform-agnostic
 * `mod` into the real modifier for the current OS; `matchesChord` matches the
 * PHYSICAL key (`KeyboardEvent.code`) and is exact on all four modifier flags,
 * so a chord that omits `shift` never fires while Shift is held.
 */
import { describe, expect, it } from 'vitest';
import type { Chord } from '../shortcut-types';
import { matchesChord, resolveChord } from '../chord';

/** A minimal keydown shape — matching reads only the code + modifier fields;
 *  `key` is included only to prove matching ignores it. */
interface FakeKeydown {
  code: string;
  key?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

function keydown(over: Partial<FakeKeydown> & { code: string }): FakeKeydown {
  return { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...over };
}

describe('resolveChord', () => {
  it('resolves mod to ctrl off macOS', () => {
    expect(resolveChord({ code: 'KeyN', mod: true }, false)).toEqual({
      code: 'KeyN',
      meta: false,
      ctrl: true,
      alt: false,
      shift: false,
    });
  });

  it('resolves literal ctrl to ctrl off macOS', () => {
    expect(resolveChord({ code: 'Tab', ctrl: true }, false)).toEqual({
      code: 'Tab',
      meta: false,
      ctrl: true,
      alt: false,
      shift: false,
    });
  });

  it('picks the mac branch of a platform-variant chord', () => {
    const chord: Chord | { mac: Chord; other: Chord } = {
      mac: { code: 'Digit1', ctrl: true },
      other: { code: 'Digit1', alt: true },
    };
    expect(resolveChord(chord, true)).toEqual({
      code: 'Digit1',
      meta: false,
      ctrl: true,
      alt: false,
      shift: false,
    });
  });

  it('picks the other branch of a platform-variant chord', () => {
    const chord: Chord | { mac: Chord; other: Chord } = {
      mac: { code: 'Digit1', ctrl: true },
      other: { code: 'Digit1', alt: true },
    };
    expect(resolveChord(chord, false)).toEqual({
      code: 'Digit1',
      meta: false,
      ctrl: false,
      alt: true,
      shift: false,
    });
  });
});

describe('matchesChord — exact on all four flags', () => {
  it('does not match a ⌘-held event when the chord declares no mod', () => {
    const resolved = resolveChord({ code: 'KeyN' }, true);
    const event = keydown({ code: 'KeyN', metaKey: true });
    expect(matchesChord(event, resolved)).toBe(false);
  });

  it('matches ⌘⇧\\ by code alone, ignoring the shifted event.key (AC 8)', () => {
    const resolved = resolveChord({ code: 'Backslash', mod: true, shift: true }, true);
    const event = keydown({ code: 'Backslash', key: '|', metaKey: true, shiftKey: true });
    expect(matchesChord(event, resolved)).toBe(true);
  });

  it('does not match a different physical key even with identical modifiers', () => {
    const resolved = resolveChord({ code: 'KeyN', mod: true }, true);
    const event = keydown({ code: 'KeyM', metaKey: true });
    expect(matchesChord(event, resolved)).toBe(false);
  });
});
