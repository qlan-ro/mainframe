// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('app.css', () => {
  it('re-enables selection for .mf-editor-selectable and reveals only the innermost hovered block note', () => {
    const css = readFileSync(resolve(__dirname, '../../../styles/app.css'), 'utf8');
    expect(css, 'selection whitelist').toMatch(/\.mf-editor-selectable[\s\S]{0,200}?user-select:\s*text/);
    expect(css, 'innermost hover reveal').toMatch(
      /\[data-md-block\]:hover:not\(:has\(\[data-md-block\]:hover\)\)[^{]*\.md-note-reveal[^{]*\{[^}]*opacity:\s*1/,
    );
  });
});
