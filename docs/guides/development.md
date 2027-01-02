# Development reference

Use the relevant section when changing code, running checks, or preparing a PR. Package scripts and Cargo manifests define the available commands. Agents also follow the [agent rules](agent-rules.md), which limit what to run locally.

## Commands and validation

Run pnpm commands from the repository root unless a directory is specified. The workspace provides TypeScript 7 as `tsc`. ESLint and the UI tooling that loads TypeScript config files use the TypeScript 6 JavaScript API.

Run daemon Cargo commands inside `packages/core-rs` so rustup selects its pinned toolchain. `--manifest-path` alone does not select it. Agents put `pnpm heavy` before every build, typecheck and test command: [machine load](agent-rules.md#disk-and-machine-load).

| Task | Command |
|---|---|
| Take a turn with other heavy jobs on this machine | `pnpm heavy <command>` ([two slots](#two-slots-for-heavy-jobs)) |
| Before a release: capture the desktop boards on GitHub and commit them | `pnpm design:refresh` |
| Check `main` now | `gh workflow run main.yml` |
| Install JS dependencies | `pnpm install` |
| Build JS packages | `pnpm build` |
| Rebuild shared types after edits | `pnpm --filter @qlan-ro/mainframe-types build` |
| Typecheck shared types | `pnpm --filter @qlan-ro/mainframe-types exec tsc --noEmit` |
| Typecheck UI | `pnpm --filter @qlan-ro/mainframe-ui typecheck` |
| Run one UI test file | `pnpm --filter @qlan-ro/mainframe-ui exec vitest run <file>` |
| Check daemon workspace | `(cd packages/core-rs && cargo check --workspace)` |
| Check Tauri shell | `cargo check --manifest-path packages/app-tauri/src-tauri/Cargo.toml` |
| Run daemon tests for a crate | `(cd packages/core-rs && cargo test -p <crate>)` |
| Filter daemon tests by name | `(cd packages/core-rs && cargo test -p <crate> <test-filter>)` |
| Check the daemon gate (forbidden patterns, file-length ratchet) | `bash packages/core-rs/tools/verify-gate.sh` |
| Start desktop app | `pnpm tauri:dev` in `packages/app-tauri` |
| Mock-adapter Playwright suite (agents run it on GitHub only: [agent rules](agent-rules.md#end-to-end-tests-run-on-github)) | `pnpm test:e2e` |

The server, Codex adapter, and database crates register their shared integration tests in
`tests/integration.rs`. Add new test modules there. Declare shared helpers once in the target
root and import them through `crate::`. To run one module, use
`cargo test -p mainframe-server --test integration routes_auth::` from `packages/core-rs`.
Register a separate `[[test]]` target in the crate's manifest when tests need process isolation.

The pre-commit hook runs the daemon gate whenever a commit touches `packages/core-rs` Rust files, and the check of `main` runs it again. A Rust file may have at most 300 lines, excluding test-only code, unless `packages/core-rs/tools/file_length_ratchet.json` lists it. A listed file must measure exactly its entry, and an entry can never grow. When a change grows a listed file, move code into a sibling module; when it shrinks one, lower the entry to the size the gate reports.

Run `pnpm test` to test one package at a time with up to four Vitest workers. The UI suite covers desktop tests. Run `pnpm --filter @qlan-ro/mainframe-client-core test` for shared client behavior. Pass `--maxWorkers=2` to a package test command when sharing a busy machine.

Typecheck affected TypeScript packages after code changes. Prefer focused test files while iterating; large combined UI runs have encountered cross-file `React.act` failures. The types package has no `typecheck` script. A pnpm test run does not cover the Rust workspaces.

In Rust tests, open a new database through `mainframe_db::schema::prepare`, as `DatabaseManager::open` does. With the `test-support` feature of `mainframe-db` it copies a database that the test program migrated once, instead of running every migration again. A random value or a time that a migration stores must be renewed in `schema_test_copy.rs`, and a test there fails when it isn't.

New routes, database operations, and core behavior need behavior-focused tests. Preserve coverage thresholds. Report which checks ran and any failures; successful compilation does not establish runtime behavior.

For live branch testing, use the project's [test environment script](../../.agents/test-env.sh). Consult [Rust builds](rust-builds.md) when changing Cargo configuration or managing build artifacts.

## Two slots for heavy jobs

`pnpm heavy` runs at most one Rust and one UI job at a time, across all worktrees. It picks the slot from the words of the command and of every shell script (`.sh`) it names, directly or through another script:

| The command names | It waits for | Example |
|---|---|---|
| `cargo`, `rustc`, a program in `target/`, or a native phone build (`ios`, `android`, `xcodebuild`) | the Rust slot | `pnpm heavy cargo test -p mainframe-db` |
| `vitest`, `tsc`, `eslint`, `prettier`, `vite`, `typecheck`, `lint`, `pnpm test`, `pnpm build`, or a JavaScript package such as `@qlan-ro/mainframe-ui` or `packages/ui` | the UI slot | `pnpm heavy pnpm --filter @qlan-ro/mainframe-ui exec vitest run <file>` |
| both, the desktop app's own build (`tauri build`), neither, or a script it can't read | both slots | `pnpm heavy bash check-everything.sh` |

- Run Rust and UI steps as separate commands. A script with both holds up everybody.
- A script that starts a Rust build through another program, such as Node, must name `cargo` itself, for example in a comment.
- To go back to one queue in all worktrees at once, run `touch /tmp/mainframe-heavy-$(id -u).lock.one-queue`. Delete the file to get the second slot back. A restart of the Mac may delete it too.
- A worktree from before the second slot uses the Rust slot for every job.
- A job ends with its command. What it leaves running in its process group is stopped, and nothing it started can keep the slot.

## The check of main

Nothing runs on a pull request. [`main.yml`](../../.github/workflows/main.yml) checks `main` every three hours with the unit, daemon, shell, design and end-to-end suites, side by side. The speed tests run at night, and the Mac helper's tests only when they are needed (see below). [`suites.yml`](../../.github/workflows/suites.yml) lists them, and a release runs the same list on its own commit.

- A scheduled run stops at once when the newest commit was already checked. `gh workflow run main.yml` checks it again.
- The result is the commit status `Main check`. A cancelled run leaves none, so the next one checks the commit.
- While `main` fails, one issue, "The full check of main fails", names the failed jobs and every merge since the last green run. It closes when `main` is green again.
- GitHub runs 20 jobs of this repository at once, so short suites share a job and every suite in it runs even when one before it failed. Put a new short suite into such a job.
- The Mac helper's tests run only when `packages/computer-use-helper` or `computer-helper.yml` changed since the last green check. Otherwise the summary of the run says that they did not run.
- Stale desktop boards do not fail it. The summary then says "Boards need a refresh before the release". A release [stops until they are fresh](../DEVELOPER-GUIDE.md#releasing).
- [`nightly.yml`](../../.github/workflows/nightly.yml) runs the speed tests and the Mac helper's tests every night, whether anything changed or not. It has its own status, `Nightly check`, and its own issue. Start it by hand with `gh workflow run nightly.yml`.
- A test that fails now and then counts as a failure. Fix it. Rerunning the failed jobs only updates the status and the issue.

## Backend boundaries

- The daemon uses Rust, axum, rusqlite, and tracing. Shared TypeScript interfaces belong in `packages/types`; client-side pure logic must remain usable by the client. Use [architecture](../ARCHITECTURE.md) for ownership decisions.
- For programmatic command execution, pass the executable and arguments separately. Never interpolate untrusted input into shell commands.
- Validate paths, identifiers, and request/message payloads at their input boundary using the owning module's validation. Preserve confinement and identifier restrictions when refactoring.
- Handle failures explicitly through the module's logging/error path; do not silently swallow errors. Keep blocking work off async execution threads using the module's existing pattern.
- Parse persisted JSON through the module's typed/error-handled conversion rather than assuming stored contents are valid.

## Logging

Use snake_case for structured tracing fields.
Record Display errors as `error = %err` and Debug errors as `error = ?err`.
Include `chat_id` on every chat-scoped log.
Keep message text free of hand-written module or component prefixes.
Use tracing's default module-path target; omit `target:` and `module =`.
Create one `info_span!("adapter_session", adapter, session_id)` per adapter session.
Instrument asynchronous session work with that span; do not hold an entered guard across await.
Use stable event messages and put changing values in structured fields.

## PRs and package boundaries

Every PR needs an appropriate changeset. Create or update one with `pnpm changeset`; use `pnpm changeset --empty` for changes without a changelog entry. Reuse an existing suitable changeset rather than adding one per commit. Keep hooks and CI checks enabled.

`packages/mobile` is an Expo app in the pnpm workspace. Run `pnpm build:types`, then `pnpm --filter @qlan-ro/mainframe-mobile typecheck` and `pnpm --filter @qlan-ro/mainframe-mobile test`. See the [mobile README](../../packages/mobile/README.md) for native builds and snapshot provenance.

If your checkout still uses the mobile submodule, follow the [mobile migration steps](../../packages/mobile/README.md#migrate-an-existing-submodule-checkout) before updating. Open the guide from the snapshot branch in GitHub while your working checkout still points at the submodule. Move the complete submodule outside the repository and verify the backup before deinitializing or pulling. Preserve dirty, untracked, and ignored files, including local signing credentials and IPAs.
