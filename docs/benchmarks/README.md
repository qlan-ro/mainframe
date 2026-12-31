# Performance benchmark history

What was measured, what was tried, and what worked. Read it before speed work, so you don't repeat a dead end.

**Don't compare numbers across runs.** Machine load, engine, fixture and method all differ. The same switch back read 58 ms in Chromium on 29 November, 66 ms in WKWebView on 30 November, and 90 ms for that same version on a busier Mac on 27 December. Only arms that ran together compare.

## Runs

| Date (2026) | Question | Versions compared | Headline | Verdict and report |
|---|---|---|---|---|
| 8 Jul | Where does the UI waste work? | Static audit, one tree | Streaming was O(N²) per turn | Source review, [report](../research/PERFORMANCE-AUDIT.md) |
| 26 Nov | How long does a 149 MB chat take to open? | `deade407` | Cold 1,180 ms, history restore 710 ms | Cold number was inflated by the method. [report](../research/2026-11-26-session-open-benchmark/REPORT.md), [analysis](../research/2026-11-26-session-open-benchmark/ANALYSIS.md) |
| 26 Nov | Did #969 help? | `deade407`, `c7815b4a` | History 710 to 242 ms, bytes read 890 to 149 MB | Yes for the daemon. [report](2026-11-26-session-open-main/REPORT.md), [tables](2026-11-26-session-open-main/HARNESS.md) |
| 26 Nov | Same, timed inside the page, plus Codex and WKWebView | `c7815b4a` | Claude cold 696 ms, cached restart 476; Codex 940 | The baseline to quote for this date. [report](2026-11-26-session-open-corrected/REPORT.md) |
| 26 Nov | Can the transcript drop its virtualizer? | Four list variants | Plain list with its own scroll owner passes scroll tests; mounting is slower | Shipped in #1007. [report](../research/2026-11-26-transcript-list-rig.md) |
| 28 Nov | What holds the daemon's memory? | `874cdfd0e` | Four copies of each open chat, about 60% images | Led to #1018 and #1020. [report](2026-11-28-daemon-memory/REPORT.md) |
| 28 Nov | Do #1014 and #1015 shorten cold opens? | `main`, both PRs | Claude 714 to 608 ms, Codex 1,233 to 626 | Yes. [report](cold-open-bench-2026-11-28/REPORT.md) |
| 28 Nov | Baseline for a history index (todo 490) | `874cdfd0e` | Cold 588 ms, cached 551: an index can save little on open | Index not built. [report](2026-11-28-history-index-baseline/REPORT.md) |
| 28 Nov | What did the transcript batch change? | `c7815b4a`, `acf84635b` | Sub-agent tab 571 to 147 ms; most page loads slower | Mixed; the boot cover caused the loss. [report](2026-11-28-transcript-batch/REPORT.md) |
| 29 Nov | Private comparison | | | Not published |
| 30 Nov | Do daemon turn rows slow the desktop? (3b) | `09f043827`, `3b164ba63` | No case slower | No speedup claimed. [report](2026-11-30-turn-rows/REPORT.md) |
| 30 Nov | Same for the turn builder on daemon stamps (3c-2) | `43ae875ad`, `ecc6705cf` | No case slower | No speedup claimed. [report](2026-11-30-turn-rows-3c/REPORT.md) |
| 9 Dec | What is slow outside session open? | `3e5acf42e` | Session list 106 to 51 ms with a prototype | Shipped as #1252. [report](../audit/2026-12/perf.md) (it still says the PR is open) |
| 27 Dec | Is the design build as fast as `main`? | `35c27052e`, `d025db33a`, `8e1c3060c` | Switching matches, reload 40 ms slower, older page 16 ms faster | [UI report](2026-12-27-design-build/REPORT.md) |
| 27 Dec | Daemon cost of the design build | `30c1816bb`, `a79c197bb` | Tool-call turns 2.2 to 2.9 times fewer instructions | [daemon report](2026-12-27-design-build/DAEMON.md) |
| 28 Dec | What does keeping the last two chats ready gain once it works properly? | `394afe26f`, #1389 | Switch back 140 to 101 ms by mouse, 128 to 106 by keyboard; away 8 to 34 ms slower | Not merged. [report](2026-12-28-keep-chats/REPORT.md) |
| 30 Dec | What stays in memory after leaving older messages? | `364c3c2a6`, `2c01b7b91` | The session retained 0 of 501 detached messages, down from 501 | [Desktop history report](2026-12-30-history-retention/REPORT.md) |
| 31 Dec | What does one streamed piece cost in a turn with thousands of tool calls? | `1c547a799`, todo 690 | At 100 pieces a second, 94 to 1.9 ms at 3,500 calls and 21.5 to 1.9 at 1,000 | Pacing the updates is enough. [report](2026-12-31-long-turn-streaming/REPORT.md) |

## Tried and rejected, or not proven

| Approach | Result | Why it was dropped | Patch or place |
|---|---|---|---|
| Measure all shortened labels in one pass | First run 18 ms faster, longer run 390 vs 388 ms | No gain | [patch](2026-12-27-design-build/rejected-label-and-draft.patch) |
| Skip the welcome screen while the boot cover hides it | -2 ms [-12, +10], 72 trials | No gain | Same patch |
| Keep the last two chats laid out and hidden | Finished: back -39 ms by mouse, -22 by keyboard; away +8 and +34; about +27 MB. The first experiment read -54 back, partly because it never restored focus | Too small a gain for the complexity; a round trip by keyboard gets slower | #1389, closed. [report](2026-12-28-keep-chats/REPORT.md), [patch](2026-12-28-keep-chats/keep-chats.patch), [first experiment](2026-12-27-design-build/keep-chats-experiment.patch) |
| Keep them out of the document instead | Back -8 to -18 ms, away +11 to +22 | WebKit lays each one out again on return | [report](2026-12-28-keep-chats/REPORT.md) |
| Load some windows later to shrink the first script | Reload -10 ms [-22, +4] | Not proven; it stayed on the design branch | `8e1c3060c` |
| Turn off the label truncation check | 1 to 8 ms, within noise | Forced layout only moved elsewhere | Throwaway bundle |
| Drop idle chats' raw history and re-read it on return | Predicted 525 MiB freed | Review kept finding lost data. #1020 keeps the raw list and frees 141 of 520 MiB | #1019, closed |
| `content-visibility: auto` on transcript rows | Scroll jumps of 347 px and 1,440 to 1,770 px in WebKit | Breaks scroll anchoring, saves little | [rig](../research/2026-11-26-transcript-list-rig.md) |
| shadcn Message Scroller as scroll owner, patched | 42 px drift at offset 0, fails mid-wheel in WKWebView | Failed tests the plain list passes. #1121 later added it as an optional setting | [rig](../research/2026-11-26-transcript-list-rig.md) |
| LegendList | Cheapest mount; 42 px drift at offset 0 | Kept as a fallback only | [rig](../research/2026-11-26-transcript-list-rig.md) |
| `malloc_zone_pressure_relief` to return memory | 0 bytes returned | Does nothing here | [memory](2026-11-28-daemon-memory/REPORT.md) |

## Tried and shipped

Numbers come from the PR or the run that measured it.

| Change | Measured effect | PR |
|---|---|---|
| Read history in one pass, sub-agent files on demand | Cold history restore 710 to 242 ms | #969, #976 |
| Parse transcript lines in parallel | History load 227 to 171 ms | #988 |
| Sub-agent tab fetches only its call and pages the child | Brief 571 to 147 ms, 19.4 MB to 43.6 KB on the socket | #982, #994, #1011 |
| Cache Codex chats with compressed sub-agents | Cached restart 942 to 573 ms | #984 |
| Plain transcript list, view-model reuse | Switch back 114 to 74 ms; one older page slower | #1007, #1008, #1010 |
| Cold opens answer from the newest pages | 714 to 608 ms (Claude), 1,233 to 626 (Codex) | #1014 |
| Boot cover lifts on the first pinned frame | True cold 573 to 492 ms | #1015 |
| Hold each image and file text once | 1,096 to 502 MiB for six chats; 181 to 109 MiB on edit-heavy chats | #1018, #1025 |
| Free idle chats' display state | 141 MiB of 520 freed | #1020 |
| First window of multi-segment chats from newest segments | 634 to 570 ms | #1024 |
| Share lookups in the session list route | 106 to 51 ms | #1252 |
| Index the session list, live updates | p95 typing 75 to 8 ms idle | #1330 |
| Oniguruma highlighter, paint the tail first | Newest messages painted at 953 ms, from 1,755 | #1331 |
| Early boot transcript over Tauri IPC | Largest contentful paint 1,059 to 533 ms | #1333 |
| One shared history list, fewer snapshot rewrites | Peak 750 to 448 MiB on a 200 MB chat | #1367 |
| Daemon work per tool call (design build) | 2.2 to 2.9 times fewer instructions | #1386 |

Also shipped before these runs, to keep streaming smooth: client identity caches (#761), replay previews and compressed batches (#762), history snapshot for cold opens (#763).

## Under review

- Release the desktop converter when a history window closes. In the [synthetic test](2026-12-30-history-retention/REPORT.md), a 501-message window left 4.985 MiB less on the V8 heap.

- Rest after a costly display update, so pieces that arrive meanwhile share the next one. In the [synthetic test](2026-12-31-long-turn-streaming/REPORT.md), a piece of text in a 3,500-call turn costs 1.9 ms on average at 100 pieces a second, down from 94 ms.

## Open ideas, not built

- A positions-only history index in place of the JSON caches (todo 490). Planned at 36 to 47 engineer-days; only the baseline and a Codex spike exist. After sharing and idle release, its extra memory gain is small.
- Rebuild only the changed part of a turn. A 450-call turn would cost about what a 50-call one does (estimate).
- Share one copy of each item across raw messages, display list and encoded items. Perhaps a third to half of live memory (estimate).
- Skip rewriting a stored chat tail that did not change.
- Explain the design build's 40 ms slower reload. Its 133 KB larger entry script isn't the cause: `main` loads the same code from another chunk.
- Find why `main`'s switch back went from 90 to 127 ms since the 30 November version.
- Settle whether switching in from a small chat is slower on the design build. 12 trials did not.
- Mount a large older page across several frames. No merged change for this was found.

## How to measure

- **Measure the shipped engine.** The app uses WKWebView. Chromium read 70 to 100 ms faster on cold opens. Use Chromium to profile causes, not for headline numbers.
- **Time inside the page,** from the action to the first visible message plus two frames. Check that no cover hides it. Waiting from Node with `locator.waitFor` was off by up to 432 ms.
- **Interleave the arms** in one session and rotate their order, so noise hits all of them.
- **Gate on load for a verdict.** Record the load every round. The 27 December runs waited for under 6.3 on a Mac that idles near 6. While work is still in progress, one ungated pass is enough; say that it was ungated.
- **Report an interval.** Give median, p95 or slowest (they are the same at 10 trials) and a bootstrap 95% interval of the difference. If it includes zero, the gain is not proven.
- **On a busy Mac, count CPU instructions and wakeups** for daemon work. Times there varied by a factor of two.
- **Isolate the daemon.** Own port, copied `mainframe.db` without `config.json`, sandbox. Never port `31415` or `~/.mainframe`.
- **Check the fixture still does what you think.** A folded sidebar, a sandbox that broke `git`, and a Codex home without its history database each invalidated trials.

## Adding a run

1. Make `docs/benchmarks/<YYYY-MM-DD>-<topic>/` with a `REPORT.md`: the question, versions with commit SHAs, setup, results with trial counts and intervals, load, verdict, and what was not measured.
2. Put the patch of anything you tried and dropped next to it.
3. Add one row to the runs table, and one to the shipped, rejected or open list.
4. Reuse and update [the harness](harness/README.md). Don't copy it per run.

Raw data, logs, built files and fixtures stay outside the repository. It is public: no user names or home paths, no chat titles, text or ids, no other project names, and no measurements of other companies' products.
