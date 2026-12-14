# changelog-watch: codex rust-v0.177.3 → rust-v0.177.4 (2026-12-14)

Entries seen: 1 · risks: 0 · opportunities: 0 · relevant, no action: 1 · dropped as irrelevant: 0

**The release notes are empty.** rust-v0.177.4 (stable, published 2026-12-12) has only a compare link, so I classified it from `compare/rust-v0.177.3...rust-v0.177.4`. It has two commits: #67501 and the version bump in `codex-rs/Cargo.toml`. The bump is not an entry. No stable release falls between the two tags: the `rust-v0.17*` tags after rust-v0.177.3 are rust-v0.177.4 and alphas of 0.178.0 and 0.179.0, and state excludes prereleases.

**Schema check.** The compare touches no file under `codex-rs/app-server-protocol`, so the generated v2 schemas, `ServerNotification`, `ClientRequest` and `ServerRequest` are the same at both tags. No state migration was added, and the release changes no model catalog.

## Compatibility risks

None.

## Adoption opportunities

None.

## Relevant, no action

- "Stop inheriting the source turn's access program for composer predictions" (rust-v0.177.4, #67501) — CODEX-RPC-03: the PR removes the `composer_predictions` branch of `thread/sample` and the `prediction_source` fallback in `turn_context.rs`. Only that `thread/sample` branch set the fallback, and Mainframe never calls `thread/sample`. A `turn/start` keeps taking its access program from its own options, and its params are unchanged.

## Unannounced surface changes

Not applicable. Codex ships as a compiled binary, so this tool has no `binary` entry.
