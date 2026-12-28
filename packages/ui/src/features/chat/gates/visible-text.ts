/**
 * Text a request asks the user to approve, with nothing left to the renderer:
 * a character that cannot be seen, that moves the ones around it, or that is
 * drawn like others is spelled out. A right-to-left override or a zero-width
 * space would otherwise make a rule read as another one.
 *
 * Escaped: controls (but tab and line feed), formatting characters (bidirectional
 * controls, zero-width characters, tags), every space but U+0020, line and
 * paragraph separators, letters drawn as nothing, a letter or accent written in
 * another way than the usual one, and the bracket that opens an escape. Pair with
 * `whitespace-pre-wrap` and `stored-order`, which keep what is left as written:
 * ordinary right-to-left letters would otherwise reorder the punctuation and
 * digits around them, with no control character to spell out.
 *
 * The three rules build on each other. Use one, once: spelling out what is
 * spelled out already escapes the escapes.
 */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}\p{Default_Ignorable_Code_Point}]/u;
const BLANK = /[\u2800\uFFFC\u{13441}\u{13442}\u{16FE4}\u{1D159}]/u;
const SYLLABLE_PART = /[\u1100-\u11FF\uA960-\uA97F\uD7B0-\uD7FF]/;
/** A character with the marks on it, unless it is plain ASCII. */
const UNIT = /[^\n\t -~]\p{M}*|[\n\t -~]\p{M}+/gu;
const KEPT = new Set([' ', '\n', '\t']);
const SPACE = '⟨space⟩';

const spelledOut = (char: string): string => `⟨U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}⟩`;

const isHidden = (char: string): boolean =>
  !KEPT.has(char) &&
  (char === '⟨' || HIDDEN.test(char) || BLANK.test(char) || SYLLABLE_PART.test(char) || char.normalize('NFC') !== char);

function visibleUnit(unit: string): string {
  const [base = '', ...marks] = unit;
  const unusual = !/[\p{L}\p{N}]/u.test(base) || unit.normalize('NFC') !== unit;
  const isUnseen = (mark: string) => unusual || (mark === '\u0307' && /[ij]/.test(base));
  return [
    isHidden(base) || /\p{M}/u.test(base) ? spelledOut(base) : base,
    ...marks.map((mark) => (isHidden(mark) || isUnseen(mark) ? spelledOut(mark) : mark)),
  ].join('');
}

export function visibleText(text: string): string {
  return text.replace(UNIT, visibleUnit);
}

/**
 * One line: for a label that cannot break, and for a rule in a list, where a
 * line of its own would pass for another rule. HTML drops the spaces at its
 * ends and draws several as one.
 */
export function visibleLine(text: string): string {
  return visibleText(text)
    .replace(/\n/g, '⟨U+000A⟩')
    .replace(/\t/g, '⟨U+0009⟩')
    .replace(/^ +| +$| {2,}/g, (spaces) => SPACE.repeat(spaces.length));
}

/** Drawn like `-`, `:`, a slash, dots or the letters of a Roman numeral, and the arrow the card puts between two names. */
const LOOKALIKE =
  /[\u2010\u2011\uA789\u2160-\u217F\u2024-\u2026\u2044\u2192\u2215\u2216\u2571\u2572\u29F5\u29F8\u29F9\uFE52\uFE68\uFF0E\uFF0F\uFF3C]/g;

const GREEK_OR_CYRILLIC = /[\p{Script=Greek}\p{Script=Cyrillic}]/gu;
/** A Greek or Cyrillic letter in a word with Latin ones: many are drawn the same. */
const visibleWord = (word: string): string =>
  /\p{Script=Latin}/u.test(word) ? word.replace(GREEK_OR_CYRILLIC, spelledOut) : word;

/** One line that names a tool, a file or a folder: also the spaces at the ends of each folder's name. */
export function visibleName(name: string): string {
  return visibleLine(name)
    .replace(/ (?=[/\\])|(?<=[/\\]) /g, SPACE)
    .replace(LOOKALIKE, spelledOut)
    .replace(/[\p{L}\p{M}\p{N}]+/gu, visibleWord);
}
