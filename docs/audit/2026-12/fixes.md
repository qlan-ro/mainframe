# Mainframe fixes for the 9 Dec bug hunt

**Related PRs and patches** (status as of 2 Jan 2027)

- Bugs and repro patches: [bug-hunt.md](bug-hunt.md). Every fix patch below has since reached `main` through the PR named with it.
- 03 and 09: Fixed in [#1277](https://github.com/qlan-ro/mainframe/pull/1277), merged 12 Dec. Fix patch [`03-09-fix-worktree-removal-keeps-work.patch`](patches/fixes/03-09-fix-worktree-removal-keeps-work.patch).
- 01: Fixed in [#1278](https://github.com/qlan-ro/mainframe/pull/1278), merged 12 Dec. Fix patch [`01-fix-compaction-claim-never-overlaps-a-turn.patch`](patches/fixes/01-fix-compaction-claim-never-overlaps-a-turn.patch).
- 07: Fixed in [#1277](https://github.com/qlan-ro/mainframe/pull/1277), merged 12 Dec. Fix patch [`07-fix-worktree-without-branch-is-kept.patch`](patches/fixes/07-fix-worktree-without-branch-is-kept.patch).
- 06: Fixed in [#1276](https://github.com/qlan-ro/mainframe/pull/1276), merged 12 Dec. Fix patch [`06-fix-agent-watch-settles-after-restart.patch`](patches/fixes/06-fix-agent-watch-settles-after-restart.patch).
- 04: Fixed in [#1278](https://github.com/qlan-ro/mainframe/pull/1278), merged 12 Dec. Fix patch [`04-fix-pause-only-holds-queued-rows.patch`](patches/fixes/04-fix-pause-only-holds-queued-rows.patch). [#1269](https://github.com/qlan-ro/mainframe/pull/1269) (merged 11 Dec) is related but keeps queued user prompts paused, so it does not fix 04.
- 05: Fixed in [#1278](https://github.com/qlan-ro/mainframe/pull/1278), merged 12 Dec. Fix patch [`05-fix-interrupt-timer-bound-to-turn.patch`](patches/fixes/05-fix-interrupt-timer-bound-to-turn.patch).
- 10: Fixed in [#1276](https://github.com/qlan-ro/mainframe/pull/1276), merged 12 Dec. Fix patch [`10-fix-schedule-baseline-is-last-save.patch`](patches/fixes/10-fix-schedule-baseline-is-last-save.patch).
- 11: Fixed in [#1279](https://github.com/qlan-ro/mainframe/pull/1279), merged 12 Dec. Fix patch [`11-fix-todo-number-high-water.patch`](patches/fixes/11-fix-todo-number-high-water.patch).
- 02: Fixed in [#1313](https://github.com/qlan-ro/mainframe/pull/1313), merged 14 Dec, without a patch here.
- 08: Not shown to be fixed; no fix patch. [#1269](https://github.com/qlan-ro/mainframe/pull/1269) (merged 11 Dec) changes task-result delivery but does not mention the nested-task case of 08.

Nine of the eleven bugs have a patch. Bugs 08 and 02 have none. Nothing was committed, pushed or filed.

All patches are in `patches/fixes/` in this folder and were built against `origin/main` at `84b9d9df9`.

| Bug | Patch | Status |
|---|---|---|
| 03 + 09 | [`03-09-fix-worktree-removal-keeps-work.patch`](patches/fixes/03-09-fix-worktree-removal-keeps-work.patch) | Not ready to call final. Safer than main on every route. |
| 01 | [`01-fix-compaction-claim-never-overlaps-a-turn.patch`](patches/fixes/01-fix-compaction-claim-never-overlaps-a-turn.patch) | Not ready. Needs a check against a real Claude session. |
| 07 | [`07-fix-worktree-without-branch-is-kept.patch`](patches/fixes/07-fix-worktree-without-branch-is-kept.patch) | Ready |
| 06 | [`06-fix-agent-watch-settles-after-restart.patch`](patches/fixes/06-fix-agent-watch-settles-after-restart.patch) | Ready, with one product decision |
| 04 | [`04-fix-pause-only-holds-queued-rows.patch`](patches/fixes/04-fix-pause-only-holds-queued-rows.patch) | Ready |
| 05 | [`05-fix-interrupt-timer-bound-to-turn.patch`](patches/fixes/05-fix-interrupt-timer-bound-to-turn.patch) | Ready, not checked against a real CLI |
| 10 | [`10-fix-schedule-baseline-is-last-save.patch`](patches/fixes/10-fix-schedule-baseline-is-last-save.patch) | Ready |
| 11 | [`11-fix-todo-number-high-water.patch`](patches/fixes/11-fix-todo-number-high-water.patch) | Ready, with one decision about the todos skill |
| 08 | none | Analysed, not built |
| 02 | none | Not started |

## Test results on the final tree

The worktree equals all eight patches applied to `origin/main`. I checked that by tree id, and the patches give the same tree in forward and reverse order, so none of them conflict. `03-09` and `04` both edit `mainframe-chat/src/chat_manager/lifecycle_api.rs`, in different hunks. Each patch also passes `git apply --check` alone against the base. I checked against an index of `origin/main`, not a second checkout.

I did not run the full Rust workspace suite. Free disk was 58 GiB at the end, under the 60 GB floor, and other agents were building. I ran the six crates the patches touch instead, once, on the final tree:

| Crate | Result |
|---|---|
| mainframe-services | 173 passed |
| mainframe-chat | 926 passed, 1 ignored, plus 6 in `error_texts` |
| mainframe-server | 833 lib, 427 integration (1 ignored), 13 in three smaller targets, all passed |
| mainframe-adapter-claude | 655 passed, 3 ignored, plus 52 in eleven integration files |
| mainframe-automations | 429 passed, plus 19 conformance |
| mainframe-plugins | 171 passed |

`cargo fmt --check`, `cargo clippy --all-targets -D warnings` on services, chat and server, and `verify-gate.sh` are clean. I did not rerun clippy on the other three crates at the end.

One flake. `acp_ws_slow_prompt::a_cancel_for_the_same_session_lands_after_its_prompt_is_in_flight` failed once in a full server run while the machine's load average was above 300. It passed in three isolated runs and in two later full runs. I can't prove it is unrelated to the patches.

JavaScript, each run once on the final tree. The whole `packages/ui` vitest suite passed: 1176 files and 12622 tests, with 1 file and 6 tests skipped. Mobile passed 553 tests in 91 files. client-core passed 1117 with 6 skipped. Typecheck is clean for UI and client-core. ESLint reports 0 errors on the changed folders.

No patch was built alone except the first version of 01, which was written on a clean `origin/main`. The others were built in the shared tree.

## 03 and 09: archive and delete no longer lose work

They share a patch because the daemon contract changed and the rule is to change every first-party client with it.

**What changed.** Archiving with "delete worktree" now runs an unforced `git worktree remove`, and only when no other open chat runs in the worktree or in a folder inside it, and the worktree holds nothing unsaved. The branch goes only if every commit on it is on another branch, a tag or a remote. The archive route answers `{ worktree }` with one of `removed`, `branch_kept`, `in_use`, `uncommitted_changes`, `unpushed_commits`, `refused`, and deletes only when `deleteWorktree=true` is sent. Before, anything except `false` deleted. For 09, the degraded card's "Delete chat" and abandoning a new session no longer send the delete flag.

The one forced removal left is `POST /api/projects/{id}/git/delete-worktree`. It answers 409 with a sentence naming every loss. It deletes only when the request sends that exact sentence back in `acknowledged` and the losses are still the same. The desktop asks again if they changed.

**Files.** 51. Daemon: `mainframe-services/src/workspace/{safe_remove,removal_hazards,worktree}.rs`, `mainframe-chat/src/{worktree_sharing,degraded_recovery}.rs`, `lifecycle_manager/close.rs`, `routes/{chats,worktree}.rs`, `routes/worktree/delete_guard.rs`. Clients: `packages/client-core`, `packages/ui` (git and sessions features, `DegradedChatCard`), `packages/mobile`, `packages/types`. Docs: `docs/API-REFERENCE.md`.

**Attack rounds.** Two finished. A third sub-agent, aimed at this fix and at 01, died when the app crashed at about 16:26 and reported nothing.

- Round 1 looked for other forced routes, startup cleanup, bulk and concurrent archive, forks, path spellings and holes in the git checks. It broke three things. A chat whose project folder is the worktree did not count as using it. The 409 named only the first loss. Edits to files marked `assume-unchanged` or `skip-worktree` were invisible. All fixed.
- Round 2 ran the suites and real git. It broke four. A worktree nested inside the removed one was deleted with its uncommitted work. Submodule-only commits and locked worktrees got a vague 409 and were then force-deleted. Commits held only by `refs/worktree/*` were dropped. All fixed, and the `acknowledged` protocol replaced the plain `force` flag.
- Round 3 left four probes before it died. I ran them once and all four failed. A nested worktree registered under another letter case was missed. Files in an uninitialised submodule directory were deleted. Commits held only by a paused rebase were lost. A forced delete with branch name `@{-1}` deleted the previously checked-out branch. All four are fixed and the probes are now tests in `removal_hazards_tests.rs`.

**Why it is not final.** Every round found breaks, and nobody has attacked the round 3 fixes or the `acknowledged` protocol. I expect a fourth round to find more. Each change only makes removal more cautious, so merging it is an improvement over main.

**Not covered.**
- Ignored files go with the worktree, as with plain git. That includes a separate clone sitting in an ignored folder.
- Commits reachable only from the reflog or `ORIG_HEAD`.
- State that changes in the milliseconds between the check and the removal.
- A forced delete of a locked worktree removes the folder and leaves a stale registration. This was already so.
- File names that are not UTF-8.

**Tests.** 19 unit tests in services, 6 in chat, 10 worktree route tests plus the archive route tests, 1 integration test, 5 hook tests, 3 client-core tests. Turning off each guard in turn made the matching tests fail. The hunt's tests for 03 and 09 were applied after the fix, not before, so those mutation checks are the evidence that they bite. The e2e specs for archive and worktree delete were read, not run.

**Existing state.** Six worktrees are shared by 46 chats today. After the fix, archive no longer removes them while another open chat uses them. No repair.

**Before a PR.** The dialog and card changed, so the PR needs screenshots. I took none.

## 01: a compaction reservation never overlaps a turn

**Invariant.** The sink drops the events of a chat reserved for maintenance, so a reservation and a turn must never exist together.

**What changed.** The claim now reserves under the chat's cell lock and refuses when a turn is running. The sink starts a CLI-initiated turn under the same lock and drops the event if the reservation got there first. A streamed partial now counts as a turn start. Files: `lifecycle_manager/flight_claims.rs`, `idle_compaction.rs`, `event_handler/sink_messages.rs`, `event_handler/sink_notifications.rs`.

**Attack rounds.** One finished. The second was the sub-agent that died with the app, and it left nothing for this fix. The finished round read the locks and wrote three failing tests. The sink checked the reservation and set Working without a common lock, so a claim could land between the two and the result was dropped. A streaming turn was claimable. A turn the CLI starts during a real compaction is dropped from the live view. I fixed the first two with the lock ordering above. The third is open.

**Why it is not ready.**
- Nobody attacked the follow-up.
- "Working" now shows from the first streamed token of a CLI-initiated turn. I could not check that against a real Claude session.
- A turn the CLI starts while a compaction is running, up to 120 s for Claude, stays hidden until the chat reloads. Fixing that needs the adapter to tell the compaction's events from a new turn's.
- A turn that starts in the few milliseconds between the reservation and the dispatch loses its first message and can be compacted mid-turn.

**Tests.** Hunt tests failed before and pass after. Seven tests in `idle_compaction_turn_race_tests.rs` and `idle_compaction_turn_start_tests.rs`, one server test. Removing the sink's check makes two fail. No existing state.

## 07: a worktree path without a branch is kept

`create_chat` now stores the worktree path when no branch name comes with it. Files: `lifecycle_manager/create.rs`, test in `orchestration_deps_worktree_tests.rs`. Before the fix 2 of 3 tests failed, after it 3 pass. The REST create route already rejects a path without a branch. One thing I saw and did not verify: the automations port passes a branch without a path, and `create_chat` drops it. No existing state.

## 06: a waiting agent step settles after a restart

A re-attached watch now reads the chat's state. If no turn is running and nothing is queued, the step fails with "agent chat stopped while the daemon was not watching it". The same check runs when the event channel lags. Files: `automations_deps/agent.rs`, `automations_deps/chat_port.rs`, `docs/guides/AUTOMATIONS.md`. 18 tests pass. The hunt test compiled only after the fake gained a `busy` field, so I confirmed it by turning the check off, which fails two tests.

**Existing state.** Five runs are waiting, the oldest from 17 October. Each fails its `ask_agent` step at the first daemon start after the fix. No repair. The decision for the owner is whether failing them is right, or whether the daemon should resume the agent session.

**Not covered.** It cannot tell a turn that finished just before the restart from one that was cut off.

## 04: a pause exists only while it holds queued rows

**Invariant.** A queue pause holds queued rows. One with no rows must not exist and must not catch later rows.

Stop and interrupt store a pause only when rows are queued. A stored pause with no rows ends at the next send. Files: `lifecycle_api.rs`, `lifecycle_manager/interrupt.rs`, `maintenance_queue_pause.rs`, `test_support/fake_idle_store.rs`. The hunt's tests failed before. Chat suite passes after.

**Existing state.** 27 chats store a "Stopped" pause. 26 hold no rows and clear themselves at their next send. The chat "Mainframe" holds 11 rows and stays paused until someone presses Resume, because I can't tell which rows came before the Stop. One more chat is paused by a failed turn with 1 row, and the fix does not touch it. No repair.

## 05: the SIGINT fallback belongs to one turn

**Invariant.** The 10 s fallback is for the turn the interrupt targeted. It fires only if that same turn is still running. An interrupt with no turn and no prompt on its way arms nothing. Files: `mainframe-adapter-claude/src/{quiescence,quiescence_write,session,session_interrupt,session_lifecycle,session_prompt}.rs`. Tested with the adapter's fakes only. No existing state.

## 10: a schedule does not fire for a slot before its last save

A missed slot older than the automation's `updated_at` is skipped. File: `mainframe-automations/src/triggers/sweep.rs`. No existing state. A schedule edited while the Mac was off loses that one catch-up run, which is the intent.

## 11: todo numbers are never reissued

Migration 3 adds `todo_numbers`, a per-project high-water mark seeded from the current maximum. Files: `mainframe-plugins/src/todos/{migrations,repo}.rs`.

**Existing state.** A number freed by a delete before the migration can still be reissued once, because nothing recorded it.

**Decision needed.** `~/.agents/skills/todos/SKILL.md` inserts rows with `MAX(number)+1` straight into SQLite and bypasses the counter. The daemon tolerates that. The skill itself can still reuse a number until it is changed.

## Not fixed

**08.** The sub-agent stopped at the disk floor after its analysis, and then usage ran out. Its plan: count task results waiting in the child's queue as work in progress in `DaemonOrchestrationPort::view`, and re-read the child before finalising. The cost is that a task whose result row is stuck stays Running until someone retries or removes the row. Nothing is built or run.

**02.** Not started. Direction from the hunt: both interrupt paths should close the gate the way `end_session` does and emit `GateResolved`. The existing test `interrupt_ends_the_turn_cancelled_and_leaves_no_answerable_gate` pins today's behaviour.

The decision for both is whether to spend another session on them.

## Turning a patch into a PR

```
cd <mainframe checkout>
git fetch origin
git worktree add .worktrees/fix-07-worktree-without-branch -b fix/07-worktree-without-branch origin/main
cd .worktrees/fix-07-worktree-without-branch
git apply --index --3way docs/audit/2026-12/patches/fixes/07-fix-worktree-without-branch-is-kept.patch
pnpm install
pnpm changeset
cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-chat -p mainframe-server && cd ../..
bash packages/core-rs/tools/verify-gate.sh
git commit -m "fix(chat): keep a worktree bound when no branch is given"
git push -u origin fix/07-worktree-without-branch
gh pr create --base main --title "fix(chat): keep a worktree bound when no branch is given" --body-file pr-body.md
```

Every PR needs a changeset. Write `pr-body.md` from `.github/pull_request_template.md` and keep its headings.

## What I left behind

- The worktree `.worktrees/fixes-20261209` and branch `fixes/20261209` are still there, with the uncommitted tree that equals the eight patches. The brief said to remove them. I kept them because 08 and 02 are open and the global rule says to keep a worktree with uncommitted changes. To remove: `git worktree remove --force .worktrees/fixes-20261209`, then `git branch -D fixes/20261209`.
- I removed my two helper worktrees and their branches after saving their diffs.
- `mf-orch-*` directories under `$TMPDIR` went from 1,876 before my first server test run to 1,977 now. My runs added some of them and other agents the rest. I left them alone.
- Disk was under 60 GB for part of the session. I kept running single-crate tests, which did not grow the build folder, and ran no full build. One services test run started at 55 GiB before I had read the number.
