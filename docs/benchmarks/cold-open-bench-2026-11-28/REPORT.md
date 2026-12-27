# Cold opens after a restart, 28 November 2026

> The run folder has no written report, only logs and data. This summary was written on 27 December 2026 from that data. Its medians match the tables in the two pull requests it measured, [#1014](https://github.com/qlan-ro/mainframe/pull/1014) and [#1015](https://github.com/qlan-ro/mainframe/pull/1015).

**Question.** Do the paged first window (#1014, daemon) and the faster boot cover (#1015, UI) shorten a cold open in the app's engine?

**Setup.** WKWebView, release daemon on an isolated port, frozen 149 MB Claude chat and frozen Codex chat, 5 trials per cell, no load gating. Medians in ms.

## #1014: the daemon answers from the newest pages

First message visible plus two frames, `main`'s UI, plain list.

| Case | main | #1014 |
|---|---:|---:|
| Claude 149 MB, true cold | 714 | 608 |
| Claude 149 MB, restart with caches | 567 | 568 |
| Claude 3.1 MB synthetic, true cold | 512 | 488 |
| Claude 3.1 MB synthetic, restart with caches | 479 | 490 |

The pull request also quotes earlier runs of the same session: Codex true cold 1,233 to 626, Codex restart after a turn 1,338 to 636, Claude restart after a turn 848 to 639. Those compare a `before` and `after` pair that also differs in UI bundle.

## #1015: the cover lifts on the first pinned frame

First message visible, #1014's daemon, `main`'s UI against #1015's.

| Claude, plain list | main's UI | #1015 |
|---|---:|---:|
| True cold | 573 | 492 |
| Restart with caches | 565 | 444 |
| Restart after a turn | 597 | 482 |
| Warm reload | 363 | 269 |

The gain is smaller at "plus two frames" (true cold 608 to 611), because the rest of the first window mounts above the viewport after the cover lifts. On the default list the two builds were within noise on cold opens.

## Verdict

Both shipped. A cold open of a large chat lost about 100 ms on Claude and about 600 ms on Codex from the daemon change. The 3.1 MB chat and restarts with caches did not move.

Five trials per cell give no useful interval, so treat differences under about 40 ms as noise.
