# Mainframe performance pass, 9 December 2026

**Related PRs and patches** (status as of 2 Jan 2027)

- Finding 1, patch 01: [#1252](https://github.com/qlan-ro/mainframe/pull/1252) "Halve chat list route time by sharing enrichment lookups", merged 12 Dec.
- Follow-ups 1b, 1c and 1d, and findings 2 and 3: No PR or patch.
- Patches `01-chat-list-enrich-cache.patch` and `02-bench-session-list-reload.patch` are working files, not kept in the repo. #1252 carries patch 01; patch 02 is a benchmark, not meant to merge.

Status: complete.

## Setup

- Base: `origin/main` at `3e5acf42e` (#1240). Worktree `.worktrees/perf-20261209`, local branch `perf/20261209`, both removed at the end.
- Machine: Apple M3 Pro, 12 cores, 36 GB. A Java suite and a SQL Server container from other agents were running. The one-minute load average is given with each number and ranged from 2.5 to 9 during measurements.
- Daemon: release build of the base and of each prototype, run under `sandbox-exec` on port 45237. The profile blocks outbound TCP and reads of the real `~/.claude`, `~/.mainframe` and `~/.codex`, and allows writes only inside the run directory (the 28 Nov `boot.py` pattern; working file, not kept in the repo). `HOME` pointed at an APFS clone of the 434 entries (1.6 GB) under `~/.claude/projects/<this repository's project folder>`. The data directory held a `.backup` copy of `mainframe.db`: 3,168 chats, 2,064 with a parent, 995 archived. All copies are deleted.
- Profiles come from macOS `sample` (about 1.5 ms per sample) on the isolated daemon.
- Patches: `01-chat-list-enrich-cache.patch` and `02-bench-session-list-reload.patch` (working files, not kept in the repo).

The 28 Nov history-index baseline (`2026-11-28-history-index-baseline/REPORT.md`, working file, not kept in the repo) already measured session open in a WKWebView in detail. I did not repeat that harness. I measured what it left out: the session list, the cost of a `chat.updated`, boot, and the daemon-side load of the largest real transcript (257 MB, against the 149 MB fixture used then).

## Baseline

| Target | How measured | Result | Spread | Load |
|---|---|---|---|---|
| Session list, daemon | `GET /api/chats?includeTemporary=true` (what the sidebar sends), 15 runs, no compression | 106 ms median, 2,967 rows, 3.81 MB | 102 to 120 ms | 7.5 to 8.4 |
| Session list, as the WebView asks | same with `Accept-Encoding: gzip, deflate, br`, 8 runs | 122 ms, 426 KB on the wire | 120 to 124 ms | 4.4 |
| Session list, SQL alone | the route's SQL in `sqlite3` on the copy, 5 runs | 4.3 ms for 2,021 non-archived rows | 4.2 to 4.7 ms | 20 (during my build) |
| Session list, UI JS per reload | vitest in Node on the real 3.8 MB response, 25 runs: `JSON.parse`, `chatToThreadCustom` per row, `sameData` against the previous list | 5.9 + 1.8 + 4.2 = 12 ms | medians | 3.7 |
| Other DB reads during list reloads | `GET /api/chats/{id}`, 40 runs idle, 40 runs while the list route runs back to back | idle p50 1.45 ms; busy p50 1.40, p95 113, max 118 ms | | 3.3 |
| Daemon boot | spawn to first HTTP answer, 6 runs (3 on a fresh data dir) | 151 ms (202 ms fresh) | 136 to 185 (162 to 248) | 2.6 to 3.7 |
| Daemon after boot | CPU time and RSS at 1, 4, 10, 30 s | 0.25 s CPU total, flat from 1 s; RSS 49 MiB, 21 MiB at 30 s | 1 run | 4 |
| Largest transcript, no JSON cache | `GET /api/chats/{id}/messages` on a fresh daemon, 257 MB chat with 318 sub-agent files | 1.3 to 4.4 s to answer; daemon `history_load_ms` 1,018 to 4,084 | 3 runs | 4.8 to 5.2 |
| Largest transcript, JSON cache present | same, second daemon start | 530 to 603 ms; `history_load_ms` 202 to 299 | 3 runs | 4.8 to 5.0 |
| Largest transcript, memory | RSS sampled every 50 ms | peak 637 to 813 MiB; 489 to 635 MiB still resident 5 s later | 5 runs | ~5 |
| Largest transcript, cache on disk | size of `cache/history/<chat>.json` | 117.8 MB (the live app holds the same 117.8 MB file) | | |

## Ranked findings

### 1. Every `chat.updated` refetches the whole chat list, and the route does two SQLite round trips per row

Where:
- `packages/ui/src/features/sessions/ws/use-session-list-router.ts:134` turns each `chat.updated` into `threads.reload()`, limited to one per 200 ms.
- `packages/ui/src/features/sessions/runtime/chats-remote-adapter.ts:106` reloads with `GET /api/chats?includeTemporary=true`, which returns every chat, archived ones included (946 of 2,967 rows).
- `packages/core-rs/crates/mainframe-chat/src/chat_manager/enrich.rs:25` and `:49`: `enrich` calls `projects_get_path` and `idle_queue_list` for every row. Each is a `call_blocking` hop to the single `mainframe-db` thread with a fresh `prepare` (`chat_deps/bridges.rs:6`, `chat_deps/store_queue.rs:45`). For this list that is about 5,900 cross-thread calls per reload to answer 9 project lookups and 2 chats with queued input.

Measured share: the SQL is 4 ms of 106 ms. The profile shows the handler waiting on the DB thread. In the busy samples, `projects_get_path` and `idle_queue_list` together take about as much as the list query itself. The UI's own work per reload is 12 ms, so the daemon side is about 90% of the cost.

Prototype: `01-chat-list-enrich-cache.patch`. `enrich_all` looks each project path up once per listing and reads `SELECT DISTINCT chat_id FROM idle_compaction_queue` once, then skips `idle_queue_list` for chats with nothing queued. The trait method defaults to `None`, so test fakes keep the per-chat behaviour.

Measured gain, back to back on the same data:

| Build | Load | Median | Min to max |
|---|---|---|---|
| base | 8.4 | 107.2 ms | 102.5 to 120.1 |
| 01 | 8.0 | 51.3 ms | 50.3 to 56.7 |
| base | 7.5 | 106.2 ms | 102.0 to 114.8 |
| 01 | 7.1 | 50.7 ms | 49.1 to 55.6 |

With compression, as the WebView asks: 122 ms to 65 ms. The response is byte-identical (`cmp` on the two bodies).

One side effect to know about. The base build interleaves other DB calls between its 5,900 small jobs, so a concurrent `GET /api/chats/{id}` had p50 1.4 ms but p95 113 ms. With patch 01 the listing is one ~19 ms job, so that call gets p50 19.5 ms and p95 28.6 ms. The tail is much better and the median is worse. Fix 1b removes both.

Proposed follow-ups, in order of value:
- 1b. Stop refetching on `chat.updated`. The event already carries the enriched `Chat`. Patch that one row into the list and keep the full reload for connect, create and end. That removes nearly all reloads during runs. It needs a way to update one item in the assistant-ui remote thread list, which I did not check in time. Expected gain: reload count per turn falls from 2 to 3 down to 0. Risk: medium, because rows derived from other chats (parent waiting state, side chats) depend on a reload today.
- 1c. Read columns by index in `ChatRow::from_row` (`mainframe-db/src/chats/row.rs:55`). `row.get("name")` scans all 45 column names on every call. After patch 01, `map_row` is 74% of the DB thread's samples in the listing, about 14 ms of the remaining ~19 ms there. Expected gain 10 to 14 ms per reload. Risk: low, but a column order mistake fails quietly, so it needs a test that maps a known row.
- 1d. Leave archived chats out of the sidebar list and load them when the archived dialog opens. `ArchivedSessionsDialog.tsx:107` reads them from the same thread items today, so this changes the contract. Expected gain: a third of the rows and bytes on every reload.
- `detectedPrs` is 29% of the field bytes in the response. The sidebar may only need a count or the latest PR.

How often this happens: Claude chats emit `chat.updated` a few times per turn (working, result, context usage at `event_handler/sink_metadata.rs:63`, title). Codex chats emit one per `tokenUsage/updated` (`mainframe-adapter-codex/src/turn_lifecycle.rs:235`), so about once per model step. I could not count real reloads without touching the running app. Unconfirmed. To check, run this in the app's devtools console after a minute of normal use:
`performance.getEntriesByType('resource').filter(e => e.name.includes('/api/chats?')).length`

### 2. Each turn on a large chat reparses the whole transcript and rewrites its snapshot

Where: `packages/core-rs/crates/mainframe-server/src/acp_ws/hub/history_refresh.rs` schedules `ChatManager::refresh_history_cache_as` (`mainframe-chat/src/chat_manager/history_refresh.rs:33`) 2 s after a turn ends, at most once per 30 s per chat, one chat at a time. It reparses the transcript from disk and rewrites `cache/history/<chat>.json`.

Measured share: the turn-end refresh runs the same full read as a cold open. On the 257 MB chat that read took 1.0 to 4.1 s of daemon time (`history_load_ms`, 3 runs) and the snapshot is 117.8 MB. A lane that keeps that chat busy rewrites 117.8 MB every 30 s, about 14 GB an hour of SSD writes, and spends 3 to 14% of a core reparsing. The read cost is measured. The per-turn rate is derived from the constants, not measured on a live turn.

Proposed fix: this is the turn-end reparse that #490 lists as a reason to resume the positions index. Indexing only the appended bytes after a turn removes the reparse and the snapshot file together. #490's design does address this bottleneck. A cheaper interim step: skip the refresh, or raise its interval, for transcripts above a size threshold, so the big chats that pay the most stop doing it. Risk: a restart after a skipped refresh pays the cold read, 1 to 4 s for this chat.

### 3. A cold load of the largest chat is slow and keeps over 0.5 GB resident

Measured: with no JSON cache, the REST messages route answered in 1.3 to 4.4 s, against 0.53 to 0.60 s with the cache. Peak RSS was 637 to 813 MiB, and 489 to 635 MiB was still resident 5 s later. The 28 Nov report put the 149 MB fixture at 144 ms and 422 MiB. Going from 149 MB to 257 MB with 318 sub-agent files costs 7 to 28 times the time, so something grows faster than file size. The profile shows mostly waiting and file reads, not parsing. The sub-agent files are my first suspect, but I did not confirm it.

This route is the legacy path. The desktop opens over ACP with a tail window and runs this load in the background, so the visible open is shorter than these numbers. The resident memory applies either way: `idle_release.rs` drops only the display projection after 10 minutes and keeps the raw message list.

Proposed next step: time sub-agent discovery and preview injection separately (`history_agent_facts`, `history_subagents.rs`) on this chat. If they explain the jump, they are a smaller fix than #490. I did not prototype anything here.

### 4. Boot and idle cost are small

151 ms to the first answer, 0.25 s of CPU in total, and nothing running after the first second. No action needed. Caveat: the sandbox had no `claude` or `codex` CLI, so catalog refresh and quota pulls were skipped. On a real boot those spawn CLI processes.

## What I would do first

Ship patch 01, which halves every sidebar reload for 48 lines and leaves the output unchanged. Then do 1b: apply `chat.updated` to the one row it names instead of refetching 3.8 MB, which removes most reloads during runs and the DB contention with them. After that, measure whether sub-agent handling explains finding 3 before committing to #490's index for finding 2.

## Not measured

- The WKWebView side of a reload: assistant-ui's own list update and the sidebar render. I timed only the JS in Node.
- The real `chat.updated` rate (finding 1) and a live turn-end refresh (finding 2). Both need the running app or a CLI-driven turn, which the limits rule out. Commands to confirm are given above.
- Streaming responsiveness of a long transcript in the UI. The 28 Nov harness covers open and paging, but I did not rebuild it.
- Codex history.
- Mobile, which #582 is replacing.

## Patches

- `01-chat-list-enrich-cache.patch`: the prototype in finding 1. Applies cleanly to `3e5acf42e`. `cargo test -p mainframe-chat --lib` passes (906 passed, 1 ignored) and `verify-gate.sh` is clean. I did not run the server crate's integration tests or add a test for the new trait method.
- `02-bench-session-list-reload.patch`: the vitest benchmark used for the UI numbers. Run with `PERF_LIST_JSON=<saved /api/chats response> pnpm --filter @qlan-ro/mainframe-ui exec vitest run src/features/sessions/__tests__/perf-reload.bench.test.ts`. It is a measurement tool, not something to merge.
