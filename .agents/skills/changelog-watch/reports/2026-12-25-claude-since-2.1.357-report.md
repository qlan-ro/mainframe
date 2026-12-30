# changelog-watch: claude 2.1.357 → 2.1.358 (2026-12-25)

Entries seen: 1 · risks: 0 · opportunities: 0 · relevant, no action: 1 · dropped as irrelevant: 0

The installed CLI is 2.1.354, and 2.1.358 wasn't run. Codex is current at rust-v0.180.0, so it has no report today.

## Compatibility risks

None.

## Adoption opportunities

None.

## Relevant, no action

- "Windows: Improved auto mode to check an `rm` in Git Bash whose target isn't written out, such as `cd out && rm -rf *`, instead of asking or refusing" — CLAUDE-CTRL-01: on Windows, Auto chats may send fewer `can_use_tool` requests. The entry describes no change to the request itself, and Mainframe's releases are macOS-only for now.

  Windows-only entries are normally dropped. This one is kept because it changes when permission is asked.

## Unannounced surface changes

`binary-diff.mjs --from 2.1.357 --to 2.1.358` reported 0 changes. The extractor misses strings in recent builds (see the 2026-12-23 report), so I also compared the bytes of both darwin-arm64 bundles:

- **Checklist strings:** 215 of the 327 literal strings quoted in the checklist are in 2.1.357, and all 215 are still in 2.1.358. The other 112 are in neither build as one string, so this says nothing about them.
- **Protocol names and parsed wording:** all 41 strings checked occur the same number of times in both builds. They include `can_use_tool`, `rate_limit_event`, the spawn flags, the `/usage` headings and the trust message.
- **Sentences, flags and snake_case names:** the lists differ slightly between builds. I searched both bundles for 22 of the differences, and each occurs equally often in both. Those are existing strings joined to different neighbours. I didn't check the rest one by one.

I found no new command, flag or subtype, but a short new name joined to its neighbours could be missed. The announced `rm` change didn't show up in this comparison either, so it can't be read as proof that behaviour is unchanged.

Dropped from the binary diff: 0

## Still open from 2026-12-23

Neither risk is fixed on `origin/main` (22a492067), and a search of the todos found none for either:

- **High, Codex, CODEX-RPC-02b:** no code in `packages/core-rs` sends `approvalsReviewer`, so rust-v0.180.0 can review Accept Edits and Auto approvals itself. The Codex CLI installed here is 0.177.1, which predates the change.
- **Medium, Claude, CLAUDE-PROBE-02:** `src/models_catalog.rs::CURRENT_MODELS` has no Opus 5.6 or Sonnet 5.6.
