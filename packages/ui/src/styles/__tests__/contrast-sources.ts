import { readFileSync, readdirSync } from 'node:fs';
import { composite, contrast, parseRules, resolveOklch, toRgba, type Decls, type RGBA } from './css-color';

/** The app's entry sheet: what it imports, in order, is the token cascade. */
export const ENTRY_SHEET = 'styles/app.css';
export const V2_SHEET = 'styles/globals.css';
export const BRIDGE_SHEET = 'styles/domain-tokens.css';

export function readSheet(relative: string): string {
  const url = new URL(`../../${relative}`, import.meta.url);
  try {
    return readFileSync(url, 'utf8');
  } catch {
    throw new Error(
      `contrast guardrail cannot read its token source "${relative}". ` +
        `If the sheet moved, repoint this test — do not delete it; it went inert ` +
        `once already when src/styles/globals.css was removed.`,
    );
  }
}

/** The entry sheet's own imports, then the entry sheet. */
function cascade(): { name: string; rules: Map<string, Decls> }[] {
  const entry = readSheet(ENTRY_SHEET);
  const imported = [...entry.matchAll(/^@import '\.\/([\w-]+\.css)';/gm)].map(([, file]) => `styles/${file}`);
  return [...imported, ENTRY_SHEET].map((name) => ({ name, rules: parseRules(readSheet(name)) }));
}

export const SHEETS = cascade();
export const sheets = {
  v2: SHEETS.find((sheet) => sheet.name === V2_SHEET)!.rules,
  bridge: SHEETS.find((sheet) => sheet.name === BRIDGE_SHEET)!.rules,
  entry: SHEETS[SHEETS.length - 1]!.rules,
};

export function uiSources(): { rel: string; text: string }[] {
  const root = new URL('../../', import.meta.url);
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((rel) => /\.tsx?$/.test(rel) && !rel.includes('__tests__'))
    .map((rel) => ({ rel, text: readFileSync(new URL(rel, root), 'utf8') }));
}

/**
 * The selectors that match `<html>` per theme, by rising specificity:
 * `:root:not(.dark)` beats `:root` whatever the order of the sheets.
 */
export const THEME_LAYERS: Record<string, string[]> = {
  light: [':root', ':root:not(.dark)'],
  dark: [':root', '.dark'],
};

export function resolve(theme: string): Decls {
  const layers = THEME_LAYERS[theme];
  if (!layers) throw new Error(`unknown theme "${theme}"`);
  const out: Decls = {};
  for (const sel of layers) {
    // A selector absent from one sheet is normal — the bridge has no @theme block.
    for (const { rules } of SHEETS) Object.assign(out, rules.get(sel) ?? {});
  }
  return out;
}

/** Read a required token, failing loudly if a re-tint dropped it. */
export function req(t: Decls, token: string): string {
  const v = t[token];
  if (v === undefined) throw new Error(`missing token ${token}`);
  return v;
}

export function color(t: Decls, token: string): RGBA {
  return toRgba(resolveOklch(req(t, token), (k) => req(t, k)));
}

export const THEMES = Object.keys(THEME_LAYERS);

/** The opaque surfaces readable ink actually lands on. */
export function backdrops(t: Decls): Record<string, RGBA> {
  return {
    background: color(t, '--background'),
    card: color(t, '--card'),
    popover: color(t, '--popover'),
    sidebar: color(t, '--sidebar'),
  };
}

/** An ink's ratio against a backdrop, compositing it first if it is translucent. */
export function inkOn(ink: RGBA, bg: RGBA): number {
  return contrast(composite(ink, bg), bg);
}
