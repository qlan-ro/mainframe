/** The pure chord rules: what a chord resolves to, how it is spelled, what a keypress records, and which platform we are on. */
import { afterEach, expect, it, vi } from 'vitest';
import type { PlatformChord } from '../shortcut-types';
import { resolveChord } from '../chord';
import { chordFromEvent } from '../chord-from-event';
import { isMacPlatform } from '../platform';
import { renderChord, renderEntryChord } from '../render-chord';

afterEach(() => void vi.unstubAllGlobals());

it.each<[chord: PlatformChord, mac: string, other: string]>([
  [{ code: 'KeyR', mod: true, shift: true }, '⌘⇧R', 'Ctrl+Shift+R'],
  [{ code: 'KeyR', alt: true }, '⌥R', 'Alt+R'],
  [{ code: 'Tab', ctrl: true }, '⌃⇥', 'Ctrl+Tab'],
  [{ code: 'Backslash', mod: true }, '⌘\\', 'Ctrl+\\'],
  [{ code: 'Slash', mod: true }, '⌘/', 'Ctrl+/'],
  [{ code: 'Comma', mod: true }, '⌘,', 'Ctrl+,'],
  [{ code: 'Digit1', mod: true }, '⌘1', 'Ctrl+1'],
])('spells %o as %s on macOS and %s elsewhere', (chord, mac, other) => {
  expect(renderChord(chord, true)).toBe(mac);
  expect(renderChord(chord, false)).toBe(other);
});

it.each([
  ['macOS', true, { ctrl: true, alt: false }, '⌃1…⌃9'],
  ['other platforms', false, { ctrl: false, alt: true }, 'Alt+1…Alt+9'],
])('picks the %s branch of a platform-variant chord, and spells nine as a range', (_name, isMac, flags, range) => {
  const chord = Array.from({ length: 9 }, (_, i) => ({
    mac: { code: `Digit${i + 1}`, ctrl: true },
    other: { code: `Digit${i + 1}`, alt: true },
  }));
  expect(resolveChord(chord[0]!, isMac)).toEqual({ code: 'Digit1', meta: false, shift: false, ...flags });
  expect(renderEntryChord({ id: 'fixture', chord, label: 'Fixture', group: 'App' }, isMac)).toBe(range);
});

const MAC = true;
const OTHER = false;
it.each([
  ['⌘ as mod on macOS', { metaKey: true }, MAC, { code: 'KeyK', mod: true }],
  ['Ctrl as mod off macOS, never a literal ctrl', { ctrlKey: true }, OTHER, { code: 'KeyK', mod: true }],
  ['⌃ as a literal control on macOS', { ctrlKey: true }, MAC, { code: 'KeyK', ctrl: true }],
  ['alt alone', { altKey: true }, MAC, { code: 'KeyK', alt: true }],
  [
    'alt and shift with ⌘',
    { metaKey: true, altKey: true, shiftKey: true },
    MAC,
    { code: 'KeyK', mod: true, alt: true, shift: true },
  ],
  ['nothing for ⌘ held alone', { code: 'MetaLeft', metaKey: true }, MAC, null],
  ['nothing for Shift held alone', { code: 'ShiftRight', shiftKey: true }, MAC, null],
  ['nothing for a bare key, which would fire while typing', {}, MAC, null],
  ['nothing for a shifted key, which is still typing', { shiftKey: true }, MAC, null],
])('records %s', (_name, keys, isMac, expected) => {
  const event = { code: 'KeyK', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...keys };
  expect(chordFromEvent(event, isMac)).toEqual(expected);
});

it.each([
  ['the "macOS" Chromium reports', { userAgentData: { platform: 'macOS' }, platform: 'Win32' }, true],
  ['the legacy platform string', { platform: 'MacIntel', userAgent: '' }, true],
  ['a Windows Chromium', { userAgentData: { platform: 'Windows' }, platform: 'MacIntel' }, false],
])('reads %s', (_name, navigator, isMac) => {
  vi.stubGlobal('navigator', navigator);
  expect(isMacPlatform()).toBe(isMac);
});
