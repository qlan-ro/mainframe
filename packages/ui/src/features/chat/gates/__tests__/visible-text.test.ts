/** Nothing in a rule, command or file name is invisible, moves the text around it, or reads as something else. */
import { expect, it } from 'vitest';
import { visibleLine, visibleName, visibleText } from '../visible-text';

const ORDINARY = 'cargo test  --all\n\t&& écho "日本語"';

it.each([
  ['a right-to-left override', 'rm \u202Ehs.x', 'rm ⟨U+202E⟩hs.x'],
  ['a bidirectional isolate', 'a\u2066b\u2069', 'a⟨U+2066⟩b⟨U+2069⟩'],
  ['a zero-width space', 'cargo\u200Btest', 'cargo⟨U+200B⟩test'],
  ['a carriage return', 'safe\rrm', 'safe⟨U+000D⟩rm'],
  ['an escape and a delete', '\u001B[2K\u007F', '⟨U+001B⟩[2K⟨U+007F⟩'],
  ['a no-break space', 'a\u00A0b', 'a⟨U+00A0⟩b'],
  ['a line separator', 'a\u2028b', 'a⟨U+2028⟩b'],
  ['a letter drawn as nothing', 'a\u3164b', 'a⟨U+3164⟩b'],
  ['a tag outside the first plane', 'a\u{E0041}b', 'a⟨U+E0041⟩b'],
  ['a blank sign', 'a\u{1D159}b\u2800\uFFFC', 'a⟨U+1D159⟩b⟨U+2800⟩⟨U+FFFC⟩'],
  ['a name that forges a mark', 'a⟨U+00A0⟩b', 'a⟨U+27E8⟩U+00A0⟩b'],
  ['an accent typed apart from its letter', 'cafe\u0301', 'cafe⟨U+0301⟩'],
  ['a sign that stands for a letter', '\u212Bs', '⟨U+212B⟩s'],
  ['a syllable in parts', '\u1112\u1161\u11AB', '⟨U+1112⟩⟨U+1161⟩⟨U+11AB⟩'],
  ['a dot over a dotted letter', 'i\u0307d', 'i⟨U+0307⟩d'],
  ['a mark on no letter', 'a/\u0338b', 'a/⟨U+0338⟩b'],
  [
    'no accent or mark a language writes',
    'café \u0915\u093F \u0E17\u0E35\u0E48',
    'café \u0915\u093F \u0E17\u0E35\u0E48',
  ],
  ['nothing in ordinary text, spaces, tabs and lines', ORDINARY, ORDINARY],
])('spells out %s', (_what, text, shown) => {
  expect(visibleText(text)).toBe(shown);
});

it.each([
  ['a space at either end', ' a ', '⟨space⟩a⟨space⟩'],
  ['repeated spaces', 'a  b', 'a⟨space⟩⟨space⟩b'],
  ['a tab and a line break', 'a\tb\nc', 'a⟨U+0009⟩b⟨U+000A⟩c'],
  ['no single space', 'a b c', 'a b c'],
])('spells out, on one line, %s', (_what, text, shown) => {
  expect(visibleLine(text)).toBe(shown);
});

it.each([
  ['a space at the edge of a folder or file', '/a / b/c', '/a⟨space⟩/⟨space⟩b/c'],
  ['the arrow of a move', 'a → b', 'a ⟨U+2192⟩ b'],
  ['a slash that is none', 'a\u2215b\uFF0Fc\u2044d', 'a⟨U+2215⟩b⟨U+FF0F⟩c⟨U+2044⟩d'],
  ['dots that are none', '\u2025/\u2024\u2024/a\u2026', '⟨U+2025⟩/⟨U+2024⟩⟨U+2024⟩/a⟨U+2026⟩'],
  ['a hyphen that is none', 'a\u2011b', 'a⟨U+2011⟩b'],
  ['a letter of another alphabet in a word', 'p\u0430th/\u043F\u0430.ts', 'p⟨U+0430⟩th/\u043F\u0430.ts'],
  ['no ordinary path', '/My Files/a..b/../日本 (1).ts/', '/My Files/a..b/../日本 (1).ts/'],
])('spells out, in a name, %s', (_what, path, shown) => {
  expect(visibleName(path)).toBe(shown);
});
