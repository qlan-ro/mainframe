import { readFileSync, readdirSync } from 'node:fs';
import { composite, contrast, parseRules, resolveOklch, toRgba, type Decls, type RGBA } from './css-color';

export function readSource(relative: string): string {
  try {
    return readFileSync(new URL(`../../${relative}`, import.meta.url), 'utf8');
  } catch {
    throw new Error(
      `contrast guardrail cannot read its token source "${relative}". ` +
        `If the sheet moved, repoint this test — do not delete it; it went inert ` +
        `once already when src/styles/globals.css was removed.`,
    );
  }
}

/** The app's entry sheet: what it imports, in order, is the token cascade. The transcript loads its own after it. */
const ENTRY_SHEET = 'styles/app.css';
const IMPORTED = [...readSource(ENTRY_SHEET).matchAll(/^@import '\.\/([\w-]+\.css)';/gm)].map(
  ([, file]) => `styles/${file}`,
);
const SHEETS = [...IMPORTED, ENTRY_SHEET, 'features/chat/transcript.css'].map((name) => parseRules(readSource(name)));

/**
 * The selectors that match `<html>` per theme, by rising specificity:
 * `:root:not(.dark)` beats `:root` whatever the order of the sheets.
 */
const THEME_LAYERS = { light: [':root', ':root:not(.dark)'], dark: [':root', '.dark'] };
export type Theme = keyof typeof THEME_LAYERS;
export const THEMES: Theme[] = ['light', 'dark'];

/** Inks at a share of their own strength, the ratio they must reach, and the grounds they land on. */
export type Inks = [tokens: string[], share: number, floor: number, grounds: Record<string, RGBA>];

/** The colours of one theme, with the tokens a scope inside the page re-declares. */
export function palette(theme: Theme, scope: Decls = {}) {
  const tokens: Decls = {};
  for (const layer of THEME_LAYERS[theme]) for (const rules of SHEETS) Object.assign(tokens, rules.get(layer));
  Object.assign(tokens, scope);

  const read = (token: string): string => {
    const value = tokens[token];
    if (value === undefined) throw new Error(`missing token ${token}`);
    return value;
  };
  const color = (token: string, share = 1): RGBA => {
    const solid = toRgba(resolveOklch(read(token), read));
    return { ...solid, a: solid.a * share };
  };
  /** `ground` under a fill of `token`. */
  const over = (ground: RGBA, token: string, share = 1): RGBA => composite(color(token, share), ground);
  /** Every ink below its floor, with the ground it fails on. */
  const tooFaint = (inks: Inks[]): string[] =>
    inks.flatMap(([names, share, floor, grounds]) =>
      names.flatMap((name) =>
        Object.entries(grounds).flatMap(([where, ground]) => {
          const ratio = contrast(over(ground, name, share), ground);
          return ratio >= floor ? [] : [`${name} at ${share} on ${where}: ${ratio.toFixed(2)}, needs ${floor}`];
        }),
      ),
    );
  /** The opaque surfaces readable ink actually lands on. */
  const surfaces = {
    background: color('--background'),
    card: color('--card'),
    popover: color('--popover'),
    sidebar: color('--sidebar'),
  };
  return { read, color, over, tooFaint, surfaces };
}

export function uiSources(): { rel: string; text: string }[] {
  const root = new URL('../../', import.meta.url);
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((rel) => /\.tsx?$/.test(rel) && !rel.includes('__tests__'))
    .map((rel) => ({ rel, text: readFileSync(new URL(rel, root), 'utf8') }));
}
