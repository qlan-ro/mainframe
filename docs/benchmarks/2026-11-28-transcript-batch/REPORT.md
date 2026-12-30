# Session-open benchmark after the transcript batch (28 November 2026)

> Copied from the run folder. Raw data, built files and local paths are not in the repository.

Mainframe main at `acf84635bc301118100c4613d15a21291950a917` (#1011, the last PR of the batch), release daemon, production UI bundle, WKWebView only. The baseline is the 26 November corrected run at `c7815b4a` (`../2026-11-26-session-open-corrected/REPORT.md`). Same fixtures, same harness, same in-page clock. Times are milliseconds from the action to the first visible message plus two animation frames, measured inside the page. Each cell is median / p95 (trials). The p95 is the nearest rank, which is the slowest trial for 15 samples.

"Default list" is the virtualized transcript list, which is what the baseline measured. "Plain list" is the new list behind the `plainTranscript` setting (#1007, #1008). The number after each cell is its median minus the baseline median.

+ two frames, ms: median / p95 (trials). The change is the median against the baseline.

| Case | Claude: baseline | Claude: default list | Claude: plain list | Codex: baseline | Codex: default list | Codex: plain list |
|---|---:|---:|---:|---:|---:|---:|
| (a) True cold: daemon caches wiped | 696 / 734 (15) | 778 / 865 (15), +82 | 717 / 785 (15), +21 | 940 / 960 (15) | 1,095 / 1,172 (15), +155 | 1,072 / 1,094 (15), +132 |
| (b) Restart, caches kept | 476 / 491 (15) | 588 / 636 (15), +112 | 563 / 608 (15), +87 | 942 / 1,009 (15) | 573 / 665 (15), -369 | 569 / 594 (15), -373 |
| (c) Restart after a turn | 745 / 809 (15) | 806 / 860 (15), +61 | 773 / 831 (15), +28 | 942 / 1,268 (15) | 1,139 / 1,865 (15), +197 | 1,126 / 1,266 (15), +184 |
| Warm reload | 316 / 387 (15) | 383 / 424 (15), +67 | 363 / 388 (15), +47 | 306 / 343 (15) | 375 / 409 (15), +69 | 360 / 391 (15), +54 |
| Switch in from a small chat | 170 / 238 (15) | 186 / 240 (15), +16 | 210 / 255 (15), +40 | 201 / 254 (15) | 219 / 293 (15), +18 | 191 / 275 (15), -10 |
| Away leg (target to small) | 47 / 50 (30) | 42 / 49 (30), -5 | 42 / 51 (30), -4 | 44 / 48 (30) | 44 / 52 (30), -0 | 45 / 53 (30), +0 |
| Back leg (small to target) | 114 / 132 (30) | 94 / 99 (30), -20 | 74 / 84 (30), -40 | 100 / 125 (30) | 104 / 117 (30), +4 | 61 / 66 (30), -40 |
| One older page | 90 / 126 (15) | 128 / 147 (15), +38 | 136 / 157 (15), +46 | 87 / 105 (15) | 82 / 95 (15), -5 | 151 / 188 (15), +64 |
| Largest sub-agent: brief | 571 / 1,070 (15) | 147 / 172 (15), -424 | 166 / 193 (15), -405 | — | — | — |
| Largest sub-agent: child's first page | 939 / 986 (14) | 192 / 239 (15), -747 | 228 / 326 (15), -711 | — | — | — |
| Largest sub-agent: tab found its card (no extra frames) | 468 / 700 (15) | 69 / 91 (15), -399 | 84 / 119 (15), -384 | 162 / 221 (15) | 46 / 187 (15), -116 | 60 / 124 (15), -102 |

Two things change how to read this table. The machine was busier than on 26 November: a control run of the baseline build, made today on the same harness, is 20 to 95 ms slower on page loads than the baseline report (79 ms on Claude (a), 94 on Codex (a)). And since #1006 an opaque cover sits over the content card at boot until the restored chat has settled, so a message can be laid out and still not be seen. The headline counts a message only once the cover is gone.

## The short version

1. **The sub-agent tab is four to five times faster.** The Claude brief shows after 147 ms instead of 571, the child's first page after 192 ms instead of 939, and the tab finds its card at 69 ms instead of 468. The Codex tab finds its card at 46 ms instead of 162. The page receives 43.6 KB on the socket for this instead of 19.4 MB. The causes are #994 (the tab fetches only its own tool call, not the parent history back to it) and #982 with #1011 (the child page reads only the child file, with previews, and pages in a bounded window).
2. **A Codex restart with caches is 369 ms faster: 573 ms against 942.** The daemon now caches this chat. Its history load drops from 437 ms to 57 ms and its peak memory from 523 MiB to 202 MiB. The cause is #984, which stamps the zstd-compressed child rollouts.
3. **The daemon parses the 149 MB Claude transcript faster.** A miss loads the history in 171 ms instead of 227 (a) and in 195 ms instead of 248 (c). That is #988, the parallel parse. In the same-session control the message is laid out 97 ms earlier on (a) and 88 ms earlier on (c).
4. **The boot cover gives most of that back.** The cover from #1006 lifts 52 to 73 ms after the message is laid out on the default list, and 82 to 113 ms after on the plain list, because it waits for the transcript to sit at its tail for three 16 ms polls. Build against build on the same machine, Claude (a) is 17 ms faster, (c) 5 ms faster, and (b) and a warm reload are 53 and 57 ms slower. Against the 26 November numbers, which also carry today's busier machine, every page load except Codex (b) reads 47 to 197 ms slower. I flag these as regressions below.
5. **The tail-first read (#1004) and Codex turn paging (#995) never ran.** None of the 255 timed cold opens on the new build logged the adapter-window answer. The UI's warm-up request (`POST /resume?waitFor=transcript&initialWindow=true`) runs the full restore when no persisted tail validates, the socket resume waits for that request (`reactivatePlane` awaits `whenTranscriptReady`), and `adapter_first_window_by` returns `None` once the history is in memory or any snapshot file exists. So a first-ever open still parses the whole Claude transcript and still fetches the whole Codex thread. Codex (a) gained nothing.
6. **Switching back is faster.** The Claude back leg takes 94 ms instead of 114 on the default list and 74 ms on the plain list. On the plain list Codex takes 61 ms instead of 100. The plain list has no reveal wait: its first row is visible in the frame it enters the DOM. The away leg did not change.
7. **The plain list shows the first rows sooner and then stalls for a frame or two.** It is 4 to 61 ms faster than the default list on page loads and 20 to 44 ms faster on the back leg. It is slower where it mounts many rows at once. One older page takes 136 ms (Claude) and 151 ms (Codex), mostly one frame of 140 to 160 ms that mounts the whole page. A first switch from a small chat spends 95 ms on the two frames after the first rows appear.
8. **One older page now holds ten whole turns** (#999): 19 more messages for Claude instead of 11, and 31 for Codex. The page is visible 17 ms sooner on the default list, but the two frames after it take 86 ms, so the Claude headline is 38 ms slower. Codex is level.
9. **Restart after a turn (c) is still a full miss here, by construction.** The harness appends the held-back turn while the daemon is stopped, so the turn-end refresh from #984 never runs. In the app the daemon rewrites both caches two seconds after a turn ends, and a restart after that behaves like (b). A stale snapshot also costs a little now: (c) spends about 25 ms (Claude) and 50 ms (Codex) more on the history load than (a). I think that is the stale snapshot being read and rejected before the full parse, but I did not instrument it.

## The slow cold start: cases (a), (b) and (c)

The persisted tail was hit on every (b) trial in all four runs, 60 of 60, and on the first open of each warm group. It missed, as designed, on every (a) and (c) trial. A hit is the daemon log line `restored persisted transcript tail`. On a hit the warm-up request returns at once, the socket resume is answered from the tail, and the full snapshot load runs afterwards in the background. That background load is what the "history load" columns show on (b).

The tail is keyed on the exact first-window request, now `{"turns": 10}` plus the previews flag (`history_tail.rs`: `persisted_resume` compares `manifest.window`). A tail written for a window by containers does not match it, and neither does one written for another `historyTurns` value. So on the owner's machine the first start after updating to this build should be a tail miss for every chat, which opens like (a) or (c). The full path then writes a new tail (`persist_resume`), and the next start hits. I did not check what the installed app had written.

Where the time goes, on the page's clock (Claude, default list, medians). The cover is up at about 250 ms. The composer is laid out under it at about 300 ms, and the session list shows at about 340 ms.

- (a) The daemon starts the history load at 274 ms and finishes at 443. The first message enters the DOM at 597, the list reveals it at 671, and the cover lifts at 745. The spinner appeared on all 15 trials at about 656 ms and stayed for about 80 ms.
- (b) The tail is restored at 353 ms. The message enters the DOM at 429, is laid out at 493, and the cover lifts at 559. No spinner.
- (c) The same steps as (a), 30 to 35 ms later each.

For Codex (a) the cover stays up until about 1,070 ms and the spinner shows for about 460 ms.

So in this harness the user sees the window ground and then a plain cover for about 300 ms on a cached restart, or 400 ms of cover followed by a short spinner on a miss. The harness starts its clock at navigation, with the daemon already listening. Window creation, the web view's own start and the daemon's start in the real app all come before that, and nothing here measures them. A second of near-white with no spinner fits that pre-navigation time plus up to 400 ms of cover. It also fits a tail miss after an update, which turns a (b)-like start into an (a)-like one. Reproducing the app's own start would mean launching it, which the rules forbid.

Daemon log stamps are placed on the page's clock through `performance.timeOrigin`. The history load start is its end minus its own duration.

Daemon log lines carry wall-clock stamps, placed on the page clock with the page's `performance.timeOrigin`. Log stamps have microsecond resolution; the history load start is its end minus its own duration.

| Session | List | Case | Trials | Cover up | Composer laid out | Tail restored | History load start | History load end | First in DOM | Laid out under the cover | Spinner | Cover lifted | + two frames |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| claude | default list | (a) True cold: daemon caches wiped | 15 | 252 / 281 | 306 / 335 | — | 274 / 308 | 443 / 506 | 597 / 713 | 671 / 778 | 656 / 680 | 745 / 842 | 778 / 865 |
| claude | default list | (b) Restart, caches kept | 15 | 249 / 264 | 305 / 342 | 353 / 389 | 356 / 392 | 402 / 440 | 429 / 475 | 493 / 540 | — | 559 / 604 | 588 / 636 |
| claude | default list | (c) Restart after a turn | 15 | 244 / 264 | 293 / 314 | — | 289 / 317 | 478 / 539 | 634 / 703 | 699 / 772 | 641 / 660 | 772 / 833 | 806 / 860 |
| claude | plain list | (a) True cold: daemon caches wiped | 15 | 240 / 266 | 291 / 319 | — | 264 / 288 | 426 / 458 | 579 / 627 | 580 / 627 | 705 / 715 | 684 / 768 | 717 / 785 |
| claude | plain list | (b) Restart, caches kept | 15 | 244 / 254 | 294 / 308 | 338 / 366 | 342 / 369 | 384 / 417 | 431 / 461 | 432 / 462 | — | 539 / 578 | 563 / 608 |
| claude | plain list | (c) Restart after a turn | 15 | 244 / 260 | 295 / 323 | — | 289 / 309 | 474 / 528 | 626 / 699 | 627 / 700 | 654 / 700 | 743 / 799 | 773 / 831 |
| codex | default list | (a) True cold: daemon caches wiped | 15 | 242 / 250 | 288 / 299 | — | 264 / 272 | 761 / 811 | 961 / 1,027 | 1,020 / 1,079 | 614 / 623 | 1,071 / 1,142 | 1,095 / 1,172 |
| codex | default list | (b) Restart, caches kept | 15 | 244 / 271 | 295 / 329 | 370 / 434 | 375 / 439 | 432 / 508 | 463 / 533 | 522 / 594 | — | 563 / 639 | 573 / 665 |
| codex | default list | (c) Restart after a turn | 15 | 244 / 309 | 292 / 369 | — | 265 / 343 | 813 / 1,526 | 1,017 / 1,759 | 1,075 / 1,827 | 615 / 677 | 1,115 / 1,718 | 1,139 / 1,865 |
| codex | plain list | (a) True cold: daemon caches wiped | 15 | 242 / 255 | 290 / 315 | — | 267 / 280 | 755 / 789 | 951 / 976 | 952 / 977 | 614 / 622 | 1,009 / 1,034 | 1,072 / 1,094 |
| codex | plain list | (b) Restart, caches kept | 15 | 236 / 248 | 288 / 304 | 364 / 386 | 369 / 390 | 418 / 441 | 449 / 472 | 449 / 472 | — | 510 / 557 | 569 / 594 |
| codex | plain list | (c) Restart after a turn | 15 | 240 / 260 | 289 / 310 | — | 265 / 285 | 813 / 928 | 1,011 / 1,140 | 1,012 / 1,141 | 617 / 636 | 1,068 / 1,202 | 1,126 / 1,266 |

## Same-session control: the baseline build, run today

The one-minute load average was 5 to 14 during this run, against 3.5 to 7 on 26 November, and this run had no load gating. To separate the machine from the code, I built the baseline commit `c7815b4a` again and ran it on the same harness right before a fresh run of `acf84635b`: the cold cases and the warm group for Claude, and (a), (b) and the warm group for Codex, all on the default list. The page-start marks match between the two builds. The composer is laid out at 288 to 308 ms in both, a session row shows at 325 to 335 ms in both, and on a miss the history load starts at about 265 to 293 ms in both. All of these are later than on 26 November (composer at 271 there). That delay is the machine, not the batch.

| Session | Case | Mark | c7815b4a (control) | acf84635b (paired) | Change [95% interval] | 1-min load, control / paired |
|---|---|---|---:|---:|---:|---:|
| claude | (a) True cold: daemon caches wiped | + two frames (headline) | 775 / 890 (15) | 758 / 848 (15) | -17 [-41, +1] | 14.4 / 7.9 |
| claude | (a) True cold: daemon caches wiped | First visible, 26 Nov definition | 751 / 863 (15) | 654 / 750 (15) | -97 [-119, -79] | 14.4 / 7.9 |
| claude | (a) True cold: daemon caches wiped | First in DOM | 700 / 798 (15) | 582 / 679 (15) | -118 [-133, -94] | 14.4 / 7.9 |
| claude | (a) True cold: daemon caches wiped | Composer laid out | 308 / 336 (15) | 296 / 346 (15) | -12 [-19, +2] | 14.4 / 7.9 |
| claude | (a) True cold: daemon caches wiped | Session row visible | 332 / 360 (15) | 333 / 363 (15) | +1 [-6, +13] | 14.4 / 7.9 |
| claude | (a) True cold: daemon caches wiped | Daemon history load starts | 277 / 296 (15) | 266 / 303 (15) | -12 [-16, +5] | |
| claude | (a) True cold: daemon caches wiped | Daemon history load ms | 247.7 / 292.6 | 162.9 / 187.6 | -84.8 | |
| claude | (b) Restart, caches kept | + two frames (headline) | 517 / 550 (15) | 570 / 611 (15) | +53 [+41, +66] | 11.8 / 6.9 |
| claude | (b) Restart, caches kept | First visible, 26 Nov definition | 495 / 522 (15) | 485 / 530 (15) | -10 [-25, -2] | 11.8 / 6.9 |
| claude | (b) Restart, caches kept | First in DOM | 435 / 463 (15) | 426 / 459 (15) | -9 [-22, -1] | 11.8 / 6.9 |
| claude | (b) Restart, caches kept | Composer laid out | 305 / 340 (15) | 288 / 328 (15) | -17 [-26, -8] | 11.8 / 6.9 |
| claude | (b) Restart, caches kept | Session row visible | 326 / 344 (15) | 326 / 364 (15) | +0 [-9, +10] | 11.8 / 6.9 |
| claude | (b) Restart, caches kept | Daemon history load starts | 357 / 382 (15) | 349 / 376 (15) | -8 [-20, +5] | |
| claude | (b) Restart, caches kept | Daemon history load ms | 43.7 / 48.7 | 45.3 / 55.7 | +1.6 | |
| claude | (c) Restart after a turn | + two frames (headline) | 812 / 861 (15) | 807 / 844 (15) | -5 [-30, +5] | 8.3 / 8.1 |
| claude | (c) Restart after a turn | First visible, 26 Nov definition | 794 / 840 (15) | 706 / 738 (15) | -88 [-112, -76] | 8.3 / 8.1 |
| claude | (c) Restart after a turn | First in DOM | 740 / 777 (15) | 643 / 670 (15) | -97 [-115, -82] | 8.3 / 8.1 |
| claude | (c) Restart after a turn | Composer laid out | 300 / 318 (15) | 296 / 308 (15) | -4 [-13, +5] | 8.3 / 8.1 |
| claude | (c) Restart after a turn | Session row visible | 325 / 341 (15) | 335 / 354 (15) | +10 [+4, +20] | 8.3 / 8.1 |
| claude | (c) Restart after a turn | Daemon history load starts | 293 / 303 (15) | 292 / 332 (15) | -1 [-9, +13] | |
| claude | (c) Restart after a turn | Daemon history load ms | 274.4 / 302.8 | 193.3 / 219.6 | -81.1 | |
| claude | Warm reload | + two frames (headline) | 338 / 412 (15) | 395 / 404 (15) | +57 [+44, +65] | 5.9 / 7.6 |
| claude | Warm reload | First visible, 26 Nov definition | 318 / 390 (15) | 303 / 312 (15) | -15 [-24, -8] | 5.9 / 7.6 |
| claude | Warm reload | First in DOM | 271 / 340 (15) | 256 / 269 (15) | -15 [-22, -11] | 5.9 / 7.6 |
| claude | Warm reload | Composer laid out | 169 / 179 (15) | 177 / 209 (15) | +8 [+6, +10] | 5.9 / 7.6 |
| claude | Warm reload | Session row visible | 198 / 208 (15) | 202 / 232 (15) | +4 [-1, +22] | 5.9 / 7.6 |
| claude | Away leg (target to small) | + two frames (headline) | 45 / 51 (30) | 42 / 53 (30) | -2 [-6, +2] | 5.9 / 7.6 |
| claude | Away leg (target to small) | First visible, 26 Nov definition | 17 / 20 (30) | 18 / 25 (30) | +1 [-1, +2] | 5.9 / 7.6 |
| claude | Back leg (small to target) | + two frames (headline) | 113 / 126 (30) | 95 / 101 (30) | -18 [-21, -15] | 5.9 / 7.6 |
| claude | Back leg (small to target) | First visible, 26 Nov definition | 92 / 99 (30) | 68 / 79 (30) | -24 [-27, -22] | 5.9 / 7.6 |
| claude | Back leg (small to target) | First in DOM | 44 / 49 (30) | 42 / 46 (30) | -2 [-4, -2] | 5.9 / 7.6 |
| claude | One older page | + two frames (headline) | 96 / 120 (15) | 126 / 153 (15) | +30 [-4, +36] | 5.9 / 7.6 |
| claude | One older page | First visible, 26 Nov definition | 64 / 70 (15) | 45 / 60 (15) | -19 [-23, -9] | 5.9 / 7.6 |
| codex | (a) True cold: daemon caches wiped | + two frames (headline) | 1,034 / 1,320 (15) | 1,088 / 1,170 (15) | +54 [+27, +79] | 10.0 / 7.1 |
| codex | (a) True cold: daemon caches wiped | First visible, 26 Nov definition | 997 / 1,283 (15) | 1,024 / 1,097 (15) | +27 [-7, +42] | 10.0 / 7.1 |
| codex | (a) True cold: daemon caches wiped | First in DOM | 965 / 1,243 (15) | 963 / 1,042 (15) | -2 [-30, +19] | 10.0 / 7.1 |
| codex | (a) True cold: daemon caches wiped | Composer laid out | 304 / 340 (15) | 288 / 306 (15) | -16 [-20, -6] | 10.0 / 7.1 |
| codex | (a) True cold: daemon caches wiped | Session row visible | 326 / 362 (15) | 334 / 356 (15) | +8 [-4, +16] | 10.0 / 7.1 |
| codex | (a) True cold: daemon caches wiped | Daemon history load starts | 266 / 308 (15) | 262 / 281 (15) | -4 [-13, +8] | |
| codex | (a) True cold: daemon caches wiped | Daemon history load ms | 484.9 / 697.9 | 492.9 / 549.6 | +7.9 | |
| codex | (b) Restart, caches kept | + two frames (headline) | 1,033 / 1,511 (15) | 571 / 626 (15) | -462 [-497, -453] | 9.0 / 7.6 |
| codex | (b) Restart, caches kept | First visible, 26 Nov definition | 998 / 1,465 (15) | 516 / 564 (15) | -482 [-513, -468] | 9.0 / 7.6 |
| codex | (b) Restart, caches kept | First in DOM | 965 / 1,420 (15) | 457 / 505 (15) | -508 [-541, -495] | 9.0 / 7.6 |
| codex | (b) Restart, caches kept | Composer laid out | 304 / 365 (15) | 292 / 322 (15) | -12 [-21, -1] | 9.0 / 7.6 |
| codex | (b) Restart, caches kept | Session row visible | 330 / 365 (15) | 334 / 378 (15) | +4 [-5, +16] | 9.0 / 7.6 |
| codex | (b) Restart, caches kept | Daemon history load starts | 270 / 320 (15) | 366 / 414 (15) | +95 [+90, +105] | |
| codex | (b) Restart, caches kept | Daemon history load ms | 489.5 / 789.5 | 53.8 / 59.5 | -435.8 | |
| codex | Warm reload | + two frames (headline) | 336 / 361 (15) | 390 / 462 (15) | +54 [+31, +64] | 8.2 / 5.7 |
| codex | Warm reload | First visible, 26 Nov definition | 299 / 322 (15) | 313 / 399 (15) | +14 [+9, +24] | 8.2 / 5.7 |
| codex | Warm reload | First in DOM | 274 / 297 (15) | 271 / 352 (15) | -3 [-12, +8] | 8.2 / 5.7 |
| codex | Warm reload | Composer laid out | 173 / 183 (15) | 181 / 189 (15) | +8 [+3, +11] | 8.2 / 5.7 |
| codex | Warm reload | Session row visible | 198 / 210 (15) | 209 / 217 (15) | +11 [+2, +15] | 8.2 / 5.7 |
| codex | Away leg (target to small) | + two frames (headline) | 42 / 50 (30) | 44 / 52 (30) | +3 [-0, +6] | 8.1 / 5.7 |
| codex | Away leg (target to small) | First visible, 26 Nov definition | 17 / 20 (30) | 18 / 22 (30) | +1 [+0, +2] | 8.1 / 5.7 |
| codex | Back leg (small to target) | + two frames (headline) | 104 / 117 (30) | 105 / 115 (30) | +2 [-2, +4] | 8.1 / 5.7 |
| codex | Back leg (small to target) | First visible, 26 Nov definition | 70 / 76 (30) | 72 / 76 (30) | +2 [-1, +6] | 8.1 / 5.7 |
| codex | Back leg (small to target) | First in DOM | 40 / 44 (30) | 43 / 47 (30) | +3 [+2, +6] | 8.1 / 5.7 |
| codex | One older page | + two frames (headline) | 84 / 170 (15) | 79 / 107 (15) | -5 [-8, +2] | 7.9 / 5.7 |
| codex | One older page | First visible, 26 Nov definition | 57 / 141 (15) | 48 / 73 (15) | -9 [-12, +3] | 7.9 / 5.7 |

Reading it: the transcript work is faster in the new build wherever the parse dominates. By the 26 November definition the message is laid out 88 to 97 ms earlier on Claude (a) and (c). The headline moves much less, because the cover lifts 50 to 75 ms after the message is laid out. On (b) and on a reload, where the transcript part barely changed, the cover makes the new build 53 to 57 ms slower. Codex (a) gained nothing in transcript work (+27 ms, with an interval from −7 to +42), and the cover adds the rest. On a Codex (b) trial in the new build the "history load starts" row is the background snapshot load after the tail answered, so its later start is expected.

## Regressions against the baseline

"Paired" is the build-against-build change on the same machine, from the control.

1. **Every page load except Codex (b) is slower in the headline.** Claude, default list: (a) +82, (b) +112, (c) +61, warm reload +67. Codex, default list: (a) +155, (c) +197, warm reload +69. The plain list is 4 to 61 ms better than the default list here but still slower than the baseline on every one of these. Paired: Claude (b) +53 [+41, +66], Claude reload +57 [+44, +65], Codex (a) +54 [+27, +79], Codex reload +54 [+31, +64]; Claude (a) −17 [−41, +1] and (c) −5 [−30, +5]. The code cause is the boot cover (#1006), which holds the frame until the tail pin has held for three polls: a median hold of 52 to 73 ms on the default list and 82 to 113 ms on the plain list. The rest of the gap to 26 November is the busier machine.
2. **Codex first-ever open (a) did not improve.** 1,095 ms against 940 in the headline, and +27 ms of transcript work in the paired run. The history load is 495 ms, against 436 on 26 November and 485 in today's control. #995 is not on the path the UI takes (point 5 above).
3. **One older page, Claude default list: +38 ms** (128 against 90). Paired +30 [−4, +36]. The page is visible 17 ms sooner, but the two frames after it take 86 ms instead of about 30, because a page is now ten whole turns. On the plain list the older page is +46 (Claude) and +64 (Codex), one long frame that mounts every new row.
4. **Switch in from a small chat, plain list, Claude: +40 ms** (210 against 170). The first rows are visible at 115 ms, 34 ms sooner than the baseline, but the next two frames take 95 ms while the rest of the rows mount. The default list is +16 [+10, +28] here. I have no control run for this case, so that smaller one may be the machine.
5. **Codex (c) on the default list has one slow trial:** 1,865 ms, which sets the p95 (against 1,268 on 26 November). The other 14 trials sit between 1,105 and 1,198 ms, and the plain-list run of the same case has a p95 of 1,266. I read it as a load spike, not a code change, but I did not prove it.

## Daemon stages, bytes and memory

The diagnostics patch from 26 November does not apply to this main (13 Rust files changed under it), so there is no instrumented stage breakdown. The daemon's own info log gives the history load (`history_load_ms`), the tail restore, and the adapter-window answer, and the tables use those. Peak RSS is sampled every 250 ms as before.

| Session | List | Case | Trials | Daemon history load ms | Tail hit / adapter window / neither | Daemon peak RSS MiB | Browser peak RSS MiB | WebSocket bytes received by first view |
|---|---|---|---:|---:|---|---:|---:|---:|
| claude | default list | (a) True cold: daemon caches wiped | 15 | 170.9 / 197.9 | 0 / 0 / 15 | 433 / 436 | 344 / 355 | 185,300 / 185,300 |
| claude | default list | (b) Restart, caches kept | 15 | 45.5 / 58.8 | 15 / 0 / 0 | 221 / 225 | 354 / 409 | 185,318 / 185,318 |
| claude | default list | (c) Restart after a turn | 15 | 195.3 / 222.3 | 0 / 0 / 15 | 434 / 458 | 346 / 352 | 185,300 / 185,300 |
| claude | default list | Warm group (reload, switches, older page) | 1 | 53.3 / 53.3 | 1 / 0 / 0 | 422 / 422 | 630 / 630 | 181,840 / 185,300 |
| claude | default list | Switch in from a small chat | 15 | 0.1 / 0.3 | 0 / 0 / 15 | 412 / 416 | 357 / 367 | 181,668 / 181,668 |
| claude | default list | Largest sub-agent | 15 | 0.0 / 46.8 | 1 / 0 / 14 | 441 / 449 | 400 / 404 | 43,605 / 43,605 |
| claude | plain list | (a) True cold: daemon caches wiped | 15 | 162.7 / 194.2 | 0 / 0 / 15 | 431 / 443 | 388 / 392 | 185,300 / 185,300 |
| claude | plain list | (b) Restart, caches kept | 15 | 41.7 / 48.0 | 15 / 0 / 0 | 221 / 221 | 389 / 398 | 185,318 / 185,318 |
| claude | plain list | (c) Restart after a turn | 15 | 186.0 / 221.9 | 0 / 0 / 15 | 435 / 459 | 380 / 391 | 185,300 / 185,300 |
| claude | plain list | Warm group (reload, switches, older page) | 1 | 51.0 / 51.0 | 1 / 0 / 0 | 461 / 461 | 688 / 688 | 181,840 / 185,300 |
| claude | plain list | Switch in from a small chat | 15 | 0.1 / 0.3 | 0 / 0 / 15 | 420 / 420 | 392 / 408 | 181,668 / 181,668 |
| claude | plain list | Largest sub-agent | 15 | 0.0 / 39.3 | 1 / 0 / 14 | 428 / 429 | 424 / 432 | 43,605 / 43,605 |
| codex | default list | (a) True cold: daemon caches wiped | 15 | 495.5 / 540.7 | 0 / 0 / 15 | 399 / 406 | 363 / 364 | 236,559 / 236,667 |
| codex | default list | (b) Restart, caches kept | 15 | 56.7 / 69.4 | 15 / 0 / 0 | 202 / 238 | 363 / 367 | 235,284 / 235,284 |
| codex | default list | (c) Restart after a turn | 15 | 543.9 / 1,183.8 | 0 / 0 / 15 | 426 / 436 | 363 / 366 | 236,559 / 236,643 |
| codex | default list | Warm group (reload, switches, older page) | 1 | 529.0 / 529.0 | 0 / 0 / 1 | 438 / 438 | 604 / 604 | 235,186 / 236,559 |
| codex | default list | Switch in from a small chat | 15 | 0.1 / 0.2 | 0 / 0 / 15 | 319 / 319 | 365 / 379 | 230,701 / 230,701 |
| codex | default list | Largest sub-agent | 15 | 0.0 / 57.2 | 1 / 0 / 14 | 310 / 312 | 380 / 386 | 601 / 910 |
| codex | plain list | (a) True cold: daemon caches wiped | 15 | 494.1 / 519.7 | 0 / 0 / 15 | 398 / 408 | 380 / 382 | 236,587 / 236,663 |
| codex | plain list | (b) Restart, caches kept | 15 | 48.9 / 55.8 | 15 / 0 / 0 | 198 / 237 | 382 / 385 | 235,212 / 235,212 |
| codex | plain list | (c) Restart after a turn | 15 | 542.9 / 649.8 | 0 / 0 / 15 | 417 / 432 | 381 / 383 | 236,555 / 236,587 |
| codex | plain list | Warm group (reload, switches, older page) | 1 | 533.4 / 533.4 | 0 / 0 / 1 | 426 / 426 | 718 / 718 | 235,270 / 236,643 |
| codex | plain list | Switch in from a small chat | 15 | 0.1 / 0.3 | 0 / 0 / 15 | 300 / 345 | 386 / 399 | 230,785 / 230,785 |
| codex | plain list | Largest sub-agent | 15 | 0.0 / 47.0 | 1 / 0 / 14 | 323 / 323 | 396 / 401 | 601 / 910 |

Baseline, same table (WebKit, from its raw data):

| Session | Case | Trials | Daemon history load ms | Daemon peak RSS MiB | Browser peak RSS MiB | WebSocket bytes received by first view |
|---|---|---:|---:|---:|---:|---:|
| claude | (a) True cold: daemon caches wiped | 15 | 227.0 / 244.2 | 473 / 475 | 344 / 346 | 197,105 / 197,105 |
| claude | (b) Restart, caches kept | 15 | 43.5 / 47.3 | 226 / 228 | 349 / 352 | 193,663 / 193,663 |
| claude | (c) Restart after a turn | 15 | 248.1 / 290.4 | 389 / 497 | 343 / 346 | 197,105 / 197,105 |
| claude | Warm group (reload, switches, older page) | 1 | 61.4 / 61.4 | 370 / 370 | 657 / 657 | 197,105 / 197,105 |
| claude | Switch in from a small chat | 15 | 0.2 / 1.4 | 364 / 364 | 354 / 356 | 193,572 / 193,572 |
| claude | Largest sub-agent | 15 | 0.0 / 50.0 | 687 / 821 | 761 / 818 | 19,402,791 / 19,403,099 |
| codex | (a) True cold: daemon caches wiped | 15 | 435.9 / 454.8 | 526 / 551 | 330 / 334 | 169,964 / 170,036 |
| codex | (b) Restart, caches kept | 15 | 436.9 / 495.6 | 523 / 554 | 330 / 336 | 169,964 / 170,040 |
| codex | (c) Restart after a turn | 15 | 436.1 / 485.3 | 536 / 551 | 332 / 334 | 169,972 / 172,842 |
| codex | Warm group (reload, switches, older page) | 1 | 447.7 / 447.7 | 495 / 495 | 542 / 542 | 172,722 / 172,722 |
| codex | Switch in from a small chat | 15 | 0.3 / 0.6 | 548 / 548 | 345 / 354 | 166,976 / 166,976 |
| codex | Largest sub-agent | 15 | 0.0 / 797.2 | 559 / 559 | 475 / 486 | 820,194 / 820,194 |

Notes on these tables:

- Claude daemon peak memory on a miss is 433 MiB against 473. On a hit it is 221 against 226.
- The sub-agent group's daemon peak dropped from 687 MiB to 428 to 441, and the browser's from 761 MiB to 400 to 424. The child page is no longer a 13.4 MB reply.
- WebSocket bytes to the first view are 185,300 for Claude against 197,105, and 236,559 for Codex against 169,964. The first window is now ten whole turns. That is 22 messages for Claude, the same count as before, and 33 for Codex instead of 22, so Codex sends more. The UI opts into binary history frames (#996) wherever `DecompressionStream` exists, and WKWebView has it. The byte count includes binary frames. I did not separate which responses went out as binary.
- On a (b) trial, "daemon history load" is the background snapshot load after the tail answered. The first view does not wait for it.

## Results by session and list

Columns: the first frame a message was visible with no boot cover over it; the same plus two frames (the headline); the first frame it was laid out, cover or not (the 26 November definition); the first frame with the cover gone; how many trials showed the boot spinner; the first message element in the DOM; the first frame the composer was laid out and enabled (under the cover on page loads); the first frame a session row was visible; the one-minute load; and the median frame time. "List mode seen" is the `data-virtualized` attribute each trial read from the list, which confirms the setting took effect.

| Case | Trials ok / run | First visible message | + two frames (headline) | Laid out under the cover (26 Nov definition) | Cover lifted | Spinner shown | First in DOM | Composer usable | Session row visible | 1-min load | Frame ms | List mode seen |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| (a) True cold: daemon caches wiped | 15 / 15 | 745 / 842 | **778 / 865** | 671 / 778 | 745 / 842 | 15 of 15 | 597 / 713 | 306 / 335 | 343 / 394 | 8.5 / 8.9 | 16.0 | virtualized=true |
| (b) Restart, caches kept | 15 / 15 | 559 / 604 | **588 / 636** | 493 / 540 | 559 / 604 | 0 of 15 | 429 / 475 | 305 / 342 | 339 / 375 | 8.0 / 8.7 | 16.0 | virtualized=true |
| (c) Restart after a turn | 15 / 15 | 772 / 833 | **806 / 860** | 699 / 772 | 772 / 833 | 15 of 15 | 634 / 703 | 293 / 314 | 339 / 353 | 7.4 / 8.8 | 15.0 | virtualized=true |
| Warm reload | 15 / 15 | 356 / 398 | **383 / 424** | 302 / 341 | 356 / 398 | 0 of 15 | 257 / 293 | 178 / 180 | 203 / 234 | 6.1 / 6.7 | 16.0 | virtualized=true |
| Switch in from a small chat | 15 / 15 | 160 / 217 | **186 / 240** | — | — | — | 119 / 179 | 20 / 21 | — | 7.1 / 9.0 | 18.0 | virtualized=true |
| Away leg (target to small) | 30 / 30 | 18 / 21 | **42 / 49** | — | — | — | — | 1 / 19 | — | 6.0 / 6.6 | 14.0 | virtualized=true |
| Back leg (small to target) | 30 / 30 | 68 / 75 | **94 / 99** | — | — | — | 42 / 46 | 0 / 1 | — | 6.0 / 6.6 | 17.0 | virtualized=true |
| One older page | 15 / 15 | 44 / 61 | **128 / 147** | — | — | — | — | — | — | 5.9 / 6.6 | 28.0 | virtualized=true |
| Largest sub-agent | 15 / 15 | 69 / 91 | **147 / 172** | — | — | — | 46 / 78 | — | — | 10.7 / 11.4 | 35.0 | virtualized=true |
| Largest sub-agent, child's first page + two frames | 15 | 147 / 213 | **192 / 239** | — | — | — | — | — | — | — | — | — |
| Largest sub-agent, tab found its card in the parent | 15 | **69 / 91** | — | — | — | — | — | — | — | — | — | — |
| One older page, from the button press | 15 | — | **117 / 135** | — | — | — | — | — | — | — | — | — |

| Case | Trials ok / run | First visible message | + two frames (headline) | Laid out under the cover (26 Nov definition) | Cover lifted | Spinner shown | First in DOM | Composer usable | Session row visible | 1-min load | Frame ms | List mode seen |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| (a) True cold: daemon caches wiped | 15 / 15 | 684 / 768 | **717 / 785** | 580 / 627 | 684 / 768 | 3 of 15 | 579 / 627 | 291 / 319 | 330 / 364 | 9.8 / 11.1 | 16.0 | virtualized=false |
| (b) Restart, caches kept | 15 / 15 | 539 / 578 | **563 / 608** | 432 / 462 | 539 / 578 | 0 of 15 | 431 / 461 | 294 / 308 | 325 / 433 | 10.9 / 12.5 | 19.0 | virtualized=false |
| (c) Restart after a turn | 15 / 15 | 743 / 799 | **773 / 831** | 627 / 700 | 743 / 799 | 13 of 15 | 626 / 699 | 295 / 323 | 325 / 360 | 9.7 / 11.2 | 16.0 | virtualized=false |
| Warm reload | 15 / 15 | 347 / 367 | **363 / 388** | 258 / 271 | 347 / 367 | 0 of 15 | 257 / 271 | 175 / 194 | 199 / 265 | 7.1 / 7.9 | 18.0 | virtualized=false |
| Switch in from a small chat | 15 / 15 | 115 / 171 | **210 / 255** | — | — | — | 114 / 171 | 19 / 21 | — | 6.1 / 18.4 | 21.0 | virtualized=false |
| Away leg (target to small) | 30 / 30 | 20 / 25 | **42 / 51** | — | — | — | — | 2 / 23 | — | 7.0 / 7.9 | 12.0 | virtualized=false |
| Back leg (small to target) | 30 / 30 | 30 / 33 | **74 / 84** | — | — | — | 28 / 32 | 0 / 31 | — | 7.0 / 7.9 | 29.0 | virtualized=false |
| One older page | 15 / 15 | 120 / 143 | **136 / 157** | — | — | — | — | — | — | 7.0 / 7.7 | 10.0 | virtualized=false |
| Largest sub-agent | 15 / 15 | 84 / 119 | **166 / 193** | — | — | — | 60 / 107 | — | — | 13.0 / 14.8 | 41.0 | virtualized=false |
| Largest sub-agent, child's first page + two frames | 15 | 166 / 293 | **228 / 326** | — | — | — | — | — | — | — | — | — |
| Largest sub-agent, tab found its card in the parent | 15 | **84 / 119** | — | — | — | — | — | — | — | — | — | — |
| One older page, from the button press | 15 | — | **135 / 155** | — | — | — | — | — | — | — | — | — |

| Case | Trials ok / run | First visible message | + two frames (headline) | Laid out under the cover (26 Nov definition) | Cover lifted | Spinner shown | First in DOM | Composer usable | Session row visible | 1-min load | Frame ms | List mode seen |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| (a) True cold: daemon caches wiped | 15 / 15 | 1,071 / 1,142 | **1,095 / 1,172** | 1,020 / 1,079 | 1,071 / 1,142 | 15 of 15 | 961 / 1,027 | 288 / 299 | 329 / 342 | 9.5 / 10.0 | 16.0 | virtualized=true |
| (b) Restart, caches kept | 15 / 15 | 563 / 639 | **573 / 665** | 522 / 594 | 563 / 639 | 0 of 15 | 463 / 533 | 295 / 329 | 333 / 373 | 9.1 / 9.5 | 20.0 | virtualized=true |
| (c) Restart after a turn | 15 / 15 | 1,115 / 1,827 | **1,139 / 1,865** | 1,075 / 1,827 | 1,115 / 1,718 | 15 of 15 | 1,017 / 1,759 | 292 / 369 | 335 / 403 | 8.9 / 9.8 | 16.0 | virtualized=true |
| Warm reload | 15 / 15 | 351 / 380 | **375 / 409** | 306 / 328 | 351 / 380 | 0 of 15 | 259 / 287 | 181 / 200 | 207 / 217 | 8.9 / 9.6 | 17.0 | virtualized=true |
| Switch in from a small chat | 15 / 15 | 181 / 262 | **219 / 293** | — | — | — | 153 / 234 | 18 / 21 | — | 7.0 / 10.9 | 16.0 | virtualized=true |
| Away leg (target to small) | 30 / 30 | 18 / 20 | **44 / 52** | — | — | — | — | 1 / 19 | — | 8.9 / 9.6 | 14.0 | virtualized=true |
| Back leg (small to target) | 30 / 30 | 70 / 76 | **104 / 117** | — | — | — | 43 / 47 | 0 / 1 | — | 8.9 / 9.6 | 18.0 | virtualized=true |
| One older page | 15 / 15 | 50 / 67 | **82 / 95** | — | — | — | — | — | — | 8.7 / 9.6 | 23.0 | virtualized=true |
| Largest sub-agent | 15 / 15 | — | **—** | — | — | — | — | — | — | 8.1 / 9.8 | 17.0 | virtualized=true |
| Largest sub-agent, tab found its card in the parent | 15 | **46 / 187** | — | — | — | — | — | — | — | — | — | — |
| One older page, from the button press | 15 | — | **69 / 81** | — | — | — | — | — | — | — | — | — |

| Case | Trials ok / run | First visible message | + two frames (headline) | Laid out under the cover (26 Nov definition) | Cover lifted | Spinner shown | First in DOM | Composer usable | Session row visible | 1-min load | Frame ms | List mode seen |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| (a) True cold: daemon caches wiped | 15 / 15 | 1,009 / 1,034 | **1,072 / 1,094** | 952 / 977 | 1,009 / 1,034 | 15 of 15 | 951 / 976 | 290 / 315 | 327 / 355 | 7.7 / 9.1 | 16.0 | virtualized=false |
| (b) Restart, caches kept | 15 / 15 | 510 / 557 | **569 / 594** | 449 / 472 | 510 / 557 | 0 of 15 | 449 / 472 | 288 / 304 | 319 / 332 | 9.5 / 10.0 | 18.0 | virtualized=false |
| (c) Restart after a turn | 15 / 15 | 1,068 / 1,202 | **1,126 / 1,266** | 1,012 / 1,141 | 1,068 / 1,202 | 15 of 15 | 1,011 / 1,140 | 289 / 310 | 327 / 354 | 7.2 / 8.1 | 16.0 | virtualized=false |
| Warm reload | 15 / 15 | 317 / 342 | **360 / 391** | 268 / 293 | 317 / 342 | 0 of 15 | 268 / 292 | 177 / 185 | 197 / 209 | 5.4 / 6.4 | 19.5 | virtualized=false |
| Switch in from a small chat | 15 / 15 | 144 / 231 | **191 / 275** | — | — | — | 143 / 231 | 18 / 21 | — | 4.8 / 5.5 | 16.0 | virtualized=false |
| Away leg (target to small) | 30 / 30 | 22 / 25 | **45 / 53** | — | — | — | — | 2 / 24 | — | 5.4 / 6.3 | 11.5 | virtualized=false |
| Back leg (small to target) | 30 / 30 | 28 / 32 | **61 / 66** | — | — | — | 27 / 31 | 0 / 1 | — | 5.4 / 6.3 | 25.0 | virtualized=false |
| One older page | 15 / 15 | 131 / 165 | **151 / 188** | — | — | — | — | — | — | 5.4 / 6.3 | 11.0 | virtualized=false |
| Largest sub-agent | 15 / 15 | — | **—** | — | — | — | — | — | — | 5.3 / 6.4 | 17.0 | virtualized=false |
| Largest sub-agent, tab found its card in the parent | 15 | **60 / 124** | — | — | — | — | — | — | — | — | — | — |
| One older page, from the button press | 15 | — | **149 / 186** | — | — | — | — | — | — | — | — | — |

The Codex chat still shows no brief and no child page, for the reasons the baseline gives (the card carries no prompt, and the CLI will not load the child threads from the frozen home). "Tab found its card" is the Codex number.

### The 26 November definition, against the baseline

This is the baseline's own first-visible mark, with no cover check and no extra frames. It is the closest thing here to transcript work alone. Against 26 November it still carries today's busier machine.

Page loads use the `messageRaw` probe; switches, pages and the sub-agent have no cover, so their first-visible mark is the same definition. Median / p95 (trials), change against the baseline's first visible message.

| Case | Claude: baseline | Claude: default list | Claude: plain list | Codex: baseline | Codex: default list | Codex: plain list |
|---|---:|---:|---:|---:|---:|---:|
| (a) True cold: daemon caches wiped | 669 / 706 (15) | 671 / 778 (15), +2 | 580 / 627 (15), -89 | 901 / 920 (15) | 1,020 / 1,079 (15), +119 | 952 / 977 (15), +51 |
| (b) Restart, caches kept | 445 / 466 (15) | 493 / 540 (15), +48 | 432 / 462 (15), -13 | 901 / 966 (15) | 522 / 594 (15), -379 | 449 / 472 (15), -452 |
| (c) Restart after a turn | 717 / 783 (15) | 699 / 772 (15), -18 | 627 / 700 (15), -90 | 902 / 1,229 (15) | 1,075 / 1,827 (15), +173 | 1,012 / 1,141 (15), +110 |
| Warm reload | 296 / 368 (15) | 302 / 341 (15), +6 | 258 / 271 (15), -38 | 271 / 303 (15) | 306 / 328 (15), +35 | 268 / 293 (15), -3 |
| Switch in from a small chat | 149 / 215 (15) | 160 / 217 (15), +11 | 115 / 171 (15), -34 | 161 / 199 (15) | 181 / 262 (15), +20 | 144 / 231 (15), -17 |
| Away leg (target to small) | 16 / 20 (30) | 18 / 21 (30), +2 | 20 / 25 (30), +4 | 17 / 22 (30) | 18 / 20 (30), +1 | 22 / 25 (30), +4 |
| Back leg (small to target) | 90 / 113 (30) | 68 / 75 (30), -22 | 30 / 33 (30), -61 | 69 / 81 (30) | 70 / 76 (30), +1 | 28 / 32 (30), -41 |
| One older page | 61 / 88 (15) | 44 / 61 (15), -17 | 120 / 143 (15), +59 | 60 / 76 (15) | 50 / 67 (15), -10 | 131 / 165 (15), +71 |
| Largest sub-agent | 468 / 700 (15) | 69 / 91 (15), -399 | 84 / 119 (15), -384 | — | — | — |

### Change against the baseline, with intervals

Each interval is a 95% bootstrap interval of the median difference, resampling both sides.

| Case | Claude, default | Claude, plain | Codex, default | Codex, plain |
|---|---:|---:|---:|---:|
| (a) True cold: daemon caches wiped | +82 [+54, +95] | +21 [+1, +33] | +155 [+136, +169] | +132 [+113, +141] |
| (b) Restart, caches kept | +112 [+101, +135] | +87 [+83, +106] | -369 [-377, -363] | -373 [-383, -364] |
| (c) Restart after a turn | +61 [+44, +79] | +28 [+7, +46] | +197 [+175, +213] | +184 [+166, +196] |
| Warm reload | +67 [+51, +75] | +47 [+28, +55] | +69 [+46, +80] | +54 [+35, +62] |
| Switch in from a small chat | +16 [+10, +28] | +40 [+33, +53] | +18 [-11, +22] | -10 [-36, -7] |
| Away leg (target to small) | -5 [-6, -2] | -4 [-7, -2] | -0 [-3, +2] | +0 [-4, +2] |
| Back leg (small to target) | -20 [-22, -19] | -40 [-42, -38] | +4 [-1, +8] | -40 [-45, -38] |
| One older page | +38 [+9, +43] | +46 [+38, +48] | -5 [-16, +1] | +64 [+54, +76] |
| Largest sub-agent: brief | -424 [-441, -401] | -405 [-420, -378] | — | — |
| Largest sub-agent: child's first page | -747 [-763, -731] | -711 [-727, -695] | — | — |
| Largest sub-agent: tab found its card (no extra frames) | -399 [-415, -385] | -384 [-395, -370] | -116 [-123, -112] | -102 [-109, -99] |

### Plain list against the default list

| Case | Claude | Codex |
|---|---:|---:|
| (a) True cold: daemon caches wiped | -61 [-79, -40] | -23 [-42, -4] |
| (b) Restart, caches kept | -25 [-38, -10] | -4 [-13, +6] |
| (c) Restart after a turn | -33 [-55, -13] | -13 [-30, +6] |
| Warm reload | -20 [-31, -14] | -15 [-36, +2] |
| Switch in from a small chat | +24 [+14, +34] | -28 [-32, -21] |
| Away leg (target to small) | +0 [-3, +4] | +1 [-3, +4] |
| Back leg (small to target) | -20 [-22, -17] | -44 [-47, -42] |
| One older page | +8 [+2, +13] | +69 [+63, +83] |
| Largest sub-agent: brief | +19 [-1, +47] | — |
| Largest sub-agent: child's first page | +36 [+30, +43] | — |
| Largest sub-agent: tab found its card (no extra frames) | +15 [+9, +26] | +14 [+10, +18] |

## What the batch did, item by item

- **#999, turn windows.** In effect. The UI asks for `{"turns": 10}`. Claude's first window holds 22 messages as before, and Codex's 33 instead of 22. Older pages are larger (19 and 31 messages), which costs 30 to 40 ms of frames on Claude's default list.
- **#995, Codex turn paging, and #1004, tail-first read.** Not reached by the production UI on these opens (point 5 of the short version). Either would apply only if the socket resume ran before the warm-up's full restore finished, or if the warm-up stopped running the full restore when no tail validates.
- **#988, parallel parse.** In effect. The Claude history load on a miss is 171 ms against 227, and 85 ms faster in the paired run.
- **#996, binary frames.** The UI opts in by itself in WKWebView. Not measured separately.
- **#984, history cache at turn end.** The Codex part, stamping compressed children, is the largest single win here. The turn-end refresh itself needs a real turn under the daemon and could not be exercised.
- **#1006, boot cascade fix.** Adds the cover and its hold of 50 to 110 ms on every page load, and a spinner on any miss that keeps the cover up longer than 400 ms.
- **#1005, shell asset loading.** Applies to the Tauri asset protocol. The harness serves the bundle from a loopback server, so it cannot show this.
- **#1007 and #1008, the plain list and its bounded window.** First rows appear in the frame they enter the DOM. Faster back legs and cold opens, slower older pages and first switches, as above.
- **#1010, view-model and markdown caches.** Probably behind the faster back leg on the default list: −20 ms for Claude, paired −18 [−21, −15]. Codex's back leg did not move on the default list.
- **#1011 and #982, sub-agent paging.** The child's first page arrives with the brief, in 43.6 KB in place of 19.4 MB.

## Method, and every adaptation

Unchanged from 26 November: the in-page clock (`inpage.js`); the WKWebView harness (`wkbench.swift`, same source, rebuilt); the driver's case logic; the sandboxed release daemon on port 45236 with outbound TCP denied, which may execute only itself, git and the codex CLI; a database built from the frozen copy (only `mainframe.db`, never `config.json`); the frozen 149 MB Claude chat and the frozen Codex homes; the held-back turn for (c); a fresh daemon and a fresh web view for every cold trial; trial counts of 15, or 30 for the legs; and the 1280 by 720 window. The production bundle was built with `VITE_DAEMON_PORT=45236` after unsetting `DAEMON_PORT`, `VITE_DAEMON_HTTP_PORT`, `VITE_DAEMON_WS_PORT` and `MAINFRAME_MCP_TOKEN`. The release daemon was built with `CARGO_INCREMENTAL=0`.

Adaptations:

1. **WKWebView only.** No Chromium runs, by the owner's rule.
2. **No load gating.** Each trial still records the one-minute load. Medians per case ran from 4.8 to 13.0, and one control batch ran at 14.4.
3. **The transcript list setting.** The app keeps it in `localStorage['mf:ui-prefs']`, its zustand persist record at version 9, as `state.plainTranscript`. For the plain list the injected script writes `plainTranscript: true` into that record at document start, before the app's script reads it. For the default list it leaves storage alone, so the app starts on its default. Every trial reads `data-virtualized` from the list, and every trial in the tables saw the mode it was meant to.
4. **First visible now needs the boot cover gone.** #1006 puts an opaque `content-card-boot-cover` over the card at boot. A message under it is laid out but not seen. The 26 November definition is kept as a separate mark (`messageRaw`) and reported. Four extra probes stamp the cover appearing, the cover lifting, the boot spinner, and the first visible session row. They are `querySelector` checks in the same frame callback.
5. **Sub-agent marks.** On the plain list the tab's scroll owner wraps its children in one content div, so the "tab found its card" check also looks one level deeper for the tab's loading note. The child's first page no longer waits for the loading note to appear and go. The daemon keeps the page after the first open, so later pages arrive inside one frame and the note never shows. The mark is now the first frame with no loading note, no error note, and more than 10 elements in the steps block, which always holds its bottom paging slot of a few elements. The first Claude default-list sub-agent batch ran under the old mark: 14 trials, each timing out on the child page. It is superseded and listed below. Its brief and card marks match the rerun.
6. **Run copies stay at the baseline's path.** The Codex CLI's state stores absolute rollout paths under `2026-11-26-session-open-corrected/private/run/codex/home`, so `prepare.py` still builds run copies there. They were deleted at the end.
7. **Cache wipe.** Case (a) still deletes `instance/cache`. On this main that directory holds `history`, `history-sources` and `transcript-tails`, and nothing else under the data directory is a history cache. The daemon now also writes caches at shutdown for chats with a pending turn-end refresh. None had one here.
8. **Case (b) needs no extra prime.** I first added a second untimed open, expecting the adapter-window answer to skip the tail write. That path never runs (point 5), the first open writes the tail, and the cache directory held four files after one prime, as on 26 November. I removed the extra prime before the measured runs.
9. **`historyTurns` left at its default of 10.** Binary history frames left as the UI sets them, opted in on WKWebView. Sub-agent paging needed no change, since the mark is the first page.
10. **The bench hook.** `bench-hook-acf84635b.patch` adds the same `benchOpenSubagent` export as the 26 November patch, behind `VITE_SESSION_OPEN_BENCH`, built only into the sub-agent bundle. No daemon instrumentation.
11. **Control run.** Added, as described above. It uses the same harness with the baseline build's daemon and bundle (`BENCH_EXE`, `BENCH_UI_ROOT`, `BENCH_DATA_DIR` in `suite.py`).

## Not run

- Chromium, by rule.
- The instrumented daemon stage breakdown. The patch does not apply, and porting it across this batch would change what the spans wrap. The log marks above replace part of it.
- A restart after a turn that the daemon itself observed. Without a provider turn the turn-end refresh in #984 cannot run, so the realistic (c) is not measured. It should equal (b).
- The Codex brief and child page, for the baseline's reasons.
- Codex (c), the switches and the sub-agent in the control run. The control covers the cold cases and the warm group only.
- The real Tauri shell, its asset protocol (#1005) and its process start. Never launched, by rule.

## Superseded batches

| Session | List | Case | Trials | + two frames, median / p95 | 1-min load, median |
|---|---|---|---:|---:|---:|
| claude | default list | Largest sub-agent | 14 | 140 / 173 | 5.8 |

An earlier start of the matrix, stopped after the Claude default-list cold cases once I found the boot cover, is kept in `data/stopped-before-cover-probe/`. It uses the 26 November definition only and is in no table.

## Files and cleanup

- `REPORT.md`, this file, built by `build_report.py` from `report_template.md`, `data/tables.md` (from `summarize_final.py`) and `data/control.md` (from `control_compare.py`).
- `data/browser.jsonl` and `data/daemon.jsonl`: one line per timed action, and the daemon events, load and peak memory per browser session. `data/control/` and `data/paired/` hold the control run. `data/summary.json` has the numbers behind the tables. None of them holds transcript content.
- The harness: `inpage.js`, `driver.cjs`, `wkbench.swift`, `suite.py`, `boot.py`, `prepare.py`, `codex_tool.py`, `build_codex_home.py`, `build_ui.sh`, and the chain scripts `run_all.sh`, `run_rest.sh` and `run_control.sh`.
- Build logs: `build.log`, `ui-build.log`, `build-control.log`, `ui-build-control.log`.

To rerun: create a worktree at the commit to test, apply `bench-hook-acf84635b.patch`, build the release daemon and copy it to `private/bin/mainframe-daemon`, run `build_ui.sh`, compile `wkbench.swift` to `private/wkbench/wkbench`, then run `./run_all.sh` and `python3 build_report.py`. One case can be rerun alone, for example `BENCH_LIST=plain python3 suite.py cold_cached claude webkit`.
