# Session-open benchmark, corrected (26 November 2026)

> Copied from the run folder. Raw data, built files and local paths are not in the repository. A comparison with other products was removed.

Mainframe main at `c7815b4a`, release daemon, production UI bundle. Times are milliseconds from the action to the first visible message plus two animation frames, measured inside the page. Each cell is median / p95 (trials). The p95 is the nearest rank, which is the slowest trial for 15 samples.

| Case | Claude, Chromium | Claude, WebKit | Codex, Chromium | Codex, WebKit |
|---|---:|---:|---:|---:|
| (a) True cold: daemon caches wiped | 627 / 644 (15) | 696 / 734 (15) | 860 / 967 (15) | 940 / 960 (15) |
| (b) Restart, caches kept | 379 / 427 (15) | 476 / 491 (15) | 846 / 897 (15) | 942 / 1,009 (15) |
| (c) Restart after a turn | 643 / 661 (15) | 745 / 809 (15) | 844 / 897 (15) | 942 / 1,268 (15) |
| Warm reload | 251 / 347 (15) | 316 / 387 (15) | 200 / 258 (15) | 306 / 343 (15) |
| Switch in from a small chat | 162 / 248 (15) | 170 / 238 (15) | 149 / 183 (15) | 201 / 254 (15) |
| Away leg (target to small) | 46 / 47 (30) | 47 / 50 (30) | 44 / 46 (30) | 44 / 48 (30) |
| Back leg (small to target) | 82 / 98 (30) | 114 / 132 (30) | 83 / 85 (30) | 100 / 125 (30) |
| One older page | 78 / 96 (15) | 90 / 126 (15) | 77 / 91 (15) | 87 / 105 (15) |
| Largest sub-agent: brief | 489 / 550 (15) | 571 / 1,070 (15) | — | — |
| Largest sub-agent: child's first page | 750 / 817 (15) | 939 / 986 (14) | — | — |
| Largest sub-agent: tab found its card (no extra frames) | 391 / 459 (15) | 468 / 700 (15) | 129 / 158 (15) | 162 / 221 (15) |

The Codex chat has no brief and no child page: the brief block never rendered for its sub-agent, and the child transcripts cannot be loaded from the frozen home. "Tab found its card" is the mark both chats share. For Codex, case (b) equals case (a): the daemon never writes a cache for this session. See "Codex" below.

## The short version

1. A first-ever open of the 149 MB Claude chat takes 627 ms in Chromium and 696 ms in WKWebView. The rerun on main reported 1,147. That median sat on a Playwright poll step. The architecture review guessed 650 to 750.
2. A restart with the caches in place opens it in 379 ms. A restart after the chat ran one more turn takes 643 ms, because the caches are stale and the daemon parses all 149 MB again. The gap is 264 ms in Chromium and 269 ms in WKWebView. That is what "refresh the caches at turn end" buys.
3. WKWebView is 70 to 100 ms slower than Chromium on cold opens, 65 ms on a reload and about 30 ms on a switch back. About 50 ms of the cold difference is already there when the composer becomes usable, before any transcript work.
4. The 231 MB Codex chat opens in about 850 ms in Chromium and 940 ms in WKWebView, and it never gets faster on restart. Its two sub-agent rollouts are zstd-compressed on disk, the daemon cannot stamp them, so it never writes a cache for this chat. With those two files decompressed, a cached restart takes 414 ms.
5. The largest Claude sub-agent shows its brief after 489 ms and its first page after 750 ms. The tab finds its tool call at 391 ms. A switch back takes 82 ms, a first switch 162 ms, one older page 78 ms.

## What changed in the method

The clock now runs inside the page. `inpage.js` is injected at document start, in Chromium through Playwright's init script and in WKWebView as a user script. It does three things.

- It marks the action. For a page load the mark is navigation start, which is `performance.now() = 0`. For a click it is a capture-phase `click` listener on the session row, so the mark is the DOM event itself. The benchmark dispatches that click from inside the page, so no automation sits between the mark and the event.
- It checks once per animation frame whether a transcript message is visible. Visible means an element with `data-message-id` inside the thread viewport, with a non-empty box that intersects the viewport and a computed `visibility` of `visible`. The list hides itself with `visibility: hidden` until its last row has rendered, so this matters. The frame where the check first holds is "first visible message". Two frames later is the headline number. A `MutationObserver` separately stamps the moment the first message element enters the DOM, without forcing layout.
- It stamps the composer on the first frame its input is laid out and enabled.

The check runs at the start of a frame, where the layout it forces is the layout that frame needs anyway. Results leave the page through a script message handler in WKWebView and an exposed function in Chromium. Node only sequences the steps.

Other changes from the rerun on main:

- Every cold trial starts a fresh browser and a fresh daemon. Boot opens the most recent chat by itself, as the app does, so cold cases need no click. The small comparison chat was given an older date so boot picks the target.
- "Switch in from a small chat" now boots into the small chat (it is made the most recent one for that group) and then clicks the target. The page has never held the target's transcript. The earlier runner booted into the target first.
- Away and back are timed as two legs.
- The older page is timed twice, from the scroll to the top and from the button press.
- The sub-agent case records the brief, and then the child's first page: the frame after the tab's "Loading sub-agent history" note has appeared and gone.
- Git works in the sandbox now. `/usr/bin/git` is a shim that executes the developer-tools binary, which the earlier profile did not allow. With that profile every git call failed when I tried it here, so the baseline and the rerun on main most likely ran with failing git. The three git requests at boot now do real work on the empty scratch repository.
- Peak resident memory is sampled every 250 ms for the daemon's process tree and the browser's.
- Each recorded browser session waits for the one-minute load average to fall below a limit first. The limit was between 5 and 8.5, depending on how busy the Mac was with other work. The tables give the load of every case.

Not changed: the sandboxed release daemon on port 45236 with outbound TCP denied, the minimized database, the frozen Claude session, the 1280 by 720 viewport, the warm OS file cache.

## Results by session and engine

Columns: the first frame a message was visible, the same plus two frames, the first message element in the DOM, the first frame the composer was usable, and the one-minute load when the trial started. All are median / p95.

### Claude, Chromium

| Case | Trials ok / run | First visible message | + two frames (headline) | First in DOM | Composer usable | 1-min load | Frame ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| (a) True cold: daemon caches wiped | 15 / 15 | 595 / 613 | **627 / 644** | 568 / 586 | 220 / 226 | 5.2 / 5.3 | 16.6 |
| (b) Restart, caches kept | 15 / 15 | 348 / 401 | **379 / 427** | 320 / 372 | 220 / 240 | 5.1 / 5.4 | 14.4 |
| (c) Restart after a turn | 15 / 15 | 610 / 630 | **643 / 661** | 584 / 604 | 211 / 221 | 4.1 / 5.2 | 16.7 |
| Warm reload | 15 / 15 | 223 / 314 | **251 / 347** | 205 / 293 | 91 / 115 | 4.9 / 5.1 | 16.3 |
| Switch in from a small chat | 15 / 15 | 134 / 218 | **162 / 248** | 104 / 190 | 16 / 18 | 4.9 / 5.0 | 16.1 |
| Away leg (target to small) | 30 / 30 | 15 / 18 | **46 / 47** | — | 1 / 12 | 4.8 / 5.1 | 15.1 |
| Back leg (small to target) | 30 / 30 | 58 / 68 | **82 / 98** | 40 / 44 | 1 / 15 | 4.8 / 5.1 | 15.8 |
| One older page | 15 / 15 | 46 / 70 | **78 / 96** | — | — | 4.8 / 5.1 | 14.5 |
| Largest sub-agent | 15 / 15 | 391 / 459 | **489 / 550** | 351 / 411 | — | 5.7 / 6.0 | 16.6 |
| Largest sub-agent, child's first page + two frames | 15 | 728 / 794 | **750 / 817** | — | — | — | — |
| Largest sub-agent, tab found its card in the parent | 15 | **391 / 459** | — | — | — | — | — |
| One older page, from the button press | 15 | — | **70 / 86** | — | — | — | — |

### Claude, WKWebView

| Case | Trials ok / run | First visible message | + two frames (headline) | First in DOM | Composer usable | 1-min load | Frame ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| (a) True cold: daemon caches wiped | 15 / 15 | 669 / 706 | **696 / 734** | 611 / 648 | 271 / 295 | 5.8 / 6.6 | 17.0 |
| (b) Restart, caches kept | 15 / 15 | 445 / 466 | **476 / 491** | 394 / 409 | 273 / 278 | 5.7 / 6.1 | 17.0 |
| (c) Restart after a turn | 15 / 15 | 717 / 783 | **745 / 809** | 661 / 727 | 275 / 288 | 5.2 / 5.9 | 17.0 |
| Warm reload | 15 / 15 | 296 / 368 | **316 / 387** | 254 / 322 | 157 / 182 | 4.8 / 5.3 | 17.0 |
| Switch in from a small chat | 15 / 15 | 149 / 215 | **170 / 238** | 98 / 165 | 15 / 24 | 3.8 / 4.1 | 16.0 |
| Away leg (target to small) | 30 / 30 | 16 / 20 | **47 / 50** | — | 1 / 2 | 4.8 / 5.3 | 15.0 |
| Back leg (small to target) | 30 / 30 | 90 / 113 | **114 / 132** | 45 / 50 | 1 / 1 | 4.8 / 5.3 | 16.0 |
| One older page | 15 / 15 | 61 / 88 | **90 / 126** | — | — | 4.8 / 5.3 | 20.0 |
| Largest sub-agent | 15 / 15 | 468 / 700 | **571 / 1,070** | 442 / 570 | — | 5.3 / 5.6 | 17.0 |
| Largest sub-agent, child's first page + two frames | 14 | 904 / 941 | **939 / 986** | — | — | — | — |
| Largest sub-agent, tab found its card in the parent | 15 | **468 / 700** | — | — | — | — | — |
| One older page, from the button press | 15 | — | **73 / 104** | — | — | — | — |

### Codex, Chromium

| Case | Trials ok / run | First visible message | + two frames (headline) | First in DOM | Composer usable | 1-min load | Frame ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| (a) True cold: daemon caches wiped | 15 / 15 | 830 / 945 | **860 / 967** | 808 / 920 | 213 / 259 | 5.0 / 5.6 | 16.7 |
| (b) Restart, caches kept | 15 / 15 | 816 / 868 | **846 / 897** | 794 / 845 | 216 / 225 | 4.9 / 7.2 | 16.7 |
| (c) Restart after a turn | 15 / 15 | 813 / 867 | **844 / 897** | 792 / 845 | 212 / 219 | 5.3 / 6.7 | 16.7 |
| Warm reload | 15 / 15 | 173 / 226 | **200 / 258** | 158 / 212 | 86 / 120 | 3.6 / 4.2 | 15.1 |
| Switch in from a small chat | 15 / 15 | 122 / 151 | **149 / 183** | 99 / 115 | 15 / 20 | 4.5 / 5.0 | 15.2 |
| Away leg (target to small) | 30 / 30 | 14 / 20 | **44 / 46** | — | 1 / 2 | 3.5 / 4.2 | 14.3 |
| Back leg (small to target) | 30 / 30 | 53 / 56 | **83 / 85** | 37 / 41 | 1 / 1 | 3.5 / 4.2 | 15.2 |
| One older page | 15 / 15 | 45 / 57 | **77 / 91** | — | — | 3.6 / 4.2 | 15.2 |
| Largest sub-agent | 0 / 15 | — | — | — | — | — | — |
| Largest sub-agent, tab found its card in the parent | 15 | **129 / 158** | — | — | — | — | — |
| One older page, from the button press | 15 | — | **68 / 79** | — | — | — | — |

### Codex, WKWebView

| Case | Trials ok / run | First visible message | + two frames (headline) | First in DOM | Composer usable | 1-min load | Frame ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| (a) True cold: daemon caches wiped | 15 / 15 | 901 / 920 | **940 / 960** | 868 / 889 | 276 / 292 | 5.8 / 6.2 | 17.0 |
| (b) Restart, caches kept | 15 / 15 | 901 / 966 | **942 / 1,009** | 869 / 934 | 274 / 291 | 5.9 / 6.8 | 17.0 |
| (c) Restart after a turn | 15 / 15 | 902 / 1,229 | **942 / 1,268** | 872 / 1,196 | 274 / 295 | 5.1 / 5.8 | 17.0 |
| Warm reload | 15 / 15 | 271 / 303 | **306 / 343** | 249 / 277 | 155 / 176 | 3.6 / 4.0 | 17.0 |
| Switch in from a small chat | 15 / 15 | 161 / 199 | **201 / 254** | 127 / 162 | 19 / 21 | 5.8 / 7.2 | 17.0 |
| Away leg (target to small) | 30 / 30 | 17 / 22 | **44 / 48** | — | 1 / 2 | 3.6 / 4.0 | 14.0 |
| Back leg (small to target) | 30 / 30 | 69 / 81 | **100 / 125** | 42 / 47 | 1 / 1 | 3.6 / 4.0 | 16.5 |
| One older page | 15 / 15 | 60 / 76 | **87 / 105** | — | — | 3.6 / 4.0 | 18.0 |
| Largest sub-agent | 0 / 15 | — | — | — | — | — | — |
| Largest sub-agent, tab found its card in the parent | 15 | **162 / 221** | — | — | — | — | — |
| One older page, from the button press | 15 | — | **74 / 91** | — | — | — | — |

Reading notes:

- The composer is usable long before the transcript: about 220 ms after navigation in Chromium and 270 ms in WKWebView on a cold open, and within a frame on a switch.
- The gap between "first in DOM" and "first visible" is the list waiting for its last row before it reveals itself. In Chromium that gap is 27 ms on a cold open and 18 ms on a switch back. In WKWebView it is 51 to 58 ms and 45 ms.
- Two frames cost 28 to 33 ms at the 60 Hz both engines ran at. The sub-agent case is the exception: the two frames after the brief take about 100 ms, because the page is busy with the parent history it just loaded.
- The Codex "Largest sub-agent" row shows no successful trial because it waits for a brief that this chat never renders. The "tab found its card" row below it is the usable Codex number.
- A click dispatched inside the page is a little cheaper than a real pointer click. On the trials where Playwright clicked the row with the mouse, the page's own clock from the click event to the first visible message read 77 ms for a switch back (8 trials, load 5.2) against 59 ms for the dispatched click. Treat the switch numbers as 15 to 20 ms optimistic for a real click. I did not find where those milliseconds go.

## The polling error of the old method

Chromium only. On each of these trials the original runner's code timed the action from Node (`locator.waitFor()`, then two frames), while the page timed the same action. The in-page number is put on Node's clock by adding the offset between Node's start and the in-page mark, so the difference is only what the waiting added.

| Session | Case | Method | Trials | Node-side result | In-page result, same clock | Error (Node minus in-page): median / p95 / min / max |
|---|---|---|---:|---:|---:|---:|
| claude | (a) True cold: daemon caches wiped | Original runner (locator.waitFor, then two frames) | 15 | 662 / 1,259 | 660 / 943 | 2 / 432 / 2 / 432 |
| claude | (a) True cold: daemon caches wiped | Per-frame polling from Node | 15 | 618 / 1,204 | 617 / 1,203 | 1 / 2 / 1 / 2 |
| claude | Warm reload | Original runner (locator.waitFor, then two frames) | 8 | 266 / 371 | 250 / 369 | 1 / 17 / 1 / 17 |
| claude | Warm reload | Per-frame polling from Node | 18 | 223 / 329 | 222 / 327 | 1 / 1 / 0 / 1 |
| claude | Switch in from a small chat | Per-frame polling from Node | 10 | 189 / 274 | 188 / 273 | 1 / 2 / 1 / 2 |
| claude | Back leg (small to target) | Original runner (locator.waitFor, then two frames) | 8 | 126 / 129 | 121 / 128 | 1 / 16 / 1 / 16 |
| claude | Back leg (small to target) | Per-frame polling from Node | 18 | 98 / 130 | 95 / 127 | 2 / 3 / -4 / 3 |
| claude | One older page | Original runner (locator.waitFor, then two frames) | 8 | 123 / 144 | 113 / 131 | 7 / 17 / 1 / 17 |
| claude | One older page | Per-frame polling from Node | 18 | 75 / 93 | 73 / 91 | 2 / 2 / 1 / 2 |
| claude | Largest sub-agent | Original runner (locator.waitFor, then two frames) | 5 | 505 / 550 | 488 / 526 | 17 / 24 / 17 / 24 |
| claude | Largest sub-agent | Per-frame polling from Node | 14 | 419 / 428 | 393 / 403 | 24 / 30 / 22 / 30 |
| codex | (a) True cold: daemon caches wiped | Original runner (locator.waitFor, then two frames) | 5 | 1,148 / 1,427 | 969 / 1,346 | 179 / 214 / 47 / 214 |
| codex | (a) True cold: daemon caches wiped | Per-frame polling from Node | 5 | 922 / 1,371 | 921 / 1,370 | 1 / 2 / 1 / 2 |
| codex | Warm reload | Original runner (locator.waitFor, then two frames) | 8 | 261 / 314 | 230 / 276 | 22 / 39 / 15 / 39 |
| codex | Warm reload | Per-frame polling from Node | 8 | 195 / 244 | 194 / 243 | 1 / 2 / 1 / 2 |
| codex | Back leg (small to target) | Original runner (locator.waitFor, then two frames) | 8 | 127 / 129 | 112 / 114 | 15 / 17 / 2 / 17 |
| codex | Back leg (small to target) | Per-frame polling from Node | 8 | 88 / 107 | 87 / 106 | 1 / 1 / 1 / 1 |
| codex | One older page | Original runner (locator.waitFor, then two frames) | 8 | 115 / 164 | 115 / 130 | 1 / 34 / 1 / 34 |
| codex | One older page | Per-frame polling from Node | 8 | 79 / 109 | 76 / 106 | 3 / 3 / 3 / 3 |

On a cold open the old method is either right or wrong by a whole poll step. Of 15 trials, 12 came out within 2 ms of the page's own number, one was 16 ms late, and two were 316 and 432 ms late. `waitFor` re-checks 0, 20, 70, 170, 270, 770 and 1,270 ms after it is called. On this fixture the first message appears close to the 270 ms check. A trial that makes that check reports about 645 ms (five of the fifteen read exactly 645) and one that misses it waits for the 770 ms check and reports 1,145 or more. So the old cold number can only be about 645 or about 1,150, and the median flips between them when a typical open moves a few milliseconds. In the rerun on main it sat on the late step (median 1,147, fastest trial 661). Here it sat on the early one. For the Codex chat the old method was 47 to 214 ms late on all five trials.

For reloads, switches and older pages the waiting itself adds 1 to 17 ms, because those finish inside the dense early checks. The old numbers for those cases were high for another reason: they include Playwright's own time to perform the click, a median of 12 to 20 ms on a switch back, 43 ms on a first switch and 41 to 51 ms on the older-page button.

Per-frame polling from Node is 1 to 3 ms off on page loads and switches.

## Where a cold open spends its time

Instrumented daemon, Chromium, five trials per case, daemon spans placed on the page's clock through `performance.timeOrigin`. The instrumented trials are kept out of the tables above.

Claude, first-ever open:

| Mark | ms after navigation start (median) |
|---|---:|
| POST /resume handler start | 193 |
| source_fingerprint start | 195 |
| source_fingerprint end | 201 |
| adapter_history start | 201 |
| composer usable (first) | 216 |
| adapter_history end | 403 |
| POST /resume handler end | 423 |
| snapshot_serialize start | 423 |
| resume_prepare_inclusive start | 425 |
| pr_scan start | 437 |
| snapshot_serialize end | 450 |
| snapshot_write start | 450 |
| pr_scan end | 457 |
| plan_and_skills start | 457 |
| plan_and_skills end | 458 |
| snapshot_write end | 473 |
| resume_prepare_inclusive end | 496 |
| first message in DOM | 568 |
| first visible message | 595 |
| plus two frames | 625 |

Claude, restart with caches kept:

| Mark | ms after navigation start (median) |
|---|---:|
| POST /resume handler start | 207 |
| POST /resume handler end | 219 |
| composer usable (first) | 228 |
| resume_prepare_inclusive start | 258 |
| resume_prepare_inclusive end | 268 |
| source_fingerprint start | 271 |
| source_fingerprint end | 272 |
| first message in DOM | 338 |
| pr_scan start | 349 |
| first visible message | 366 |
| pr_scan end | 375 |
| plan_and_skills start | 375 |
| plus two frames | 393 |
| plan_and_skills end | 527 |

Claude, restart after a turn:

| Mark | ms after navigation start (median) |
|---|---:|
| POST /resume handler start | 197 |
| source_fingerprint start | 216 |
| composer usable (first) | 219 |
| source_fingerprint end | 227 |
| adapter_history start | 279 |
| adapter_history end | 459 |
| snapshot_serialize start | 478 |
| POST /resume handler end | 479 |
| resume_prepare_inclusive start | 480 |
| pr_scan start | 494 |
| snapshot_serialize end | 507 |
| snapshot_write start | 507 |
| pr_scan end | 514 |
| plan_and_skills start | 514 |
| plan_and_skills end | 515 |
| snapshot_write end | 533 |
| resume_prepare_inclusive end | 550 |
| first message in DOM | 618 |
| first visible message | 644 |
| plus two frames | 675 |

The same first-ever open as four intervals, next to the review's table (section 5.1), which came from one trace:

| Stage | Review, one trace | Measured, median of 5 |
| --- | ---: | ---: |
| Page load, boot requests, session list, auto-open, up to `POST /resume` | 231 | 193 |
| Daemon loads the history (`POST /resume`) | 243 | 230 |
| Socket resume: seed the revision log, build the window, serialize, compress | 71 | 71 |
| Wire, decode, convert, render, up to the first message in the DOM | 100 to 200, uncertain | 72 |
| List reveals itself (first visible message) | included above | 27 |
| Two more frames | not counted | 30 |

What the daemon is asked at boot, and when:

| Route | Handler starts, ms after navigation | Handler ends |
|---|---:|---:|
| `/health` | 117 | 117 |
| `/` | 125 | 125 |
| `/api/projects` | 155 | 155 |
| `/api/tags` | 155 | 155 |
| `/api/automation-interactions` | 156 | 157 |
| `/api/chats` | 158 | 159 |
| `/api/adapters` | 159 | 167 |
| `/api/tunnel/ports` | 159 | 159 |
| `/api/providers/{id}/quota` | 159 | 159 |
| `/api/providers/cli-status` | 159 | 159 |
| `/api/commands` | 174 | 174 |
| `/api/chats/{id}` | 193 | 193 |
| `/api/chats/{id}/resume` | 193 | 423 |
| `/api/chats/{chatId}/background-tasks` | 208 | 208 |

The first request of any kind reaches the daemon at 117 ms. Before that the page is loading and starting its script. The session list is asked for at 158 ms and the chat at 193 ms.

### Daemon stages, bytes read and memory

| Session | Engine | Case | Trials | Daemon history load ms | Daemon peak RSS MiB | Browser peak RSS MiB | WebSocket bytes received by first view |
|---|---|---|---:|---:|---:|---:|---:|
| claude | chromium | (a) True cold: daemon caches wiped | 15 | 221.7 / 238.2 | 474 / 476 | 500 / 508 | 197,105 / 197,105 |
| claude | chromium | (b) Restart, caches kept | 15 | 39.1 / 54.0 | 227 / 229 | 500 / 503 | 193,663 / 193,663 |
| claude | chromium | (c) Restart after a turn | 15 | 240.0 / 248.8 | 390 / 488 | 499 / 503 | 197,105 / 197,105 |
| claude | chromium | Warm group (reload, switches, older page) | 1 | 63.9 / 63.9 | 371 / 371 | 678 / 678 | 197,105 / 197,105 |
| claude | chromium | Switch in from a small chat | 15 | 0.1 / 0.7 | 371 / 371 | 502 / 504 | 193,572 / 193,572 |
| claude | chromium | Largest sub-agent | 15 | 0.0 / 43.8 | 722 / 828 | 800 / 832 | 19,402,791 / 19,402,791 |
| claude | webkit | (a) True cold: daemon caches wiped | 15 | 227.0 / 244.2 | 473 / 475 | 344 / 346 | 197,105 / 197,105 |
| claude | webkit | (b) Restart, caches kept | 15 | 43.5 / 47.3 | 226 / 228 | 349 / 352 | 193,663 / 193,663 |
| claude | webkit | (c) Restart after a turn | 15 | 248.1 / 290.4 | 389 / 497 | 343 / 346 | 197,105 / 197,105 |
| claude | webkit | Warm group (reload, switches, older page) | 1 | 61.4 / 61.4 | 370 / 370 | 657 / 657 | 197,105 / 197,105 |
| claude | webkit | Switch in from a small chat | 15 | 0.2 / 1.4 | 364 / 364 | 354 / 356 | 193,572 / 193,572 |
| claude | webkit | Largest sub-agent | 15 | 0.0 / 50.0 | 687 / 821 | 761 / 818 | 19,402,791 / 19,402,791 |
| codex | chromium | (a) True cold: daemon caches wiped | 15 | 424.2 / 486.8 | 555 / 559 | 490 / 511 | 169,968 / 170,020 |
| codex | chromium | (b) Restart, caches kept | 15 | 425.0 / 460.5 | 554 / 558 | 490 / 493 | 169,960 / 170,008 |
| codex | chromium | (c) Restart after a turn | 15 | 413.5 / 451.7 | 555 / 558 | 489 / 494 | 169,996 / 170,064 |
| codex | chromium | Warm group (reload, switches, older page) | 1 | 507.7 / 507.7 | 546 / 546 | 694 / 694 | 172,770 / 172,770 |
| codex | chromium | Switch in from a small chat | 15 | 0.1 / 0.3 | 559 / 559 | 490 / 499 | 166,888 / 166,888 |
| codex | chromium | Largest sub-agent | 15 | 0.0 / 421.8 | 557 / 557 | 573 / 578 | — |
| codex | webkit | (a) True cold: daemon caches wiped | 15 | 435.9 / 454.8 | 526 / 551 | 330 / 334 | 169,964 / 170,036 |
| codex | webkit | (b) Restart, caches kept | 15 | 436.9 / 495.6 | 523 / 554 | 330 / 336 | 169,964 / 170,040 |
| codex | webkit | (c) Restart after a turn | 15 | 436.1 / 485.3 | 536 / 551 | 332 / 334 | 169,972 / 172,842 |
| codex | webkit | Warm group (reload, switches, older page) | 1 | 447.7 / 447.7 | 495 / 495 | 542 / 542 | 172,722 / 172,722 |
| codex | webkit | Switch in from a small chat | 15 | 0.3 / 0.6 | 548 / 548 | 345 / 354 | 166,976 / 166,976 |
| codex | webkit | Largest sub-agent | 15 | 0.0 / 797.2 | 559 / 559 | 475 / 486 | — |

Peak RSS for the daemon covers its process tree, so the Codex rows include the temporary `codex app-server`. The WebKit browser figure is the harness plus the WebKit helper processes that appeared while it ran, which is an approximation. "WebSocket bytes" counts what the page received on all sockets between the action and the end of the measurement.

Per trial, the sum of each stage inside that trial. Median / p95 across trials. Stages can overlap.


**Claude** (trials: (a) True cold: daemon caches wiped 5, (b) Restart, caches kept 5, (c) Restart after a turn 5, warm group 1, Largest sub-agent 3)

| Stage | (a) True cold: daemon caches wiped | (b) Restart, caches kept | (c) Restart after a turn | Warm group | Largest sub-agent |
|---|---:|---:|---:|---:|---:|
| transcript bytes read | 149,334,619 / 149,334,619 | 149,334,619 / 149,334,619 | 149,334,619 / 149,334,619 | 149,334,619 / 149,334,619 | 174,318,268 / 323,652,887 |
| replay JSON bytes (largest batch) | 349,363 / 349,363 | 349,363 / 349,363 | 349,363 / 349,363 | 349,363 / 349,363 | 13,438,829 / 13,438,829 |
| http_handler | 332.6 / 496.0 | 106.7 / 147.8 | 388.9 / 399.0 | 1,780.8 / 1,780.8 | 264.5 / 292.0 |
| git_exec | 91.0 / 172.8 | 89.0 / 105.0 | 99.0 / 102.0 | 1,264.8 / 1,264.8 | 124.0 / 128.4 |
| history_load | 220.6 / 259.4 | 45.7 / 46.3 | 253.5 / 256.5 | 47.3 / 47.3 | 0.0 / 47.9 |
| adapter_history | 202.3 / 234.5 | — | 180.7 / 183.0 | — | — |
| transcript_read | 195.7 / 220.2 | 149.3 / 161.5 | 175.0 / 177.5 | 184.9 / 184.9 | 135.5 / 262.4 |
| plan_and_skills | 1.1 / 1.8 | 151.0 / 162.7 | 1.0 / 1.4 | 186.7 / 186.7 | 0.0 / 158.6 |
| resume_prepare_inclusive | 72.4 / 104.6 | 9.6 / 9.9 | 69.6 / 84.0 | 165.2 / 165.2 | 13.5 / 26.9 |
| replay_deflate | 1.6 / 1.6 | 1.6 / 1.6 | 1.6 / 1.7 | 27.5 / 27.5 | 80.3 / 134.6 |
| snapshot_serialize | 27.4 / 37.0 | — | 27.9 / 28.1 | — | — |
| snapshot_write | 22.5 / 39.7 | — | 26.9 / 43.4 | — | — |
| pr_scan | 20.2 / 22.6 | 26.1 / 28.9 | 20.5 / 20.7 | 22.4 / 22.4 | 0.0 / 29.2 |
| tail_lookup | 0.1 / 0.5 | 9.6 / 9.9 | 0.5 / 0.6 | 14.1 / 14.1 | 1.1 / 12.9 |
| replay_serialize | 0.3 / 0.3 | 0.3 / 0.3 | 0.3 / 0.3 | 1.6 / 1.6 | 13.6 / 25.9 |
| source_fingerprint | 7.7 / 10.1 | 1.7 / 3.6 | 9.4 / 11.0 | 1.5 / 1.5 | 0.0 / 2.7 |
| transcript read passes | 1 / 1 | 1 / 1 | 1 / 1 | 1 / 1 | 2 / 3 |
| mentions | 0.5 / 0.7 | 0.6 / 0.8 | 0.5 / 0.6 | 0.7 / 0.7 | 0.0 / 1.1 |
| sql_all | 0.1 / 1.8 | 0.2 / 0.3 | 0.1 / 0.4 | 0.6 / 0.6 | 0.1 / 0.1 |

**Codex** (trials: (a) True cold: daemon caches wiped 5, (b) Restart, caches kept 5, (c) Restart after a turn 5, warm group 1, Largest sub-agent 3)

| Stage | (a) True cold: daemon caches wiped | (b) Restart, caches kept | (c) Restart after a turn | Warm group | Largest sub-agent |
|---|---:|---:|---:|---:|---:|
| transcript bytes read | 231,346,668 / 231,346,668 | 231,346,668 / 231,346,668 | 231,349,231 / 231,349,231 | 231,346,668 / 231,346,668 | 0 / 231,346,668 |
| replay JSON bytes (largest batch) | 339,122 / 339,122 | 339,122 / 339,122 | 339,122 / 339,122 | 339,122 / 339,122 | 688,774 / 688,774 |
| http_handler | 564.8 / 592.9 | 582.5 / 607.6 | 723.2 / 730.0 | 2,913.0 / 2,913.0 | 250.2 / 678.7 |
| git_exec | 79.0 / 91.8 | 83.6 / 102.9 | 131.2 / 137.2 | 1,367.6 / 1,367.6 | 101.1 / 105.6 |
| history_load | 422.3 / 427.6 | 419.6 / 428.9 | 469.6 / 493.4 | 519.5 / 519.5 | 0.0 / 493.7 |
| adapter_history | 418.3 / 423.5 | 416.5 / 424.6 | 465.5 / 487.6 | 513.9 / 513.9 | 0.0 / 489.3 |
| codex_thread_read | 332.8 / 335.3 | 329.6 / 331.8 | 351.3 / 372.3 | 418.8 / 418.8 | 0.0 / 391.5 |
| transcript_read | 285.3 / 291.8 | 292.3 / 295.4 | 334.7 / 360.7 | 328.6 / 328.6 | 0.0 / 302.1 |
| resume_prepare_inclusive | 117.4 / 119.3 | 118.4 / 125.8 | 129.2 / 140.1 | 271.2 / 271.2 | 6.2 / 124.6 |
| codex_spawn_initialize | 43.4 / 48.9 | 47.3 / 54.1 | 65.7 / 81.1 | 52.7 / 52.7 | 0.0 / 57.4 |
| codex_convert | 20.4 / 23.2 | 21.5 / 21.6 | 23.7 / 24.9 | 21.3 / 21.3 | 0.0 / 19.9 |
| codex_thread_decode | 8.8 / 9.1 | 9.0 / 9.2 | 10.9 / 11.5 | 9.1 / 9.1 | 0.0 / 9.3 |
| replay_deflate | 1.1 / 1.2 | 1.1 / 1.2 | 1.1 / 1.2 | 7.3 / 7.3 | 8.3 / 8.6 |
| replay_serialize | 0.2 / 0.3 | 0.2 / 0.2 | 0.2 / 0.3 | 2.1 / 2.1 | 4.6 / 4.7 |
| codex_children | 3.1 / 3.3 | 3.1 / 3.2 | 3.3 / 3.5 | 4.0 / 4.0 | 0.0 / 4.2 |
| source_fingerprint | 2.1 / 2.3 | 2.2 / 2.5 | 2.4 / 4.1 | 2.3 / 2.3 | 0.0 / 2.4 |
| pr_scan | 1.9 / 2.0 | 1.9 / 2.0 | 1.9 / 2.0 | 1.9 / 1.9 | 0.0 / 2.1 |
| tail_lookup | 0.0 / 0.0 | 0.0 / 0.0 | 0.0 / 0.0 | 1.3 / 1.3 | 0.1 / 0.1 |
| transcript read passes | 1 / 1 | 1 / 1 | 1 / 1 | 1 / 1 | 0 / 1 |
| sql_all | 0.1 / 0.1 | 0.2 / 0.2 | 0.2 / 0.2 | 1.0 / 1.0 | 0.1 / 0.2 |
| mentions | 0.2 / 0.2 | 0.2 / 0.3 | 0.2 / 0.3 | 0.2 / 0.2 | 0.0 / 0.2 |
| plan_and_skills | 0.0 / 0.0 | 0.0 / 0.0 | 0.0 / 0.0 | 0.0 / 0.0 | 0.0 / 0.0 |

`http_handler` and `git_exec` are sums over every request in a browser session, so compare them only within a column. The warm group and the sub-agent group hold many actions in one session.

Three things in these tables were not in the review:

- A cache hit still reads the whole transcript. In case (b) the history load takes 39 ms, but the daemon then reads all 149,334,619 bytes once more for the plan and skill file scan (`plan_and_skills`, 151 ms on a worker thread, from 375 to 527 ms after navigation). It starts after the first message is visible, so it does not delay it, but it costs 150 ms of CPU on every restart of every cached chat.
- The cache is not small. The four cache files for this chat total 54.0 MB. The 39 ms history load on a hit is the time to read and check them. Daemon peak RSS is 227 MiB on a hit and 474 MiB on a miss.
- The Codex daemon reads the 231 MB rollout itself, as one string, for the PR scan (`transcript_read`, about 290 ms, after first paint). That is separate from whatever the CLI reads to answer `thread/read`, which the daemon cannot see.

### Opening the largest sub-agent

Claude, three instrumented trials. The first two rows are one of several replies that carry the parent's history back to the tool call (6.7 MB over the socket in total). The child's page is the 13.4 MB reply.

| Step | Starts | Ends | Bytes |
|---|---:|---:|---:|
| daemon serializes large reply 1 | 48 | 49 | 1,667,952 |
| daemon compresses large reply 1 | 49 | 56 | 918,750 |
| daemon transcript read 1 | 399 | 471 | 149,334,619 |
| daemon transcript read 2 | 483 | 518 | 24,983,649 |
| brief visible | 493 | | |
| daemon serializes large reply 2 | 523 | 527 | 13,438,829 |
| daemon compresses large reply 2 | 527 | 567 | 9,525,020 |
| child's first page visible | 854 | | |

## The cold cases, and exactly how (c) was built

All three restart the daemon and use a fresh browser. The OS file cache is warm in all of them.

- (a) True cold. The daemon's `cache/` directory is deleted before it starts.
- (b) Restart with caches kept. One untimed open after a wipe lets the daemon write its snapshot, tail and source index. The harness waits until that directory has not changed for two seconds, then stops the daemon. Each timed trial starts the daemon again without touching the directory.
- (c) Restart after a turn. Per trial:
  1. A fresh private copy of the session is made with the last turn held back. For Claude the cut is the last line of the main transcript whose record is a user prompt, meaning type `user` and not a tool result, a meta record, a sidechain record or a compact summary. That is byte 149,122,324 of 149,334,619. The 212,295 bytes after it, 53 lines, are the held-back turn. Sub-agent files and tool-result files are left alone, because the daemon stamps only the parent transcript.
  2. The daemon starts with empty caches and the UI opens the chat once, untimed. The daemon writes its caches for the shorter transcript. The harness waits for the cache directory to settle and stops the daemon.
  3. The held-back bytes are appended to the same file with an append-mode write, the way the CLI adds records while a turn runs. The file is then byte for byte the frozen transcript again. The harness checks the size before and after.
  4. The daemon starts without wiping caches, a fresh browser opens, and the open is timed.

  No provider call and no agent turn happens at any point. The recorded lines are the turn.

For Codex the cut is the last `task_started` event: byte 217,461,444 of 231,346,668, holding back 13,885,224 bytes in 52 lines. Codex needs two extra steps, because the CLI keeps its own history database next to the rollout (see below). The truncated home was built by letting the CLI load the truncated rollout, and when it did, the CLI appended one `thread_settings_applied` record of 2,563 bytes. That record stays, so the pre-turn rollout is 217,464,007 bytes and the final one is 231,349,231 bytes, 2,563 more than the frozen file. After the append, the harness runs `thread/resume` once in the sandbox so the CLI brings its database up to date, as it would have done while running the turn.

## Codex

### The fixture

- Source: one large real rollout, 231,346,668 bytes, 20,810 lines.
- Records by type: 9,052 `event_msg`, 8,848 `response_item`, 2,520 `token_usage_record`, 257 `turn_context`, 94 `world_state`, 27 `compacted`, 11 `inter_agent_communication_metadata`, 1 `session_meta`. The 27 `compacted` records hold 132 MB of the file. The largest single line is 13.5 MB.
- What `thread/read` returns for it: 232 turns and 5,168 items in a 30.8 MB response. Items: 1,843 reasoning, 1,274 command executions, 827 agent messages, 443 file changes, 257 user messages, 224 web searches, 221 MCP tool calls, 27 context compactions, 17 sleeps, 15 sub-agent activities, 8 image views, 6 collab tool calls, 3 image generations, 3 dynamic tool calls.
- Two child threads. Their rollouts are zstd-compressed on disk, 172,172 and 251,272 bytes (0.69 MB and 1.39 MB decompressed). They were copied too.
- All copies are APFS clones made read-only. Nothing from them was printed, quoted, uploaded or committed.

### The CLI's own history database

Codex 0.170 answers `thread/read` from a projection of the rollout that it keeps in `thread_history_1.sqlite`, with a byte offset per thread. A home that has only the rollout file returns zero turns. The owner's projection was not copied. The frozen homes were built by the CLI itself: inside the same sandbox, with outbound TCP denied and no credentials, a `codex app-server` was asked to `thread/resume` the thread. That projects the rollout into a fresh database in about one second and starts no turn. The full rollout came through that step unchanged, with the same hash.

Three frozen homes exist: the full session, the session with its last turn held back, and a variant with the two child rollouts decompressed. The CLI's state stores absolute rollout paths, so the homes are valid at the path the runs use, `private/run/codex/home`. `build_codex_home.py` rebuilds them from the pristine rollouts if the benchmark directory moves.

### What an open costs

| Mark | ms after navigation start (median) |
|---|---:|
| POST /resume handler start | 191 |
| source_fingerprint start | 192 |
| source_fingerprint end | 194 |
| adapter_history start | 194 |
| codex_spawn_initialize start | 194 |
| composer usable (first) | 211 |
| codex_spawn_initialize end | 239 |
| codex_thread_read start | 239 |
| codex_thread_read end | 570 |
| codex_thread_decode start | 570 |
| codex_thread_decode end | 579 |
| codex_children start | 584 |
| codex_children end | 587 |
| codex_convert start | 587 |
| codex_convert end | 610 |
| adapter_history end | 612 |
| POST /resume handler end | 621 |
| resume_prepare_inclusive start | 622 |
| resume_prepare_inclusive end | 736 |
| first message in DOM | 793 |
| first visible message | 815 |
| plus two frames | 844 |
| pr_scan start | 925 |
| pr_scan end | 927 |
| plan_and_skills start | 927 |
| plan_and_skills end | 927 |

The daemon starts a `codex app-server` and initializes it (43 ms), one `thread/read` returns all 232 turns as 30.8 MB of JSON (333 ms), the daemon decodes and converts that (about 30 ms), and the socket resume then serializes the whole transcript to send the last window (117 ms, against Claude's 72). The CLI seems to answer from its projection: a home without one returns no turns. The whole history load is 420 ms, about twice Claude's, for a transcript the user sees 22 items of.

### No cache for this session

Cases (b) and (c) match (a) because nothing is ever cached. The daemon writes a snapshot only when every file the history depends on can be stamped. For a sub-agent it stamps the child's rollout file. `rollout_reader.rs` reads that file as UTF-8 text, a `.jsonl.zst` file is not text, the read fails, the adapter falls back to `thread/read` for the child, and that path has no file to stamp. One compressed child is enough to disable the snapshot and the persisted tail for the whole chat. The daemon log shows the failed read as a warning on every open.

To see what a working cache is worth, the same session was run with its two child rollouts decompressed:

| Case | Trials | First visible message | + two frames | Daemon history load ms | Daemon peak RSS MiB | 1-min load |
|---|---:|---:|---:|---:|---:|---:|
| True cold, caches wiped | 5 | 886 / 984 | **911 / 1,012** | 448.5 / 559.0 | 528 / 575 | 5.8 / 6.6 |
| Restart, caches kept | 15 | 386 / 475 | **414 / 496** | 48.9 / 74.8 | 381 / 392 | 5.5 / 6.3 |

A cached restart drops from 846 ms to 414 ms, the history load from 425 ms to 49 ms, and the daemon's peak memory from 554 MiB to 381 MiB. This variant is not the owner's real state. It shows what the cache is worth once the daemon can stamp a compressed child.

### Sub-agent

The session's 15 sub-agent activity items belong to two child threads. The tab for one of them was opened through the same product function as for Claude. It finds its card after paging the parent back from 22 to 188 loaded items, 819 KB over the socket, in 129 ms in Chromium and 162 ms in WKWebView. The brief block never appeared. I did not establish why. The likely reason is that the card carries no prompt, since the brief renders the tool call's prompt. There is no child page either: the CLI will not load the child threads in the frozen home (`thread/resume` on a child returns an error and `thread/read` returns no turns). So the Codex rows report only the moment the tab found its card.

## WebKit

The harness is `wkbench.swift`, 78 lines of Swift and AppKit compiled with `swiftc -O`. It opens one 1280 by 720 `WKWebView` in a plain window, with a non-persistent website data store, loads the same production bundle from the same loopback server as Chromium, and talks to the same isolated daemon. `inpage.js` goes in as a `WKUserScript` at document start. Results come back through a script message handler named `bench`. Node drives it over stdin and stdout with the same case logic as Chromium. Every cold trial is a new process. The Mainframe app was never launched and its web view storage was never opened.

What to keep in mind when comparing the two engines:

- Chromium ran headless at 1x. The web view was on screen at the display's scale, in a floating window so it would not be occluded. Both reported 60 Hz frames.
- `performance.now()` has 1 ms resolution in WebKit.
- The composer is usable at 271 ms against 220 ms in Chromium, before any transcript work. So about 50 ms of the cold difference is page load and script start. Most of the rest is the longer wait between the first message entering the DOM and the list revealing itself (58 ms against 27 ms).
- Peak memory for the web view is lower than headless Chromium's in every case, but the two were sampled differently, so I would not rank them on it.
- The harness is a plain web view. It has none of the Tauri shell: no asset protocol, no IPC bridge, no window chrome. The app's own numbers can differ.

## What these numbers mean for the improvement plan

The item numbers are those of section 5.3 of the architecture review.

### Confirmed

- **The cold open itself.** The review said the real first-ever open was probably 650 to 750 ms. It is 627 ms with two frames and 595 ms to the first visible message. The stage costs in the table above match the review's single trace within 40 ms each, and the socket resume matches exactly at 71 ms.
- **Item 1, refresh the tail and snapshot at turn end.** Estimated at about 290 ms. Measured: 264 ms in Chromium (643 against 379) and 269 ms in WKWebView (745 against 476). A restart after a turn is a full miss today, as the review said: the history load is 240 ms against 39 ms, and the daemon's peak memory is 390 to 490 MiB against 227. This stays first.
- **Item 6, answer the first resume before seeding the revision log.** Estimated at about 60 ms on a miss. The resume step costs 72 ms on a miss and 10 ms when the persisted tail answers. For Codex it costs 117 ms on every open, so the item is worth about twice as much there.
- **Item 9, tail-first read on a miss.** Estimated at about 220 ms. The adapter spends 202 ms on the full read, so that is the ceiling.
- **Older pages and switches.** 70 ms from the button press with two frames, 82 ms for a switch back. Nothing to fix first here.
- **Todo #453's gap.** The review expected the "replay complete to first visible message" gap to shrink from 533 ms to about 100 once the clock was fixed. It is 99 ms (496 to 595).

### Corrected

- **The 350 to 450 ms target for an active chat after a restart.** The review expected that from items 1, 5 and 6 together. Item 1 alone gets Chromium to 379 ms, because a cache hit already skips the revision-log seeding. In WKWebView the same case is 476 ms. So in the app the target needs item 1 plus item 5, and item 6 adds nothing on that path.
- **Item 5, ask for the last chat at boot.** Estimated at 80 to 100 ms. The first request of any kind reaches the daemon 117 ms after navigation and the chat is requested at 193 ms, so 76 ms is the most this can save. On a cached restart that is a fifth of the open.
- **Item 11, mount the list at its tail.** Estimated at 30 to 60 ms and marked uncertain. The wait between the first message entering the DOM and the list showing itself is 27 ms in Chromium and 51 to 58 ms in WKWebView on a cold open, 18 and 45 ms on a switch back. In the app this is worth about 50 ms on every open and every switch, which makes it the largest single item for switches. I would move it up.
- **Item 2, the sub-agent tab fetches one item.** Estimated at 200 to 300 ms. The tab finds its tool call 391 ms after the action, and the brief is visible in the same frame. A switch back, which is the cost of showing a transcript that is already there, is 59 ms to first visible. So the saving is closer to 300 to 350 ms. The Codex chat shows how this cost scales: its tab pages back 166 items instead of 562 and finds its card in 129 ms.
- **Items 3 and 4, the child's page.** The child's first page is visible 335 ms after the brief. Its request leaves when the tab finds its call. The daemon answers in about 170 ms: 72 ms re-reading the 149 MB parent (item 3 estimated 50), 35 ms reading the 25 MB child, 4 ms serializing 13.4 MB and 40 ms compressing it to 9.5 MB. The page then needs about 290 ms to decode and render that. Previews and lazy images (item 4) attack the larger half.

### New

- **Codex chats with compressed sub-agent rollouts are never cached.** This is the largest single saving measured here: 846 ms to 414 ms on a restart. The daemon needs to read `.jsonl.zst` child rollouts, or at least stamp them. Without that, item 1 does nothing for such a chat. I would do it together with item 1.
- **A cache hit still scans the whole transcript for plan and skill files.** 151 ms of CPU and a 149 MB read on every restart, after first paint. Keep those paths in the snapshot.
- **The Codex daemon reads the whole rollout as one string for the PR scan.** About 290 ms and a 231 MB string after first paint on every open measured here. A streaming read would remove the memory spike. I did not measure whether a cache hit skips the scan.
- **A Codex history load fetches 30.8 MB to show 22 items.** `thread/read` with all turns is 333 of the 420 ms. The CLI marks full hydration as deprecated for paginated threads and offers `thread/turns/list`. That is the Codex equivalent of item 9.
- **WKWebView starts about 50 ms later than Chromium** before any Mainframe code has asked for a chat. Worth one look in the real shell, where the bundle comes through Tauri's asset protocol and not a loopback server.

### Order I would take from these numbers

For cold opens: item 1 together with the compressed-rollout fix, then item 5, then item 11, then item 6 for Codex and first-ever opens. For the sub-agent: item 2, then item 4, then item 3. Items 9 and 10 and the Codex paging change are for first-ever opens only and can wait.

Every one of these can now be checked. In the quiet Chromium cold runs the worst of 15 trials is 17 to 48 ms above the median, so a 50 ms change is visible.

## Limits

- The Mac was shared with other work all evening. One-minute load ran from 3.5 to about 7 across the trials in the tables, and I stopped the run several times when it went above 14. The method-comparison trials ran at a load of about 8. Every case that first ran under a higher load was run again when the machine was quieter. The later batch is the one in the tables, and the replaced batches are listed below with their loads. On cold opens the median of a busy batch was 35 to 180 ms above the quiet batch of the same case.
- The p95 of 15 trials is the slowest trial. Read it as "worst seen", not as a stable percentile.
- The OS file cache was warm in every case. No case measures a transcript read from a cold disk.
- Daemon process start, browser process start and native window creation are outside every number.
- The database holds one project, the target chat and one empty chat. A populated workspace has a longer session list and more boot work.
- The instrumented trials (five per cold case) give the stage times. The headline trials ran without instrumentation.
- The sub-agent "first page" mark depends on the tab showing and then removing its loading note. A page that arrived within one frame of the tab opening would be missed. That did not happen in any Claude trial.
- The Codex after-turn rollout is 2,563 bytes longer than the frozen one, as described above.
- The diagnostics patch is a fresh port. The earlier port to `c7815b4a` was deleted with its worktree, so stage names and what they wrap may differ in detail from the rerun on main. This port times each transcript read as a whole and no longer splits parse from convert.

### Replaced batches

These ran first, under the load shown, and were run again. They stay in the raw data and are not in any table above. The three instrumented Codex rows are the runs I stopped.

| Session | Engine | Case | Instrumented | Trials | + two frames, median / p95 | 1-min load, median |
|---|---|---|---|---:|---:|---:|
| claude | chromium | (c) Restart after a turn | no | 15 | 676 / 1,259 | 5.6 |
| claude | chromium | Largest sub-agent | no | 30 | 494 / 543 | 7.3 |
| claude | webkit | Away leg (target to small) | no | 30 | 45 / 51 | 7.7 |
| claude | webkit | Back leg (small to target) | no | 30 | 114 / 138 | 7.8 |
| claude | webkit | (c) Restart after a turn | no | 15 | 785 / 927 | 6.8 |
| claude | webkit | (b) Restart, caches kept | no | 15 | 512 / 536 | 5.6 |
| claude | webkit | (a) True cold: daemon caches wiped | no | 15 | 732 / 846 | 6.5 |
| claude | webkit | Switch in from a small chat | no | 51 | 181 / 265 | 7.7 |
| claude | webkit | One older page | no | 15 | 102 / 138 | 7.8 |
| claude | webkit | Warm reload | no | 15 | 354 / 445 | 7.7 |
| claude | webkit | Largest sub-agent | no | 30 | 618 / 1,161 | 8.9 |
| codex | chromium | Away leg (target to small) | no | 30 | 43 / 44 | 6.4 |
| codex | chromium | Back leg (small to target) | no | 30 | 83 / 84 | 6.3 |
| codex | chromium | (c) Restart after a turn | no | 15 | 1,027 / 1,424 | 6.6 |
| codex | chromium | (b) Restart, caches kept | no | 15 | 930 / 1,699 | 9.2 |
| codex | chromium | (a) True cold: daemon caches wiped | no | 15 | 945 / 1,269 | 5.2 |
| codex | chromium | One older page | no | 15 | 77 / 94 | 6.4 |
| codex | chromium | Warm reload | no | 15 | 234 / 257 | 6.4 |
| codex | chromium | Largest sub-agent | no | 30 | — | 6.4 |
| codex | chromium | (c) Restart after a turn | yes | 3 | 1,959 / 2,189 | 19.2 |
| codex | chromium | (b) Restart, caches kept | yes | 10 | 1,219 / 2,460 | 12.3 |
| codex | chromium | (a) True cold: daemon caches wiped | yes | 10 | 1,400 / 2,312 | 8.7 |
| codex | webkit | Away leg (target to small) | no | 30 | 45 / 54 | 6.5 |
| codex | webkit | Back leg (small to target) | no | 30 | 107 / 116 | 6.6 |
| codex | webkit | (c) Restart after a turn | no | 15 | 1,083 / 1,543 | 5.8 |
| codex | webkit | (b) Restart, caches kept | no | 15 | 1,016 / 1,206 | 5.9 |
| codex | webkit | (a) True cold: daemon caches wiped | no | 15 | 1,015 / 1,093 | 5.8 |
| codex | webkit | One older page | no | 15 | 87 / 103 | 6.6 |
| codex | webkit | Warm reload | no | 15 | 356 / 414 | 6.5 |

## Files, cleanup and reruns

- `REPORT.md`, this file. `data/browser.jsonl` has one line per timed action with the in-page result. `data/daemon.jsonl` has the daemon events, load and peak memory per browser session. `data/tables.md`, `data/waterfall.md` and `data/summary.json` are generated from those by `summarize.py` and `waterfall.py`.
- The harness: `inpage.js`, `driver.cjs`, `wkbench.swift`, `suite.py`, `boot.py`, `prepare.py`, `codex_tool.py`, `build_codex_home.py`, `report.py`.
- `diagnostics-c7815b4a.patch` is the instrumentation as a patch against main `c7815b4a`, so the next rerun does not have to port it again.
- The frozen Codex fixture is kept in `private/codex-frozen/` (about 1 GB): `pristine-sessions/` with the three rollouts as copied, the three built homes, the held-back last turn and the sub-agent card id. Keep `private/` on this Mac.

Removed at the end: the worktree `.worktrees/bench-session-open-corrected` (the diagnostics were never committed), the Cargo target (861 MB), the two UI bundles, the harness binary and every per-run private copy (607 MB). Port 45236 is closed. No daemon, harness, browser or `codex app-server` started by this run is left. No SecurityAgent or Keychain dialog appeared at any point. The isolated daemon logged that it found no default keychain in its private home and fell back to its file store. The owner's Mainframe app, its daemon on port 31415 and the repository's tracked files were not touched. The frozen Claude fixture in `../2026-11-26-session-open/private/` was only read.

To rerun: create a worktree at the commit to test, apply `diagnostics-c7815b4a.patch`, build the release daemon into `private/cargo-target` and the two bundles into `private/ui-plain` and `private/ui-child`, compile `wkbench.swift` to `private/wkbench/wkbench`, then run `python3 suite.py main <claude|codex> <chromium|webkit>` and `python3 report.py`. The suite takes groups by name, so one case can be rerun alone, for example `python3 suite.py cold_cached claude chromium`.
