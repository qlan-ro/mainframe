// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  ENTRY_SHEET,
  V2_SHEET,
  BRIDGE_SHEET,
  SHEETS,
  sheets,
  uiSources,
  THEME_LAYERS,
  resolve,
  color,
  THEMES,
  backdrops,
  inkOn,
  readSheet,
} from './contrast-sources';
import { composite, contrast, type RGBA } from './css-color';

// These walk the whole source tree; a loaded machine needs more than the 5s default.
vi.setConfig({ testTimeout: 30_000 });

/** muted-foreground sits at *exactly* 4.5:1 worst-case, so absorb float noise. */
const WCAG_MIN = 4.49;

/* SC 1.4.11 (non-text/UI) and the large-text bar are 3:1. #0a84ff on white is
   3.65:1 — macOS system blue cannot reach AA-normal-text with white ink. */
const UI_COMPONENT_MIN = 3.0;

/** The strongest `bg-fail` tint, in percent, that may sit under `text-fail`. */
const FAIL_TEXT_TINT = 6;

describe('token sources', () => {
  it('follows the app’s entry sheet, overrides included', () => {
    expect(SHEETS.map((sheet) => sheet.name)).toEqual([
      V2_SHEET,
      BRIDGE_SHEET,
      'styles/toasts.css',
      'styles/graphite.css',
      ENTRY_SHEET,
    ]);
    // Every token the entry sheet sets on the root must reach the cascade; a new
    // selector there would be skipped in silence.
    const known = new Set(Object.values(THEME_LAYERS).flat());
    const unread = [...sheets.entry].filter(
      ([selector, decls]) => selector.startsWith(':root') && Object.keys(decls).length > 0 && !known.has(selector),
    );
    expect(unread.map(([selector]) => selector)).toEqual([]);
    expect(resolve('light')['--sidebar-accent']).toBe('color-mix(in srgb, var(--foreground) 3.5%, var(--sidebar))');
    expect(resolve('dark')['--sidebar-accent']).toBe('color-mix(in srgb, var(--foreground) 3.5%, var(--sidebar))');
  });

  it('both sheets parse, and each contributes the tokens this guardrail reads', () => {
    expect(sheets.v2.get(':root'), `${V2_SHEET} has no :root block`).toBeDefined();
    expect(sheets.v2.get('.dark'), `${V2_SHEET} has no .dark block`).toBeDefined();
    expect(sheets.bridge.get(':root'), `${BRIDGE_SHEET} has no :root block`).toBeDefined();

    // Named explicitly so a token migrating between sheets fails HERE, with the
    // sheet named, rather than as a confusing NaN downstream.
    for (const token of ['--background', '--foreground', '--muted-foreground', '--primary', '--bubble-tinted']) {
      expect(sheets.v2.get(':root')![token], `${token} missing from ${V2_SHEET}`).toBeDefined();
    }
    for (const token of ['--mf-code-bg', '--mf-diff-add-bg', '--mf-scrim']) {
      expect(sheets.bridge.get(':root')![token], `${token} missing from ${BRIDGE_SHEET}`).toBeDefined();
    }
  });
});

describe('v2 contrast guardrail', () => {
  it.each(THEMES)('foreground clears 4.5:1 on every surface — %s', (theme) => {
    const t = resolve(theme);
    const ink = color(t, '--foreground');
    for (const [name, bg] of Object.entries(backdrops(t))) {
      expect(inkOn(ink, bg), `foreground on ${name} (${theme})`).toBeGreaterThanOrEqual(WCAG_MIN);
    }
  });

  it.each(THEMES)('muted-foreground clears 4.5:1 on every surface — %s', (theme) => {
    const t = resolve(theme);
    const ink = color(t, '--muted-foreground');
    for (const [name, bg] of Object.entries(backdrops(t))) {
      expect(inkOn(ink, bg), `muted-foreground on ${name} (${theme})`).toBeGreaterThanOrEqual(WCAG_MIN);
    }
  });

  it.each(THEMES)('the user bubble fill carries body ink — %s', (theme) => {
    const t = resolve(theme);
    // The bubble sits on the thread background, and its own fill is opaque there.
    const fill = composite(color(t, '--bubble-tinted'), color(t, '--background'));
    expect(inkOn(color(t, '--foreground'), fill), `foreground on bubble-tinted (${theme})`).toBeGreaterThanOrEqual(
      WCAG_MIN,
    );
  });

  it.each(THEMES)('a selected sidebar row stays readable through its tint — %s', (theme) => {
    const t = resolve(theme);
    const row = composite(color(t, '--sidebar-selection'), color(t, '--sidebar'));
    expect(
      inkOn(color(t, '--sidebar-foreground'), row),
      `sidebar-foreground on sidebar-selection (${theme})`,
    ).toBeGreaterThanOrEqual(WCAG_MIN);
  });

  it.each(THEMES)('a session row stays readable on every fill it wears — %s', (theme) => {
    // The session list sits on `background` (AppSidebar re-points `--sidebar`);
    // hover and selection are `sidebar-accent`, at 60% and full strength.
    const t = resolve(theme);
    const ground = color(t, '--sidebar');
    const accent = color(t, '--sidebar-accent');
    const ink = color(t, '--sidebar-foreground');
    const at = (c: RGBA, a: number): RGBA => ({ ...c, a: c.a * a });
    const rest = [ground];
    // Half strength is the row of the chat visible in the split's other zone.
    const filled = [0.5, 0.6, 1].map((strength) => composite(at(accent, strength), ground));
    expect(
      inkOn(color(t, '--muted-foreground'), composite(accent, ground)),
      `time on an unselected hovered row (${theme})`,
    ).toBeGreaterThanOrEqual(WCAG_MIN);
    for (const bg of rest) {
      expect(inkOn(color(t, '--muted-foreground'), bg), `time at rest (${theme})`).toBeGreaterThanOrEqual(WCAG_MIN);
    }
    for (const bg of [...rest, ...filled]) {
      expect(inkOn(at(ink, 0.85), bg), `title (${theme})`).toBeGreaterThanOrEqual(WCAG_MIN);
      expect(inkOn(at(ink, 0.8), bg), `time on a filled row (${theme})`).toBeGreaterThanOrEqual(WCAG_MIN);
      expect(inkOn(color(t, '--warning'), bg), `needs you (${theme})`).toBeGreaterThanOrEqual(WCAG_MIN);
      expect(inkOn(color(t, '--primary'), bg), `spinner (${theme})`).toBeGreaterThanOrEqual(3);
      const tile = composite(at(ink, 0.08), bg);
      expect(inkOn(at(ink, 0.75), tile), `project letter (${theme})`).toBeGreaterThanOrEqual(WCAG_MIN);
    }
  });

  it('the row’s time uses meta ink and steps up on selected fills; hover card links use body ink', () => {
    const status = readSheet('features/sessions/SessionRowStatus.tsx');
    expect(status).toContain('text-muted-foreground');
    for (const state of ['group-data-active/menu-item', 'group-data-in-workspace/menu-button'])
      expect(status).toContain(`${state}:text-sidebar-foreground/80`);
    // `primary` is 3.65:1 in light, and the card's text is 11px.
    expect(readSheet('features/sessions/SessionMetaCard.tsx')).not.toMatch(/text-primary\b/);
  });

  it.each(THEMES)('warning — the caution ink — clears 4.5:1 as TEXT — %s', (theme) => {
    // Unlike success/destructive this one IS body text: the composer edit banner,
    // git divergence and worktree rows all render `text-warning`.
    const t = resolve(theme);
    const ink = color(t, '--warning');
    for (const name of ['background', 'card', 'sidebar'] as const) {
      expect(inkOn(ink, backdrops(t)[name]!), `warning on ${name} (${theme})`).toBeGreaterThanOrEqual(WCAG_MIN);
    }
  });

  it.each(THEMES)('fail — the failed-work ink — clears 4.5:1 as TEXT — %s', (theme) => {
    // Error labels, failed tool rows and failed counts are `text-fail` (S6).
    const t = resolve(theme);
    for (const [name, bg] of Object.entries(backdrops(t))) {
      expect(inkOn(color(t, '--fail'), bg), `fail on ${name} (${theme})`).toBeGreaterThanOrEqual(WCAG_MIN);
    }
  });

  it.each(THEMES)('fail text clears 4.5:1 on its own tint and on muted — %s', (theme) => {
    const t = resolve(theme);
    const fail = color(t, '--fail');
    const muted = color(t, '--muted');
    expect(inkOn(fail, muted), `fail on muted (${theme})`).toBeGreaterThanOrEqual(WCAG_MIN);
    const surfaces: Record<string, RGBA> = {
      ...backdrops(t),
      // The transcript's link chip is `bg-muted/60`; in light the full muted grey carries tints too.
      chip: composite({ ...muted, a: 0.6 }, color(t, '--background')),
      ...(theme === 'light' ? { muted } : {}),
    };
    for (const [name, bg] of Object.entries(surfaces)) {
      const tint = composite({ ...fail, a: FAIL_TEXT_TINT / 100 }, bg);
      expect(inkOn(fail, tint), `fail on its ${FAIL_TEXT_TINT}% tint over ${name} (${theme})`).toBeGreaterThanOrEqual(
        WCAG_MIN,
      );
    }
  });

  it('no rose text is faded, and no tint under rose text is stronger than the one measured', () => {
    const faded: string[] = [];
    const strong: string[] = [];
    for (const { rel, text } of uiSources()) {
      for (const [match] of text.matchAll(/(?<![\w/-])(?:[\w-]+[:/])*text-fail\/[\d[][^\s'"`]*/g))
        faded.push(`${rel}: ${match}`);
      for (const [, prefix, percent, fraction] of text.matchAll(
        /((?:[\w-]+(?:\[[^\]]*\])?(?:\/[\w-]+)?:)*)bg-fail\/(?:(\d+)|\[([\d.]+)\])/g,
      )) {
        const strength = percent !== undefined ? Number(percent) : Number(fraction) * 100;
        if (strength > FAIL_TEXT_TINT && !prefix!.includes('hover:')) strong.push(`${rel}: bg-fail/${strength}`);
      }
    }
    expect(faded).toEqual([]);
    expect(strong.sort()).toEqual([
      // Icons (3:1) and `text-foreground`; no rose text on any of them.
      'components/ui/attachment.tsx: bg-fail/10',
      'features/automations/fields/TokenChip.tsx: bg-fail/10',
      'features/automations/run/status-meta.ts: bg-fail/14',
      'features/chat/workflow/WorkflowRunPanelHeader.tsx: bg-fail/10',
      'features/daemon/pairing-shared.tsx: bg-fail/10',
      'features/shared/ErrorState.tsx: bg-fail/10',
    ]);
  });

  it.each(THEMES)('the focus line clears 3:1 against every surface and the hairline — %s', (theme) => {
    const t = resolve(theme);
    const focus = color(t, '--focus');
    expect(focus.a, `the focus line is solid (${theme})`).toBe(1);
    for (const [name, bg] of Object.entries(backdrops(t))) {
      expect(inkOn(focus, bg), `focus on ${name} (${theme})`).toBeGreaterThanOrEqual(UI_COMPONENT_MIN);
      const hairline = composite(color(t, '--border'), bg);
      expect(contrast(focus, hairline), `focus on the hairline over ${name} (${theme})`).toBeGreaterThanOrEqual(
        UI_COMPONENT_MIN,
      );
    }
  });

  it.each(THEMES)('primary clears the 3:1 UI floor as ink on sidebar and background — %s', (theme) => {
    // `primary` doubles as running/selected (D26) and, since the redesign,
    // short glyph-adjacent text too: the sidebar Tasks rows and the panel's
    // Tasks section render `#<n>` in `text-primary` (TaskSidebarRow,
    // TasksSection). Same system-blue ceiling as `primary-foreground` on
    // `primary` below (measured ~3.50 / 3.93, light/dark) — it cannot reach
    // the 4.5:1 text floor, so this guardrail holds it to the 3:1 UI floor
    // like the other semantic hues, not full text AA.
    const t = resolve(theme);
    const ink = color(t, '--primary');
    for (const name of ['sidebar', 'background'] as const) {
      expect(inkOn(ink, backdrops(t)[name]!), `primary on ${name} (${theme})`).toBeGreaterThanOrEqual(UI_COMPONENT_MIN);
    }
  });

  it.each(THEMES)('the semantic hues clear the 3:1 UI floor — %s', (theme) => {
    const t = resolve(theme);
    // These carry meaning on a dot, glyph or tint — never on body text, per the
    // design system. So the UI floor, not the text floor, is the right bar.
    for (const token of ['--success', '--warning', '--fail', '--destructive']) {
      for (const name of ['background', 'card'] as const) {
        expect(inkOn(color(t, token), backdrops(t)[name]!), `${token} on ${name} (${theme})`).toBeGreaterThanOrEqual(
          UI_COMPONENT_MIN,
        );
      }
    }
  });

  it.each(THEMES)('primary-foreground clears 3:1 as ink on the primary fill — %s', (theme) => {
    const t = resolve(theme);
    expect(
      contrast(color(t, '--primary-foreground'), color(t, '--primary')),
      `primary-foreground on primary (${theme})`,
    ).toBeGreaterThanOrEqual(UI_COMPONENT_MIN);
  });
});

describe('v2 token integrity', () => {
  // The bridge's aliases onto v2 tokens are all gone (2026-08-07) — every duplicated
  // semantic was swept into its source at the call sites, so there is no alias left
  // to drift. What remains is the v2 layer's own internal consistency.

  it.each(THEMES)('rings are the focus blue, and selection is built from the accent — %s', (theme) => {
    const t = resolve(theme);
    expect(color(t, '--ring'), `ring should be focus (${theme})`).toEqual(color(t, '--focus'));
    const selection = color(t, '--sidebar-selection');
    const primary = color(t, '--primary');
    expect([selection.r, selection.g, selection.b], `sidebar-selection hue (${theme})`).toEqual([
      primary.r,
      primary.g,
      primary.b,
    ]);
    expect(selection.a, `sidebar-selection is a tint (${theme})`).toBeLessThan(1);
  });
});
