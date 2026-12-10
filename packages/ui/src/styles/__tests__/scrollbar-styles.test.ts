// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sheet = readFileSync(new URL('../app.css', import.meta.url), 'utf8');

function rule(selector: string): string {
  const start = sheet.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`missing CSS rule: ${selector}`);
  return sheet.slice(start, sheet.indexOf('}', start));
}

describe('scrollbar styling (S3)', () => {
  it('hides native scrollbars in every engine, with no @supports fork', () => {
    expect(rule('  *')).toMatch(/scrollbar-width:\s*none/);
    expect(rule('  *::-webkit-scrollbar')).toMatch(/display:\s*none/);
    expect(sheet).not.toContain('@supports selector(*::-webkit-scrollbar)');
    expect(sheet).not.toMatch(/scrollbar-(?:color|gutter)\s*:/);
  });

  it('drops the fade under prefers-reduced-motion', () => {
    const reduced = sheet.slice(sheet.indexOf('prefers-reduced-motion'));
    expect(reduced).toMatch(/\.mf-scrollbar,\s*\.mf-scrollbar > span {\s*transition: none/);
  });
});
