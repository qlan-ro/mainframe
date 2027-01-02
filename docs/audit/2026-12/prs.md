# Mainframe: small triaged todos to pull requests (9 Dec 2026)

**Related PRs and patches** (status as of 2 Jan 2027)

- Todo 587: [#1241](https://github.com/qlan-ro/mainframe/pull/1241) "Stop offering fast mode for Opus 4.8 and 4.7", merged 11 Dec.
- Todo 583: [#1242](https://github.com/qlan-ro/mainframe/pull/1242) "Answer daemon --help and reject unknown arguments before boot", merged 10 Dec.
- Todo 593: [#1243](https://github.com/qlan-ro/mainframe/pull/1243) "Give the Claude set_model control request a 20 s timeout", merged 10 Dec.
- Todo 594: [#1244](https://github.com/qlan-ro/mainframe/pull/1244) "Skip unrecognised /usage lines once a quota window has parsed", merged 10 Dec.
- Todo 591: [#1245](https://github.com/qlan-ro/mainframe/pull/1245) "Refresh Codex context-window fallback from codex-cli 0.169.1", merged 12 Dec.
- Todo 590: [#1246](https://github.com/qlan-ro/mainframe/pull/1246) "Pin the MCP route's protocol-version rule with tests", merged 10 Dec.
- Todo 592: [#1247](https://github.com/qlan-ro/mainframe/pull/1247) "Keep a paused Claude workflow open so it can resume", merged 10 Dec.
- Todo 584: [#1248](https://github.com/qlan-ro/mainframe/pull/1248) "Show the reason when a Claude result reports errors", merged 10 Dec.
- Todo 585: dropped, no PR.
- No patches. The todos come from [triage.md](triage.md).

Each lane: fresh worktree from `origin/main`, a `core-dev` implementer on Opus, one `reviewer` on Opus. Nothing merged; todos left at `gate:brief`.

| Todo | Pull request | What changed | Checks run | Review |
|---|---|---|---|---|
| #587 Stop offering fast mode for Opus 4.8 | https://github.com/qlan-ro/mainframe/pull/1241 | Opus 4.8 and 4.7 set to `fast: false`; catalog overrides the CLI probe's fast flag; stored fast ignored at spawn | `mainframe-adapter-claude` full crate, `mainframe-chat` `resolve_tuning`, verify-gate: pass; new chat test failed before fix | Nothing blocking. Non-blocking: clamp covers every `fast: false` entry, not just retired ones (noted in PR) |
| #583 Daemon `--help`/unknown flags must exit before bootstrap | https://github.com/qlan-ro/mainframe/pull/1242 | Arguments parsed before config/logging/DB/listener; `--help`/`-h` print usage (names `MAINFRAME_DATA_DIR`, `DAEMON_PORT`); unknown args exit 2 | New isolated integration test (temp HOME, temp data dir, held port) failed before fix, passes; 7 parser unit tests; whole `mainframe-daemon` crate, clippy, verify-gate: pass | Nothing blocking. Non-blocking: hint says `mainframe --help`, but dev/desktop binary is `mainframe-daemon` |
| #585 Proxy chats: set `CLAUDE_CODE_DISABLE_1M_CONTEXT=1` | Dropped, no PR | Implemented (one line plus test) then discarded | Unit test failed before, passed after | Not reviewed: dropped first. CLI 2.1.337's bundle already auto-compacts unrecognised models against an assumed window, and warns that `CLAUDE_CODE_DISABLE_1M_CONTEXT` "isn't enforced" for some models unless `CLAUDE_CODE_AUTO_COMPACT_WINDOW=<N>` is set. Whether the bug still exists, and which variable fixes it, needs the live proxy run. Suggest folding into #598 |
| #593 20 s timeout for Claude `set_model` | https://github.com/qlan-ro/mainframe/pull/1243 | `set_model` subtype defaults to 20 s; others keep 5 s | `mainframe-adapter-claude` lib (645 pass), clippy, fmt, verify-gate; new test (did not compile before fix) | Nothing blocking. Non-blocking: test covers the helper, not the wiring. The 15 s CLI wait comes from the changelog only; the CLI's own client waits 75 s |
| #594 `/usage` parser skips unknown lines after a window | https://github.com/qlan-ro/mainframe/pull/1244 | Unrecognised line after a parsed window is skipped (debug log); before any window still Unknown | `quota_parse` tests 12 pass (new skip test failed before fix), fmt, clippy, verify-gate | Nothing blocking. Non-blocking: a renamed window line now degrades to a partial quota instead of Unknown. Spend-limit fixture line is representative, not captured |
| #591 Codex context-window table from rust-v0.169.1 | https://github.com/qlan-ro/mainframe/pull/1245 | Table matches `models.json` at the tag (adds gpt-6.2-sol/astra, gpt-6.1-sol to 500K); ring fallback applies Codex's 95% usable share, picker keeps raw windows | `mainframe-adapter-codex` whole crate, verify-gate; table tests failed before fix | First review: nothing blocking, but the 95% scaling changed every picker label (e.g. "258.4K"). I had a fix round split it (picker raw, ring scaled); re-check: nothing blocks |
| #590 Pin MCP route protocol-version behaviour | https://github.com/qlan-ro/mainframe/pull/1246 | Tests only: route header accept/reject over HTTP, `initialize` with `2026-07-28` negotiates to `2025-11-25`; `2026-07-28` not added | `mainframe-orchestration` protocol (7), `mainframe-server` mcp route tests (15), verify-gate; mutation check once (loosened header check fails the test) | Nothing blocking. Gap: no live CLI handshake capture, so `2026-07-28` stays unlisted |
| #592 Paused Claude workflow stays open | https://github.com/qlan-ro/mainframe/pull/1247 | `task_update_action("paused")` returns Ignore, so the tracker task stays Running; notification path unchanged | New fixture test through the adapter's stdout handler (running→paused→running→completed) failed before fix; full `mainframe-claude-workflows` and `mainframe-adapter-claude` suites, verify-gate | Nothing blocking. Non-blocking: while paused the chat reads as working and blocks idle compaction and provider switching |
| #584 Show the `errors` reason on Claude error results | https://github.com/qlan-ro/mainframe/pull/1248 | Adapter puts the last `errors` entry (plus a list if there are several) in `SessionResult.result`; chat shows it as an error message; queue pause reason is that headline capped at 60 chars | Adapter and chat-sink tests failed before fix; full `mainframe-adapter-claude` and `mainframe-chat` suites, clippy, fmt, verify-gate | First review: the full ~170-char reason would overflow the queued row (note span doesn't truncate). Fix round capped it in Rust; re-check: nothing blocks. No screenshot of the queue row; that checklist box is left unticked in the PR |

Seven PRs opened and one todo dropped. Nothing skipped up front: none of the nine briefs needed a UI change or a design board. Every PR changes only Rust daemon code plus a changeset.

## Notes per lane

- #587: CLI 2.1.337's bundled registry has no `fast_mode` for Opus 4.7, so I corrected that entry too. The registry still lists it for 4.8, because the removal happened on the API side. That's why the PR adds a clamp over the live probe. No live chat run.
- #591: I think the reviewer's first pass was too lenient. Scaling the picker labels to 95% would have shipped a visible change nobody had asked for, so I counted it as blocking.
- #584: Codex errors also go through `SessionResult.result`, so a failed Codex turn now pauses the queue with Codex's own error headline instead of "Error: Turn failed". The reviewer judged this an improvement. A `truncate` on the queue note in the UI would be the sturdier fix later.
- Live checks the briefs asked for were not run in any lane (#585, #584, #590, and the Opus 4.7 registry check was static only). Each PR's Validation section says so.

## Overlapping files

None. No two PRs touch the same file, and none touches `file_length_ratchet.json`, so they can merge in any order without conflicts. Each one adds its own changeset file. Several PRs touch the `mainframe-adapter-claude` crate (#1241, #1243, #1244, #1247, #1248), but in different files.

## Cleanup

All eight worktrees are removed, along with their `target` directories. Local branches for the opened PRs are still there; the #585 branch is deleted. Free disk stayed above 104 GB.
