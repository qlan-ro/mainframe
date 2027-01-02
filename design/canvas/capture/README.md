# Product-board capture

Redraws an area's product boards from an app the tool starts itself: the real UI against the Rust daemon in mock mode, started by the e2e harness (`packages/e2e`). It never touches the installed Mainframe. Product boards are never drawn by hand.

Before a release, `pnpm design:refresh` runs this on GitHub and commits the boards. An ordinary PR does not refresh them. Locally:

```bash
bash design/canvas/capture/run.sh all                   # refresh every desktop board
bash design/canvas/capture/run.sh shell                 # every board of the area
bash design/canvas/capture/run.sh shell Shell-TitleBar  # only these boards
CAPTURE_SKIP_BUILD=1 bash design/canvas/capture/run.sh shell  # reuse the UI bundle of the last run
```

Stage new source files before capture. Use individual areas and boards with `CAPTURE_OUTPUT` to preview a recipe. Only a full capture writes the input and output hashes in `../desktop-capture.json`. The full command rebuilds the shared types before building the UI once, collects all areas before writing the canvas and checks the result. A partial refresh after a shared UI change leaves the other boards stale, and the final check says so. The bundle can only be reused while the UI fingerprint matches.

Each state's DOM is written into `design/canvas/project/<Board>.dc.html` with the app's built CSS in the board's helmet. The board's entry in `canvas.json` keeps its place and page; only its size and title follow the capture, and a new board lands below the others on its page. The script warns when a board has grown into a neighbour.

## Prerequisites

- `pnpm install` at the repo root, `pnpm --filter @qlan-ro/mainframe-e2e exec playwright install chromium`, python3.
- The Rust daemon. The harness looks in `packages/core-rs/target/{release,debug}` and builds a release binary when neither exists. `MF_E2E_RUST_DAEMON_PATH` points it at any other `mainframe-daemon`, for example the one inside an installed Mainframe.app; it must speak this branch's API.

A run is isolated. It uses ports 31516 (daemon) and 4399 (UI) of its own, a fresh data dir per group with no `config.json` (so no tunnel starts), projects of its own, and an empty HOME and a minimal environment for the daemon (`isolation.mts`), so no skill, agent, session, account or token of the machine reaches a board. `write_board` in `../lib/boards.py`, which every board builder uses, refuses a board that holds a local path, the user name or the host name; `../lib/local-paths.json` says what a local path looks like. All of it lives in the ignored `design/canvas/capture/.work/`, which the next run clears.

## Files

| File | What it does |
| --- | --- |
| `areas/<area>.mts` | The area's boards and states. The file name is the area id in `design/areas.json`. |
| `seed.mts` | Realistic projects and sessions, network stubs, small page helpers. |
| `capture.spec.mts` | Starts the app per group, walks the states, writes `.work/<area>.json`, and saves a screenshot of each state there for comparison. |
| `cloud-seed.mts` | A signed-in person and one shared project, answered in the browser. `run.sh` builds the UI with a Cloud address nothing listens on. |
| `isolation.mts` | The run's work dir, and the data dir and HOME a group's daemon gets. |
| `settled.mts` | Waits until the window stops changing before a state is read. |
| `daemon-at-capture-time.sh` | Starts the daemon at the capture's time instead of the real one. |
| `serialise.mts` | Runs in the page: turns the window into static HTML. |
| `build.py` | Lays the frames out, embeds the CSS, writes the board and `canvas.json`. |
| `../lib/boards.py` | The page shape and board chrome, shared with `../foundations/`. |

## Reusing a component

Use the app screen wherever possible. For an isolated example, mount the production React component with fixture props in `components/examples.tsx` and register the states in `components/boards.mts`. Share scenarios across areas when they show the same interaction.

For a clickable flow use `addFlow` from `areas/groups/navigation.mts`. Give each state a stable identifier and a `links` map from selectors in that state to destination identifiers. The exporter attaches navigation to the captured controls. The canvas View property also selects a state.

## Adding a state

A group is one running app: a `launch` (the recording to replay, as in the specs), `before` (stubs, before the page loads), `seed` (projects and sessions) and its states in order. A state's `setup` takes the page from the previous state to this one with the helpers the specs use (`packages/e2e/helpers/tauri`).

```ts
{
  id: 'more-menu',
  caption: '**More.** Automations and the Setup Advisor open from here.',
  crop: [0, 0, 720, 240],     // or a test id, or nothing for the whole window
  setup: async ({ page }) => {
    await escape(page);       // close what the previous state opened
    await page.getByTestId('title-bar-more').click();
    await page.getByTestId('title-bar-more-menu').waitFor();
  },
},
```

- **Light and dark.** A frame follows the board's Theme tweak, because the theme is CSS alone. Set `theme: 'dark'` to pin one, for example where code is highlighted with inline colours.
- **Hover and focus** are kept: the elements hovered or focused at capture carry `data-dcb-*` attributes the CSS answers to. Leave the pointer where it belongs, or `parkPointer(page)`, which also keeps the window without focus until the recipe next clicks or types.
- **States the mock daemon has no source for** (plan usage, failing routes): `stub` and `fail` in `seed.mts` answer the request in the browser.
- Give a state that animates in a longer `wait`.

When a state fails, `.work/failed.png` shows the page as it was.

## Rules the serialiser keeps

- Whitespace-only text is dropped beside blocks and in flex or grid boxes, and pinned with a zero-width space elsewhere; the canvas runtime drops bare whitespace.
- Every scrolled area's offset is pinned into the clone, and sticky elements become relative at the offset they had.
- Inputs, textareas and checkboxes keep their values. Images are inlined, canvases become images.
- It reads the whole body, so menus, tooltips, dialogs and the scrollbar thumb outside `#root` are included.
- It works on a clone and never edits the page, so React carries on to the next state.
- Board chrome classes start with `dcb-` and cannot meet an app class. App rules for `:root`, `html`, `body`, `100vh` and `100vw` move onto the frame.
- A board carries only the rules whose classes stand in its markup (`design/canvas/lib/used_css.py`), one per line.

## Checking a board

```bash
node design/canvas/proposals/shot.cjs design/canvas/project/Shell-Window.dc.html light   # and dark
```

This renders the board in the canvas runtime (`design/canvas/proposals/render/support.js`, see `design/README.md`). Compare it with `.work/<Board>.<state>.png`.

The capture clock uses a fixed UTC instant. The page reports macOS, so shortcuts read the same from a Linux run. On Linux with `faketime` installed, as in the workflow, the daemon's clock starts five minutes earlier. Without it the daemon keeps the real time, and boards show it. Browser-generated UUIDs use a per-group seed, project IDs derive from fixture paths, and seeded Git commits use fixed dates. The serialiser drops the daemon's random ids. See the [design drift check](../../README.md#checking-board-drift) for comparison commands and the list of excluded boards.

## Known limits

- Mock sessions: provider marks and model names are the mock adapter's placeholders, and turns come from `packages/e2e/fixtures/recordings`.
- Scroll-driven edge fades (`scroll-fade-*`) are not drawn, because animations are off in a frame.
- A frame is static HTML at one window size: media queries see the canvas's width, not the frame's. Container queries are right.
