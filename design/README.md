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

## A PR that changes UI

1. Identify affected boards before editing. For product boards, arrange [authorised capture](../docs/guides/agent-rules.md#end-to-end-tests-run-on-github) on the PR branch. The [capture tool](canvas/capture/README.md) runs its own isolated mock instance. Use the [generator](#regenerating-the-other-boards) for Foundations tokens.
2. Capture the changed states after implementation. If local capture is unavailable, identify the stale boards in the PR and arrange authorised capture on the same branch before merge. Never patch product board markup or change the spec to pass coverage.
3. Update the brief only when the area's behaviour or purpose changes. Replace implemented proposals with the corresponding product captures. Keep unfinished proposals on Proposals.
4. Name changed boards in the PR. Check the [rendered evidence](../docs/guides/agent-rules.md#evidence) separately. A brief edit can satisfy CI even with stale boards. Areas without briefs, including Tasks and Automations, require a board change for coverage.

CI runs `node design/tools/check.mjs --base origin/main`:

- **Canvas:** every board in `canvas.json` has a file, nothing is orphaned, `order` lists every board once, every board sits on its area's page, and every named brief exists. No board, brief (`packages/ui/.impeccable`), spec or prototype, nor `DESIGN.md` or this file, holds a local path (a home or temp directory, encoded ones too; `canvas/lib/local-paths.json` lists the shapes): this repository is public, so write `~/projects/…`. Private project names cannot be checked for; leave them out.
- **Coverage:** every area whose UI code changed (configured visual extensions and `visualDependencies`, subject to `ignore`, including moves and deletions) also adds or edits one of its own boards or its brief. A proposal board or a deleted board does not count.

A PR with no visible change (a refactor, a performance fix) carries the `design: none` label, which skips the coverage check.

## Publishing

The hosted canvas is published by hand from `main` after a merge. Read the hosted `project/canvas.json` first. If it differs from `main` (boards moved or edited in the editor), bring that change back in a PR before publishing over it.

## Adding a proposal

Add the proposal artboard under `canvas/project/` and register it on the Proposals page in `canvas.json`. Run the Design check before opening the PR. Record the decision with the proposal. Update the current specification when it ships.

## Regenerating the other boards

```bash
bash design/canvas/capture/run.sh <area>          # product boards, from an isolated mock-mode app (canvas/capture/README.md)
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

With `--base`, the checker selects areas whose UI files or configured visual dependencies changed. Shared foundation changes select all capture areas. Omit it when the directory contains captures for every area. The report lists changed boards and the names of their available capture images. It lists excluded boards, boards outside the selected areas, and missing fresh boards and empty committed or fresh captures under **Not checked**. Missing boards or empty captures for boards in scope also fail the check. The committed coverage manifest is `tools/drift-unchecked.json`. New static states whose committed boards lack matching capture markup stay unchecked until their captures are committed and their manifest entries removed.

The GitHub workflow is manual and optional. Once the owner approves running the daemon and Chromium on GitHub, set the repository Actions variable `DESIGN_DRIFT_ENABLED` to `1`. Dispatch **Design drift** on the branch under review and select its comparison ref. The workflow uploads the captured boards and both sets of rendered PNGs as the `design-capture` artifact.
