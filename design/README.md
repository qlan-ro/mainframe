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
| `redesign/` | Window redesign history, including `DECISIONS.md` and the original prototype. |
| `tools/check.mjs` | The CI check. |
| `../packages/ui/.impeccable/surfaces/` | Area-specific interaction constraints. Keep the target metadata when editing. Read the Markdown directly. Impeccable is optional. |

## Areas

Look up the changed path in [areas.json](areas.json). The longest prefix selects the area, canvas page, board prefixes and optional brief. For example, `features/chat/composer/` belongs to Composer and most other chat code belongs to Transcript. The same rule assigns boards. Foundations uses [DESIGN.md](../DESIGN.md) as its brief.

Use the current visual rules in DESIGN.md and the relevant brief for interactions. Check shipped behaviour in code. Keep unbuilt work on Proposals. The redesign log explains earlier choices.

## Shared components

Define a desktop component once in `packages/ui`. Every product board uses the running component, either in the app or in a [component example](canvas/capture/components/). Recipes choose content, props, states and crops. A design change belongs in the shared component. Independent versions belong on Proposals.

The canvas reads exported HTML. After a change to desktop UI source, `pnpm pr:check` captures it again on GitHub and commits the result. `pnpm design:refresh` does only that. This refreshes every desktop board, including other areas that embed the component. Editing an exported instance directly does not update the component.

## A PR that changes UI

1. Identify affected boards before editing. Product boards come from the [capture tool](canvas/capture/README.md), which runs its own isolated mock instance. Use the [generator](#regenerating-the-other-boards) for Foundations tokens.
2. Add missing states to the recipes and commit them. `pnpm pr:check` then [refreshes the desktop boards](#refreshing-the-desktop-boards). Look at the changed boards before you push. Never patch product board markup or change the spec to pass coverage.
3. Update the brief only when the area's behaviour or purpose changes. Replace implemented proposals with the corresponding product captures. Keep unfinished proposals on Proposals.
4. Name changed boards in the PR. Check the [rendered evidence](../docs/guides/agent-rules.md#evidence) separately. Check the changed component both alone and in the surrounding screen. CI cannot tell when a new state needs an example.

`pnpm pr:check` includes this check. To run it alone after `pnpm install`, use `node design/tools/check.mjs --base origin/main`.

- **Canvas:** every board in `canvas.json` has a file, nothing is orphaned, `order` lists every board once, every board sits on its area's page, and every named brief exists. No board, brief (`packages/ui/.impeccable`), spec or prototype, nor `DESIGN.md` or this file, holds a local path (a home or temp directory, encoded ones too; `canvas/lib/local-paths.json` lists the shapes): this repository is public, so write `~/projects/…`. Private project names cannot be checked for; leave them out.
- **Freshness.** A full capture writes `canvas/desktop-capture.json`. It records the tracked desktop sources and assets, shared client and type sources, type fixtures, UI build configuration, capture recipes, Tauri test helpers, all mock recordings and generator inputs. A package version bump alone leaves its hash unchanged. The lockfile check follows direct and transitive dependencies of UI, client-core, types and the capture harness. A change confined to mobile dependencies needs no desktop refresh. Each board has its own output hash, so an input change alone leaves unchanged board HTML intact. Stage new source files before capture. Changing a brief, copying HTML between boards or refreshing only one area leaves the check red. The map is editorial. The token board follows the front matter in DESIGN.md. Three phone references are frozen until they have native capture recipes. The check does not cover phone parity, the Rust mock daemon or other inputs outside this list.
- **Coverage:** every area whose UI code changed (configured visual extensions and `visualDependencies`, subject to `ignore`, including moves and deletions) also adds or edits one of its own boards or its brief. A proposal board or a deleted board does not count.

A PR with no visible change (a refactor, a performance fix) carries the `design: none` label, which skips only area coverage. The freshness check still runs, including for nonvisual edits to fingerprinted files.

## Refreshing the desktop boards

`pnpm design:refresh` captures the boards of the committed branch on GitHub and commits them to it. It pushes the commit to a temporary `design-refresh/<branch>`, runs `design-drift.yml` there, checks that the result belongs to this commit, applies it, runs the design check and deletes the temporary branch, also after a failure. If it stops before GitHub is done, run it again and it continues the same capture.

The workflow builds the UI and the daemon once and captures the areas in parallel. A daemon already built for the same Rust source is reused. Boards read the same from run to run: the daemon starts at a fixed time shortly before the page's fixed clock, ids that change per run are dropped or numbered per state, and a state is read once the window has stopped changing. Each board keeps only the CSS its markup can use, so a new class in one feature leaves the other boards as they were. A changed board therefore shows a real change. A new area needs a place in the workflow's `areas` list, or the refresh fails.

The workflow requires the repository Actions variable `DESIGN_DRIFT_ENABLED` set to `1`.

## Publishing

The hosted canvas is published by hand from `main` after a merge. Read the hosted `project/canvas.json` first. If it differs from `main` (boards moved or edited in the editor), bring that change back in a PR before publishing over it.

## Adding a proposal

Add the proposal artboard under `canvas/project/` and register it on the Proposals page in `canvas.json`. Run the Design check before opening the PR. Record the decision with the proposal. Update the current specification when it ships.

## Regenerating the other boards

```bash
bash design/canvas/capture/run.sh all             # desktop boards, from an isolated mock-mode app (canvas/capture/README.md)
python3 design/canvas/foundations/build.py        # Foundations-Tokens, from DESIGN.md
node design/canvas/proposals/model-picker/build.mjs  # Proposal-ModelPicker-MobileSheet, the unbuilt phone sheet
node design/canvas/proposals/projects-collab/build.mjs  # Proposal-ProjectsBotsArtifacts, two Mainframe apps on one simulated Cloud
```

## Checking board drift

The Design check above validates the source and looks for board or brief edits. The separate drift check compares fresh captures against the committed boards. It checks each captured state's element text and its placement, hierarchy, control values, and crop geometry. It compares decoded pixels when both directories contain a same-named PNG. Pixel comparison requires ImageMagick. Local runs need matching PNGs to detect pixel-only changes. The dispatch workflow renders the committed and fresh board HTML in Chromium in both themes and supplies paired images to ImageMagick. It renders embedded styles and data assets with external requests disabled.

Set `CAPTURE_OUTPUT` to an absolute directory when running `canvas/capture/run.sh` to collect boards and screenshots there. Then run:

```bash
node design/tools/drift.mjs "$CAPTURE_OUTPUT" --base origin/main
```

With `--base`, a change to desktop UI inputs or a configured visual dependency selects every capture area. Omit it when the directory contains captures for every area. The report lists changed boards and the names of their available capture images. It lists excluded boards, boards outside the selected areas, and missing fresh boards and empty committed or fresh captures under **Not checked**. Missing boards or empty captures for boards in scope also fail the check. The report reads native phone references from `tools/reference-boards.json` and skips the map and token boards listed in `tools/drift-unchecked.json`. Keep new product states in capture recipes.

The comparison is manual and optional. Choose **Actions → Design drift → Run workflow**, leave **refresh** unchecked and select a comparison ref. The workflow uploads the captured boards and both sets of rendered PNGs as the `design-capture` artifact.
