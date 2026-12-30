/**
 * Chord rendering — turns a `Chord`/`PlatformChord` into the label the cheat
 * sheet (and the palette hints it drives) shows: ⌘/⌥/⌃/⇧ glyphs on macOS,
 * `Ctrl+`/`Alt+`/`Shift+` text elsewhere (AC 17). A multi-chord entry (D3,
 * `sessions.tab-by-index`'s nine chords) renders as a `first…last` range.
 */
import type { Chord, PlatformChord, ShortcutDescriptor } from './shortcut-types';
import { chordList } from './chord';

const SYMBOL_KEYS: Record<string, string> = {
  Backslash: '\\',
  Slash: '/',
  Comma: ',',
  Period: '.',
  Semicolon: ';',
  Equal: '+',
  Minus: '−',
};

function keyLabel(code: string, isMac: boolean): string {
  // macOS has a glyph for it; elsewhere the word is what the keycap says.
  if (code === 'Tab') return isMac ? '⇥' : 'Tab';
  if (code === 'Enter') return isMac ? '↵' : 'Enter';
  if (code in SYMBOL_KEYS) return SYMBOL_KEYS[code] as string;
  if (code.startsWith('Digit')) return code.slice('Digit'.length);
  if (code.startsWith('Key')) return code.slice('Key'.length);
  return code;
}

function pickChord(chord: PlatformChord, isMac: boolean): Chord {
  return 'mac' in chord && 'other' in chord ? (isMac ? chord.mac : chord.other) : chord;
}

export function renderChord(chord: PlatformChord, isMac: boolean): string {
  const picked = pickChord(chord, isMac);
  const key = keyLabel(picked.code, isMac);
  if (isMac) {
    const mods = [picked.ctrl && '⌃', picked.mod && '⌘', picked.alt && '⌥', picked.shift && '⇧']
      .filter(Boolean)
      .join('');
    return `${mods}${key}`;
  }
  const parts = [picked.ctrl && 'Ctrl', picked.mod && 'Ctrl', picked.alt && 'Alt', picked.shift && 'Shift', key].filter(
    Boolean,
  );
  return parts.join('+');
}

export function renderEntryChord(entry: ShortcutDescriptor, isMac: boolean): string {
  const chords = chordList(entry);
  if (chords.length === 1) return renderChord(chords[0] as PlatformChord, isMac);
  const first = chords[0] as PlatformChord;
  const last = chords[chords.length - 1] as PlatformChord;
  return `${renderChord(first, isMac)}…${renderChord(last, isMac)}`;
}

/** The label in two parts: the keys held down, then the last key pressed. */
export function splitEntryChord(entry: ShortcutDescriptor, isMac: boolean): [held: string, key: string] {
  const label = renderEntryChord(entry, isMac);
  const chords = chordList(entry);
  const last = chords[chords.length - 1] as PlatformChord;
  const key = keyLabel(pickChord(last, isMac).code, isMac);
  return [label.slice(0, -key.length), key];
}
