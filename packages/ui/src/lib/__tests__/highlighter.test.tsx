import { describe, expect, it } from 'vitest';
import { isLargeCode, languageOfPath, loadHighlighter, PLAIN_CODE_MAX_LINES } from '../highlighter';

describe('the Code Block highlighter', () => {
  it('names a file’s language by its extension, and none it does not know', () => {
    expect(languageOfPath('src/a.tsx')).toBe('tsx');
    expect(languageOfPath('crates/core/src/lib.rs')).toBe('rs');
    expect(languageOfPath('Cargo.TOML')).toBe('toml');
    expect(languageOfPath('notes.txt')).toBe('');
    expect(languageOfPath('Makefile')).toBe('');
    expect(languageOfPath(undefined)).toBe('');
  });

  it('treats code past the line limit as large', () => {
    expect(isLargeCode(Array.from({ length: PLAIN_CODE_MAX_LINES }, () => 'a').join('\n'))).toBe(false);
    expect(isLargeCode(Array.from({ length: PLAIN_CODE_MAX_LINES + 1 }, () => 'a').join('\n'))).toBe(true);
  });

  it('colours with Mainframe’s code tokens, so a mode change needs no new pass', async () => {
    const highlighter = await loadHighlighter('ts');
    const { lines } = highlighter!.highlight('const a = "x";');
    const html = JSON.stringify(lines);
    expect(html).toContain('var(--mf-code-kw)');
    expect(html).toContain('var(--mf-code-str)');
  });

  it('has no highlighter for a language it does not list', async () => {
    expect(await loadHighlighter('cobol')).toBeNull();
    expect(await loadHighlighter('')).toBeNull();
  });
});
