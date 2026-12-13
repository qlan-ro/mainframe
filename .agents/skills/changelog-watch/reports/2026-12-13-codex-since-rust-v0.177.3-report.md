# changelog-watch: codex rust-v0.177.3 → rust-v0.177.4 (2026-12-13)

Entries seen: 2 · risks: 0 · opportunities: 0 · relevant, no action: 1 · dropped as irrelevant: 1

**How the entries were counted.** The rust-v0.177.4 release body is empty apart from the compare link, so I classified the two commits in `compare/rust-v0.177.3...rust-v0.177.4` instead. No file under `codex-rs/app-server-protocol/` changed, so the generated schemas are unchanged.

## Compatibility risks

None.

## Adoption opportunities

None.

## Relevant, no action

- "Stop inheriting the source turn's access program for composer predictions (#67501)" (rust-v0.177.4, 3700437a8) — CODEX-RPC-*: it removes the `composer_predictions` branch of `thread/sample` (`app-server/src/thread_sample.rs`) and the prediction-source validation in `core/src/client.rs`. Mainframe's Codex adapter never calls `thread/sample`, and no request or notification shape changed.

Dropped: the workspace version bump to 0.177.4 (50c90d2e9).
