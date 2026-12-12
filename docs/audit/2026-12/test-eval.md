# Mainframe test evaluation: daemon and UI

**Related PRs and patches** (status as of 12 Dec 2026)

- [#1256](https://github.com/qlan-ro/mainframe/pull/1256) "test(core-rs): remove redundant daemon tests and consolidate five crates", merged 10 Dec.
- [#1257](https://github.com/qlan-ro/mainframe/pull/1257) "test(ui): remove redundant UI tests and consolidate five areas", merged 10 Dec.
- [#1259](https://github.com/qlan-ro/mainframe/pull/1259) "test(ui): consolidate the remaining UI and client-core tests", merged 10 Dec (a draft when this report was written).
- [#1260](https://github.com/qlan-ro/mainframe/pull/1260) "test(core-rs): consolidate the tests of seven more daemon areas", merged 10 Dec (a draft when this report was written).
- The remaining rewrites (second half of client-core, 24 daemon slices) and the open 300-line-cap decision: No PR.
- The 104 planted bugs no test catches: [test-eval-missed-bugs.md](test-eval-missed-bugs.md). No PR adds those tests.
- The cut, cleanup and lean patches, tables, raw results, scripts and agent briefs listed under "Files" are working files, not kept in the repo.

Base: `84b9d9df9` (`origin/main`, 9 Dec 2026). The strict cut plus ten rewritten modules are merged: #1257 (UI) and #1256 (daemon), both on 10 Dec. 38 more slices, 31 UI and 7 daemon, are in two draft PRs: #1259 (UI) and #1260 (daemon); see "Follow-up rewrites". Patches for every scenario are in `mainframe-test-eval/` (working files, not kept in the repo).

## Short answer

- I had every test judged one at a time: 16,538 tests (6,454 daemon, 10,084 UI and client-core). A second agent then tried to overturn each "delete".
- **2,535 tests (15%) repeat another named test or check nothing.** These can go with no loss. I removed them in worktrees: everything still compiles, lints and passes, and the patches are ready (see "The cut, applied").
- **3,707 tests (22%) are marginal**: they would fail on a real change, but the behaviour is minor, the input is one no first-party client sends, or both sides of the check are mocked.
- **9,264 are useful and 1,032 are essential.** Judged one by one, most of the suite checks real behaviour.
- So deleting alone takes the suite from 16.5k to about 14.0k (strict) or 10.3k (lean). **It does not get you out of the thousands.** The count is high because the same behaviour is tested at every layer and every input variant gets its own test.
- **Rewriting does.** Ten modules were rewritten (five daemon crates, five UI areas): 2,677 written tests became 787, in 23,431 lines of test code where there were 44,631. Against 125 deliberate bugs the original suites caught 100 and the first rewrites 95. All six misses came from deleted tests, none from the rewriting, and all six are back as table rows. The same check showed the original suites miss one planted bug in five, so the test count was never buying that much protection.
- **Merged:** #1257 (UI) and #1256 (daemon) hold the strict cut plus the ten rewritten modules. The daemon goes from 6,474 tests to 5,200, the UI from 12,614 to 10,447, and 40,781 lines of test code are gone.
- **With the follow-up rewrites in #1259 and #1260 the suite is at 6,970 written tests, down from 16,572.** The UI suite runs 6,402 tests (12,614 at the start, 10,447 on `main`), the daemon 4,240 (6,474 at the start). UI line coverage went from 90.58% to 91.13%. What keeps the daemon high is 24 slices nobody has rewritten yet.
- Coverage points the same way. In the UI, 454 of 1,175 test files (39%) produce 99% of the code the suite covers. 262 files cover nothing that another file does not already cover.
- The suite grows because the agents that write code start every task from a new failing test, reviewers check for coverage, and no rule ever removes or merges a test. In the last 30 days, 49% of all added lines were tests.

## How big it is

| | Tests | Test files | Test lines | Source lines | Test : source |
|---|---|---|---|---|---|
| Daemon (`packages/core-rs`) | 6,489 | 1,175 | 172,355 | 150,278 | 1.15 |
| UI (`packages/ui`) | 9,226 written, 11,494 at run time | 1,078 | 145,452 | 115,084 | 1.26 |
| client-core (runs in the UI suite) | 857 written, 1,120 at run time | 97 | | | |

"At run time" is higher because `it.each` tables expand. Not judged here: mobile (527), types (306), e2e (594).

Where the UI volume sits: `features/chat` has 377 test files and 54,932 test lines for 34,610 source lines. `lib/api` has 3,819 test lines for 342 source lines. 149 UI test files (1,132 tests) make at least half of their assertions on mock calls. On the daemon side, 66 test files are `_part_N` splits made to stay under the 300-line cap.

Run time on this machine: the daemon suite takes 129 s to build and 124 s to run (95 test binaries). The UI suite takes 278 s wall and 1,210 s of CPU.

## How it grew

| Date | Daemon tests | UI tests (written) |
|---|---|---|
| 1 Aug | 2,906 | 5,613 |
| 1 Sep | 3,245 | 6,494 |
| 1 Oct | 3,856 | 7,197 |
| 1 Nov | 5,057 | 8,010 |
| 1 Dec | 6,089 | 9,762 |
| 10 Dec | 6,489 | 9,214 |

The daemon suite more than doubled in four months. Daemon test files went from 310 on 1 Oct to 1,149 now. The last 30 days (242 commits) added 117,661 lines of tests and 121,232 lines of source.

`test-writer.md` says its hygiene rules exist "because a 2026-07 audit found hundreds of violations". The suite has doubled since that audit, so a one-time cleanup does not hold without a rule change.

## How the tests were judged

The suites were cut into 72 slices (35 daemon, 37 UI and client-core). For each slice:

1. A **judge** read every test and the code it exercises. A test is deleted only when the judge can name the test that still covers the same outcome, or show that the test cannot fail. Delete reasons: duplicate, superseded by a higher-level test, variant flood, trivial, pins an implementation detail, pins styling, tests a test double, obsolete, tautology, scans source text.
2. Every test that stays gets a tier: **essential** (protects data, security, money or a core flow), **useful** (a real behaviour a user or client depends on), **marginal** (real but minor, or weakly checked).
3. A **challenger** with no access to the judge's reasoning tried to rescue each delete and checked the cited surviving tests. Challengers rescued 53 deletes, raised 51 tiers and proposed 8 more deletes.

Limits: the judges read code, they did not run mutation tests. A "useful" verdict means the test would fail on a plausible regression in the judge's reading, not that this was demonstrated. The rules the agents followed are in `p5-mainframe-test-eval-common.md` (working file, not kept in the repo).

## Verdicts

| | Judged | Delete | Marginal | Useful | Essential | Left after strict | Left after lean |
|---|---|---|---|---|---|---|---|
| Daemon | 6,454 | 873 (14%) | 1,250 (19%) | 3,701 (57%) | 629 (10%) | 5,581 | 4,331 |
| UI and client-core | 10,084 | 1,662 (16%) | 2,457 (24%) | 5,563 (55%) | 403 (4%) | 8,422 | 5,965 |
| Total | 16,538 | 2,535 (15%) | 3,707 (22%) | 9,264 (56%) | 1,032 (6%) | 14,003 | 10,296 |

**Strict** deletes only the tests judged redundant. **Lean** also deletes the marginal ones.

Modules with the highest delete share:

| Module | Tests | Delete | Marginal |
|---|---|---|---|
| daemon `adapter-mock` | 49 | 49 (100%) | 0 |
| daemon `types` | 268 | 102 (38%) | 78 |
| daemon `display` | 267 | 79 (30%) | 39 |
| UI `editor` | 274 | 84 (31%) | 65 |
| UI `viewers` | 122 | 38 (31%) | 36 |
| UI `tasks` | 295 | 77 (26%) | 87 |
| UI `store` | 539 | 134 (25%) | 137 |
| UI `chat/gates` | 265 | 66 (25%) | 64 |
| daemon `launch` | 194 | 48 (25%) | 31 |
| UI `automations` | 687 | 155 (23%) | 155 |

Why tests were deleted: superseded by a higher-level test 725, duplicate 599, trivial 391, variant flood 337, implementation detail 118, styling pin 109, test of a test double 90, obsolete 81, tautology 72, source scan 14.

Per-module tables for all 22 daemon crates and 45 UI areas are in `tables.md` (working file, not kept in the repo). The per-file list with every test name is in `cuts.json` (working file, not kept in the repo).

## What the deletable tests look like

Daemon:

- A unit, store or parser test asserts the same result that a route or socket test also asserts (29 of 35 slices). Example: the CRUD tests in `db/tags.rs`, `devices.rs` and `projects.rs` are repeated by `routes_tags` and `routes_auth`.
- One test per input for the same code path (17 slices). Example: 25 of the 30 tests in `routes_settings.rs` are also covered by the golden files.
- Tests of test doubles (9 slices). All 49 tests of `mainframe-adapter-mock` test the mock.
- Pins of private mechanics: `Arc` pointer equality, private helpers, internal counters (10 slices).
- Serde round trips of derived types and constant tables (8 slices).
- Tests that cannot fail, and five ignored benchmarks that assert nothing.

UI:

- Helper and store unit tests whose outcome a component test or e2e spec already asserts (30 of 37 slices).
- Tailwind class, markup and source-text pins (21 slices).
- Near-identical variants in one file (20 slices). Example: four copies of one post-Retry check in `url-tab`.
- Tests of code with no production caller, removed features and stale testids (12 slices). Example: `deriveLaunchRunControl` and `selectTightestWindow` have 13 tests and no caller.
- Mock-call counts and identity checks (10 slices); trivial setters and defaults (10); tests of test support (6); tautologies (8).

The full list with examples per slice is in `patterns-and-gaps.md` (working file, not kept in the repo).

## What coverage says (UI and client-core)

I measured which code each of the 1,175 test files covers, then asked how few files reproduce the suite's coverage.

| Target | Test files needed |
|---|---|
| 100% of covered code | 925 |
| 99% | 454 (39%) |
| 95% | 214 (18%) |
| 90% | 120 (10%) |

262 files cover nothing unique. The 721 files not needed for 99% hold 5,084 judged tests: 1,075 delete, 1,255 marginal, 2,594 useful, 161 essential.

Covered is not the same as checked: a file can run code without asserting on it, and two tests can cover the same lines while checking different outcomes. So this is not a cut list. It does show how much of the suite runs the same code again. Baseline UI coverage: lines 91.08%, statements 85.74%, functions 87.59%, branches 78.48%.

## The cut, applied

Both cuts were applied by script from `cuts.json` to clean worktrees at `84b9d9df9`. After each cut, a second pass removed the imports and helpers that only the removed tests used. Then everything was compiled, linted and run.

| | Before | Strict cut | Lean cut |
|---|---|---|---|
| Daemon tests run | 6,474 (+9 ignored) | 5,611 (+1 ignored) | 4,364 (+1 ignored) |
| Daemon test code removed | | 14,953 lines in 404 files | 34,771 lines in 810 files |
| Daemon suite run time | 124 s | 96 s | 74 s |
| Daemon checks | | `cargo fmt`, `clippy -D warnings`, the repo's `verify-gate.sh`, all tests pass | same, all pass |
| UI test files | 1,175 | 1,140 | 1,068 |
| UI tests run | 12,614 | 10,879 | 8,175 |
| UI test code removed | | 16,062 lines in 571 files | 43,282 lines in 953 files |
| UI line coverage | 91.08% | 90.56% | 89.30% |
| UI suite run time (with coverage) | 259 s | 218–238 s | 230 s |
| UI checks | | `tsc`, `eslint`, all tests pass | same, all pass |
| **Total tests run** | **19,097** | **16,491** | **12,540** |

Run times were taken while other jobs used the machine, so treat them as rough.

What the numbers show:

- **The strict cut is safe to take.** No test fails, every check passes, and the daemon suite runs about a fifth faster.
- **Coverage confirms the judges' deletions.** The strict UI cut lost 204 covered lines. 154 of them are in dead code, a feature behind a disabled flag (`DESCRIBE_ENABLED = false`) and test doubles. The other 57 lines, in 26 production files, were reviewed one by one: 9 files are dead code, 11 are one-line setters or pass-throughs, 5 are covered by a Playwright spec, and one (LSP "find references") had lost its only test, which was put back. The list is in `strict-ui-lost-coverage.md` (working file, not kept in the repo).
- **The lean cut costs 1.8 points of UI line coverage** (684 lines in 153 files; 17 source files drop to zero). Those lines were not reviewed one by one, which is why I would take lean per module and not in one go.
- **Deleting tests barely changes UI run time.** A third fewer tests saves about 11%. Only 7–9% of the run is spent inside tests; about 85% is per-file start-up (import, jsdom environment, setup). The cost is the 1,175 files, not the 12,614 tests. Vitest's own estimate is at least 82–89 s saved by reusing workers across files (`isolate: false`).
- **The cut also removes test-only code from production files**: `chat_id` and `mainframe_chat_id` accessors in `mainframe-adapter-claude/src/session.rs`, `mcp_seam` in `mainframe-automations/src/actions/registry.rs`, two methods of the mock adapter, and 21 helpers in test files.
- The script could not remove 17 listed UI tests (36 in the lean cut) because their title appears twice in the file or they are rows of a table, and one daemon fixture file that mixes tests with other code. They stay in for now.

Dead production code found along the way (no caller in ui, client-core or mobile): `selectTightestWindow`, `deriveLaunchRunControl`, `useListNavigation`, `parse-at-token.ts`, `runningLabel`, `getFileIcon`, `clearAll` in `use-file-notes.ts`, `resetFilters` in `use-todos-store.ts`, `clearLogs` and `setLastStartedProcess` in `store/sandbox.ts`, and five `format*Status` functions in `viewers/viewer-status.ts`. The rewrites found more: `getAutomationCredential`, `getChatSegments`, `getChatTags` and the UI re-export of `getProjectFileBase64` in `lib/api`; the task components `TaskMetaFields`, `TaskSelectFields`, `TaskAttachments`, `LabelAutocomplete` and `DependencyPicker`; `getActiveChangeCount` in `editor/diff-nav.ts` and `findReferences` in `editor/lsp/navigation.ts`. Deleting these with their tests is free.

## Rewriting: ten modules

Deleting stops at about 12,500 tests. To see how much further a rewrite goes, agents rewrote the tests of ten modules, one agent per module, under one rule: fewest tests and lines, as long as every behaviour that is tested today still has a test that fails when it breaks. The moves were: one owner layer per behaviour, tables for input variants, one test per scenario with several assertions, and merging files that test the same unit. Production code was not touched.

It ran in three steps, and the order matters for the conclusions:

1. **Four modules, starting from the lean cut**: `store`, `features/editor`, `mainframe-display`, `mainframe-launch`.
2. **Six modules, starting from the strict cut**, with marginal tests kept as table rows: `lib/api`, `features/tasks`, `features/session-tabs`, `mainframe-types`, `mainframe-db`, `mainframe-services`.
3. **A fold-back pass on the first four.** One agent per module went through every "marginal" test the lean cut had removed and put its case back wherever no remaining test covered it.

| Module | Tests written, before | After | Test lines, before | After | Test files |
|---|---|---|---|---|---|
| Daemon `mainframe-display` | 267 | 80 | 6,299 | 3,798 | 42 → 30 |
| Daemon `mainframe-launch` | 194 | 68 | 4,451 | 3,099 | 30 → 24 |
| Daemon `mainframe-types` | 268 | 76 | 4,201 | 2,341 | 31 → 21 |
| Daemon `mainframe-db` | 204 | 93 | 5,391 | 3,411 | 37 → 28 |
| Daemon `mainframe-services` | 155 | 38 | 2,759 | 1,494 | 23 → 15 |
| UI `store` | 539 | 162 | 5,925 | 2,688 | 50 → 29 |
| UI `features/editor` | 274 | 71 | 4,182 | 1,584 | 30 → 21 |
| UI `lib/api` | 250 | 33 | 3,819 | 1,591 | 28 → 12 |
| UI `features/tasks` | 295 | 90 | 4,932 | 2,053 | 36 → 25 |
| UI `features/session-tabs` | 231 | 76 | 2,672 | 1,372 | 17 → 10 |
| **Total** | **2,677** | **787** | **44,631** | **23,431** | **324 → 215** |

Lines are non-blank lines of test code, counted the same way as in "How big it is".

**The rewrite ends at 29% of the written tests and about half the test code.** Vitest reports more than the written number, because every table row counts as a test: the five UI modules run 906 cases where they ran 1,735. Lines and files are the better measure of what has to be maintained.

If the rest of the suite shrinks like these ten modules, it lands near 5,000 written tests and 170,000 lines of test code (from 16,572 and 328,000). These ten were among the modules with the most to cut, so expect 5,000 to 7,000. That is an extrapolation, not a measurement.

### Does the small suite still catch bugs?

A separate agent per module wrote 12 to 15 deliberate bugs into the production code (chosen before reading any test) and ran the rewritten suite and the original one against each bug. For the first four modules this ran before the fold-back pass.

| Module | Bugs planted | Original suite caught | Rewritten suite caught | Caught only by the original |
|---|---|---|---|---|
| Daemon `mainframe-display` | 12 | 10 | 8 | 2 |
| Daemon `mainframe-launch` | 12 | 7 | 7 | 0 |
| Daemon `mainframe-types` | 14 | 11 | 10 | 1 |
| Daemon `mainframe-db` | 15 | 11 | 11 | 0 |
| Daemon `mainframe-services` | 12 | 11 | 11 | 0 |
| UI `store` | 12 | 10 | 9 | 1 |
| UI `features/editor` | 12 | 8 | 8 | 1 (and 1 caught only by the rewrite) |
| UI `lib/api` | 12 | 11 | 11 | 0 |
| UI `features/tasks` | 12 | 9 | 8 | 1 |
| UI `features/session-tabs` | 12 | 12 | 12 | 0 |
| **Total** | **125** | **100** | **95** | **6** |

What follows from this:

- **Rewriting lost nothing. Deleting did.** All six bugs that only the original suite caught trace back to a test one of the cuts had deleted. Four were "marginal" tests removed by the lean cut: an exact-threshold case in tool-content truncation, a diff hunk header without a count, the lower clamp of the split-pane position, and a comment selection of exactly 50 lines. Two were strict-cut deletions the judges had a reason for: one tests a settings store that only tests use, and the other (the sort-direction toggle in the task list) is covered by a Playwright spec, which the mutation check does not run. All six are back, each as a table row or one small test.
- **"Marginal" tests are mostly edge cases worth a table row.** The fold-back pass reviewed all 272 marginal tests of the first four modules. 193 (71%) needed their case put back, 47 were already covered by a remaining test, and 32 stayed dropped (labels, styling, one-line setters, Windows-only paths). Putting 193 cases back cost 86 tests, because most became rows in tables that already existed. Some of what had gone was not minor: the paragraph break after a hidden tool call had no test left in `mainframe-display`, and in the UI the reveal-position-on-open, tunnel removal and pane-merge paths had lost their coverage.
- **So delete only what the strict cut deletes, and rewrite the rest.** The "marginal" label is a good guide to what can shrink to a row and a bad guide to what can be deleted.
- **The original suites miss a lot too.** With 2,677 tests on these ten modules they let through 25 of the 125 bugs. 24 got past both suites:
  - `mainframe-launch`: a `;` is accepted in `runtimeExecutable` (the shell-operator guard); `PORT` no longer reaches the launched process; releasing one holder stops a tunnel others still use; an HTTP request reuses an HTTPS tunnel; a quick tunnel returns its URL before the connection is registered.
  - `mainframe-db`: listing a chat's tags no longer filters to user tags; projects come back oldest-opened first; an HTML preview that exactly fills the budget is rejected; a chat is created with an empty model string where it should store NULL.
  - `mainframe-types`: the `attachedFiles` key no longer counts as attachment evidence; `SharedStr` ordering is reversed; the 1,440-minute maximum for history release is rejected.
  - `mainframe-display`: the duplicate-provider-error suppression is inverted; `<mainframe-command-response` is treated as an internal tag.
  - `mainframe-services`: any push ticket error drops the device token, not only "device not registered".
  - UI `features/editor`: closing a tab discards unsaved edits; Go to Definition no longer records where you came from; a comment's start anchor moves the wrong way when text is inserted at it.
  - UI `store`: closing a run tab focuses the first remaining tab where it should focus the last; the app can boot into the `settings` sidebar view.
  - UI `features/tasks`: the label filter needs all selected labels where it should need any; the sync banner stays dismissed after a new sync; "moments ago" lasts a minute too long.
  - UI `lib/api`: stopping a background task always shows the "child processes couldn't be checked" toast.

Test count is not protection. This matches the bug hunt ([bug-hunt-2.md](bug-hunt-2.md)), which found 210 real bugs under 19,000 passing tests.

The agents also found that the `mainframe-launch` tests leave about 20 orphaned `sleep 100` processes per run on `main` (the stand-in scripts lack `exec`); the rewrite fixes that.

### The combined result

Two worktrees hold the strict cut plus the ten rewritten modules. Each was checked as a whole after the last change.

| | Before | Strict cut plus ten rewrites |
|---|---|---|
| Daemon tests run | 6,474 (+9 ignored) | 5,200 (+1 ignored) |
| Daemon test code | 172,355 lines | 154,053 lines |
| Daemon suite run time | 124 s | 87 to 109 s |
| Daemon checks | | `cargo fmt`, `clippy -D warnings`, the repo's `verify-gate.sh`, all tests pass |
| UI test files | 1,175 | 1,082 |
| UI tests run | 12,614 | 10,447 |
| UI and client-core test code | 155,649 lines | 133,170 lines |
| UI line coverage | 91.08% | 90.58% |
| UI suite run time (with coverage) | 259 s | 185 s |
| UI checks | | `tsc`, `eslint`, `prettier`, all tests pass |
| **Total tests run** | **19,097** | **15,647** |

The same content is in `cleanup-daemon.patch` (506 files, 26,477 lines removed and 5,963 added) and `cleanup-ui.patch` (630 files, 33,690 lines removed and 6,416 added), both working files, not kept in the repo. Both apply cleanly to `84b9d9df9`.

**What CI caught that the local checks did not.** Both are fixed on the daemon PR, and both apply to every later batch:

- The repo keeps `docs/research/adapters/{claude,codex}/CONSUMED-SURFACE.md`, which cites tests as evidence for each CLI surface the adapters consume, and CI checks that every cited test exists. The strict cut had deleted 15 of them and a rewrite had renamed one. The 15 are restored and the one citation is re-pointed. The judges did not know this document, so a cited test counts as useful whatever its verdict.
- The unused-import cleanup ran on macOS and removed an import that a Linux-only test still needs, which broke the Linux build. CI is the only Linux build, so a daemon batch is not done until its CI jobs are green.

UI coverage is where the strict cut alone left it (90.56%). On the source files that exist at the base commit, the combined result covers 34,573 lines, the strict cut 34,564 and the original suite 34,761.

Limits of this check: the mutation runs for the first four modules predate the fold-back pass and were not repeated. No coverage tool is installed for the daemon, so on that side the evidence is the mutation check and the agents' case-by-case review.

Cost, for planning: a module takes about 330k tokens end to end (rewrite, mutation check, repair) and 15 to 20 minutes. The six-module batch used 1.97M tokens. The fold-back pass used another 720k for four modules, which starting from the strict cut avoids. About 60 slices remain, so the whole suite is roughly 20M tokens.

### Five more UI slices (10 Dec)

Part of #1259. Tests as written in the files, non-blank lines, all files in the test folders:

| Slice | Tests | Test lines | Files | Planted bugs caught, old / new |
|---|---|---|---|---|
| chat parts | 151 to 47 | 2,794 to 1,127 | 22 to 8 | 8 / 9 of 12 |
| chat controller, second half | 135 to 44 | 2,434 to 1,098 | 22 to 9 | 11 / 11 of 12 |
| setup advisor | 114 to 32 | 2,313 to 870 | 21 to 9 | 10 / 11 of 12 |
| URL tab | 113 to 30 | 1,999 to 769 | 16 to 9 | 10 / 11 of 12 |
| layout | 94 to 30 | 1,616 to 765 | 15 to 7 | 8 / 8 of 12 |
| **Total** | **607 to 183** | **11,156 to 4,629** | **96 to 42** | **47 / 50 of 60** |

"Old" is the original suite, before the strict cut. The new suites miss nothing the old ones caught, so no case had to be added back. Full UI suite: 10,165 tests in 1,030 files, 0 failed, line coverage 90.66% (90.58% before).

Ten planted bugs got past both suites:

- A code fence marked `c++` or `objective-c` labelled as `c` or `objective` (`markdown-code.tsx:35`).
- An app URL already inside a link turned into a nested link (`markdown-url-transform.ts:58`).
- The middle parts of a selection across three or more parts no longer held (`selection-hold.ts:101`).
- The send of a message announced without the local thread id (`acp-chat-controller.ts:234`).
- A failed skill install clearing the form (`InstallBand.tsx:76`).
- The tunnel client id not saved, so a reload leaves the old consumer behind (`tunnel-consumer-id.ts:29`).
- The narrow layout not returning to the chat on a session switch (`SurfaceHost.tsx:122`).
- A single recent file hidden (`WorkspaceEmptyState.tsx:82`).
- Launch start and stop losing the session (`WorkspaceTabs.tsx:61`).
- Provider settings not opening when a CLI update fails to start (`RailUpdateMenu.tsx:79`).

Also found: when several tabs on one port close together against a daemon older than #1096, `applyRelease` in `url-tab/tunnel-consumers.ts` asks it to stop the tunnel once per tab instead of once. The extra request looks harmless. Dead code: `projectChatThreadMessages`, `projectChatThreadRepository` (`project-messages.ts`) and `AcpSessionPlane.userMessageContents`.

### Follow-up rewrites (10 Dec)

Two draft PRs:

- **#1259**, branch `test/ui-suite-cleanup-2`: 31 UI slices, including the five above. Written tests go from 7,628 to 2,727, test files from 1,082 to 673, and about 73,000 lines of test code are gone.
- **#1260**, branch `test/daemon-suite-cleanup-2`, rebased onto `main` after #1256 was merged: 7 daemon slices. Tests in the source go from 5,229 to 4,243, and about 20,000 lines are gone.

Full checks on the result: UI suite 6,402 tests in 673 files, 0 failed; daemon 4,240 passed, 0 failed. Types, lint, format, the daemon gate and the citation check pass on both. Production code is unchanged except for one comment and the test-only helpers that lived inside daemon source files.

Bug checks, 12 or 13 planted bugs per slice:

| Group | Slices | Planted | Old suite caught | New suite caught | Caught by neither |
|---|---|---|---|---|---|
| First five UI slices | 5 | 60 | 47 | 50 | 10 |
| Automations, composer, messages, sessions, view model, small folders | 9 | 109 | 79 | 85 | 23 |
| Files, daemon switcher, chat thread, workspace chat, settings, shared components, host | 7 | 84 | 62 | 63 | 19 |
| Daemon: ACP, plugins, automations, chat, server, Claude, Codex | 7 | 84 | 56 | 59 | 24 |
| Session panel, controller, messages, gates, composer, sessions, client-core, small folders | 10 | 120 | 88 | 92 | 28 |
| **Total** | **38** | **457** | **332** | **349** | **104** |

Four bugs were caught by the old tests and not by the new ones. Three have their case back (file picker with a single hit, two remote daemons sharing one client, shell quoting of an automation chip). The fourth changes nothing in the running app.

**Not rewritten:** client-core (second half, 487 tests) and 24 daemon slices.

The full suite no longer reaches 63 lines it reached before. About half are helpers that only their own tests called: `findSymbolChain`, `formatDurationMs`, `parseReferenceLine`, `readPanelOpen`. The rest are mostly failure logging and fallback branches.

The 104 planted bugs that nothing catches are in [test-eval-missed-bugs.md](test-eval-missed-bugs.md). The ones I would cover first:

- A request toast offers Allow although it cannot show what is being allowed (`RequestToastBody.tsx`).
- The plaintext credentials file is deleted after only part of it moved to the keychain (`credentials/boot.rs:89`).
- A client without control access is saved with permission to answer prompts (`ClientForm.tsx`).
- A draft holding only attachments is lost (`DraftKeeper.tsx`).
- Switching daemons keeps the previous daemon's project list (`reset-daemon-scoped-stores.ts`).
- Changing the model or permission mode of a draft before its first send is ignored (`draft-config.ts`).
- After a worktree was picked, choosing a branch still runs the new session in the worktree (`DraftBranchPicker.tsx`).
- A transcript with extra user messages forks at the wrong point instead of being refused (`fork_cut.rs:41`).
- Todo numbers run across all projects instead of per project (`todos/repo.rs:16`).

## Why the suite got this big

From the judges' notes, the same causes come up in most slices:

- **Every layer re-tests the same behaviour.** Display grouping is asserted three times (internal function, `apply_tool_grouping`, full pipeline). Repo tests are repeated by route tests. `routes_settings.rs` repeats the golden files.
- **Fakes at every boundary.** Where both sides of a call are mocked, the test only checks that the mock was called. That makes many tests marginal (`lib/api`, orchestration on `FakePort`, mocked controllers in `workspace-chat`).
- **Dead code keeps its tests.** At least ten helpers and hooks have tests and no production caller.
- **Legacy paths.** Tests cover branches the first-party daemon and clients never take.
- **The 300-line cap splits test files**, which hides overlap between the parts.
- **Test doubles carry their own suites.**

And from the agent definitions in `~/.claude/agents/`:

- `core-dev.md` line 12: every task starts from a failing test.
- `ui-dev.md` line 50: "Implement with TDD where the project has component tests".
- `reviewer.md` line 18: reviewers check for "meaningful test coverage".
- `test-writer.md` lines 45–52 has the right rules (extend the canonical file, table-drive variants, no constant or styling pins), but the implementing agents write most tests and do not carry those rules.
- Nothing in any rule removes, merges or caps tests.

## Recommendations

1. **Review and merge #1260 (daemon), then #1259 (UI).** CI is green on both. `main` requires an up-to-date branch, so the second one needs "Update branch" and a new CI run first; the two PRs share no files.
2. **Do not take the lean cut as a plain deletion.** 71% of the "marginal" tests reviewed hold an edge case worth keeping, and four of them caught planted bugs. Fold them into tables during a rewrite.
3. **Change the rules, or the suite grows back.** The first four points below were applied on 9 Dec to `core-dev.md`, `ui-dev.md` and `reviewer.md` in `~/.claude/agents`, and to the Codex copies of the first two. The 300-line cap is a repo decision and is still open. Concretely:
   - Move the suite-hygiene rules from `test-writer.md` into `core-dev.md` and `ui-dev.md`, since those agents write most tests.
   - Replace "start from a failing test" with "one test at the highest layer that shows the behaviour; add a lower-level test only for logic that layer cannot reach".
   - Tell reviewers to reject tests of internals, mock-call-only checks, constant and styling pins and per-input copies, and to ask for a deleted test when a new one supersedes it.
   - Delete the tests together with dead code, and delete the dead code (list in `patterns-and-gaps.md`, "Structural causes"; working file, not kept in the repo).
   - Exempt test files from the 300-line cap, or count a `_part_N` family as one file, so tables stay together.
4. **For a suite in the low thousands, rewrite the remaining modules one by one, starting from the strict cut.** Pick one owner layer per behaviour, turn variants and marginal edge cases into table rows, merge same-scenario tests and same-unit files. Accept a module only when a mutation check shows the rewritten suite catches what the old one caught. 48 modules and slices are done this way. Left: the second half of client-core (487 tests) and 24 daemon slices, about 7 to 9% of a weekly limit together.
5. **Use the mutation misses as the list of tests worth adding.** The 24 planted bugs that got past both suites in the first ten modules are listed in the rewrite section, the 104 from 10 Dec in [test-eval-missed-bugs.md](test-eval-missed-bugs.md). Each is a real gap and matters more than anything this cleanup removes.
6. **If run time is the pain, cut files, not tests.** Merging test files and trying `isolate: false` in the UI vitest config will save more than any deletion.

## Behaviour with no test

While reading, the judges noted about 150 behaviours that nothing tests. A cleanup should add a handful of these, since they matter more than what is being removed. Examples:

- Codex approval handling and interrupt or kill of a running turn are not tested end to end.
- Orchestration is tested only on fakes; the real port, store and HTTP MCP route are untested.
- No test covers two connections resuming one chat mid-turn.
- No test shows a non-idempotent automation action is skipped on resume.
- The update install and swap step is untested.
- Attachment GET and DELETE routes in the todos plugin have no tests.
- A `javascript:` URL is never tested as stripped through `MarkdownBody`.
- No gate, turn-row or cursor frame in the UI is checked against a recorded daemon payload.

The full list is in `patterns-and-gaps.md` (working file, not kept in the repo) under "Behaviour with no test".

## Files

Only this report and the missed-bugs list are kept in the repo. Every other file below is a working file, not kept in the repo.

| File | What it is |
|---|---|
| [test-eval.md](test-eval.md) | This report |
| `mainframe-test-eval/strict-daemon.patch`, `strict-ui.patch` | The strict cut. Both apply cleanly to `84b9d9df9`. The daemon one predates the two CI fixes |
| `mainframe-test-eval/lean-daemon.patch`, `lean-ui.patch` | The lean cut (includes the strict one). Both apply cleanly to `84b9d9df9`. Not recommended; the daemon one predates the two CI fixes |
| `mainframe-test-eval/cleanup-daemon.patch`, `cleanup-ui.patch` | The content of #1256 and #1257 |
| `mainframe-test-eval/tables.md` | Verdicts per module, delete reasons, files where every test goes |
| `mainframe-test-eval/cuts.json` | Every test file with its verdict, tiers and the names of tests to delete or mark marginal |
| `mainframe-test-eval/summaries.md` | The judges' summary per slice |
| `mainframe-test-eval/patterns-and-gaps.md` | Recurring patterns, structural causes, untested behaviour, challenger disagreements |
| `mainframe-test-eval/strict-ui-lost-coverage.md` | Lines that lost coverage in the strict UI cut |
| `mainframe-test-eval/unique-coverage.json` | Per test file: covered bytes, unique bytes, rank in the set cover |
| `mainframe-test-eval/measurements.md` | Raw numbers and run ids |
| `mainframe-test-eval/batch2-results.json` | Per agent: sizes, planted bugs and what each suite caught, for the six modules of the second step |
| [test-eval-missed-bugs.md](test-eval-missed-bugs.md) | The 104 planted bugs of 10 Dec that no test catches |
| `mainframe-test-eval/batch3-results.json`, `batch4-ui-results.json`, `batch4-rs-results.json`, `batch5-remaining-mutants.json`, `batch6-ten-slices.json` | Raw results of the follow-up bug checks |
| `mainframe-test-eval/scripts/` | The scripts that built the inventory, applied the cuts and cleaned up after them |
| `briefs/p5-mainframe-test-eval-common.md` | The rules the judges and challengers followed |
| `briefs/p6-test-consolidation-common.md`, `briefs/p7-test-rewrite-common.md` | The rules for the rewrites (first four modules, then six) |
| `briefs/p6-mutation-parity.md` | How the mutation check works and its limits |
| `briefs/p8-fold-marginal-common.md`, `briefs/p8-marginal-*.md` | The fold-back pass and the marginal tests it reviewed per module |

Worktrees in the main checkout's `.worktrees/`: `test-ui-suite-cleanup-2` and `test-daemon-suite-cleanup-2` hold the branches of #1259 and #1260. The temporary copies used for reference runs are removed.
