// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { desktopPalette } from '../desktop-palette.generated';

it('declares desktop colors in both Uniwind theme variants', () => {
  const css = readFileSync(new URL('../../desktop-palette.generated.css', import.meta.url), 'utf8');

  for (const scheme of ['light', 'dark'] as const) {
    const variant = css.match(new RegExp(`@variant ${scheme} \\{([^}]+)\\}`))?.[1];
    expect(variant).toBeDefined();
    for (const [name, color] of Object.entries(desktopPalette[scheme])) {
      const token = name.replace(/([A-Z\d])/g, '-$1').toLowerCase();
      expect(variant).toContain(`--color-mv-${token}: ${color.replaceAll(',', ', ')};`);
    }
  }
});
