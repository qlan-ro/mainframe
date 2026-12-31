# Development reference

Use the relevant section when changing code, running checks, or preparing a PR. Package scripts and Cargo manifests define the available commands. Agents also follow the [agent rules](agent-rules.md), which limit what to run locally.

## Commands and validation

Run pnpm commands from the repository root unless a directory is specified. The workspace provides TypeScript 7 as `tsc`. ESLint and the UI tooling that loads TypeScript config files use the TypeScript 6 JavaScript API.

Run daemon Cargo commands inside `packages/core-rs` so rustup selects its pinned toolchain. `--manifest-path` alone does not select it. Agents put `pnpm heavy` before every build, typecheck and test command: [machine load](agent-rules.md#disk-and-machine-load).

| Task | Command |
|---|---|
| Check a PR before pushing it | `pnpm pr:check` |
| Run one heavy job at a time on this machine | `pnpm heavy <command>` |
| Capture the desktop boards on GitHub and commit them | `pnpm design:refresh` |
| Report how often PRs pass CI on the first attempt | `pnpm ci:first-attempt --days 14` |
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

The pre-commit hook runs the daemon gate whenever a commit touches `packages/core-rs` Rust files, and the daemon job in `pr.yml` runs it on every pull request. A Rust file may have at most 300 lines, excluding test-only code, unless `packages/core-rs/tools/file_length_ratchet.json` lists it. A listed file must measure exactly its entry, and an entry can never grow. When a change grows a listed file, move code into a sibling module; when it shrinks one, lower the entry to the size the gate reports.

Run `pnpm test` to test one package at a time with up to four Vitest workers. The UI suite covers desktop tests. Run `pnpm --filter @qlan-ro/mainframe-client-core test` for shared client behavior. Pass `--maxWorkers=2` to a package test command when sharing a busy machine.

Typecheck affected TypeScript packages after code changes. Prefer focused test files while iterating; large combined UI runs have encountered cross-file `React.act` failures. The types package has no `typecheck` script. A pnpm test run does not cover the Rust workspaces.

New routes, database operations, and core behavior need behavior-focused tests. Preserve coverage thresholds. Report which checks ran and any failures; successful compilation does not establish runtime behavior.

For live branch testing, use the project's [test environment script](../../.agents/test-env.sh). Consult [Rust builds](rust-builds.md) when changing Cargo configuration or managing build artifacts.

## Checking a PR

`pnpm pr:check` compares the committed branch with where it left its base, `origin/main` unless `--base` or an open PR says otherwise. The areas come from `.github/scripts/ci-areas.mjs`, which GitHub uses too. `scripts/pr-check/checks.mjs` lists what runs per area.

1. The quick checks run first: changeset, lockfile, Prettier, daemon format and gate, workflow and design tests, and the design check. Stale desktop boards do not fail it. A quick check that takes ten minutes is stopped and fails.
2. Typechecks, ESLint on changed files and Clippy follow.
3. Affected tests come next. For TypeScript these are the tests that import a changed file, at most the 120 closest per package, and every test of the package that reads files from disk. For Rust these are the changed crates and their direct users. The server and daemon crates run only when they change themselves, and a crate with more than five direct users runs alone. The end of the output names the affected crates and counts the affected test files that did not run.
4. When all of that passed and desktop boards are stale, GitHub captures them. The check commits them and runs the design tests and the design check again.

A stage reports all its failures, and the next one starts only when it passed. The second and third stage each wait once for their turn on the machine and then hold it. Passes are kept in `pr-check.json` in the shared Git directory. A check runs again when a file of its areas changes, so rewording a commit or refreshing boards repeats only the design tests and the design check. Logs are in `pr-check/` in the worktree's Git directory.

Pass `--no-visible-change` for a UI change nobody can see. An open PR's `design: none` label does the same. The PR needs the label either way, because GitHub reads only that.

`pnpm ci:first-attempt` counts the PR heads that passed the required checks without a rerun and ranks what broke the others. A workflow writes the same report to its summary every Monday.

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
