# Mainframe triage, 9 Dec 2026

**Related PRs and patches** (status as of 12 Dec 2026)

- Todo 587: [#1241](https://github.com/qlan-ro/mainframe/pull/1241) "Stop offering fast mode for Opus 4.8 and 4.7", merged 11 Dec.
- Todo 583: [#1242](https://github.com/qlan-ro/mainframe/pull/1242) "Answer daemon --help and reject unknown arguments before boot", merged 10 Dec.
- Todo 593: [#1243](https://github.com/qlan-ro/mainframe/pull/1243) "Give the Claude set_model control request a 20 s timeout", merged 10 Dec.
- Todo 594: [#1244](https://github.com/qlan-ro/mainframe/pull/1244) "Skip unrecognised /usage lines once a quota window has parsed", merged 10 Dec.
- Todo 591: [#1245](https://github.com/qlan-ro/mainframe/pull/1245) "Refresh Codex context-window fallback from codex-cli 0.169.1", open.
- Todo 590: [#1246](https://github.com/qlan-ro/mainframe/pull/1246) "Pin the MCP route's protocol-version rule with tests", merged 10 Dec.
- Todo 592: [#1247](https://github.com/qlan-ro/mainframe/pull/1247) "Keep a paused Claude workflow open so it can resume", merged 10 Dec.
- Todo 584: [#1248](https://github.com/qlan-ro/mainframe/pull/1248) "Show the reason when a Claude result reports errors", merged 10 Dec.
- Todo 585: dropped, no PR (see [prs.md](prs.md)).
- Todo 390: [#1098](https://github.com/qlan-ro/mainframe/pull/1098) "feat(plugins): project-scoped todo store and local project documents", open. The brief asks the owner to land, rework or close it.
- `docs/guides/agent-rules.md`, which every brief points at: [#1237](https://github.com/qlan-ro/mainframe/pull/1237) "Add agent house rules, keep instructions in AGENTS.md only, remove stale agent configuration", merged 11 Dec.
- Todos 437, 588, 589, 595-598 and 601-603: No PR. Todo 599: already fixed on main, no PR. No patches.

I triaged 21 todos: every open `needs-triage` todo plus #583. I skipped #576 because it is `in_progress`. I read all code from a fresh worktree of `origin/main` at d5741df1a. `docs/guides/agent-rules.md` is not on main yet; it lands with open PR #1237. Every brief points at that guide and does not repeat it.

I wrote 19 of the briefs myself. One Opus research agent wrote #602 and #603, and I staged its blocks verbatim. The pass built nothing, ran nothing, and dispatched no investigators.

## Every todo in scope

| # | Title | Outcome | Route | Size | What the brief asks for |
|---|---|---|---|---|---|
| 583 | Daemon --help boots a real daemon on the default data dir | briefed | no-spec | s-core | `--help`/`-h` print usage, unknown flags exit non-zero, both before config, logging or bind. Tests with a temp data dir. |
| 584 | claude: result is_error on auto-mode unchecked actions | briefed | no-spec | s-core | Parse the result's `errors` array and show the last entry as the turn's failure reason. Do not set the opt-out env var. |
| 585 | claude: CLIProxy chats assume a 1M context window | briefed | no-spec | xs-core | Set `CLAUDE_CODE_DISABLE_1M_CONTEXT=1` on proxy spawns only, with a spawn-env test. |
| 587 | claude: Opus 4.8 still offers fast mode | briefed | no-spec | xs-core | `fast: false` for Opus 4.8, ignore a stored fast setting at spawn, and check Opus 4.7 against the CLI registry. |
| 588 | claude: Auto mode on CLIProxy models has no classifier fallback | briefed, needs a live run | investigate | s-core | Run the CLI on a proxy in Auto, with and without `CLAUDE_CODE_AUTO_MODE_SERVER=0`. Then set the variable that works, or hide Auto for proxy models. |
| 589 | codex: generated images stored as fileId/savedPath vanish on reload | briefed | no-spec | s-core | Reload renders `savedPath`-only images. An empty `result` renders nothing. Capture one live item as a fixture. |
| 590 | orchestration MCP route rejects protocol version 2026-07-28 | briefed | no-spec | xs-core | Route and negotiation tests. Add `2026-07-28` only after a real handshake has been captured. |
| 591 | codex: context window table lacks gpt-6.2-sol/astra | briefed | no-spec | xs-core | Refresh `KNOWN_WINDOWS` from the rust-v0.169.1 `models.json`, with tests. |
| 592 | claude workflows: a paused workflow shows as stopped | briefed | no-spec | s-core | `paused` no longer ends the tracker task. Fixture: running, paused, running, completed ends Completed. |
| 593 | claude: set_model control request times out at 5 s | briefed | no-spec | xs-core | 20 s timeout for `set_model` only, pinned by a test. |
| 594 | claude: /usage parser marks quota Unknown on unknown lines | briefed | no-spec | xs-core | Skip unrecognised lines once a window has parsed. Still fail closed before any window. |
| 595 | changelog-watch: low-severity adapter fixes F12-F22 | briefed | no-spec | l-core | Fix each of the 11 items with a test, or close it with a reason. Recommends one Claude PR and one Codex PR. |
| 596 | changelog-watch: seven unverified CLI risks | briefed | research | none | A research doc with one observed live result per risk, and fix todos only for those that reproduce. |
| 597 | claude: read quota through get_usage | briefed | no-spec | m-core | Capture a live `get_usage` reply, map it to quota windows, and fall back to the `/usage` parser. |
| 598 | claude: set CLAUDE_CODE_MAX_CONTEXT_TOKENS per CLIProxy model | briefed | no-spec | m-core | Per-model windows for proxy GPT models (reusing the Codex table), passed on spawn and used by the gauge. Depends on #585. |
| 599 | permission gate: strip tabs and invisible Unicode | already fixed, close proposed | none | none | No work. The approval card already spells out hidden characters (see below). |
| 601 | claude: show MCP elicitation requests as cards | briefed | full | l-ui | A gate card for form and URL elicitations in Claude chats, with live-captured fixtures. Codex comes later. |
| 602 | Session list: a fresh fork shows as its own top-level row | briefed | no-spec | m-core | Root cause found by reading code. Lineage matches the parent only by `id`, and a chat created in this app run keeps a `__LOCALID_*` id. Match on `id` or `remoteId`. |
| 603 | Transcript file links don't open; absolute paths aren't clickable | briefed | full | l-ui | Fix `toFileRef`, which rebases a main-checkout path into the worktree. Toast on failure. Linkify bare paths. Recommends splitting the bug from the linkify work. |
| 390 | Pluggable project storage | needs the owner's decision | none | l-core | Rule on PR #1098 (phase 1, open and unreviewed since 1 Dec): land, rework or close. Then file one todo per later phase. |
| 437 | Show interactive HTML, MCP Apps, dev previews and simulators | briefed | full | l-ui | The three remaining slices. Recommends dev previews first (#438 is done), then MCP Apps, then devices. |

### Already fixed

#599 is done on main. `PermissionGate` renders the command through `visibleText`, which came in with #946. That helper replaces control, bidi, zero-width, non-standard space and default-ignorable characters with `⟨U+XXXX⟩`, and it has a unit test. The gate serves every provider. Tabs stay as whitespace in the multi-line command, and I don't think a tab can hide text there. The todo now carries `proposed-wontfix`; I did not close it.

None of the other 14 `changelog-watch` claims has been fixed on main. I checked each one against current code: the proxy env block, the `fast: true` flags, the savedPath reload drop, the version list, the window table, the Paused mapping, the 5 s default, the parser's early Unknown, and spot checks for F12-F22.

### Flags

- #588 is the only investigate route. I could not run the CLI under this task's limits, so its brief is the investigation plan.
- #594 overlaps #597. The brief keeps both: the stopgap goes in now, and `get_usage` needs a live capture first.
- #598 builds on #585. Land #585 first.
- #603 is two pieces of work in one todo. The recommended split is 603a, the click bug (about s-ui), and 603b, linkify (needs-ui). The brief covers both until someone splits it.
- #602's root cause comes from code reading only. The brief's first acceptance step is a client-core test that must fail on main, and it tells the implementer to stop if the test passes.

## Small, clear todos, in the order I would do them

1. #587, Opus 4.8 fast mode. Every Opus 4.8 chat with fast on has been failing since 30 Nov.
2. #583, daemon `--help`. It risks the live data dir.
3. #585, proxy 1M window.
4. #593, `set_model` timeout.
5. #594, `/usage` parser stopgap.
6. #591, Codex window table. It needs the rust-v0.169.1 `models.json`.
7. #590, MCP version tests.
8. #592, paused workflows.
9. #584, show the auto-mode error reason.

#589 is also small, but it wants a live image capture to confirm the stored shape.

## Tracker changes, for checking

I made every write with `apply_briefs.py` (working file, not kept in the repo) on project `rgoM5ZldH0UeeOonms6PK`, in one run. I made no `sqlite3` writes.

- All 21 todos now start with `## Agent Brief`. Each original body is preserved under `## Original notes`.
- The script removed `needs-triage` from all 21 and kept other labels (`changelog-watch`, `epic`, `session-list`, `transcript`).
- 19 todos got `ready-for-agent`, `gate:brief`, a `route:*` label, and a size label (#596 has no size because it is research). Most also got a `bug` or `enhancement` tag, and #437, #601 and #603 got `needs-ui`.
- #390 got `ready-for-human` and `size:l-core`.
- #599 got `proposed-wontfix`.
- Status counts are the same before and after: 30 open, 2 in progress, 558 done. Nothing was closed. #576 is untouched.

To approve, flip `gate:brief` to `approved:brief` in the app, or run `/pipeline gates`.
