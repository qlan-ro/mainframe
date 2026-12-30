# changelog-watch: claude 2.1.356 → 2.1.357 (2026-12-24)

Entries seen: 1 · risks: 0 · opportunities: 0 · relevant, no action: 0 · dropped as irrelevant: 1

The only entry is "Bug fixes and reliability improvements", which names no surface. The installed CLI is 2.1.354, and 2.1.357 wasn't run. Codex is current at rust-v0.180.0, so it has no report today.

## No relevant changes

The changelog has nothing to classify. Because the entry says so little, the build comparison below is the main evidence.

## Unannounced surface changes

`binary-diff.mjs --from 2.1.356 --to 2.1.357` reported 0 changes. That result can't be relied on: the extractor misses strings in recent builds, as the 2026-12-23 report explains. I compared the bytes of both darwin-arm64 bundles instead:

- **Checklist strings:** 209 of the 290 literal strings quoted in the checklist are in 2.1.356, and all 209 are still in 2.1.357. The other 81 are in neither build as one string, so this says nothing about them.
- **Protocol names and parsed wording:** 34 of 35 strings Mainframe sends or matches occur the same number of times in both builds. They include `can_use_tool`, `session_state_changed`, `rate_limit_event`, the spawn flags, the `/usage` headings, the compaction preamble and the trust message. The 35th, "already created the Artifact at" (CLAUDE-PROBE-04), is in neither, as already noted on 2026-12-23.
- **Env vars:** none added or removed, once pooled names are split on their prefixes.
- **Everything else:** the remaining text differences I read were the same strings joined to different neighbours. I found no new command, flag or subtype, but pooling means a short new name could be missed.

A string comparison can't show a change in behaviour that leaves the strings alone.

Dropped from the binary diff: 0

## Still open from 2026-12-23

Neither risk from the previous reports is fixed on `origin/main` (a8f19a094), and neither has a todo:

- **High, Codex, CODEX-RPC-02b:** no code in `packages/core-rs` sends `approvalsReviewer`, so rust-v0.180.0 can review Accept Edits and Auto approvals itself.
- **Medium, Claude, CLAUDE-PROBE-02:** `src/models_catalog.rs::CURRENT_MODELS` has no Opus 5.6 or Sonnet 5.6.
