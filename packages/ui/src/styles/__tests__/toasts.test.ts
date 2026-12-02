// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('uses the inverted palette and reserves the compact pill for text-only info and success', () => {
  const css = readFileSync(new URL('../toasts.css', import.meta.url), 'utf8');
  expect(css).toContain('--popover: var(--tooltip);');
  expect(css).toContain('--popover-foreground: var(--tooltip-foreground);');
  expect(css).toMatch(
    /:is\(\[data-type='success'\], \[data-type='info'\]\):not\(\s*:has\(\[data-description\], \[data-button\], \[data-close-button\]\)\s*\)\s*\{[^}]*width: fit-content;[^}]*border-radius: 999px;/,
  );
});
