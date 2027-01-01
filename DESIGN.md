---
name: Mainframe
description: Visual system for the Mainframe desktop workbench.
colors:
  ground: "#fafafa"
  side: "#fafafa"
  sheet: "#ffffff"
  card: "#ffffff"
  chip: "#f4f4f4"
  q: "#f5f5f7"
  bubble: "#f1f1f3"
  hair: "#e5e5e5"
  hair2: "#cfcfd4"
  sel: "#efefef"
  hover: "#f2f2f2"
  press: "#e2e2e6"
  ink: "#1f1f1f"
  ink2: "#48484a"
  meta: "#5c5c61"
  faint: "#a1a1a6"
  accent: "#0a84ff"
  accent-ink: "#0063cc"
  accent-fill: "#0063cc"
  focus: "#0b6fdc"
  live: "#0b6fdc"
  sel-bg: "rgba(10,132,255,.26)"
  warn: "#8a4b00"
  warn-bg: "rgba(217,119,6,.13)"
  warn-bd: "rgba(138,75,0,.35)"
  warn-dot: "#b45f06"
  crit: "#c70016"
  crit-bg: "rgba(199,0,22,.07)"
  crit-bd: "rgba(199,0,22,.28)"
  ok: "#1d7a46"
  fail: "#b04466"
  red: "#c0392b"
  code: "rgba(0,0,0,.06)"
  tipbg: "#1f1f1f"
  tipink: "#ffffff"
  claude: "#d97757"
  codex: "#19c37d"
  ground-dark: "#1d1d1d"
  side-dark: "#1d1d1d"
  sheet-dark: "#171717"
  card-dark: "#262626"
  chip-dark: "#222222"
  q-dark: "#2d2d30"
  bubble-dark: "#262626"
  hair-dark: "#333336"
  hair2-dark: "#454549"
  sel-dark: "#272727"
  hover-dark: "#242424"
  press-dark: "#303033"
  ink-dark: "#ececec"
  ink2-dark: "#c7c7cc"
  meta-dark: "#aeaeb4"
  faint-dark: "#5f5f64"
  accent-ink-dark: "#5aaeff"
  accent-fill-dark: "#0a6fd6"
  focus-dark: "#3d9bff"
  live-dark: "#0a84ff"
  sel-bg-dark: "rgba(10,132,255,.42)"
  warn-dark: "#f0b35a"
  warn-bg-dark: "rgba(240,179,90,.12)"
  warn-bd-dark: "rgba(240,179,90,.38)"
  warn-dot-dark: "#e08a1e"
  crit-dark: "#ff8080"
  crit-bg-dark: "rgba(255,107,107,.1)"
  crit-bd-dark: "rgba(255,107,107,.36)"
  ok-dark: "#4cc38a"
  fail-dark: "#e48aa3"
  red-dark: "#ff7b6e"
  code-dark: "rgba(255,255,255,.09)"
  tipbg-dark: "#ececec"
  tipink-dark: "#1f1f1f"
typography:
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: 1.45
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: "20px"
  transcript:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "22px"
  input:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "21px"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  control:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: "20px"
  small:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: "16px"
  meta:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.4
  caption:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.3
  mono:
    fontFamily: "ui-monospace, \"SF Mono\", Menlo, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: "19px"
rounded:
  xs: "4px"
  code: "5px"
  sm: "6px"
  row: "7px"
  md: "8px"
  tab: "9px"
  menu: "10px"
  lg: "12px"
  panel: "14px"
  card: "16px"
  full: "50%"
spacing:
  2xs: "2px"
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "12px"
  2xl: "14px"
  3xl: "16px"
  4xl: "24px"
components:
  composer-card:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.card}"
    padding: "10px 10px 8px"
  composer-field:
    textColor: "{colors.ink}"
    typography: "{typography.input}"
  toolbar-button:
    textColor: "{colors.ink2}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    height: "28px"
    padding: "0 8px"
  toolbar-button-hover:
    backgroundColor: "{colors.hover}"
  toolbar-button-open:
    backgroundColor: "{colors.press}"
  permissions-chip-warn:
    backgroundColor: "{colors.warn-bg}"
    textColor: "{colors.warn}"
    typography: "{typography.control}"
    rounded: "{rounded.md}"
    height: "28px"
  send-idle:
    textColor: "{colors.faint}"
    rounded: "{rounded.full}"
    size: "28px"
  send-ready:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.card}"
    rounded: "{rounded.full}"
    size: "28px"
  stop:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.card}"
    rounded: "{rounded.full}"
    size: "28px"
  stop-beside-send:
    textColor: "{colors.ink}"
    rounded: "{rounded.full}"
    size: "28px"
  context-ring:
    textColor: "{colors.meta}"
    rounded: "{rounded.md}"
    size: "28px"
  icon-button:
    textColor: "{colors.meta}"
    rounded: "{rounded.sm}"
    size: "24px"
  icon-button-hover:
    backgroundColor: "{colors.hover}"
    textColor: "{colors.ink}"
  button-primary:
    backgroundColor: "{colors.accent-fill}"
    textColor: "{colors.tipink}"
    typography: "{typography.control}"
    rounded: "{rounded.md}"
    height: "32px"
    padding: "0 10px"
  button-outline:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.md}"
    height: "32px"
    padding: "0 10px"
  button-outline-hover:
    backgroundColor: "{colors.hover}"
  button-danger:
    textColor: "{colors.red}"
    typography: "{typography.control}"
    rounded: "{rounded.md}"
    height: "32px"
    padding: "0 10px"
  button-warn:
    backgroundColor: "{colors.warn-bg}"
    textColor: "{colors.warn}"
    typography: "{typography.control}"
    rounded: "{rounded.md}"
    height: "28px"
    padding: "0 12px"
  session-tab:
    textColor: "{colors.ink2}"
    typography: "{typography.small}"
    rounded: "{rounded.tab}"
    height: "32px"
    padding: "0 4px 0 12px"
  session-tab-selected:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
  usage-provider-row:
    textColor: "{colors.ink2}"
    typography: "{typography.small}"
    rounded: "{rounded.md}"
  sidebar-row:
    textColor: "{colors.ink2}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    height: "28px"
    padding: "0 8px 0 6px"
  sidebar-row-selected:
    backgroundColor: "{colors.sel}"
    textColor: "{colors.ink}"
  sidebar-search:
    backgroundColor: "{colors.chip}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    height: "30px"
    padding: "0 10px"
  group-header:
    textColor: "{colors.meta}"
    typography: "{typography.label}"
    height: "24px"
  activity-row:
    textColor: "{colors.ink2}"
    typography: "{typography.small}"
    rounded: "{rounded.md}"
    height: "28px"
    padding: "0 2px 0 8px"
  queued-row:
    backgroundColor: "{colors.q}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    height: "32px"
    padding: "2px 2px 2px 10px"
  queued-row-failed:
    textColor: "{colors.fail}"
  attachment-chip:
    description: "Draft files show Reading file… with a shimmer during local reads. Failed reads use a failure border and show the reason in the secondary line and tooltip."
    backgroundColor: "{colors.q}"
    rounded: "{rounded.tab}"
    height: "40px"
    padding: "0 2px 0 8px"
  user-bubble:
    backgroundColor: "{colors.bubble}"
    textColor: "{colors.ink}"
    typography: "{typography.transcript}"
    rounded: "16px"
    padding: "8px 16px"
  work-row:
    textColor: "{colors.ink2}"
    typography: "{typography.body}"
    rounded: "{rounded.row}"
    height: "28px"
    padding: "0 4px"
  code-block:
    backgroundColor: "{colors.code}"
    textColor: "{colors.ink}"
    typography: "{typography.mono}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
  session-panel:
    backgroundColor: "{colors.side}"
    width: "300px"
  panel-row:
    textColor: "{colors.ink2}"
    typography: "{typography.body}"
    height: "28px"
    padding: "0 16px"
  panel-tile:
    backgroundColor: "{colors.q}"
    textColor: "{colors.ink2}"
    rounded: "{rounded.lg}"
    size: "48px"
  gate-card:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.lg}"
  gate-option:
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "6px 8px"
  menu:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.menu}"
    padding: "4px"
  menu-item:
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.sm}"
    padding: "7px 10px"
  menu-item-hover:
    backgroundColor: "{colors.hover}"
  confirm-dialog:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.lg}"
    width: "300px"
    padding: "14px 14px 12px"
  tooltip:
    backgroundColor: "{colors.tipbg}"
    textColor: "{colors.tipink}"
    typography: "{typography.meta}"
    rounded: "{rounded.row}"
    padding: "5px 9px"
  toast:
    backgroundColor: "{colors.tipbg}"
    textColor: "{colors.tipink}"
    rounded: "{rounded.tab}"
    padding: "12px"
    description: "Short info and success messages without controls use a pill with 7px 14px padding."
  shortcuts-sheet:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.lg}"
    width: "448px"
  kbd:
    backgroundColor: "{colors.q}"
    textColor: "{colors.ink2}"
    typography: "{typography.mono}"
    rounded: "{rounded.xs}"
    padding: "1px 5px"
---

# Design System: Mainframe

## Overview

Mainframe is a keyboard-first desktop workbench for several concurrent agent sessions. Keep the chrome quiet so the user can see what is running, what needs attention and where to act.

This file defines the current visual rules. Use the [area map](design/areas.json) to find interaction briefs and product boards. Check the implementation for shipped behaviour. The [decision log](design/redesign/DECISIONS.md) is historical. Unbuilt alternatives belong on Proposals.

The Foundations-Tokens board is generated from the colour, type, radius and spacing tables above. Use the [theme mappings](#tokens-in-code) in components. Check both the light and dark values for each role.

## Colors

Use neutrals for the work area. Give colour a specific meaning.

### Primary
- **System Blue** (`accent`): the caret, range accents and the gate-card outline tint. It is the "go" colour and appears only on things that can act.
- **Blue Ink** (`accent-ink`): blue as readable text and icons, such as the active Filter button, the Plan status ("Planning · then Auto-Edits"), gate tiles, "Recommended" tags, and keywords in code views. Use it whenever blue must pass 4.5:1 as text.
- **Deep Blue Fill** (`accent-fill`): solid filled buttons with white text (gate primary, confirm primary, the selected radio). It is darker than System Blue so white text passes.
- **Focus Blue** (`focus`): the 2 px focus line on every focusable element, the composer card's focused outline and the resize grip highlight. Its job is focus only.
- **Live Blue** (`live`): running spinners and dots (session tab dot, activity strip, panel rows), except in the sidebar's rows, where the spinner is `meta` grey. It means "an agent is working right now".
- **Selection** (`sel-bg`): text selection.

### Secondary
- **Burnt Amber** (`warn`, `warn-bg`, `warn-bd`, `warn-dot`): needs you, and risky permissions. It covers the needs-you ring and label, the Auto and Unattended permission chip, the ⚡ Unattended marker, the context button at 80–94 %, warning gate tiles, and the "Run unattended" confirm button. `warn-dot` is the brighter amber for small marks and the warning gate's outline.

### Tertiary
- **Muted Rose** (`fail`): failed work, at regular weight. It covers the "N failed" counts on work rows and under Earlier, failed tool and activity rows and their ✕ glyphs, a failed queued message ("Not sent: the session is not running.") and the line above messages a Stop returned, and the Error label in results. It is quieter than red on purpose: a failure is information to read later, not an alarm.
- **Signal Red** (`crit`, `crit-bg`, `crit-bd`): criticality only: the context button at 95 % or more and the panel's running Stop square.
- **Diff Red** (`red`) and **Diff Green** (`ok`): deletions and additions in change counts and diffs, Reject and danger actions (`red`), and completion ticks (`ok`).

### Neutral
- The full-height sidebar uses neutral ground (#fafafa light, #1d1d1d dark). On macOS, Graphite blends an 82% tint over the native sidebar material.
- The opaque chat and workspace sheets meet the sidebar at a square edge.
- **Card** (`card`): the composer card, gate cards, menus, dialogs and the shortcuts sheet.
- **Chip** (`chip`): search fields, the field for your own answer, the URL bar, title bar toggles and segmented-control wells.
- **Well** (`q`) and **Bubble** (`bubble`): queued-message rows, attachment chips, panel tiles and keycaps (`q`), and the user's messages and the code in a reply (`bubble`).
- **Hairlines** (`hair`, `hair2`): `hair` for every divider and resting outline, and `hair2` for stronger outlines (outline buttons, the idle Send ring, title bar separators, radio rings).
- **Selection and interaction fills** (`sel`, `hover`, `press`): the selected row of any list and the current menu item (`sel`), hover (`hover`), and open or pressed states (`press`).
- **Ink scale** (`ink`, `ink2`, `meta`, `faint`): primary text (`ink`), body and control text (`ink2`), and labels, times, values and icons (`meta`, the lowest colour allowed for text). `faint` is only for the disabled Send arrow, never for text.
- **Tooltip** (`tipbg`, `tipink`) is the inverted palette shared by tooltips and toasts.
- **Code tint** (`code`): inline code, code in tool rows, keyboard hints in menus and the gate's JSON details. Text a gate asks the user to approve uses `stored-order`: left to right, in the order it is stored, whatever its script.
- **Provider dots** (`claude`, `codex`): 8 px dots beside a provider name, such as the usage disclosure. The composer's closed model control has none; its accessible name and tooltip name the provider. The model picker's strip draws an unselected provider's glyph in its brand colour instead of a dot (Codex and Grok have none and stay neutral).
- **Picker palette** (`picker-*` in `styles/picker-tokens.css`): the model and permission pickers' own surface, ink, hairline, lit row, blue tile, lavender slider fill, track, thumb and Fast chip, defined for both themes.

### Named Rules
**The One Accent Rule.** Blue appears only where something can act or is acting: focus, the caret, live work, the plan status. It is never a background wash, a resting border or decoration.

**The State-Earned Colour Rule.** Amber, rose and red appear only when a state earns them: amber for needs you, Auto and Unattended permissions and context at 80 %; rose for failed work; red for context at 95 %. A screen where every session is idle is entirely neutral apart from provider dots.

**The Provider Dot Rule.** Provider brand colours appear only as small dots beside a name, or as the provider's glyph in the model picker's strip. They never tint text, fills or borders.

**First frame.** Match the native window background to the light `--sidebar` value. Paint the page in the stored theme’s sidebar colour before the bundle runs. Keep the rail and an opaque cover in place until the restored chat is ready. The composer must still receive focus under the cover.

### Tokens in code
Design names and Tailwind utility names can differ. Check `packages/ui/src/styles/theme-utilities.css` and `domain-tokens.css` for the available mappings.

| Here | CSS variable | Utilities |
| --- | --- | --- |
| System Blue (`accent`) | `--primary` | `bg-primary` for primary buttons. CSS `--accent` is neutral. |
| Amber (`warn`) | `--warning` | `text-warning` |
| `fail` | `--fail` | `text-fail`, `bg-fail`, `border-fail` |
| `focus` | `--focus` (`--ring` and `--sidebar-ring` alias it) | `focus-line`, `focus-line-inset`, `*-focus` |
| `live` | `--live` | `text-live` on running spinners |
| `accent-ink` | `--accent-ink` | `text-accent-ink` on the active sidebar filter |
| `tipbg`, `tipink` | `--tooltip`, `--tooltip-foreground` | `bg-tooltip`, `text-tooltip-foreground` on shared tooltips |
| Meta (12 px) | `--text-meta` | `text-meta` on group labels and shared tooltips |
| Tooltip shadow | `--shadow-tooltip` | `shadow-tooltip` |

`crit` maps to `--crit` for the critical context button. `red` maps to `--red` for deletion counts and diff text. Transcript diff text adjusts its ink on tinted rows to meet the contrast floor. The workspace terminal uses a 16-colour ANSI palette for each theme. Each colour has at least 4.5:1 contrast on the workspace surface.

Text in `fail` may sit on a `fail` tint of 6 % at most (`bg-fail/6`), at full strength; a stronger tint is for icons and `foreground` text. `contrast.test.ts` measures it (4.60:1 at worst in light, 4.96:1 in dark) and refuses a stronger one.

The shell uses the palette above for ground, sheet, card, chip, hairlines, hover, press, selection, foreground, metadata, warning and success. The neutral row selection is separate from the legacy blue tint used for drag targets and engaged controls.

## Typography

Below page names use 12 px for details and code, 13 px for controls and rows, and 14 px for titles and conversation. Chat text changes the conversation and message box together (14, 16 or 18 px). Use ⌘+ and ⌘− to change it and ⌘0 to reset.
**Body Font:** the system UI stack, `-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif`.
**Label/Mono Font:** `ui-monospace, "SF Mono", Menlo, monospace`.

**Character:** SF Pro at small sizes, set in three weights, with hierarchy from weight and tone rather than size jumps. It reads as the Mac itself, which is the point.

### Hierarchy
- **Headline** (600, 14 px, 1.45): the sidebar header ("Chats") and workspace preview headings. One per region at most.
- **Title** (600, 14 px, 20 px): the session title in the header, gate titles (the question itself, "Ready to implement"), dialog and sheet titles.
- **Transcript** (400, 14 px, 22 px): agent prose and user bubbles, in a reading column of 740 px by default (about 85–90 characters).
- **Input** (400, 14 px, 21 px): the composer field, growing line by line.
- **Body** (400, 13 px, 1.45): the default UI size, used for sidebar sessions, panel rows, menus, tool rows, toolbar controls and dialog copy.
- **Control** (500, 13 px, 20 px): labels that are the thing you act on, such as the permissions label, menu item names and gate buttons.
- **Small** (400, 13 px): session and workspace tabs, the activity strip, the bottom strip, attachment names and the file tree.
- **Label** (500, 12 px, `meta`): group headers (Today, Yesterday), gate eyebrows and shortcut-sheet groups, all in sentence case and never uppercase.
- **Meta** (400, 12 px, `meta`): times, counts, values, tooltips, menu descriptions and table headers.
- **Caption** (600, 12 px): menu group labels and the queued-row index.
- **Mono** (400, 12 px, 19 px): code blocks, terminal, diffs, tool names and commands (13 px semibold for the tool name in gates), branches and paths. Inline code sits at 0.92 em with a 5 px tint.

### Named Rules
**System fonts.** Use the system UI and monospace stacks. In desktop chrome, use weights 400, 500 and 600 and sizes up to 14 px.

**The Mono Means Machine Rule.** Monospace marks strings the machine owns: code, commands, branches, paths, file names and rule patterns. UI labels such as "Worktree" stay in the UI face. The bottom strip sets the branch and its recorded `from <base>` suffix in one monospaced label.

**The Steady Number Rule.** Numbers that change in place (context percent, elapsed time, change counts, sub-agent counts, usage) use tabular figures, so nothing shifts as they update.

## Layout

The window is a set of fixed columns that line up from the title bar to the composer.

- Each pane has a 48 px drag header. A 6% foreground hairline divides each header from its pane and separates the two panes.
- The sidebar header reserves 80 px for native traffic lights. Keep the sidebar toggle beside them, followed by More, updates, Search and appearance. When collapsed, move those controls to the first pane. Provider usage lives at the foot of the sidebar. In a narrow window the sidebar gives up width, down to 264 px, so the area beside it keeps 320 px.
- The session title opens its menu. Put Workspace at the right of the chat header, whether it is open or closed. Highlight only the panes on screen.
- Tasks, Automations, the advisor and Settings have one bar. What a view adds to it follows its name (`lib/view-header.tsx`): the search, filters and sorting on Tasks, and an open automation's name, state, project and buttons in place of the word Automations. In a narrow window the filters take a line of their own.
- Tasks stand as white cards on one pale grey page (`board`), without panels or lines. A column's name is 13 px semibold with a grey count, and an empty column shows one block as high as a card. The list in the sidebar uses the same names and lies level with it: New task with the board's own, the first group with the first card. In a row the project's mark stands first and the number last. The status ring stands before the group's name and takes the mark's place under the pointer or the keyboard. The search finds any word of a card from its beginning, so only projects have a menu. A bar under 832 px (52rem) shows Clear as an icon and leaves the time of the last sync to the GitHub button's tooltip, which keeps one line in a 1000 px window. Where the bar still needs a second line, the board starts lower than the list.
- Home and a project's page show the Overview on the left and the chat on the right. The chat starts at 548 px and each keeps at least 400 px. In less room the Overview slides over the chat.
- The transcript scrolls across the whole pane without a scrollbar thumb. The reading column and composer share `--mf-transcript-width` (780 px by default with 740 px for content). The person's messages, code in a reply and the message box reach 16 px past the text on both sides. The composer sits 16 px above the window bottom.
- **Right column**: Session and Files share one grey column of 300 px at the window's right edge, with the sidebar's grey and one hairline towards the page. It has its own place while each pane beside it keeps 480 px. Otherwise it slides over the edge.
- **Workspace panel**: slides in from the right and pushes the chat narrower. Its default width is 50 % of the area right of the sidebar, and it and the chat each keep at least 320 px, or 480 px while the right column has its own place. Below 641 px of available pane width, one pane is visible at a time and the view switch changes the visible pane. The resize grip starts below the headers.
- **Composer width behaviour** (container queries on the composer's own width): below 560 px the model label caps at 150 px. Below 400 px model and permissions merge into one chip, labels shorten and the card padding tightens to 8 px. Below 400 px the merged chip takes the model's place on the left. Between 320 and 400 px the model name in the chip truncates before anything wraps. Below 320 px the chip shows only the permission status, and the context ring and the one Send or Stop button wrap onto a second toolbar row only when they no longer fit.
- **Rhythm**: the default pitch is 28 px for sidebar rows, panel rows, activity rows, work rows and toolbar controls. In the sidebar, project names are 30 px with 14 px after each project, and forks are 24 px. Panel section names have 16 px above and no divider. Transcript turns are 16 px apart.
- **Overflow**: the activity strip caps at 6 rows and the gate slot at 45 % of the height (a bot's chat shows a request whole among its messages), both scrolling inside. Menus cap at the viewport height minus 16 px. Overflowing tab rows scroll with a 28 px fade at the right edge.

### Named Rules
Pane headers align at 48 px. The rail hairline begins below the sidebar header.

**The 28 Pitch Rule.** Lists and toolbars use one 28 px row pitch. A new list row that is 30 or 32 px tall needs a reason (tabs and queued messages are 32 px because they hold a close or edit control).

**The Nothing Disappears Rule.** Narrowing merges, shortens or iconifies a control, and never removes one. Every shortened control keeps its full meaning in its tooltip and accessible name, and the context button and permission status stay visible at every width.

## Elevation & Depth

Depth is tonal first. The ground is grey, sheets are white, and cards sit on sheets with a hairline. Shadows mark only two things: the composer card, which lifts slightly off the sheet, and surfaces that float above the layout (menus, dialogs, a column that slides over the page, the shortcuts sheet, tooltips, toasts). In dark mode the same shadows are deeper and the surface steps are reversed: sheet and sidebar are the darkest, cards are lighter.

### Shadow Vocabulary
- **Card lift** (`box-shadow: inset 0 0 0 1px <hair>, 0 1px 2px rgba(0,0,0,.04), 0 3px 10px rgba(0,0,0,.05)`): the composer card and its top strip. Dark: `0 1px 2px rgba(0,0,0,.3), 0 3px 10px rgba(0,0,0,.25)`.
- **Float** (`box-shadow: 0 0 0 1px <hair>, 0 2px 4px rgba(0,0,0,.06), 0 10px 30px rgba(0,0,0,.16)`): menus, confirm dialogs, the shortcuts sheet, and the right column or the Overview while it slides over the page. Dark: `0 2px 4px rgba(0,0,0,.3), 0 10px 30px rgba(0,0,0,.5)`.
- Selected sessions use 5% foreground over the sheet. Hover uses the same fill. Graphite uses 9% in light mode and 12% in dark mode.
- The open workspace tab uses 10% foreground over the sheet, and a hovered one 4%, in every theme.
- **Tooltip** (`box-shadow: 0 4px 14px rgba(0,0,0,.2)`) and **Toast** (`box-shadow: 0 6px 20px rgb(0 0 0 / 0.2)`).
- **Focused composer** (`outline: 2px solid <focus>` on the card's own edge, card lift unchanged): replaces the hairline while the card has focus. No translucent halo.
- **Gate halo** (`border: 1px solid <accent 40%>; box-shadow: 0 0 0 3px <accent 15%>`): a pending permission (amber, `warn-dot`) or plan. A question has only its 1 px accent line.
- **Scrims**: a dialog dims the page by 10 %, and of two open dialogs only the top one does. A small question beside its row, and a panel that slides over the page, have none.

### Named Rules
**The Two-Lift Rule.** The composer card lifts slightly and floating surfaces lift clearly. Nothing else casts a shadow, and no resting border is thicker than 1 px.

**The Halo Means Waiting Rule.** A translucent ring around a card means it is waiting for the user: a pending permission or plan. The focused composer has a solid line, not a ring. Never use it for emphasis.

## Shapes

Radii are soft but not round, and they nest: the outer container is always rounder than what it holds. The composer card, the question card right above it, the answered question, the person's messages and code in a reply are 16 px. Permission and plan cards, dialogs, the top strip's upper corners, panel tiles and the framed window are 12 px. Menus and segmented wells are 10 px. Session tabs and attachment chips are 9 px; toast cards are 9 px and short notices use pills. Workspace tabs, controls, rows, panel rows, fields and code in tool rows are 8 px. Work rows are 7 px. Icon buttons and menu items are 6 px. Inline code is 5 px and keycaps are 4 px. Send, Stop and the attach `+` are full circles.

The composer's top strip is the one silhouette worth naming. It is a drawer with the card's surface and outline, inset 12 px each side, rounded on top only, with its bottom tucked 17 px under the card so the seam disappears. Strips are never a frame around the composer.

Icons are a 16 px outline set (12 px small, 20 px in the rail) with a 1.5 px stroke and round caps and joins, drawn in `meta` and turning `ink` on hover. The app applies that stroke to Lucide icons using the default width and preserves explicitly set widths.

## Components

Native and restrained throughout. Controls are quiet text until hovered, fills come from the neutral interaction scale, and colour appears only when a state earns it.

### Buttons
- **Shape:** gently rounded (8 px). Use 32 px by default and 24 px in tight rows. Use the same heights for square icon buttons.
- **Toolbar / ghost:** no fill at rest, `ink2` text, a `meta` chevron. Hover fills `hover`, and open menus hold `press`.
- **Primary:** Deep Blue Fill with white 500-weight text. Hover brightens it by 8 %. Used for "Allow once", "Approve & run" and confirm primaries.
- **Outline:** card fill with a `hair2` outline and `ink` text, hover `hover`. Used for "Always allow `rule`" and "Cancel".
- **Danger:** `red` text on an 11 % red tint (19 % on hover). Used for "Deny".
- **Row actions** use plain buttons. Show them on row hover and keyboard focus, while one is open, working or failed, and always on touchscreens.
- **Cancel:** always the outline button.
- **Segmented control** (`components/ui/segmented.tsx`): one choice of a few. The chosen option is a white pill with `ink` text and a small shadow on a grey track, and the others are `meta`. Options are as wide as their labels. 28 px in forms and settings, 24 px in viewer headers and cards. Never blue text.
- **Disabled buttons** stay readable on grey. Keep temporarily unavailable actions focusable and explain why on hover, focus or press. A working button keeps its colour and label with a spinner. Show Saved briefly or Try again beside the reason.
- **Long forms** put names above the fields you type in and part groups with space. The first field, which names what the form makes, is 44 px with 16 px semibold text (`lead` on `Input`). `DialogScroll` ends a form that doesn’t fit at one line across the dialog.
- **Fields** show the error in place of help with a warning icon. For a one-line address the reason can sit inside the field.
- **Choices** use a switch for yes or no and a segmented control for two to four short options. Explain longer choices in a Settings menu or a short radio list elsewhere. Open selects below the field and offer search from nine entries, where Enter keeps the current choice until something is typed. Name the order in words, such as “Newest first”. Keep blocked menu actions reachable and give the reason below the name.

### Send, Stop and Queue (signature)
The bottom-right slot of the composer always holds the action that matters now. Each is a 28 px circle:
- **Idle** has a `hair2` outline and a `faint` arrow, and is disabled.
- **Ready** is an `ink` fill with a `card`-coloured arrow, so it inverts in the dark theme. It is the same arrow idle and mid-run.
- **Stop** is a `crit` fill with a white square, shown while the turn or any sub-agent runs and the draft is empty. Anything in the draft (text, a quote, an attachment, a capture) puts Send or the Ready arrow in its place. Hover changes only colour, never size or position.
- **Stopping** is a spinner in `meta`.

While the agent runs with an empty field, the placeholder names both delivery keys in the order Settings › Chat sets: “Enter sends when the agent finishes · ⌥ Enter sends now” or the reverse (Alt+Enter on Windows and Linux). An agent that cannot take a message mid-turn shows the first alone. Once the draft holds anything, the Ready arrow takes Stop's place and does what Enter does; it stays idle until the draft can be sent, such as while an upload runs. It looks the same for either default, with no label, badge or menu. Its accessible name says what it does and its description names the other key. Steer adds to a running turn without interrupting it. Stop never confirms, and its tooltip names what it stops ("Stop the turn and 3 sub-agents ⌘."). ⌘. stops with a draft too. The pencil on a queued message puts it back in the field below the draft, and Stop does the same with all of them, under one line that says how many were not sent. Only a message that failed or may have arrived stays as a red row with Send now, Edit and Remove.

### Context ring
A 16 px progress ring in a 28 px quiet button, immediately before the model name. A faint track fills clockwise from the top. Its accessible name is “Context N% used”. An unsent draft shows an empty track. Hover or focus opens the Context card with a progress bar and the reported used and limit tokens. When the agent reports what fills the window (Claude Code's `/context`), the bar splits into slices and a row per slice lists its tokens and share of the window: used slices from the left, Messages at the full tone and the fixed overhead graded lighter, the auto-compact buffer hatched at the right end, free space as the track. An agent without a breakdown (Codex) keeps the plain bar. Escape dismisses it. The ring and bar are `meta` below 80%, `warn` at 80–94%, and `crit` at 95% or higher. From 80% the number stands beside the ring, except below 400 px, where only the accessible name keeps it. A click opens the same card with “Compact” at any level, when the agent can compact. The line under it names the automatic threshold only when the agent reports one.

### Composer card
- **Corner Style:** 16 px.
- **Background:** `card`, with the card lift and a hairline outline. The outline becomes a solid 2 px Focus Blue line, with no halo, while the card has focus.
- **Internal Padding:** text, the `+` and Send's edge stand 12 px from the card's sides (Send 8 px below 400 px).
- **Composer layout.** Queued rows (32 px), attachment chips (40 px) and the message field sit above the toolbar. Leave two lines (52 px) for an empty field at widths of 400 px and up. Place `+` and the permissions label on the left. On the right, place the context ring, the model in `ink` with its effort in `meta`, then one button that is Send, Stop or Stopping (The One Slot Rule). Omit the provider dot and chevrons. Below 400 px, combine the model and permissions on the left.
- **Model picker:** a 412 px popover (10 px radius, `picker` palette, picker shadow) that opens above the model control, or the combined chip below 400 px. Search (41 px, a hairline under it that turns Focus Blue while typing), the strip (31 px glyph tiles; the shown one on `picker-tile`; Favourites first, `+` last), 32 px rows at 13.5 px 500 with a 16 px glyph and the check beside the name, a hairline, then the model in use (its glyph and name at 13.5 px 500 in `picker-sub`) over a 25 px effort slider whose names sit under it at 12 px with the shown level in 600. The slider fills lavender up to its thumb; an inherited level shows a dashed thumb and no fill. A 41 px footer holds the model's options, each a switch with its full name (Fast mode, Adaptive thinking). Below 310 px the slider names only the shown level and the ends that cannot touch it. The combined chip adds the permission slider above the footer.
- **New session page** (`welcome-parts.tsx`): the 40 px tile stands on the card's left edge. The title, the black 13 px section names, the 28 px rows and the project's name all start at 52 px. Row icons are `faint` and centred under the tile, and numbers end 12 px from the card's right edge.
- **Small windows at the composer** (`w-78`: branches, worktree, permissions): the first line is a 43 px strip with one hairline under it (`MenuStrip`, or `MenuSearchStrip` for the search). Below it only space parts the groups, and every row's text starts on one line, with checks and icons before it.
- **Strips:** before the first message a plain line with the project and branch pickers, 4 px above the card. After it a top drawer with the activity strip, and a bare bottom row below the card (where it runs on the left, `+22 −1` changes pushed right). There is no bottom row before the first message.

### Chips
- **Permission modes.** Interactive and Auto-Edits use neutral text. Auto uses `warn` text. Unattended adds a `warn-bg` fill and `warn-bd` outline. Plan status uses Blue Ink (“Planning · then Auto-Edits”).
- **Sidebar Usage** shows all providers at once. Keep their icons and percentages still. Expand a provider to see limits, pace and reset times. Mark stale limits and offer refresh. The model picker shows the limits for the selected provider.
- **Counters** ("1 of 3") are plain 12 px `meta` text, with no box.

### Cards / Containers
- **Gate card:** shadcn's Item (`variant="outline"`), never a Trace line: a pending request is a question for the user, not a step the agent took. 12 px radius, `card` fill, an accent outline at 40 % with a 3 px halo at 15 % (amber for permission gates), and a 24 px tinted icon tile (`ItemMedia`). Everything beside the icon starts in one 50 px column: the command, the plan, the rules and the answers. The command is 13.5 px mono in `ink`, right under the title. “Details” stands at the right of the title. The answers are the Item's actions, each as wide as its words, and Reject is always outlined. “Always allow saves … in this project’s local settings:” says the place once over plain 20 px mono rows, whose tool name and brackets are `meta`. Changes that forbid, or go elsewhere, get their own line above. A long list scrolls by itself under a fade, so the command and the answers stay in view. A plan's modes sit on the `chip` track without an outline. Pinned above the composer, one gate at a time.
- **Session panel:** plain sections on the right column's grey, without cards, dividers or icons before file names. Section names are 12 px, semibold and `ink`, and everything starts 16 px from the edge. A section that unfolds has its arrow right after the name. A list with nothing in it stays away.
- **Dialog close:** omit the × when Cancel is present, except in the folder and file window. Otherwise centre it on the title line. In a dialog with a ruled header, that is the middle of the header.
- **Leaving a form:** an unchanged form closes at once. A changed one ignores outside clicks. Escape, Cancel or the close button closes it at once too, and a notice says what wasn’t saved. Its Reopen brings the form back with everything typed, from any page, for ten seconds. Another item opened meanwhile leaves it alone. While a save runs, nothing closes the form.
- **Undo instead of a question:** a task, a project note, a tag, a side chat, an artifact draft and a branch of an automation go at once. A success notice names what went and offers Undo for ten seconds; only then is it deleted for good, on the worker it was on, also when the window closes first. If that fails it returns with the reason. When the window closed first and the worker can’t be reached at the next start, it stays hidden and is deleted once the worker answers. Projects, automations, bots, keys, members and workers still ask.
- **Confirmations** name the action, put the item on its own line and explain what will be lost. Repeat the action on the button. Ask beside the marked row when space permits, also when it is in an open menu, and centre other questions. Keep the question open during work. Show the reason and Try again on failure.
- **Windows with a large title** (conflicts, folders and files, shortcuts; `dialog-window.tsx`): 448 px, 24 px margins, an 18 px title, and what explains the window right under it in grey. Only space parts the pieces: `WindowScroll` draws a line where a list goes on out of sight. A marked row is a soft bar 16 px from the edges. The cross ends where the buttons end.
- **Shortcuts sheet:** rows 24 px apart, grouped Sessions / Chat / Workspace / App under 13 px semibold names. Keys are plain grey text in two columns, the held keys and then the pressed one, as in the Mac's menus.

### Questionnaire

Use shadcn Questionnaire (`components/ui/questionnaire.tsx`) for questions the agent asks, live and answered. The live card shows one question at a time: a fieldset named by the question, native radios or checkboxes as plain rows 12 px apart, a Deep Blue Fill indicator on a chosen one, and the number shortcuts as plain `meta` text while the card has the keyboard. Its icon and indicators stand at 16 px and all words at 42 px. Numbers, counter and Submit end 16 px from the right. “Other” is the freeform field, 14 px from the answers and the buttons. Back, Skip question and Skip the rest are plain words 16 px apart, and Submit is the only button. A press or the keyboard's focus lights the whole row. The answered record is the same Questionnaire frozen in the transcript where the question was asked: a full-width card (16 px radius, `card` fill, a hairline, never a bubble), the question first and its short name below with “answered”, every option with the chosen ones marked in grey, the user's own words as a chosen row over “Your answer”, and "Not answered" under an open question. Its controls are disabled, so it takes no focus.

### Trace

Use Trace for compact status rows and expandable groups such as the session panel's Plan. Keep warning rows on `warning`, stopped rows on `muted-foreground`, and failed rows on `fail`, including on hover. Give statuses spoken labels and use a solid 2 px inset Focus Blue outline on keyboard-focused disclosures.

The transcript's rows, run groups, turn record, thinking row, marker pills and web sources are Trace too, in its "Whole Turn" shape: the record ("Worked for 2m 4s"), then a group's summary ("Ran 2 commands, 1 failed"), then the rows, at the text's edge without a guide line; only a row's own nested steps have the guide and indent. The chevron follows a line's words, the receipt sits after the title in `TraceDescription`, and icons take the line's tone. Rows are 24 px lines on a 28 px rhythm. Actions sit beside a trigger, never inside it. A call the user or a permission rule refused is a plain line with no status, "Denied running rm -rf build", which opens on why it never ran (never the change or output it proposed), and a group counts it apart from failures ("Ran 2 commands, 1 denied"), never in the fail tone. A call that waits on an approval is a plain running line; the question is the gate card above the composer. Running command titles shimmer unless reduced motion is enabled. Finished work keeps its content mounted while folded so expanded steps stay open. Transcript collapsibles open without the height animation (`animate={false}`, the row anchor holds them in place) and keep their open state in the transcript's own store (`retain={false}`).

When Thinking takes over a command group, its Trace disclosure keeps the title's shimmer and shares the summary's expanded state. The chevron appears on hover or keyboard focus when closed and stays visible when open. A separate live region announces Thinking while the button keeps its visible label.

### Inputs / Fields
- **Input Group:** shadcn Input Group combines a control with inline or stacked addons. The composer uses stacked addons for draft context above the editor and actions below it. Clicking addon padding focuses the editor. Input Group normally draws the inset focus line when its control has keyboard focus. The composer draws that line on the outer card so the scrollable draft cannot clip it.
- **Style:** borderless `chip` fields, 30 px tall with 8 px radius and 13 px text (sidebar search, menu search, URL bar). The field for your own answer in a question is one too, 32 px tall, with its text in the answers' column. The plan's feedback field uses a `hair2` outline on `card`.
- **Focus:** a solid 2 px Focus Blue line. Controls (`focus-line`) wear it 2 px off their edge. Fields, full-width rows, tabs and anything a scroll area would clip (`focus-line-inset`) wear it on their own edge, as the composer card does. A search field in a menu, popover or palette (`components/ui/menu-search.tsx`) wears it around the whole field, icon included. The search strip of a small window wears it on the strip's own edge.
- **Invalid:** the border turns `fail`, and the message under the field is `fail`.
- **Caret:** System Blue. Placeholders use `meta` at full opacity.

### Navigation
- **Bot faces** stand for a bot wherever it is named: one of the five Mainframe faces, in its own colours in both themes, without a circle or a border. A face sits beside the name, except in the sidebar. There it stands alone, with the name on hover and for screen readers. Its place stays empty until the face is known. Projects keep their letter square.
- **Workspace tabs** are 30 px high with a 14 px icon for their kind and a 13 px name. Add parent folders to distinguish duplicate names. A dot on the icon marks unsaved edits (black) or a chat that needs you (amber). A name of up to six letters is never cut, and the open tab takes at most 64% of the row when the others don’t fit beside it. Keep the active tab visible. The More menu lists overflow tabs and flags failures or requests for input.
- **Session tabs:** 32 px, 9 px radius, 13 px text, 180 px default width shrinking to 96 px. An 8 px status dot leads (`idle-dot` idle, Live Blue running, amber ring for needs you). The selected tab uses the neutral tab fill. Close is a 24 px icon button.
- **Sidebar rows** use a 28 px height and 8 px radius. A project name is 14 px, a session 13 px and a fork 12 px in `meta` grey, 16 px further in. A 1 px line runs along an open project's sessions, and another joins a fork to its parent. Fade long titles. Keep the state visible on hover, with a 12 px grey spinner during work, a pencil for an unsent message, an amber icon when waiting (shield for Permission, question mark for Question, check for Plan) and a muted rose cross after a failure until read. Sidebar rows show no state words. The hover card says them. Hover or focus reveals Pin on the left and Archive on the right. Tags live in the session menu. Tab from the row reaches the hover card’s links.
- **Sidebar group headers** use 12 px medium labels. The Projects heading names active filters and lets you clear them. View groups sessions by project, status or day. Project tools appear on hover or keyboard focus. A folded project keeps its arrow beside the name. The name parked at the top while scrolling lies on a strip of 4% of the text colour.
- **Rail:** 38 px buttons with 10 px radius and 20 px icons. Pressed takes `chip`.

### Menus
A `card` surface with 10 px radius, the float shadow and 4 px padding. Items have 7 × 10 px padding with 6 px radius, a 16 px leading icon in `meta`, a 13 px 500 label, an optional 12 px `meta` description, and a trailing check, keycap or action word. Hover and keyboard focus fill `hover`. Group labels are 12 px 600 `meta`, and separators are 1 px `hair` inset 6 px. Menus open with a 4 px rise over 0.14 s.

### Activity strip rows
28 px rows inside the top drawer, 13 px. Needs-you rows come first, with an amber icon and value and an "Open" action in Blue Ink. Running rows follow, with a Live Blue spinner, tabular elapsed time and an immediate "Stop" (a toast confirms it afterwards). A chevron on the first row collapses the strip to one row plus "+N". A Mac app under Computer Use has a row above all of these that never collapses, with "see only" or "see and control" in place of a time. Once the agent lost the app, or nobody answered when it asked for one, the row says why in one line, with Continue and Dismiss.

### Transcript
- **User bubbles:** right-aligned and neutral (`bubble`), 16 px radius, at most 85 % wide. Attached files take the same fill and corners, without an outline.
- **Rhythm of a chat:** space alone parts the turns. The record ("Worked for 2m 4s") starts 8 px under a message, and the next message 60 px under the answer. A time line has about 50 px above and 35 px below. A message's time and buttons show on hover at the right end of the record's line, or under the message when its answer has no record. Text and icons start at 0, step names, notes and list text at 24 px. Notes between the steps are 13 px `ink2`. Tables have no frame, only lines between rows and small grey column names. The date of the first message is the first line. Touch keeps its older gaps.
- **Agent prose:** sits on the sheet with no container.
- **Folded turns:** one expandable work record per finished turn. A child still running does not keep the parent turn open. See the [transcript brief](packages/ui/.impeccable/surfaces/src-features-chat-thread.md) for grouping, failure disclosure and scroll behaviour.
- **Markers:** events (skills, plans, schedules, monitors, worktrees, notifications) are 26 px pills centred on the spine, outside the fold. In a bot's chat they start at the answers' left edge and are never wider than an answer. A long title ends in an ellipsis, with the full words on hover or focus. One with content opens a 12 px card under it, at most 600 px wide.
- **Links:** one style, Blue Ink with an underline; a raw URL or a file path is in mono, with no glyph.
- **Workspace bars** (`features/workspace-tab`): every tab except a chat has one 32 px bar with only buttons, one line under it. Preview and Source come first, then Find, then what this kind needs. Comment, Capture and … stay at the right as icons. Facts stand in a 28 px line under the content, on the sidebar’s grey: folder first, then position, size or counts, with a state or time at the right. Only an address you can type in has a box. Chats have no bar.
- **Changed lines:** ink on the tint; colour only in the +/− column. The workspace terminal fills its pane with the workspace surface, uses secondary ink for text and cursor, and keeps 10 px vertical and 14 px horizontal padding. Open terminals follow theme changes in place.
- **Dividers:** hairlines with a centred 12 px `meta` label ("Context compacted").
- **Code blocks:** every code view is shadcn's Code Block (`components/ui/code-block.tsx`) in its small size, with the component's own spacing and no per-body padding: 8 px radius, the `code` tint under a hairline (a fence in a reply: 16 px radius on `bubble`, no hairline), mono 12 px on a 19.5 px line (`text-xs`, `leading-relaxed`). The header holds the title (a file's path with its icon, a fence's language, a snippet's range, or Terminal), the language beside a file's path, then the actions: wrap, Open in editor for a file, Open in the diff editor for an edit, and Copy. One block has no header: the editor's comment snippet, whose widget header already names the range beside the code it quotes. Lines are highlighted through the component's `useHighlightedCode` with the code tokens (`--mf-code-*`) as CSS variables, so a mode change needs no new pass and output that grows (a background command's, re-read while it runs) colours only its new lines. A foreground command shows its output when it finishes: neither provider's adapter forwards output while the command runs. A file's lines number from its own line (`startLine`); an edit numbers each line by its side and marks a hunk break with an unnumbered `⋯`, highlights each hunk's old and new side on its own from a fresh grammar state, with the `+`/`−` marker in the gutter, spoken Added and Removed labels, and its code highlighted on the tint, where `kw`, `str` and `fn` darken to keep 4.5:1. Long bodies use the docs' Show More: a cap of exactly the preview's visual rows (12 for a file, 16 for an edit, 7 for a review snippet) plus the top padding, whose last row fades. The cap counts rows, not source lines: an edit's `⋯` hunk break and each extra row of a wrapped line take one, so such a preview shows fewer source lines. A file or edit up to two lines past its preview (14 or 18 lines) shows whole with no control, since two lines cost less than the control; a review snippet has no allowance. The control is a footer button reading "Show all N lines" or "Show less"; expanded, the cap rises to a 384 px scroll. The terminal keeps its own ground (`terminal` variant), wraps by default and scrolls past 256 px, as the docs put output in a Trace. A step's Code Block sits in its Trace row's content; a fence in a reply, a review snippet and the workspace's markdown preview are standalone blocks outside any Trace.
- **Touch transcript find** opens from Find in chat in the session menu. A native find bar takes the composer's place: the field, the match count ("2 of 5", "No results"), Previous and Next, and Done. The hidden composer keeps its draft, attachments and quote, and the activity trays above it hide with it. The WebView searches the daemon's whole history and highlights each match, and closing find leaves the transcript where it is. The menu offers Find in chat only when the daemon offers history search.
- **Phone pages** (a file, a picture, a sub-agent) cover the transcript under one native bar: Back and a centred name, × on the right once a page opened another. A picture has its name on the left and ×. The message box steps aside until the chat shows again, and a quote taken from the page shows the toast "Added to your message".
- **Phone activity** is one white drawer behind the message box, closed to one line per kind: running tasks, undelivered results, queued messages. Tap a line to open it. A queued message shows two lines of its text with Edit, Copy and Remove below. Send now or Resume stays visible for a paused queue. During an edit the box offers Cancel and Save.
- **Phone message box:** the keyboard comes back when a sheet opened while writing closes, and Quote opens it. In a chat, a picture leaves for the computer as it is added; the word under its name is Waiting, a percentage or Ready. A message sent earlier moves to the transcript at once, with "Sending picture 2 of 3" and a 4 px bar under it.
- **Phone request cards** (question, permission, plan) have a grab handle. Pulled down or tapped, the card is one line above the message box; a tap brings it back with what was picked or typed.
- **Phone voice** shows Hear the answer when an answer came during a call or was not caught.
- **Phone sessions** show waiting sessions and unseen failures first. Short requests open in a sheet that advances as each answer arrives. Plans and long requests open in the session. A request leaves the message box visible while the person types and keeps voice controls available during a call.
- **Transcript edge fades** are eased ramps from the transcript ground, 1rem on the desktop and one line (2rem) on touch. The content pads by the same amount, so at rest the fades cover no row.
- **Touch transcript code blocks** start wrapped. The Wrap control switches to horizontal scrolling, with an edge fade where the browser supports scroll-driven animations. Code block actions have a 44 px minimum target.

### Scrollbars
Overlay thumbs only, never a track or a gutter, whatever the engine or the macOS scroll bar setting. Native scrollbars are hidden. A 6 px thumb (ink at 26 %, 3 px radius, inset 2 px, at least 24 px long) fades in while a region scrolls or is hovered, widens to 8 px (ink at 42 %) under the pointer, can be dragged, and fades out about a second after. Content keeps its full width, so the transcript's text edges stay aligned with the composer. `prefers-reduced-motion` removes the fade.

One manager draws the thumb for every scroll container in the app, portals included (`packages/ui/src/lib/overlay-scrollbars`, mounted once in `App.tsx`): a container only needs `overflow: auto`. `data-scrollbar="none"` opts a strip out where a thumb would cover it (session tabs, workspace tabs, the project strip, attachments); those fade at the edge instead. The transcript is opted out too: its thumb jumped and resized whenever older messages were added above, which read as broken scrolling. The terminal uses xterm's own overlay bar, set to the same size and colours in a 10 px lane.

A resize strip on a scroller's edge carries `data-edge-handle` (the sidebar's rail). The thumb shows over it and leaves it the outermost 2 px.

Scroll fades (`scroll-fade-*`) keep percentages out of every `calc()` in their masks. On macOS 27, WebKit leaked a few small blocks each time it resolved a mask `calc()` that mixes a percentage and a length. A scroll-driven fade resolves its mask every frame, so in the measured case the window grew by gigabytes a day. A `calc()` in `animation-range` measured no leak and keeps shadcn's timing. Each ramp is measured from its own edge instead (`globals.css`).

Exception: the HTML file preview keeps the engine's own scrollbars. It is a sandboxed frame with an opaque origin, so no thumb can be drawn for it, and hiding its bars from the outside would mean rewriting the user's document.

### Tooltips and toasts
Wait 500 ms once for tooltips and hover cards, then open adjacent ones immediately. Show keyboard hints on focus and reveal registered shortcuts while ⌘ is held. Fade clipped names and show the full name on focus or hover. Skip labels that only repeat visible text.

Use Permission, Question or Plan in amber when work needs someone, as an icon in the sidebar and as a word elsewhere. Show a spinner while working and Failed in muted rose. Keep loading, failure and empty messages on one row. Give the reason and keep Retry in place as Retrying…. Offer Retry after ten seconds of loading. Skip empty copy when the next action is obvious. Keep render failures within the affected pane, say that everything else keeps working and put diagnostics behind Copy details.

A settings switch responds to clicks on its description and the space around it. Selecting text or using a link leaves the switch alone.

Search hidden workspace tabs by title or path when more than eight are in the menu. A rejected push stays in the sync row with the branch name and reason until retry or dismissal. When git answers after the branch menu was closed or another session was opened, a toast names the branch and the reason. A push, pull, branch switch or launch that fails again replaces its toast, and one that works takes it away. Review expands any folded block that overlaps a comment, including blocks between its endpoints.

Use a short error title and a plain reason beneath it. Keep raw output behind Details.

Sonner toasts use the tooltip's inverted palette with a borderless pill for short info and success messages. Toasts with descriptions or controls use a taller 9 px rounded card with room for actions and an in-card close button where applicable. The single toaster stays centred 56 px from the top. Errors, permission asks and background requests persist. Other toasts default to 4.2 s. Raise every toast through `mfToast` (`lib/toast.ts`).

### Motion
Motion is functional and short:
- **State fills:** 0.12–0.16 s.
- **Menus, rows and toasts entering:** a 4 px rise over 0.14–0.22 s on `cubic-bezier(.16,1,.3,1)`.
- **Workspace panel slide:** 0.32 s on `cubic-bezier(.22,1,.36,1)`.
- **Disclosure chevrons:** rotate over 0.15 s.
- **Spinners:** 0.8 s linear. A loading indicator that is not a row's status is shadcn's Spinner (`components/ui/spinner.tsx`): a 14 to 24 px Loader2 in `meta` ink, still under `prefers-reduced-motion`. Its label sits beside it in 12 px `meta`. One that waits on a load shows only if the load outlasts 200 ms and then stays at least 300 ms, so a fast load never flashes it (`use-delayed-visible.ts`).
- **Group-header actions:** fade over 0.12 s.
- **Jump highlight:** the transcript row a jump lands on is tinted with the accent at 16 % and fades over 2.2 s. With reduced motion it is a still 12 % tint for the same time.

`prefers-reduced-motion` removes every animation and transition.

### Named Rules
**The One Slot Rule.** The composer's bottom-right slot holds one button, the action that matters now: Send, Stop or Stopping. Stop needs an empty draft; anything in the draft makes it Send.

**The No-Confirm Stop Rule.** Stopping is always one click or one keystroke (⌘.), in the composer and in the activity strip. The result is reported afterwards (a toast or a transcript line), never asked for before.

**The Exclusive Environment Rule.** Local, worktree and temporary are one choice with one answer. Temporary never has a branch or worktree, and the UI shows this by locking the control, not hiding it.

## Do's and Don'ts

### Do:
- **Do** use the 28 px row pitch for every new list, and align new title bar elements to the column edges below them.
- **Do** put blue text in Blue Ink (`accent-ink`) and blue fills behind white text in Deep Blue Fill (`accent-fill`); System Blue (`accent`) is for the ready Send, the caret and tints.
- **Do** keep the focus line a solid 2 px Focus Blue (2 px off a control, on a field's own edge), at 3:1 or better against the ground, card and hairline.
- **Do** show status in the right slot of a row (spinner, "needs you", count) and keep the project letter in the leading slot.
- **Do** use tabular figures for every number that changes in place.
- **Do** design every surface in light and dark together, using the `-dark` twin of each token.
- **Do** keep text at 4.5:1 (`meta` is the lowest text colour), desktop targets at 24 px or more, and desktop toolbar targets at 28 px.
- **Do** give every shortened or icon-only control a tooltip and accessible name that carry its full meaning and shortcut.

### Don't:
- **Don't** use webfonts, uppercase labels or weights outside 400, 500 and 600 in desktop chrome.
- **Don't** use blue, amber or red as decoration, a background wash or a resting border.
- **Don't** tint text, fills or borders with a provider colour; it is a dot only.
- **Don't** add shadows outside the [shadow vocabulary](#shadow-vocabulary) or resting borders thicker than 1 px.
- **Don't** wrap the composer in a frame or a different-grey box; strips tuck under the card.
- **Don't** hide a control at narrow widths; merge, shorten or iconify it.
- **Don't** confirm Stop; the one confirmation in the composer is turning on Unattended, once per session.
- **Don't** use `faint` for text, draw a scrollbar track, or let a native scrollbar take width; scrollbars are overlay thumbs.

### Shared CSS defaults

The shared UI stylesheet requests antialiased WebKit font smoothing on the body,
including inherited text in both themes. Its base layer sets a 1.5-unit stroke
for Lucide SVGs with a stroke-width attribute of 2. Other attribute values and
higher-priority stroke utilities keep their own widths.

The shared `cn()` helper recognizes the named text sizes, shadows, tile radius
and focus outlines across all UI components and themes. Competing classes in
the same group and modifier scope resolve in argument order. The focus outline
utilities also participate in outline conflict resolution.

### Published HTML in the transcript

The Published row shows the title and size. On clients that support interactive previews, opening the row displays the page automatically once its preview area is visible. The iframe fits between 320 and 640 px and scrolls internally above that limit. Leaving the viewport stops the page. A collapsed row shows the receipt.

The iframe sets `allow=""` and requests no feature delegation. Browser defaults and inherited Permissions Policy still apply, including features whose default allowlist is `*`.

During the Tauri transition, the owner accepts two iframe risks. WKWebView exposes Tauri IPC to frames, with commands guarded by the invoke key. An iframe can navigate itself and carry data in the URL. Todo #565 tracks the Electron port, and todo #566 tracks closing both risks after the port.
