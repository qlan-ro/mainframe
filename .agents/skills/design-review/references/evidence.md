# Evidence and coverage

Use the repository's existing dependencies and headless Chromium. The [evidence script](../scripts/evidence.mjs) renders static light boards locally with page scripts and network requests disabled. It starts no app or test suite. For other themes, supplied screenshots or nonstandard boards, use a local PNG. If rendering isn't available, use existing images directly and identify missing cuts.

## Prepare a review

Run from the worktree root. Keep pictures, notes, paths and judgments in a private directory outside the checkout. Never put personal filenames or chat contents in public artifacts.

```sh
S=.agents/skills/design-review/scripts
T=$(mktemp -d)
printf '%s\n' '[{"id":"A","board":"Workspace-Run","state":"run-console"}]' > "$T/plan.json"
node "$S/evidence.mjs" "$T/plan.json" "$T/overview"
```

Find exact names in `design/canvas/project/<board>.dc.html`. Use the `data-state` of a `.dcb-crop`, or a full-window `data-mf-frag` on older boards. The renderer expands a clipped desktop frame to its original viewport. Verify that it contains the whole window. A standalone example may still omit its surrounding screen. Captured markup can differ from a fresh build. Discard invalid renders. For a PNG replace both `board` and `state` with `"png":"/absolute/path/to/file.png"`.

Use the full image to select targets. Replace the example plan with your own JSON array. Use unique short alphanumeric IDs. Each box is [left, top, width, height] in original image pixels. A context must contain the complete component, plus adjacent material. A region can include many targets. Specify a shared region just once, with its first target.

```json
[
  {
    "id": "B",
    "board": "Workspace-Run",
    "state": "run-console",
    "targets": [
      {
        "id": "1",
        "component": [881, 4, 138, 39],
        "context": [724, 0, 716, 146],
        "region": [878, 0, 562, 900]
      }
    ]
  }
]
```

```sh
node "$S/evidence.mjs" "$T/plan.json" "$T/views"
node "$S/coverage.mjs" "$T/views/index.json" > "$T/verdicts.json"
```

Always choose a new output directory. Failed runs may leave partial images. Only use a set with a finished index. The index records IDs, source, image dimensions, boxes and image hashes. Check every crop. When an image is too small to reveal the target's complete role, recut it before review. Use the same input PNG for all views when rendering could vary.

## Coverage

Give reviewers only their assigned images. Fill the verdict field in each generated entry. Preserve the image hash. A recut requires a new verdict. Overview images without targets cannot count as completed reviews. Map every full window to product, window and system. Map each cut to its role. A cross-screen observation can cover several windows only if it addresses them. A clean component verdict still needs an observed strength. For example, `keep B-1 The label stays readable beside both controls`. Use `finding <specific evidence>` for an issue or `gap <missing evidence>` for anything unverified.

```sh
node "$S/coverage.mjs" "$T/views/index.json" "$T/verdicts.json"
```

The [coverage check](../scripts/coverage.mjs) fails on missing, extra or unfinished entries. It checks bookkeeping. Read every underlying verdict before counting coverage. Report gaps without forcing a pass. Track unrendered tasks, widths, states and interaction checks separately from the static ledger.

For a new benchmark use the [pilot procedure](../benchmark/results.md) only after the independent reviewers have completed their passes. Keep the example and scores out of their inputs.
