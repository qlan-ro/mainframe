# Design

Mainframe's design source lives here. The hosted [Mainframe App canvas](https://claude.ai/artifact/GxH1152i4cHJ87B8m1pKgC) is a published copy of `main`.

## Layout

| Path | What it is |
| --- | --- |
| `areas.json` | The area map. Each UI area owns code paths, one canvas page, the boards on that page and, when it has one, a surface brief. |
| `canvas/project/` | The canvas source as it is published: `canvas.json` (pages, frames, notes) and one `.dc.html` per board. `ds/` is the installed Mainframe design system. |
| `canvas/capture/` | The product-board capture tool: one command redraws an area's boards from an isolated instance of the app that the tool starts itself. See its README. |
| `canvas/foundations/` | The generator for `Foundations-Tokens`, from the tokens in `../DESIGN.md`. |
| `canvas/lib/` | What the board builders share: the page shape, and the one check every board passes before it is written. |
| `redesign/` | The window redesign: `DECISIONS.md` and the clickable `prototype/index.html`. |
| `tools/check.mjs` | The CI check. |
| `../packages/ui/.impeccable/surfaces/` | Impeccable surface briefs (the six redesign areas): purpose, direction and constraints. Written with `impeccable surface-brief write <target> <body>`. |

## Areas

One canvas page per area. A board belongs to the area whose board prefix matches its name, and a file belongs to the area whose code path matches it. The longest match wins in both cases, so `features/chat/composer/` belongs to Composer and the rest of `features/chat/` to Transcript.

| Area | Page | Boards | Brief |
| --- | --- | --- | --- |
| Foundations | `foundations` | `Foundations-*` | `DESIGN.md` (repo root) |
| Shell & title bar | `shell` | `Shell-TitleBar`, `Shell-Window`, `Shell-States`, `Shell-Flow` | `src-layout-titlebar-tsx.md` |
| Sidebar | `sidebar` | `Shell-Sidebar*` | `src-features-sessions.md` |
| Composer & gates | `composer` | `Chat-Composer*` | `src-features-chat-composer.md` |
| Transcript | `transcript` | `Chat-Thread`, `Chat-Window`, `Chat-States` | `src-features-chat-thread.md` |
| Session panel | `session-panel` | `Chat-SessionPanel*`, `Workspace-SessionPanel` | `src-features-session-panel.md` |
| Workspace | `workspace` | `Workspace-*`, `Chat-SideChat` | `src-layout-surfaces-workspacesurface-tsx.md` |
| Settings & dialogs | `settings` | `Settings-*` | `src-features-settings.md` |
| Automations | `automations` | `Automations-*` | none |
| Tasks | `tasks` | `Tasks-*` | none |

The `overview` page holds the map board (`Main`). The `proposals` page holds upcoming designs. Foundations is the visual system: shared primitives, theme and shared feature pieces (`components/ui`, `styles`, `features/shared`). Its brief is `DESIGN.md`, so a change there counts as that area's design file.

## A PR that changes UI

1. Change the code.
2. Update the area's boards. Product boards are captured with `canvas/capture/`, never drawn by hand. The tool starts its own app in mock mode on its own ports and data directory. It never uses the installed Mainframe or one that is already running. It runs on the e2e harness, so an agent captures locally only when its brief allows it ([agent rules](../docs/guides/agent-rules.md#end-to-end-tests-run-on-github)). When you cannot capture, leave the boards as they are and name the stale ones in the PR. Do not edit board markup, or a row in `redesign/DECISIONS.md`, by hand to match the code. If the area's purpose or direction changed, update its surface brief too.
3. If the PR builds something from Proposals, move that work to the area page and remove the proposal boards it replaces. Keep whatever is not built yet. Mark the decisions it implements in `redesign/DECISIONS.md`.
4. Name the changed boards in the PR description.

CI runs `node design/tools/check.mjs --base origin/main`:

- **Canvas:** every board in `canvas.json` has a file, nothing is orphaned, `order` lists every board once, every board sits on its area's page, and every named brief exists. No board, brief (`packages/ui/.impeccable`), spec or prototype, nor `DESIGN.md` or this file, holds a local path (a home or temp directory, encoded ones too; `canvas/lib/local-paths.json` lists the shapes): this repository is public, so write `~/projects/…`. Private project names cannot be checked for; leave them out.
- **Coverage:** every area whose UI code changed (`.tsx` and `.css` files, tests and stories excluded; moves and deletions count) also adds or edits one of its own boards or its brief. A proposal board or a deleted board does not count.

A PR with no visible change (a refactor, a performance fix) carries the `design: none` label, which skips the coverage check.

## Publishing

The hosted canvas is published by hand from `main` after a merge. Read the hosted `project/canvas.json` first. If it differs from `main` (boards moved or edited in the editor), bring that change back in a PR before publishing over it.

## Adding a proposal

Add the proposal artboard under `canvas/project/` and register it on the Proposals page in `canvas.json`. Run the Design check before opening the PR. Keep approved decisions in `redesign/DECISIONS.md`.

## Regenerating the other boards

```bash
bash design/canvas/capture/run.sh <area>          # product boards, from an isolated mock-mode app (canvas/capture/README.md)
python3 design/canvas/foundations/build.py        # Foundations-Tokens, from DESIGN.md
```

## Checking board drift

The Design check above validates the source and looks for board or brief edits. The separate drift check compares fresh captures against the committed boards. It checks each captured state's element text and its placement, hierarchy, control values, and crop geometry. It compares decoded pixels when both directories contain a same-named PNG. Pixel comparison requires ImageMagick. Local runs need matching PNGs to detect pixel-only changes. The dispatch workflow renders the committed and fresh board HTML in Chromium in both themes and supplies paired images to ImageMagick. It renders embedded styles and data assets with external requests disabled.

Set `CAPTURE_OUTPUT` to an absolute directory when running `canvas/capture/run.sh` to collect boards and screenshots there. Then run:

```bash
node design/tools/drift.mjs "$CAPTURE_OUTPUT" --base origin/main
```

With `--base`, the checker selects areas whose UI files or configured visual dependencies changed. Shared foundation changes select all capture areas. Omit it when the directory contains captures for every area. The report lists changed boards and the names of their available capture images. It lists excluded boards, boards outside the selected areas, and missing fresh boards and empty committed or fresh captures under **Not checked**. Missing boards or empty captures for boards in scope also fail the check. The committed coverage manifest is `tools/drift-unchecked.json`. New static states whose committed boards lack matching capture markup stay unchecked until their captures are committed and their manifest entries removed.

The GitHub workflow is manual and optional. Once the owner approves running the daemon and Chromium on GitHub, set the repository Actions variable `DESIGN_DRIFT_ENABLED` to `1`. Dispatch **Design drift** on the branch under review and select its comparison ref. The workflow uploads the captured boards and both sets of rendered PNGs as the `design-capture` artifact.
