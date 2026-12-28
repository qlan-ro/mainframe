/**
 * Focus indicator audit (C3 and the accessibility floor in design/redesign/DECISIONS.md).
 *
 * The fallback focus line for bare elements sits in `@layer base`, so any `outline-none`
 * utility cancels it, and an element with a `data-slot` has no fallback at all. Every
 * `outline-none` / `outline-hidden` therefore has to bring its own indicator in the same
 * string literal, or be listed below with the thing that shows focus instead.
 *
 * Classes are compiled with Tailwind, so a class counts for what it renders: a variant
 * that does not exist, or one that holds on hover, shows nothing on focus.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from 'tailwindcss';
import { beforeAll, expect, it } from 'vitest';
import { PRODUCTION_SOURCES, SRC_ROOT } from './production-sources';

/** The utilities that show focus: the line, or the highlight of a menu or palette row. */
const INDICATOR = /:(?:focus-line(?:-inset)?|bg-(?:accent|muted))$/;
/** The states they have to hold in: focus, or the row or slot that stands for it. */
const FOCUS_STATE = /:focus(?:-visible|-within)?\b|\[data-selected\]|\[data-active="true"\]/;
/** A frame's line, drawn while the field inside it is focused. */
const FRAME_STATE = /:focus-within\b|:has\(.*:focus-visible/;
/**
 * A whole selector that holds on focus alone, for the element itself: its tag may be named and nothing more. Another
 * condition (checked, open, a focused parent or sibling) may not hold, and a pseudo-element's line is not the element's.
 */
const FOCUS_ONLY = new RegExp(
  String.raw`^&?(?::is\([a-z, ]+\))?` +
    String.raw`(?::focus(?:-visible|-within)?|:has\(:is\([^()]*:focus-visible\)\)|\[data-selected\]|\[data-active="true"\])+$`,
);
const REMOVES_OUTLINE =
  /outline(?:-style)?: (?:[^;]*\bnone\b|0)|outline-width: 0|outline-color: transparent|\ball: (?:unset|initial|revert)/;

const THEME = `
  @tailwind utilities;
  @theme { --color-accent: red; --color-muted: red; }
  @utility focus-line { outline: 2px solid var(--focus); outline-offset: 2px; }
  @utility focus-line-inset { outline: 2px solid var(--focus); outline-offset: -2px; }
`;

/** What each class renders, without comments or the class name itself. Empty when it renders nothing. */
const rendered = new Map<string, string>();

const classesIn = (text: string): string[] =>
  text.split(/[\s"'`]+/).filter((name) => /outline|\[all:|focus-line|bg-(?:accent|muted)$/.test(name));

async function render(text: string): Promise<void> {
  for (const name of new Set(classesIn(text))) {
    if (rendered.has(name)) continue;
    const { build } = await compile(THEME);
    rendered.set(
      name,
      build([name])
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\.(?:\\.|[\w-])+/g, '')
        .replace(/\s+/g, ' '),
    );
  }
}

const css = (name: string): string => rendered.get(name) ?? '';
const removesOutline = (name: string): boolean => REMOVES_OUTLINE.test(css(name));
const showsFocus = (name: string, state = FOCUS_STATE): boolean => {
  const selector = css(name).split('{')[0]!.trim();
  return INDICATOR.test(name) && state.test(selector) && FOCUS_ONLY.test(selector);
};

interface Exemption {
  count: number;
  shownBy: string;
  /** The file that draws the line, when it is not the one that drops the outline. */
  frame?: string;
}

const PANEL = 'an overlay panel: focused by script when it opens, never a tab stop';

const EXEMPT: Record<string, Exemption> = {
  'components/ui/alert-dialog.tsx': { count: 1, shownBy: PANEL },
  'components/ui/dialog.tsx': { count: 1, shownBy: PANEL },
  'components/ui/popover.tsx': { count: 1, shownBy: PANEL },
  'components/ui/hover-card.tsx': { count: 1, shownBy: PANEL },
  'components/ui/attachment.tsx': { count: 1, shownBy: 'Attachment’s `focus-within` line' },
  'components/ui/code-block.tsx': { count: 1, shownBy: 'the frame’s line while its scrolling body is focused' },
  'components/ui/command.tsx': {
    count: 1,
    shownBy: 'the palette: focus never leaves its input, and the selected row is highlighted',
  },
  'components/ui/menu-search.tsx': { count: 1, shownBy: 'the search field’s `focus-within` line' },
  'components/ui/input-group.tsx': { count: 2, shownBy: 'InputGroup’s line while its control is focused' },
  // A child variant (`*:has-[>[data-slot=trace-line]]:`) the audit cannot read: the same
  // literal gives the same child `focus-visible:focus-line-inset`.
  'components/ui/trace.tsx': {
    count: 1,
    shownBy: 'the same child variant’s `focus-visible:focus-line-inset` on the Trace row itself',
  },
  'features/chat/composer/composer-field.tsx': {
    count: 1,
    shownBy: 'the composer card’s `focus-within` line',
    frame: 'features/chat/composer/Composer.tsx',
  },
  // The chip fields (setting on): the live field in the composer card, quote
  // segments in the same card, and the edit card's field.
  'features/chat/composer/lexical/chip-editor-class.ts': {
    count: 1,
    shownBy: 'the composer card’s or the edit card’s line while its contenteditable is focused',
    frame: 'features/chat/composer/Composer.tsx',
  },
  'features/chat/composer/draft-content/NoteTile.tsx': {
    count: 1,
    shownBy: 'the composer card’s `focus-within` line',
    frame: 'features/chat/composer/Composer.tsx',
  },
  'features/chat/composer/segments/ComposerSegments.tsx': {
    count: 1,
    shownBy: 'the composer card’s `focus-within` line',
    frame: 'features/chat/composer/Composer.tsx',
  },
  'features/chat/composer/config-toolbar/model-picker/ModelPicker.tsx': {
    count: 1,
    shownBy: 'the model search’s 2 px Focus Blue underline, drawn on its label with `focus-within`',
  },
  'features/chat/find/FindBar.tsx': { count: 1, shownBy: 'the find field’s line, around its search icon too' },
  'features/editor/inline-comments/InlineCommentWidget.tsx': {
    count: 1,
    shownBy: 'the comment card’s `focus-within` line',
  },
  'features/automations/editor/ConditionRow.tsx': { count: 1, shownBy: 'the value field’s line' },
  'features/automations/fields/TriggerTextField.tsx': {
    count: 1,
    shownBy: 'the field’s line, or the Agent card’s when `bare`',
  },
  'features/automations/sidebar-list/AutomationSidebarRow.tsx': {
    count: 1,
    shownBy: 'the ring its `after` draws around the whole row',
  },
  'features/automations/steps/ActionCatalog.tsx': { count: 1, shownBy: 'the search field’s line' },
  'features/files/directory-picker/PathCrumbInput.tsx': { count: 1, shownBy: 'the path bar’s line' },
  'features/my-work/PersonalItemEdit.tsx': { count: 1, shownBy: 'the row’s line while its field is focused' },
  'features/projects/page/OverviewRow.tsx': { count: 1, shownBy: 'the ring its `after` draws around the whole row' },
  'features/projects/settings/NoteList.tsx': { count: 1, shownBy: 'the ring its `after` draws around the whole row' },
  'features/session-panel/TasksSection.tsx': { count: 1, shownBy: 'the row’s line' },
  'features/settings/panes/providers/ProgramHeader.tsx': {
    count: 1,
    shownBy: 'the ring its `after` draws around the whole row',
  },
  'features/settings/panes/shared/SettingRow.tsx': {
    count: 1,
    shownBy: 'the ring its `after` draws around the whole row',
  },
  'features/tasks/BoardEntry.tsx': { count: 1, shownBy: 'the row’s line while its field is focused' },
  'features/tasks/QuickTaskLines.tsx': { count: 1, shownBy: 'the row’s line while its field is focused' },
  'features/tasks/sidebar/LabelAutocomplete.tsx': { count: 1, shownBy: 'the field’s `focus-within` line' },
  'features/viewers/CsvViewer.tsx': { count: 1, shownBy: 'the filter chip’s line' },
};

/** Class lists as written: one string literal each. Counts the ones that drop the outline and bring nothing. */
function unmarkedIn(text: string): number {
  const literals = text.match(/"[^"\n]*"|'[^'\n]*'|`[^`]*`/g) ?? [];
  return literals.filter((list) => {
    const classes = classesIn(list);
    return classes.some(removesOutline) && !classes.some((name) => showsFocus(name));
  }).length;
}

beforeAll(async () => {
  for (const { text } of PRODUCTION_SOURCES) await render(text);
});

it('leaves every element that drops its outline with something that shows focus', () => {
  const counts = Object.fromEntries(
    PRODUCTION_SOURCES.map(({ rel, text }) => [rel, unmarkedIn(text)] as const).filter(([, count]) => count > 0),
  );
  const allowed = Object.fromEntries(Object.entries(EXEMPT).map(([rel, { count }]) => [rel, count]));
  expect(counts).toEqual(allowed);
});

it('keeps the line on every frame an exemption relies on', () => {
  const missing = Object.entries(EXEMPT)
    .filter(([, { shownBy }]) => / line\b/.test(shownBy))
    .map(([rel, { frame }]) => frame ?? rel)
    .filter(
      (rel) => !classesIn(readFileSync(join(SRC_ROOT, rel), 'utf8')).some((name) => showsFocus(name, FRAME_STATE)),
    );
  expect(missing).toEqual([]);
});

it('draws the fallback line for bare elements, and `data-noring` drops it only where a frame shows focus', () => {
  const css = readFileSync(join(SRC_ROOT, 'styles/domain-tokens.css'), 'utf8');
  expect(css).toMatch(/input:not\(\[data-noring\], \[data-slot\]\):focus-visible/);
  expect(css).toMatch(/outline: 2px solid var\(--focus\)/);

  const files = PRODUCTION_SOURCES.filter(({ rel, text }) => rel.endsWith('.tsx') && /\sdata-noring\b/.test(text));
  expect(files.map(({ rel }) => rel).sort()).toEqual([
    'features/chat/composer/composer-field.tsx',
    // In the composer card, which draws the line.
    'features/chat/composer/lexical/ChipTextEditor.tsx',
    'features/my-work/PersonalItemEdit.tsx',
    'features/session-panel/TasksSection.tsx',
    'features/tasks/BoardEntry.tsx',
    'features/tasks/QuickTaskLines.tsx',
  ]);
});
