# Design build against main: opening and switching long chats, 27 December 2026

> Copied from the run folder. Raw data, built files and local paths are not in the repository. The design build is on `feat/design-directions` (PR #1386), so its commits are not on `main` yet. The scripts used are in [the harness](../harness/README.md).

## Final numbers

**The design build now matches main at switching between chats and loads older pages about 16 ms faster. It still reloads about 40 ms slower than main (about 395 against 352 ms). Loading windows later did not measurably change that.**

WKWebView, the same frozen Claude chat, release daemons, production UI. Median milliseconds to the visible chat plus two frames. Differences are against main, with a bootstrap 95% interval. Main is `35c27052e`, before is `d025db33a`, final is `8e1c3060c` (the later commit on `design/speed` only changes tests).

| Case | Main | Before | Final | Before minus main | Final minus main | Trials each |
|---|---:|---:|---:|---:|---:|---:|
| Reload | 354 | 402 | 393 | +48 [+32, +64] | **+39 [+28, +50]** | 20 |
| Switch back (small to long) | 127 | 124 | 125 | -4 [-12, +4] | -2 [-15, +8] | 40 |
| Switch away (long to small) | 52 | 48 | 49 | -4 [-10, +2] | -2 [-10, +3] | 40 |
| Switch in from a small chat | 239 | 265 | 260 | +26 [-6, +54] | +22 [-7, +48] | 12 |
| One older page | 134 | 118 | 118 | -16 [-28, -2] | -16 [-28, -1] | 20 |

- Reload, final minus before: -10 [-22, +4]. That is not a proven gain. Over every run, final minus main is +42 [+34, +50] with 90 trials each, and before minus main is +38 [+30, +46] with 68.
- Switch in is probably slower than main. The interval reaches zero, so 12 trials do not settle it.
- The first script (`mount-app`) went from 3,593,055 to 3,304,383 bytes. Main's is 3,297,552.

**Load.** A round was meant to start below 5, but this Mac idles near 6, so the limit was 6.3. All versions ran in every round, in rotating order. No trial failed.

| Run | Rounds | 1-minute load at round start |
|---|---:|---|
| Reload, switching, older page (`f1`) | 20 | 4.9 to 6.3 |
| Switch in (`s1`) | 12 | 5.2 to 6.2 |
| Kept chats (`k1`) | 10 | 5.4 to 6.9 |
| Extra reload runs (`r1` to `r4`) | 33 | 4.7 to 8.6, because the wait for a quiet Mac ran out in `r3` and `r4` |

### Where the reload time goes

- It is in the UI, not the daemon. Main's UI on the design build's daemon reloads in 346 ms against main's 352: -7 [-22, +9], 36 trials each.
- It is spread out. The shell shows 19 ms later and the chat enters the page 30 ms later. In a WebKit sample the page is busy for 362 ms per reload against 300, and about 50 of the 62 ms extra is script. No single function stands out. That was one session per version, so treat it as a pointer.
- The entry script is 133 KB larger than main's (802,914 against 670,143 bytes). Checked later: `main` loads the same code from another chunk, so this isn't extra work.

Two fixes were tried and taken out. The patch for both is [`rejected-label-and-draft.patch`](rejected-label-and-draft.patch).

| Fix | Result |
|---|---|
| Measure all shortened labels at once instead of one by one | First run 18 ms faster, but the longer run showed no gain: 390 ms against 388 before |
| Don't draw the welcome screen while the start-up cover hides it | -2 ms [-12, +10] on top of the first fix, 72 trials each |

### Keeping the last two chats open but hidden (experiment, not committed)

| | Final | With kept chats | Difference | Trials each |
|---|---:|---:|---:|---:|
| Switch back | 118 ms | 64 ms | -54 [-76, -41] | 20 |
| Switch away | 54 ms | 86 ms | +33 [+4, +54] | 20 |
| Memory with the small chat open and the long one hidden | 228 MB | 254 MB | about +26 MB | 4 |

The patch is [`keep-chats-experiment.patch`](keep-chats-experiment.patch). Switching back is almost twice as fast. Switching away gets slower. The experiment is rough: scroll place, focus, shortcuts and a chat that is still answering were not checked in it. Memory was read for one hidden long chat, not two.

---

## Earlier measurements the same day

This section compares main with an older design build, `894a10b90`. Its list-button cause was fixed before `d025db33a`.

**The design build is slower than main at switching back to a long chat, by 20 ms at the median (127 to 148 ms, 95% interval +5 to +36).** The 58 ms is not kept, but most of the loss was already in main: the same leg takes 90 ms today with the 30 November version.

## Results

WKWebView, frozen Claude chat, release daemons, production UI. Milliseconds to the visible chat plus two frames, median / p95 / slowest. The difference is build minus main, with a bootstrap 95% interval.

| Case | 30 Nov version | main `35c27052e` | Design build `894a10b90` | Build minus main | Trials each |
|---|---:|---:|---:|---:|---:|
| Switch away (long to small) | 46 / 59 / 63 | 48 / 71 / 74 | 51 / 79 / 98 | +3 [-2, +10] | 20 |
| Switch back (small to long) | 90 / 135 / 140 | 127 / 175 / 183 | 148 / 187 / 190 | **+20 [+5, +36]** | 20 |
| Switch in from a small chat | 196 / 241 / 241 | 236 / 269 / 269 | 266 / 334 / 334 | +30 [+0, +62] | 10 |
| Warm reload | 318 / 356 / 356 | 346 / 405 / 405 | 434 / 475 / 475 | **+88 [+51, +114]** | 10 |
| One older page | 118 / 142 / 142 | 120 / 145 / 145 | 126 / 171 / 171 | +7 [-0, +28] | 10 |

With 10 trials, p95 is the slowest trial. The switch-in interval only just reaches zero, so treat that row as probable.

Main against the 30 November version: back +36 [+18, +52], switch in +40 [+16, +77], reload +27 [-0, +76]. The cause of that older loss was not looked for.

## What the old 58 ms was

Confirmed in the 29 November run (57.8 ms median, 61.7 p95, 10 trials). It timed only the way back, on this same Claude chat, first return per round, in **Chromium**. The app ships WKWebView, where the same leg read 66 ms on 30 November. That version reads 90 ms today, on a busier Mac, so compare the columns above with each other and not with 58.

## Load

The brief asked for rounds to start below a load of about 5, for at most 25 minutes. The away/back, reload and older-page rounds met that. The switch-in rounds started after the limit and ran on a busier Mac. All three versions ran in every round, in rotating order.

| Rounds | 1-minute load at the start of rounds 0 to 9 |
|---|---|
| Away/back, reload, older page | 5.0, 4.8, 4.9, 4.9, 4.6, 4.7, 4.2, 4.9, 5.0, 4.4 |
| Switch in | 6.5, 6.9, 7.1, 6.1, 6.1, 7.3, 7.4, 10.8, 10.6, 9.0 |

## Cause of the slower switch back

The chat appears equally fast in both (46 ms). The extra time is in the long frame straight after it. Unminified builds with React's profiler, in Chromium, 6 to 10 returns per run:

| Bundle | React ms per return | Script and layout ms per return | Idle ms (higher is better) |
|---|---:|---:|---:|
| main | 39 | not extracted | 406 to 407 |
| build | 50 to 51 | 104 to 108 | 384 to 386 |
| build without `QuoteListItem` | 42 to 43 | 90 to 93 | 402 to 404 |
| build without the `FadeLabel` measurement | 48 to 50 | 100 to 103 | 388 to 393 |
| build without both | 43 to 44 | 90 to 93 | 399 to 403 |

**Main cause: the "Quote in reply" button on every numbered list item.** `packages/ui/src/features/chat/parts/markdown-lists.tsx:50` mounts `QuoteListItem` (`parts/QuoteListItem.tsx:22`) in each item: 29 per return, each with a Hint, a Button and an icon, all hidden until hover. Each one also formats a date (`QuoteListItem.tsx:24`, `thread/quote-source.ts:4-12`), 3.6 ms per return. Without it, about 14 ms of the roughly 20 ms gap goes away.

Fix I would make: mount one button for the hovered or focused item instead of one per item, and work out the source text on click. Keep a way for Tab to enter the list.

**Not the cause, though it looks like one:** 26 `FadeLabel`s mount per return (none on main), nearly all from `messages/SentQuote.tsx:19`. Their width check (`lib/ui/use-is-truncated.ts:17`) shows 12 ms more forced layout. With the check off, most of that layout simply happens elsewhere. Net gain: 1 to 8 ms, within noise.

The sidebar hover delay and tooltips suspected earlier did not show up as a cost.

## Slower reload: located, cause not proven

- The app shell first appears 32 ms later [+18, +54], before any chat is drawn. The long chat enters the page 58 ms later [+40, +88].
- The main script, `mount-app`, grew from 3.30 to 3.91 MB (19%). Tested since: bringing it back to main's size did not close the gap (see Final numbers).

## Not measured

- The cause of the reload gap, and main's own loss since 30 November.
- The profile in WKWebView. Its numbers come from Chromium.
- A fix. The ablation only switched code off in a throwaway bundle.
- The Codex chat: the Codex CLI version its frozen home was built for is no longer installed.
- The sub-agent case and cold starts, which were not asked for. The [bench hook patch](bench-hook-acf84635b.patch) was therefore not needed.
- Chromium against the 58 ms: stopped on request and not used.

## Harness changes

- `pair.py` replaces `suite.py`. Ports: main 45236, build 45237, November 45238. Each has its own daemon and data copy.
- Both chats get today's date, and the driver opens the project group before clicking, because today's sidebar folds it. The first two runs failed on this and were discarded.
- The November bundle and daemon are the `ui-after` run of `2026-11-30-turn-rows-3c`, with only the port changed.
- `build_profile.mjs` and `profile.cjs` make the profile. `stats.py` makes the tables.
- Builds, daemons and chat copies were deleted. Run `pair.py prepare` again after rebuilding.
