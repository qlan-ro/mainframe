/** Nothing in a rule or command is invisible, or moves the text around it. */
import { expect, it } from 'vitest';
import { visibleText } from '../visible-text';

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
  ['nothing in ordinary text, spaces, tabs and lines', ORDINARY, ORDINARY],
])('spells out %s', (_what, text, shown) => {
  expect(visibleText(text)).toBe(shown);
});
