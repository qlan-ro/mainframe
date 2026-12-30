# Turn rows on the desktop: before/after (#467 PR 3b), 30 November 2026

> Copied from the run folder. Raw data, built files and local paths are not in the repository.

Same harness as `../2026-11-28-transcript-batch` (frozen Claude and Codex fixtures, isolated sandboxed release daemon on port 45236, WKWebView, in-page clock, plain list). One release daemon from origin/main `09f043827` serves both builds (PR 3b changes no daemon code). Before = UI at origin/main (no `turnRows` opt-in); after = UI at PR 3b `3b164ba63`. Both bundles carry the bench hook (`bench-hook-acf84635b.patch`). N = 10 per case (20 for the away/back legs), runs interleaved per session kind (Claude before, Claude after, Codex before, Codex after). Cells: headline (+ two frames) ms, median / p95 (trials). Change: after minus before medians, bootstrap 95% interval. No load gating; the 1-minute load median was 8.4 during the before runs and 5.8 during the after runs.

| Session | Case | Before (main) | After (PR 3b) | Change [95% interval] | Socket bytes, before → after |
|---|---|---:|---:|---:|---:|
| claude | (a) True cold | 554 / 599 (10) | 561 / 578 (10) | +8 [-10, +28] | 182,450 → 183,779 |
| claude | (b) Restart, caches kept | 575 / 598 (10) | 540 / 583 (10) | -36 [-68, +7] | 185,910 → 187,239 |
| claude | (c) Restart after a turn | 616 / 652 (10) | 614 / 678 (10) | -2 [-50, +48] | 182,450 → 183,779 |
| claude | Warm reload | 328 / 349 (10) | 314 / 364 (10) | -13 [-36, +0] | 185,892 → 183,761 |
| claude | Switch in from a small chat | 206 / 230 (10) | 186 / 231 (10) | -20 [-35, -17] | 182,260 → 183,573 |
| claude | Away leg | 46 / 48 (20) | 46 / 48 (20) | +0 [-2, +4] | 2,328 → 2,453 |
| claude | Back leg | 72 / 80 (20) | 67 / 79 (20) | -5 [-12, +0] | 7,718 → 7,901 |
| claude | One older page | 108 / 118 (10) | 98 / 129 (10) | -9 [-17, +7] | 299,162 → 299,623 |
| claude | Largest sub-agent: brief | 163 / 371 (10) | 156 / 197 (10) | -6 [-16, +0] | 32,561 → 32,673 |
| claude | Largest sub-agent: child's first page | 206 / 385 (10) | 196 / 231 (10) | -10 [-38, -1] | 32,561 → 32,673 |
| claude | Largest sub-agent: tab found its card | 90 / 298 (10) | 87 / 127 (10) | -4 [-8, +2] | 32,561 → 32,673 |
| codex | (a) True cold | 572 / 590 (10) | 567 / 586 (10) | -5 [-17, +12] | 237,592 → 238,940 |
| codex | (b) Restart, caches kept | 468 / 491 (10) | 466 / 486 (10) | -3 [-16, +13] | 237,484 → 239,088 |
| codex | (c) Restart after a turn | 567 / 583 (10) | 572 / 591 (10) | +4 [-5, +12] | 237,682 → 238,950 |
| codex | Warm reload | 300 / 330 (10) | 304 / 337 (10) | +4 [-11, +11] | 237,682 → 239,102 |
| codex | Switch in from a small chat | 168 / 242 (10) | 166 / 240 (10) | -2 [-8, +6] | 233,197 → 234,617 |
| codex | Away leg | 46 / 48 (20) | 46 / 53 (20) | +0 [-2, +2] | 2,337 → 2,462 |
| codex | Back leg | 56 / 77 (20) | 56 / 70 (20) | +0 [-4, +5] | 3,509 → 3,697 |
| codex | One older page | 98 / 129 (10) | 97 / 122 (10) | -2 [-11, +4] | 94,643 → 95,538 |
| codex | Largest sub-agent: tab found its card | 62 / 108 (10) | 56 / 118 (10) | -5 [-12, +1] | 917 → 1,022 |

Reading: no case is slower. Every interval includes zero or lies below it. The socket bytes grow by about 1.3 KB per open (each row's `turnId`, `origin` and `state`). The negative changes (Claude restart with caches, switch-in) are within what the lower load during the after runs can explain, so I don't claim a speedup.
