import { expect, it } from 'vitest';
import { isLargeCode, languageOfPath, loadHighlighter, PLAIN_CODE_MAX_LINES } from '../highlighter';

it.each([
  ['src/a.tsx', 'tsx'],
  ['crates/core/src/lib.rs', 'rs'],
  ['Cargo.TOML', 'toml'],
  ['notes.txt', ''],
  ['Makefile', ''],
  [undefined, ''],
])('names the language of %s as "%s"', (path, language) => {
  expect(languageOfPath(path)).toBe(language);
});

it('treats code past the line limit as large', () => {
  const lines = (count: number) => Array.from({ length: count }, () => 'a').join('\n');
  expect(isLargeCode(lines(PLAIN_CODE_MAX_LINES))).toBe(false);
  expect(isLargeCode(lines(PLAIN_CODE_MAX_LINES + 1))).toBe(true);
});

it('colours a known language with Mainframe’s code tokens, and loads nothing for an unknown one', async () => {
  const highlighter = await loadHighlighter('ts');
  const html = JSON.stringify(highlighter!.highlight('const a = "x";').lines);
  expect(html).toContain('var(--mf-code-kw)');
  expect(html).toContain('var(--mf-code-str)');
  expect(await loadHighlighter('cobol')).toBeNull();
  expect(await loadHighlighter('')).toBeNull();
});
