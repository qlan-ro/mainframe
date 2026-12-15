# changelog-watch: codex rust-v0.177.3 → rust-v0.177.4 (2026-12-15)

Entries seen: 1 · risks: 0 · opportunities: 0 · relevant, no action: 0 · dropped as irrelevant: 1

The rust-v0.177.4 release notes have no entries, only a compare link. `gh api repos/openai/codex/compare/rust-v0.177.3...rust-v0.177.4` shows two commits: the version bump and "Stop inheriting the source turn's access program for composer predictions (#67501)". That commit is the one classified entry.

It changes `codex-rs/app-server/src/thread_sample.rs`, its tests, and the session and turn-context code in `codex-rs/core`. It touches no file under `app-server-protocol` and no state migration. Composer predictions are served by `thread/sample`, which Mainframe doesn't call (see the 2026-12-12 report). No checklist row names that surface, so the entry is dropped.

## No relevant changes

Nothing in rust-v0.177.4 touches a CODEX checklist row.
