# #617 Claude: count cumulative session cost once across turns and resume

[Claude Code 2.1.346, section 1](../research/adapters/claude/2026-12-12-cli-risks.md#1-cost)
reports session dollars and turn tokens. Work in order under `packages/core-rs/crates`.
Use synthetic fixtures only.

## 1. Preserve missing cost in the Claude adapter

Extend `mainframe-adapter-claude/src/events_tests_session.rs` to distinguish an
absent or invalid amount from explicit zero. In `event_result.rs`, remove the
zero default in `handle_result_event`. Forward finite nonnegative totals unchanged.
Keep usage, context, child filtering and maintenance routing intact. Update only
`CLAUDE-EVT-04` in the adjacent research [checklist](../research/adapters/claude/CONSUMED-SURFACE.md).
Preserve the compaction reset and coverage from #1294 (compaction status).
Leave spawn and init handling to #1295 (prompt additions on resume).

## 2. Commit each identified Claude result once

Start with `mainframe-server/tests/claude_cost.rs`, registered in `tests/integration.rs`.
Reuse `temporary_chat_lifecycle_support::rebuild_manager` with file-backed SQLite
and a synthetic Claude adapter exposing its sink. Feed the three section 1
results. After two, drop the process, manager and DB actor. Reopen the same
file and resume the same vendor ID with a fresh process. Show the test failing
before the fix ($0.027). Expect $0.0045 per turn in both chat and segment,
$0.0135 on reopen, 3,000 input / 300 output tokens in both, and three turns on the segment.
Compare dollars with tolerance. Enable completion notifications and omit assistant
text to assert `Session finished (cost: $0.0045)` on the third turn.

- In `mainframe-db/src/migrations.rs`, register the next idempotent migration.
  Store the last Claude total as REAL keyed by chat and nonempty vendor session
  ID, cascading on chat deletion. A switch back to that ID reuses its baseline
  across segments. New IDs start independently, even on a rebound native row.
  Leave historical totals alone. The first observation without a baseline
  counts in full, including on upgrade where prior spend may overlap.
- Add a result operation in `mainframe-db/src/chats/result.rs`. Within one
  SQLite transaction match the expected ID to the open segment's owned Claude
  native session. Read the baseline and stored totals. Charge the increase,
  zero for equality, or the new value once on a decrease, including a reset to
  zero. Save each present reading. Missing cost adds zero and preserves the
  baseline. No result means no write. Count reported spend on errors and
  interruptions too.
- Reuse transaction-local helpers from `chats.rs` and `chat_segments_repo.rs`
  for the chat patch, native context mirror and segment counters including
  turn and message bounds. Add usage once per result even at zero cost.
  Require one matching chat and segment. Commit before returning the charge
  and updated totals. Expose one blocking call through `mainframe-chat/src/chat_manager/capabilities/chat_store.rs`,
  `src/chat_store.rs`, `src/test_support/fake_store_impl.rs` and
  `mainframe-server/src/chat_deps/store.rs`.
- In `mainframe-chat/src/event_handler/sink_result.rs`, reject superseded
  sinks before side effects. Use the active chat's adapter and vendor ID.
  Without a Claude ID, skip dollar accounting and keep turn and token handling.
  Keep other providers additive. For identified Claude turns replace both
  writes, publish committed totals and pass the charge to `notify_result_complete`.
  Separate handoff delivery and divider refresh in `sink_segments.rs` so they
  still run once. On rollback report the storage error, preserve prior counters,
  finish the live turn and queue, and omit any unverified dollar amount.
  The next valid total catches up from the last commit.

## Verification

Extend DB integration coverage for upgrade, switch away and back, new ID,
equal, missing and lower readings. Abort a segment update with a SQLite trigger,
reopen and retry. Assert no partial charge or baseline advance and one successful
increment. Cover stale sinks, failure completion and repeated equal non-Claude
charges alongside `event_handler_tests_storage_failures.rs`. Keep existing
additive failure assertions with an explicit additive provider fixture.

Run the failing replay again, then under `packages/core-rs` run
`caffeinate nice -n 10 env CARGO_BUILD_JOBS=2 CARGO_INCREMENTAL=0 cargo test -p mainframe-adapter-claude -p mainframe-db -p mainframe-chat -p mainframe-server`.
From the root run `node .agents/skills/changelog-watch/scripts/check-surface.mjs`
and add an app patch changeset. Keep pricing, quota and client contracts unchanged.
