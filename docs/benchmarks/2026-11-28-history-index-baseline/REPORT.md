# History index (#490) PR 0: baseline (28 November 2026)

> Copied from the run folder. Raw data, built files and local paths are not in the repository.

Every #490 PR is compared against this run. The control is a release daemon built at `874cdfd0e`. Its daemon and shared-type code is identical to the plan's `0fac516b1` (#1014); the commit adds only the UI change #1016. The UI bundles are production builds at `874cdfd0e` plus the bench hook ([`bench-hook-874cdfd0e.patch`](bench-hook-874cdfd0e.patch)). The run uses WKWebView only, an isolated sandboxed daemon on port 45236 and the 26 November fixtures (the 149 MB Claude chat and the frozen Codex thread). Times are milliseconds measured inside the page. Each cell is median / p95 (trials), and the p95 is the nearest rank, which is the slowest trial at 10 samples. The run took place on 28 November from 09:01 to 09:11, with no load gating; the one-minute load average was 3.1 to 8.0.

Raw data is in `data/browser.jsonl` and `data/daemon.jsonl`. The generated tables are in `data/tables.md` and `data/summary.json` (`hidx_summarize.py`).

## Headline

All cells show + two frames unless the row says otherwise. Brackets give the 28 November report (`acf84635b`, 15 trials, load 5 to 14) for the same session and list. That report is not a paired control: its machine was busier, and this build carries #1012 to #1016.

| Case | Claude, default list | Claude, plain list | Codex, default list |
|---|---:|---:|---:|
| (a) True cold: daemon caches wiped | **588** / 600 (10) [778 / 865] | — | **644** / 678 (10) [1,095 / 1,172] |
| (b) Restart, caches kept | **551** / 633 (10) [588 / 636] | — | **574** / 601 (10) [573 / 665] |
| (c) Restart after a turn | **592** / 603 (10) [806 / 860] | — | **648** / 685 (10) [1,139 / 1,865] |
| Warm reload | **370** / 400 (10) [383 / 424] | **326** / 345 (10) [363 / 388] | — |
| Switch in from a small chat | **168** / 222 (10) [186 / 240] | — | — |
| Away leg (target to small) | **43** / 48 (20) [42 / 49] | **44** / 48 (20) [42 / 51] | — |
| Back leg (small to target) | **84** / 98 (20) [94 / 99] | **68** / 82 (20) [74 / 84] | — |
| One older page (warm group) | **122** / 138 (10) [128 / 147] | **98** / 139 (10) [136 / 157] | — |
| Largest sub-agent: brief | **142** / 171 (10) [147 / 172] | — | — |
| Largest sub-agent: child's first page | **180** / 239 (10) [192 / 239] | — | — |
| Largest sub-agent: tab found its card (no extra frames) | **64** / 100 (10) [69 / 91] | — | — |

### The new #490 cases (Claude, plain list)

| Case | Mark | Median / p95 (trials) |
|---|---|---:|
| `older_page_after_restart` | page + two frames | **214** / 223 (10) |
| | first new rows (no extra frames) | 199 / 204 (10) |
| | the (b) open before it, + two frames | 498 / 528 (10) |
| `first_older_page_cold` | page + two frames | **224** / 238 (10) |
| | first new rows (no extra frames) | 208 / 215 (10) |
| | the (a) open before it, + two frames | 561 / 574 (10) |
| `find_rare` | daemon total in the Find store (headline) | **153** / 168 (10) |
| | + two frames | 188 / 212 (10) |
| `jump_oldest` | target container visible + two frames (headline) | **189** / 191 (10) |
| | target visible (no extra frames) | 161 / 166 (10) |
| | target in the DOM | 100 / 107 (10) |

What each action fetched (medians):

| Case | Rows loaded before → after | Socket frames / bytes | Notes |
|---|---|---|---|
| `older_page_after_restart` | 22 → 41 | 2 / 297,915 | every trial hit the persisted tail on its open |
| `first_older_page_cold` | 22 → 41 | 3 / 301,375 | every open answered from adapter pages |
| One older page, warm group (plain list) | 22 → 41 | 2 / 297,915 | for comparison: same rows and bytes |
| `find_rare` | 22 → 22 | 1 / 189 | daemon total 1 in all 10 trials, no errors |
| `jump_oldest` | 22 → 17 | 2 / 664,673 | a detached window through `history_around`; the target was never mounted beforehand |

## Findings

1. **Cold opens no longer pay the full parse before the first view.** All 60 (a) and (c) trials, Claude and Codex, logged `answered the first window from adapter pages`. On 28 November no trial did. This is #1014. Claude (a) is 588 ms against 778, and (c) 592 against 806. Codex (a) is 644 against 1,095, and (c) 648 against 1,139. Part of this is the machine: the page starts about 35 to 45 ms earlier on the page clock (cover up at 218 against 252, composer at 262 against 306). Most of it is the daemon answer: the Claude adapter window lands at 349 ms, while the full parse used to end at 443.
2. **(a), (b) and (c) are now within 41 ms of each other for Claude** (551 to 592) and within 74 ms for Codex (574 to 648). The persisted tail on (b) saves only 37 ms (Claude) and 70 ms (Codex) over a first-ever open. So PR 2's visible gain on the open headline can only be small. The index's gains have to show in daemon memory and background work, pages, Find and jumps.
3. **Every miss still does the full load in the background.** Claude (a) and (c): `history_load_ms` 144 to 153 ms, daemon peak RSS 422 to 423 MiB, against 221 MiB on (b). Codex (a) and (c): `history_load_ms` 462 to 467 ms (ending at about 873 ms, after the view), peak 362 to 368 MiB, against 158 on (b). This is what PR 3 (suffix residency) removes.
4. **The first older page after an open costs twice as much as a warm one.** On the plain list, `older_page_after_restart` is 214 ms and `first_older_page_cold` is 224 ms, against 98 ms for the same page in the warm group. The page carries the same 19 rows and the same 297,915 bytes. The longest frame differs by only about 16 ms (99.5 against 83.5), so most of the extra 115 ms is waiting for the daemon. I could not attribute it: the info log shows no seed or window line inside the (b) page request. On (a), a second `prepared transcript window` lands about 65 ms after the page request. The candidates are the first projection of the full list or the revision-log seed on the first page. This is the case PR 3 should move.
5. **Find is fast on a settled chat. It is 153 ms to the total, and 80 ms of that is the UI's debounce** (`DaemonFind`: `setTimeout(.., 80)`). The daemon searches the in-memory full list (`resume_snapshot`) and replies with 189 bytes. This number is for a chat whose full history is already resident. After PR 3 the history is not resident, so PR 4's Find must hold this on a suffix-resident chat.
6. **The jump to the oldest match takes 189 ms and receives 665 KB for 17 rows.** The target is at 1% of the 149 MB file. On the plain list the jump goes through `history_around`, which builds the detached window from the full in-memory list. The bytes are large because the old turns hold big tool results; the bytes are not caused by the distance.
7. **Nothing measured is slower than on 28 November** beyond noise. The away legs are +1 and +2 ms, and Codex (b) is +1 ms. The plain-list older page in the warm group is 38 ms faster (98 against 136), consistent with #1016.

## Page clock of the page loads

Medians from navigation start. Daemon stamps are placed with `performance.timeOrigin`; the history load start is its end minus its duration. The spinner probe fires with the cover on every trial (80 of 80) since #1015, so it no longer marks a separate stall and is left out.

| Session | List | Case | Cover up | Composer | Tail restored | Adapter window | History load start → end | First in DOM | Laid out (26 Nov def.) | Cover lifted | + two frames |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Claude | default | (a) | 218 | 262 | — | 349 | 352 → 494 | 430 | 500 | 558 | 588 |
| Claude | default | (b) | 220 | 263 | 327 | — | 330 → 373 | 402 | 458 | 520 | 551 |
| Claude | default | (c) | 216 | 264 | — | 358 | 361 → 514 | 440 | 512 | 562 | 592 |
| Claude | default | Warm reload | 121 | 164 | — | — | — | 238 | 281 | 338 | 370 |
| Claude | plain | Warm reload | 122 | 162 | — | — | — | 244 | 244 | 256 | 326 |
| Claude | plain | (b), before `older_page_after_restart` | 219 | 260 | 312 | — | 315 → 357 | 402 | 402 | 420 | 498 |
| Claude | plain | (a), before `first_older_page_cold` | 211 | 254 | — | 341 | 344 → 505 | 430 | 432 | 452 | 561 |
| Codex | default | (a) | 217 | 258 | — | 411 | 415 → 873 | 497 | 556 | 612 | 644 |
| Codex | default | (b) | 218 | 258 | 340 | — | 345 → 397 | 430 | 483 | 543 | 574 |
| Codex | default | (c) | 217 | 257 | — | 418 | 423 → 890 | 502 | 558 | 620 | 648 |

The p95 values are in `data/tables.md`.

## Daemon stages and memory

No instrumented stage breakdown is available: the 26 November diagnostics patch does not apply to this main. The stages come from the daemon's own info log. RSS is the peak sampled every 250 ms over the daemon process. Each row is one recorded browser session.

| Session | List | Group | Sessions | `history_load_ms` | Tail / adapter window / neither | Daemon peak RSS MiB | Browser peak RSS MiB | Socket bytes to first view or for the action |
|---|---|---|---:|---:|---|---:|---:|---:|
| Claude | default | (a) | 10 | 143.7 / 165.3 | 0 / 10 / 0 | 422 / 428 | 350 / 352 | 181,858 |
| Claude | default | (b) | 10 | 42.1 / 47.1 | 10 / 0 / 0 | 221 / 233 | 349 / 354 | 185,318 |
| Claude | default | (c) | 10 | 153.0 / 160.6 | 0 / 10 / 0 | 423 / 429 | 350 / 351 | 181,858 |
| Claude | default | Warm group | 1 | 56.4 | 1 / 0 / 0 | 421 | 598 | 183,570 (reload) |
| Claude | default | Switch | 10 | 0.1 / 0.2 | — | 424 / 428 | 362 / 365 | 181,668 |
| Claude | default | Sub-agent | 10 | 0.0 / 43.4 | 1 / 0 / 9 | 431 / 431 | 399 / 403 | 43,605 |
| Claude | plain | Warm group | 1 | 53.4 | 1 / 0 / 0 | 425 | 669 | 181,840 (reload) |
| Claude | plain | `older_page_after_restart` | 10 | 42.0 / 54.0 | 10 / 0 / 0 | 416 / 418 | 407 / 411 | 297,915 (page) |
| Claude | plain | `first_older_page_cold` | 10 | 159.4 / 166.0 | 0 / 10 / 0 | 447 / 463 | 410 / 411 | 301,375 (page) |
| Claude | plain | `find_rare` and `jump_oldest` | 10 | 43.3 / 49.2 | 10 / 0 / 0 | 340 / 346 | 435 / 439 | 189 (find) |
| Codex | default | (a) | 10 | 462.1 / 479.6 | 0 / 10 / 0 | 368 / 369 | 357 / 360 | 235,092 |
| Codex | default | (b) | 10 | 51.2 / 61.2 | 10 / 0 / 0 | 158 / 166 | 359 / 361 | 235,080 |
| Codex | default | (c) | 10 | 466.8 / 507.7 | 0 / 10 / 0 | 362 / 369 | 357 / 360 | 235,088 |

Notes:

- None of the #490 index events occurs at this baseline, as expected. The harness now parses `history window from index`, `history index catch-up`, `history index pass`, `history complete load`, `history index fallback`, `history index unrangeable`, `history index self-check failed` and `history index reset`.
- On (b) the "history load" is the background snapshot load after the tail answered. The view does not wait for it.
- `older_page_after_restart` peaks at 416 MiB against 221 on a plain (b) open. The page makes the daemon project and hold the full list, the same as the warm group does.
- Each Claude open still ends with the full history resident. That is why the switch, sub-agent and warm groups all sit at 421 to 431 MiB.

## Codex spike (plan 5.7)

The script is `hidx_codex_spike.py` and the data is `data/codex-spike.json`. It ran on the frozen Codex home, sandboxed, with codex 0.170.0. It ran before this baseline and never at the same time as `suite.py`, because they share the Codex run directory.

| Measurement | Median | p95 | Trials | Notes |
|---|---:|---:|---:|---|
| Cold spawn plus `initialize` | 38.9 ms | 207.5 ms | 10 | one outlier; min 37.2 |
| First `thread/turns/list` on that cold process, limit 10 | 28.0 ms | 121.0 ms | 5 | min 26.3 |
| First `thread/turns/list` on that cold process, limit 16 | 38.8 ms | 43.5 ms | 5 | |
| Warm `thread/turns/list`, limit 10 | 14.7 ms | 15.8 ms | 10 | 690 KB, 10 turns |
| Warm `thread/turns/list`, limit 16 | 25.5 ms | 28.3 ms | 10 | 1.76 MB, 16 turns |
| Warm whole `thread/read` (comparison) | 374.9 ms | 391.1 ms | 3 | 30.8 MB |
| `thread/resume` after an outside append | 518 ms | | 1 | |

A cold first window therefore costs about 67 ms (spawn, handshake and the first list). A warm one costs about 15 ms.

- **Turn ids.** `turns/list` returned 232 turns (15 pages at limit 16), and the rollout's `task_started`/`turn_started` records gave 232. They are equal in order, all unique, and none is null.
- **Cursors.** A cursor taken before an appended turn returns the same older page after the append, on the warm process and on a fresh one. Stored cursors stay valid. The newest page's `nextCursor` changes, as expected.
- **The CLI serves turns from its own history database, not the rollout.** Bytes appended by another writer stay invisible (`sees_append_without_resume = 0`) until `thread/resume` (518 ms). After that the new turn appears. In the app, the CLI that runs the turn keeps its database current. Byte-scan change detection must not assume that `turns/list` reflects the file at once.
- **`.zst`.** On the fixture, `turns/list` on the two `.zst` child threads returns 0 turns without an error. In the local Codex state checked, only archived threads had `.zst` rollouts. A Mainframe chat could still point at an archived thread (`unarchive_native_session` exists).

**Verdict.** A warm history app-server answers the first window in about 15 ms, and a cold one in about 67 ms. Both are inside the Codex (b) budget of about 100 ms, so option (A) of plan 5.7 (turn-indexed through a reused history app-server) is viable. PR 5 has two constraints:

- after an outside append, the server needs a `thread/resume` (about 0.5 s) before `turns/list` shows the new turn;
- `.zst` child threads list no turns.

For reference, today's Codex (b) tail restore lands at 340 ms on the page clock in this run.

## Method

- **Harness.** This is the 28 November harness, copied: `suite.py`, `driver.cjs`, `inpage.js`, `boot.py`, `prepare.py` and `wkbench.swift`. It uses a 1280×720 WKWebView with a non-persistent store and the in-page clock. The daemon runs under `sandbox-exec` with outbound TCP denied. `mainframe.db` is copied by `prepare.py`, and there is no `config.json`. The daemon is the copied control binary (`private/control/bin/mainframe-daemon`).
- **Runs.** `hidx_run_baseline.sh` runs three groups:
  1. Claude, default list: (a), (b), (c), the warm group (reload, two away/back pairs, one older page per iteration), the switch, and the sub-agent group.
  2. Claude, plain list: the warm group and the new cases.
  3. Codex, default list: (a), (b) and (c).

  Each case has 10 trials (20 for legs), against the plan's 15 (30 for legs). This follows the PR 0 brief. All 270 recorded trials succeeded.
- **(c) by construction.** As on 28 November, the held-back turn is appended while the daemon is stopped. The turn-end cache refresh therefore never runs, and (c) is a stale-cache miss.
- **`older_page_after_restart`.** A daemon restart with caches kept, then `olderPage()` as soon as the `nav` result arrives, with no settle time. `first_older_page_cold` is the same after a cache wipe. Both record the open as `<case>-nav`.
- **`find_rare` and `jump_oldest`.** A restart with caches kept, a settled open (1.5 s), then the product's Find store (`window.benchFind`, bench bundle only):
  1. `open()` and `setQuery(term)`. The headline is the first frame with `serverTotal != null`.
  2. After 0.5 s, `setState({activeIndex: 0, navigation: navigation + 1})`, the change the previous-match button makes. Matches are in message order, so index 0 is the oldest. The headline is the first frame the match's `[data-message-id]` container is visible in the thread viewport, plus two frames.
- **The Find term.** The first pick (`hidx_pick_term.py`, raw bytes, turn ordinal 68) got a daemon total of 0. The word sat only in a preview-capture row of its prompt, and `visible_prose_text` strips those rows by design; that prompt has no prose left. The term was therefore re-picked by the daemon itself (`hidx_pick_term2.py` with the `probe_terms` group). The probe tried 240 rare prompt words, of which 61 were searchable at all. The term chosen has the oldest match with a total of 1 to 3. It has a daemon total of 1, with its match at byte 1,510,490 of 149,334,619 (1.0%, prompt ordinal 4 of 398). It is stored in `private/find-term` (0600) and never printed. This is close to the plan's "first turn's item", but it is not literally turn 0.
- **Daemon events.** `daemon_events()` also parses `seeded transcript revision log` (`seed_ms`) and `prepared transcript window` (`encode_ms`, `window_size`). These were added after this run, so the baseline's `daemon.jsonl` lacks them. The plan has `history index fallback` logged at debug level, but the daemon's default level is info, so the harness cannot count that event unless the run sets `BENCH_LOG_LEVEL=debug`. `boot.py` passes that on as `LOG_LEVEL`. Debug logging changes the timing, so keep it out of headline runs, or log the fallback at info.
- **Later PRs.** Build the PR's release daemon and run `BENCH_EXE=<daemon> BENCH_DATA_DIR=$PWD/data/<pr> ./hidx_run_baseline.sh`. Run the control binary again into `data/control-<date>` in the same session for a paired control. Then run `python3 hidx_summarize.py data/<pr> data/control-<date>`, which prints the change and a 95% bootstrap interval. PR 1 is daemon-only, so the same UI bundles serve it. Never run `hidx_codex_spike.py` at the same time.

## Not run

- The Claude plain-list open cases (a), (b) and (c) as their own groups. The `-nav` rows of the new cases give a plain-list (b) at 498 ms and an (a) at 561 ms. The plain-list switch and sub-agent were not run either.
- Codex beyond (a), (b) and (c): the warm group, switch, older pages, sub-agent, plain list and the new cases.
- Chromium, the method comparisons and an instrumented stage breakdown (no diagnostics patch applies to this main).
- A same-session paired comparison: this run is the control. Each later PR should rerun the control binary next to its own build.
