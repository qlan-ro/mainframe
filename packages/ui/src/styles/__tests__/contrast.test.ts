// @vitest-environment node
import { expect, it } from 'vitest';
import { palette, readSource, THEMES, uiSources } from './contrast-sources';
import { composite, contrast, parseRules, toRgba, type RGBA } from './css-color';

/** WCAG AA for text. muted-foreground sits at *exactly* 4.5:1 worst-case, so absorb float noise. */
const TEXT = 4.49;

/* SC 1.4.11 (non-text/UI) and the large-text bar are 3:1. #0a84ff on white is
   3.65:1 — macOS system blue cannot reach AA-normal-text with white ink. */
const UI = 3;

/** The strongest `bg-fail` tint, in percent, that may sit under `text-fail`. */
const FAIL_TEXT_TINT = 6;

const each = (grounds: Record<string, RGBA>, what: string, paint: (ground: RGBA) => RGBA): Record<string, RGBA> =>
  Object.fromEntries(Object.entries(grounds).map(([name, ground]) => [`${what} over ${name}`, paint(ground)]));

it.each(THEMES)('every ink clears its floor on the surfaces it lands on — %s', (theme) => {
  const { color, over, surfaces, tooFaint } = palette(theme);
  const { background, card, sidebar } = surfaces;
  const muted = color('--muted');
  const rows = {
    'a session row': sidebar,
    'the row of the chat in the other zone': over(sidebar, '--sidebar-accent', 0.5),
    'a hovered row': over(sidebar, '--sidebar-accent', 0.6),
    'a selected row': over(sidebar, '--sidebar-accent'),
  };
  const failGrounds = {
    ...surfaces,
    'a link chip': over(background, '--muted', 0.6),
    ...(theme === 'light' && { muted }),
  };

  expect(
    tooFaint([
      [['--foreground'], 1, TEXT, { ...surfaces, 'the user bubble': over(background, '--bubble-tinted') }],
      [['--muted-foreground'], 1, TEXT, { ...surfaces, 'a filled row': rows['a selected row'] }],
      [['--warning'], 1, TEXT, { background, card, ...rows }],
      [['--fail'], 1, TEXT, { ...surfaces, muted }],
      [
        ['--fail'],
        1,
        TEXT,
        each(failGrounds, 'its own tint', (ground) => over(ground, '--fail', FAIL_TEXT_TINT / 100)),
      ],
      [['--sidebar-foreground'], 1, TEXT, { 'the sidebar selection': over(sidebar, '--sidebar-selection') }],
      // The time on a filled row; the title is stronger, at 85%.
      [['--sidebar-foreground'], 0.8, TEXT, rows],
      // The project letter, on its tile.
      [['--sidebar-foreground'], 0.75, TEXT, each(rows, 'a tile', (row) => over(row, '--sidebar-foreground', 0.08))],
      [['--primary'], 1, UI, { background, ...rows }],
      [['--success', '--destructive'], 1, UI, { background, card }],
      [['--primary-foreground'], 1, UI, { 'the primary fill': color('--primary') }],
      [['--focus'], 1, UI, { ...surfaces, ...each(surfaces, 'the hairline', (ground) => over(ground, '--border')) }],
      [
        ['--idle-dot'],
        1,
        UI,
        {
          'a tab': background,
          'a hovered tab': over(background, '--foreground', 0.05),
          'a selected tab': over(background, '--foreground', theme === 'light' ? 0.09 : 0.12),
        },
      ],
    ]),
  ).toEqual([]);
});

it.each(THEMES)('a project’s letter reads on its tile, in every project colour — %s', (theme) => {
  const { read, surfaces } = palette(theme);
  const [L, C] = read('--project-ink').split(' ').map(Number);
  const tint = parseFloat(read('--project-tint')) / 100;
  const hues = [
    ...readSource('features/sessions/sidebar/project-color.ts').matchAll(/'oklch\([\d.]+ [\d.]+ (\d+)\)'/g),
  ];
  expect(hues).toHaveLength(10);
  const faint = hues.flatMap(([, H]) => {
    const ink = toRgba({ L: L!, C: C!, H: Number(H), a: 1 });
    const ratio = contrast(ink, composite({ ...ink, a: tint }, surfaces.background));
    return ratio >= TEXT ? [] : [`hue ${H}: ${ratio.toFixed(2)}`];
  });
  expect(faint).toEqual([]);
});

it.each(THEMES)('the focus line is solid and rings wear it; selection is a tint of primary — %s', (theme) => {
  const { color } = palette(theme);
  expect(color('--focus').a).toBe(1);
  expect(color('--ring')).toEqual(color('--focus'));
  const { a: strength, ...hue } = color('--sidebar-selection');
  expect(color('--primary')).toMatchObject(hue);
  expect(strength).toBeLessThan(1);
});

it.each([
  { theme: 'light', selector: '[data-graphite] [data-window-sidebar]', wallpaper: 0 },
  { theme: 'dark', selector: '.dark[data-graphite] [data-window-sidebar]', wallpaper: 255 },
] as const)('Graphite’s inks read on a selected row over the worst wallpaper — $theme', (mode) => {
  const sheet = readSource('styles/graphite.css');
  const { read, over, tooFaint } = palette(mode.theme, parseRules(sheet).get(mode.selector));
  const block = sheet.slice(sheet.indexOf(`${mode.selector} {`)).split('}')[0]!;
  const [r, g, b] = /--window-sidebar: rgb\(([^)]+)\)/.exec(block)![1]!.split(' ').map(Number);
  const a =
    Number(/background: color-mix\(in srgb, var\(--window-sidebar\) (\d+)%, transparent\)/.exec(block)![1]) / 100;
  const wallpaper = { r: mode.wallpaper, g: mode.wallpaper, b: mode.wallpaper, a: 1 };
  const sidebar = composite({ r: r!, g: g!, b: b!, a }, wallpaper);
  const selection = Number(/(\d+)%/.exec(read('--chrome-selected'))![1]) / 100;
  const grounds = { 'a selected row': over(sidebar, '--foreground', selection) };
  const inks = ['muted-foreground', 'warning', 'ink-secondary', 'accent-ink', 'live', 'focus', 'primary'];
  inks.push('warning-dot', 'destructive', 'fail');
  expect(
    tooFaint([
      [inks.map((name) => `--${name}`), 1, 4.5, grounds],
      [['--sidebar-foreground'], 0.8, 4.5, grounds],
    ]),
  ).toEqual([]);
});

it('the row’s time uses meta ink and steps up on selected fills; hover card links use body ink', () => {
  const status = readSource('features/sessions/SessionRowStatus.tsx');
  expect(status).toContain('text-muted-foreground');
  for (const state of ['group-data-active/menu-item', 'group-data-in-workspace/menu-button'])
    expect(status).toContain(`${state}:text-sidebar-foreground/80`);
  // `primary` is 3.65:1 in light, and the card's text is 11px.
  expect(readSource('features/sessions/SessionMetaCard.tsx')).not.toMatch(/text-primary\b/);
});

// Walks the whole source tree; a loaded machine needs more than the 5s default.
it('no rose text is faded, and no tint under rose text is stronger than the one measured', { timeout: 30_000 }, () => {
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
