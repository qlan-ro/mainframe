# Turn builder on the daemon's stamps: before/after (#467 PR 3c-2), 30 November 2026

> Copied from the run folder. Raw data, built files and local paths are not in the repository.

Same harness as `../2026-11-30-turn-rows` (frozen Claude and Codex fixtures, isolated sandboxed release daemon on port 45236, WKWebView, in-page clock, plain list). One release daemon, built from #1072's head `43ae875ad`, serves both builds. PR 3c-2 changes no daemon code. Before = UI at `43ae875ad` (the stacked base); after = UI at the PR. Both bundles carry the bench hook (`bench-hook-acf84635b.patch`). N = 10 per case (20 for the away/back legs), runs interleaved per session kind. Cells: headline (+ two frames) ms, median / p95 (trials). Change: after minus before medians, bootstrap 95% interval.

## Headline: round 3, after = PR head `ecc6705cf`

| Session | Case | Before (#1072 head) | After (PR 3c-2) | Change [95% interval] | Socket bytes, before → after |
|---|---|---:|---:|---:|---:|
| claude | (a) True cold | 535 / 550 (10) | 521 / 537 (10) | -14 [-22, -6] | 183,779 → 183,779 |
| claude | (b) Restart, caches kept | 485 / 515 (10) | 478 / 498 (10) | -6 [-16, +6] | 187,239 → 187,239 |
| claude | (c) Restart after a turn | 543 / 549 (10) | 529 / 554 (10) | -14 [-16, +0] | 183,779 → 183,779 |
| claude | Warm reload | 310 / 344 (10) | 304 / 342 (10) | -6 [-20, +4] | 187,221 → 183,761 |
| claude | Switch in from a small chat | 189 / 221 (10) | 183 / 216 (10) | -6 [-12, +1] | 183,573 → 183,573 |
| claude | Away leg | 44 / 48 (20) | 45 / 49 (20) | +2 [-0, +4] | 2,453 → 2,453 |
| claude | Back leg | 66 / 88 (20) | 66 / 83 (20) | -0 [-4, +4] | 7,901 → 7,901 |
| claude | One older page | 98 / 114 (10) | 98 / 117 (10) | -0 [-7, +4] | 299,623 → 299,623 |
| claude | Largest sub-agent: brief | 153 / 298 (10) | 153 / 191 (10) | +0 [-6, +14] | 32,681 → 32,681 |
| claude | Largest sub-agent: child's first page | 194 / 350 (10) | 193 / 225 (10) | -0 [-6, +20] | 32,681 → 32,681 |
| claude | Largest sub-agent: tab found its card | 85 / 226 (10) | 86 / 119 (10) | +1 [-8, +6] | 32,681 → 32,681 |
| codex | (a) True cold | 560 / 597 (10) | 556 / 578 (10) | -4 [-14, +12] | 238,952 → 238,990 |
| codex | (b) Restart, caches kept | 470 / 497 (10) | 478 / 494 (10) | +7 [-12, +23] | 238,720 → 239,100 |
| codex | (c) Restart after a turn | 564 / 586 (10) | 562 / 582 (10) | -2 [-17, +10] | 238,952 → 239,012 |
| codex | Warm reload | 305 / 320 (10) | 304 / 349 (10) | -2 [-10, +9] | 239,030 → 238,966 |
| codex | Switch in from a small chat | 171 / 241 (10) | 168 / 237 (10) | -3 [-8, +2] | 234,545 → 234,481 |
| codex | Away leg | 46 / 49 (20) | 44 / 50 (20) | -2 [-4, +2] | 2,462 → 2,462 |
| codex | Back leg | 56 / 69 (20) | 55 / 74 (20) | -1 [-5, +2] | 3,697 → 3,697 |
| codex | One older page | 100 / 123 (10) | 100 / 108 (10) | -0 [-6, +5] | 95,588 → 95,776 |
| codex | Largest sub-agent: tab found its card | 60 / 106 (10) | 59 / 115 (10) | -0 [-3, +3] | 1,022 → 1,025 |

No case is slower: every interval includes zero or lies below it. The Claude cold opens read faster (-14 ms), but rounds 1 and 2 don't show it, so I don't claim a speedup.

## Earlier rounds (for the record)

Round 1: after = `2aa30e520`, before the step-merge, cache and converter fixes. Load 7–10.

| Session | Case | Before (#1072 head) | After (PR 3c-2) | Change [95% interval] | Socket bytes, before → after |
|---|---|---:|---:|---:|---:|
| claude | (a) True cold | 529 / 550 (10) | 542 / 584 (10) | +12 [-8, +36] | 183,779 → 183,779 |
| claude | (b) Restart, caches kept | 476 / 493 (10) | 486 / 530 (10) | +11 [-0, +45] | 187,239 → 187,239 |
| claude | (c) Restart after a turn | 550 / 570 (10) | 554 / 960 (10) | +4 [-13, +38] | 183,779 → 183,779 |
| claude | Warm reload | 324 / 351 (10) | 326 / 358 (10) | +3 [-23, +25] | 183,761 → 185,491 |
| claude | Switch in from a small chat | 184 / 226 (10) | 182 / 217 (10) | -2 [-8, +4] | 183,573 → 183,573 |
| claude | Away leg | 44 / 49 (20) | 44 / 51 (20) | +0 [-2, +3] | 2,453 → 2,453 |
| claude | Back leg | 70 / 77 (20) | 72 / 84 (20) | +2 [-4, +6] | 7,901 → 7,901 |
| claude | One older page | 105 / 121 (10) | 98 / 116 (10) | -6 [-16, +10] | 299,623 → 299,623 |
| claude | Largest sub-agent: brief | 158 / 364 (10) | 157 / 190 (10) | -2 [-4, +4] | 32,681 → 32,681 |
| claude | Largest sub-agent: child's first page | 200 / 377 (10) | 199 / 225 (10) | -2 [-12, +9] | 32,681 → 32,681 |
| claude | Largest sub-agent: tab found its card | 87 / 294 (10) | 85 / 119 (10) | -2 [-4, +0] | 32,681 → 32,681 |
| codex | (a) True cold | 623 / 692 (10) | 582 / 663 (10) | -41 [-82, +1] | 238,970 → 239,084 |
| codex | (b) Restart, caches kept | 490 / 560 (10) | 471 / 502 (10) | -19 [-62, +5] | 238,972 → 238,992 |
| codex | (c) Restart after a turn | 644 / 869 (10) | 579 / 596 (10) | -64 [-147, -25] | 238,992 → 239,036 |
| codex | Warm reload | 320 / 342 (10) | 304 / 310 (10) | -16 [-28, +6] | 239,768 → 239,086 |
| codex | Switch in from a small chat | 166 / 245 (10) | 167 / 243 (10) | +1 [-16, +3] | 234,597 → 234,601 |
| codex | Away leg | 46 / 51 (20) | 45 / 48 (20) | -1 [-2, +3] | 2,462 → 2,755 |
| codex | Back leg | 55 / 67 (20) | 55 / 65 (20) | +0 [-4, +1] | 3,697 → 3,697 |
| codex | One older page | 100 / 165 (10) | 98 / 120 (10) | -1 [-35, +6] | 95,868 → 95,985 |
| codex | Largest sub-agent: tab found its card | 62 / 125 (10) | 59 / 112 (10) | -2 [-28, +0] | 1,024 → 1,022 |

Round 2: after = `509a75ccf`, before the latest-round facts and the converter change. A test run overlapped the first try, which was discarded and rerun clean. Codex switch-in read +4 [+1, +7]. Pooled with round 1 it read +2 [+0, +4]. Building the stamp into each container's meta, instead of spreading it on afterwards, removed one object copy per container; round 3 reads -3 [-8, +2].

| Session | Case | Before (#1072 head) | After (PR 3c-2) | Change [95% interval] | Socket bytes, before → after |
|---|---|---:|---:|---:|---:|
| claude | (a) True cold | 538 / 556 (10) | 532 / 543 (10) | -6 [-28, +6] | 183,779 → 183,779 |
| claude | (b) Restart, caches kept | 488 / 559 (10) | 480 / 515 (10) | -8 [-47, +14] | 187,239 → 187,239 |
| claude | (c) Restart after a turn | 532 / 545 (10) | 538 / 593 (10) | +5 [-2, +17] | 183,779 → 183,779 |
| claude | Warm reload | 308 / 342 (10) | 308 / 344 (10) | -0 [-12, +11] | 185,491 → 183,761 |
| claude | Switch in from a small chat | 184 / 217 (10) | 182 / 219 (10) | -2 [-4, +5] | 183,573 → 183,573 |
| claude | Away leg | 46 / 48 (20) | 46 / 49 (20) | +1 [-1, +5] | 2,453 → 2,453 |
| claude | Back leg | 66 / 74 (20) | 66 / 79 (20) | +0 [-3, +4] | 7,901 → 7,901 |
| claude | One older page | 96 / 116 (10) | 99 / 122 (10) | +3 [-2, +6] | 299,623 → 299,623 |
| claude | Largest sub-agent: brief | 156 / 310 (10) | 154 / 166 (10) | -2 [-5, +2] | 32,681 → 32,681 |
| claude | Largest sub-agent: child's first page | 196 / 334 (10) | 194 / 252 (10) | -1 [-6, +4] | 32,681 → 32,681 |
| claude | Largest sub-agent: tab found its card | 87 / 220 (10) | 84 / 118 (10) | -2 [-6, +2] | 32,681 → 32,681 |
| codex | (a) True cold | 566 / 581 (10) | 570 / 600 (10) | +3 [-8, +20] | 239,020 → 238,964 |
| codex | (b) Restart, caches kept | 470 / 500 (10) | 472 / 489 (10) | +2 [-20, +16] | 239,116 → 238,872 |
| codex | (c) Restart after a turn | 564 / 659 (10) | 570 / 601 (10) | +6 [-8, +15] | 238,952 → 238,956 |
| codex | Warm reload | 304 / 320 (10) | 304 / 338 (10) | +0 [-12, +16] | 239,078 → 239,030 |
| codex | Switch in from a small chat | 166 / 245 (10) | 170 / 237 (10) | +4 [+1, +7] | 234,593 → 234,545 |
| codex | Away leg | 46 / 52 (20) | 46 / 49 (20) | -0 [-2, +2] | 2,462 → 2,462 |
| codex | Back leg | 54 / 68 (20) | 54 / 70 (20) | +0 [-6, +6] | 3,697 → 3,697 |
| codex | One older page | 99 / 120 (10) | 100 / 121 (10) | +0 [-4, +9] | 95,465 → 95,410 |
| codex | Largest sub-agent: tab found its card | 57 / 108 (10) | 60 / 104 (10) | +3 [-2, +6] | 1,022 → 1,022 |

Pooled figures combine rounds 1 and 2.
