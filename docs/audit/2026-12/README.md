# Mainframe audit, December 2026

On 9 and 10 Dec 2026, agents audited Mainframe as it stood on `origin/main`; each report names the commit it read. The audit covered the agent instructions, a triage of 21 todos, a performance pass, two bug hunts and an evaluation of the test suites. The first bug hunt reproduced 11 bugs with failing tests, and 10 of them are now fixed on `main`. Bug 08 is the one nobody has shown to be fixed. The second hunt verified 210 bugs with failing tests, 7 of them high severity. Many of those are fixed too, but the report does not mark which. The test evaluation judged 16,538 tests one at a time, and its four merged PRs cut the suite from 16,572 written tests to 6,970. The triage led to eight PRs, seven of them merged, and the performance pass led to #1252, which halves the chat list route time and is merged.

PR status below is as of 2 Jan 2027. The reports describe the code as it was in December, so check `main` before you work on a bug from them. No GitHub issues were filed from the audit. In these reports, a number up to #603 (such as #390 or #587) is a todo in Mainframe's own tracker, whose highest number was 603 on 9 Dec. Larger numbers are GitHub PRs.

## Reports

| Report | What it is | Date | Related PRs, issues and patches |
|---|---|---|---|
| [instruction-fixes.md](instruction-fixes.md) | Fixes from an audit of the agent instructions. House rules moved into the repo, dead agent configuration removed, global instructions and memory cleaned up outside the repo | 9 Dec | [#1237](https://github.com/qlan-ro/mainframe/pull/1237) and [#1267](https://github.com/qlan-ro/mainframe/pull/1267), both merged 11 Dec |
| [triage.md](triage.md) | 21 todos triaged into agent briefs | 9 Dec | The eight PRs in prs.md. [#1098](https://github.com/qlan-ro/mainframe/pull/1098) for todo 390, closed without merging |
| [prs.md](prs.md) | Nine small triaged todos taken to PRs | 9 Dec | [#1241](https://github.com/qlan-ro/mainframe/pull/1241) merged 11 Dec. [#1242](https://github.com/qlan-ro/mainframe/pull/1242), [#1243](https://github.com/qlan-ro/mainframe/pull/1243), [#1244](https://github.com/qlan-ro/mainframe/pull/1244), [#1246](https://github.com/qlan-ro/mainframe/pull/1246), [#1247](https://github.com/qlan-ro/mainframe/pull/1247), [#1248](https://github.com/qlan-ro/mainframe/pull/1248) merged 10 Dec. [#1245](https://github.com/qlan-ro/mainframe/pull/1245) merged 12 Dec. Todo 585 dropped |
| [perf.md](perf.md) | Performance pass on the session list, the turn-end history refresh, the load of the largest transcript and boot | 9 Dec | [#1252](https://github.com/qlan-ro/mainframe/pull/1252) for finding 1, merged 12 Dec. No PR for the rest |
| [bug-hunt.md](bug-hunt.md) | Verified bug hunt: 11 bugs, each reproduced by a failing test | 9 Dec | [#1276](https://github.com/qlan-ro/mainframe/pull/1276), [#1277](https://github.com/qlan-ro/mainframe/pull/1277), [#1278](https://github.com/qlan-ro/mainframe/pull/1278), [#1279](https://github.com/qlan-ro/mainframe/pull/1279) and [#1313](https://github.com/qlan-ro/mainframe/pull/1313) fixed all but 08. 11 repro patches, see below |
| [fixes.md](fixes.md) | Fixes for 9 of those 11 bugs, with test results and how ready each is | 9 Dec | [#1276](https://github.com/qlan-ro/mainframe/pull/1276), [#1277](https://github.com/qlan-ro/mainframe/pull/1277), [#1278](https://github.com/qlan-ro/mainframe/pull/1278) and [#1279](https://github.com/qlan-ro/mainframe/pull/1279), all merged 12 Dec. 8 fix patches, see below. Bugs 02 and 08 have none |
| [bug-hunt-2.md](bug-hunt-2.md) | Second bug hunt over 76 slices of the code: 210 bugs verified by failing tests | 9 Dec | Many were fixed in [#1356](https://github.com/qlan-ro/mainframe/pull/1356), [#1358](https://github.com/qlan-ro/mainframe/pull/1358), [#1374](https://github.com/qlan-ro/mainframe/pull/1374), [#1375](https://github.com/qlan-ro/mainframe/pull/1375) and [#1376](https://github.com/qlan-ro/mainframe/pull/1376), merged 22 to 24 Dec. [#1269](https://github.com/qlan-ro/mainframe/pull/1269), merged 11 Dec, describes a fix for the symptom of `chat-manager-3`; not checked against its test |
| [test-eval.md](test-eval.md) | Test-by-test evaluation of the daemon and UI suites, the cut, and the rewrites | 9 and 10 Dec | [#1256](https://github.com/qlan-ro/mainframe/pull/1256), [#1257](https://github.com/qlan-ro/mainframe/pull/1257), [#1259](https://github.com/qlan-ro/mainframe/pull/1259), [#1260](https://github.com/qlan-ro/mainframe/pull/1260), all merged 10 Dec |
| [test-eval-missed-bugs.md](test-eval-missed-bugs.md) | The 104 planted bugs that no test catches, copied from the test evaluation | 10 Dec | No PR |

## Patches

`patches/repro/` holds one patch per bug in bug-hunt.md. Each adds tests only: a test that fails because of the bug and a mirror test that passes. Each one applies on its own to `39f4910c8`, the hunt's base. bug-hunt.md gives the crate and test filter for each bug.

`patches/fixes/` holds the fixes described in fixes.md, built against `84b9d9df9`. Each passes `git apply --check` alone on that commit, and the eight apply together in either order. `03-09` and `04` edit the same file in different hunks. Several fix patches add their bug's repro test themselves, so apply a fix patch to a clean tree, not on top of its repro patch.

To try one on current `main`, run this from the repository root. `--3way` falls back to a merge where `main` has moved since the base.

```sh
git apply --3way docs/audit/2026-12/patches/fixes/07-fix-worktree-without-branch-is-kept.patch
```

The fix patches are kept as a record. What merged can differ from them.

| Bug | Repro patch | Fix patch | Status on `main` |
|---|---|---|---|
| 01 | [`01-idle-sweep-drops-turn-events.patch`](patches/repro/01-idle-sweep-drops-turn-events.patch) | [`01-fix-compaction-claim-never-overlaps-a-turn.patch`](patches/fixes/01-fix-compaction-claim-never-overlaps-a-turn.patch) | Fixed in [#1278](https://github.com/qlan-ro/mainframe/pull/1278), merged 12 Dec |
| 02 | [`02-interrupt-leaves-permission-gate-open.patch`](patches/repro/02-interrupt-leaves-permission-gate-open.patch) | None | Fixed in [#1313](https://github.com/qlan-ro/mainframe/pull/1313), merged 14 Dec |
| 03 | [`03-archive-deletes-worktree-shared-with-live-chats.patch`](patches/repro/03-archive-deletes-worktree-shared-with-live-chats.patch) | [`03-09-fix-worktree-removal-keeps-work.patch`](patches/fixes/03-09-fix-worktree-removal-keeps-work.patch) | Fixed in [#1277](https://github.com/qlan-ro/mainframe/pull/1277), merged 12 Dec |
| 04 | [`04-stop-with-empty-queue-pauses-later-messages.patch`](patches/repro/04-stop-with-empty-queue-pauses-later-messages.patch) | [`04-fix-pause-only-holds-queued-rows.patch`](patches/fixes/04-fix-pause-only-holds-queued-rows.patch) | Fixed in [#1278](https://github.com/qlan-ro/mainframe/pull/1278), merged 12 Dec |
| 05 | [`05-idle-interrupt-timer-kills-next-turn.patch`](patches/repro/05-idle-interrupt-timer-kills-next-turn.patch) | [`05-fix-interrupt-timer-bound-to-turn.patch`](patches/fixes/05-fix-interrupt-timer-bound-to-turn.patch) | Fixed in [#1278](https://github.com/qlan-ro/mainframe/pull/1278), merged 12 Dec |
| 06 | [`06-automation-agent-step-never-settles-after-restart.patch`](patches/repro/06-automation-agent-step-never-settles-after-restart.patch) | [`06-fix-agent-watch-settles-after-restart.patch`](patches/fixes/06-fix-agent-watch-settles-after-restart.patch) | Fixed in [#1276](https://github.com/qlan-ro/mainframe/pull/1276), merged 12 Dec |
| 07 | [`07-worktree-without-branch-runs-in-main-checkout.patch`](patches/repro/07-worktree-without-branch-runs-in-main-checkout.patch) | [`07-fix-worktree-without-branch-is-kept.patch`](patches/fixes/07-fix-worktree-without-branch-is-kept.patch) | Fixed in [#1277](https://github.com/qlan-ro/mainframe/pull/1277), merged 12 Dec |
| 08 | [`08-nested-task-completes-before-child-reads-result.patch`](patches/repro/08-nested-task-completes-before-child-reads-result.patch) | None | Not shown to be fixed |
| 09 | [`09-client-archives-with-delete-worktree-unasked.patch`](patches/repro/09-client-archives-with-delete-worktree-unasked.patch) | [`03-09-fix-worktree-removal-keeps-work.patch`](patches/fixes/03-09-fix-worktree-removal-keeps-work.patch) | Fixed in [#1277](https://github.com/qlan-ro/mainframe/pull/1277), merged 12 Dec |
| 10 | [`10-schedule-fires-slot-that-passed-before-save.patch`](patches/repro/10-schedule-fires-slot-that-passed-before-save.patch) | [`10-fix-schedule-baseline-is-last-save.patch`](patches/fixes/10-fix-schedule-baseline-is-last-save.patch) | Fixed in [#1276](https://github.com/qlan-ro/mainframe/pull/1276), merged 12 Dec |
| 11 | [`11-todo-number-reused-after-delete.patch`](patches/repro/11-todo-number-reused-after-delete.patch) | [`11-fix-todo-number-high-water.patch`](patches/fixes/11-fix-todo-number-high-water.patch) | Fixed in [#1279](https://github.com/qlan-ro/mainframe/pull/1279), merged 12 Dec |

## Not kept in the repo

These working files stayed out: logs, raw JSON results, scripts, agent briefs, superseded patches, the round-2 failing-test patches and notes, the perf prototype and benchmark patches, and the test-eval cut and cleanup patches with their tables. #1252 carries perf prototype 01, and #1256 and #1257 carry the test-eval cleanup.
