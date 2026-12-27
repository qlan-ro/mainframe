# Daemon and desktop shell speed, 27 December 2026

> Copied from the run folder. Raw data, built files and local paths are not in the repository. The commits below are on `feat/design-directions` (PR #1386), not on `main` yet.

**Tool calls in a long turn cost the daemon 2.2 to 2.9 times less work, and streamed text 2.4 times less. With slow provider CLIs, the first requests at launch finish twice as fast.** Opening and switching chats did not get faster: the daemon is only 6 to 8 ms of about 122 ms there, so there is no 2x to find. Idle cost and memory did not change.

`before` is `design/speed` after the UI work (`30c1816bb`). `after` is `a79c197bb`. Both are release builds with made-up data: 6 projects, 600 chats, one chat of 38 MB, a made-up CLI. The Mac was busy (load 8 to 21), so CPU instructions are the reliable measure. Times vary by a factor of two between runs.

## Results

| What | Before | After | Times better |
|---|---:|---:|---:|
| **1. Launch** | | | |
| Daemon start to ready, 600 chats | 51 ms | 49 ms | same |
| First-ever start, with migrations | 1,232 ms | not remeasured | not changed |
| Start requests together, CLIs answer at once | 99 ms | 89 ms | within noise |
| `/api/adapters` at launch, three CLIs that take 300 ms each | 1,444 ms | 718 ms | **2.0** |
| Provider settings, same three CLIs | 1,026 ms | 366 ms | **2.8** |
| Shell start to window | not measured | not measured | |
| **2. Open and switch, daemon share** | | | |
| Switch back to a long chat | 5.5 to 7.7 ms | not remeasured | not changed |
| Open again from the start, 11 MB chat | 399 M instructions, 24 ms | 364 M, 21 ms | 1.1 |
| **3. Live work, instructions per event** | | | |
| Text delta, 1 window | 0.64 M | 0.27 M | **2.4** |
| Text delta, 3 windows | 0.82 M | 0.45 M | **1.8** |
| Turn with 50 tool calls | 12.7 M | 5.3 M | **2.4** |
| Turn with 150 tool calls | 29.5 M | 12.7 M | **2.3** |
| Turn with 450 tool calls | 80.7 M | 34.9 M | **2.3** |
| 450 tool calls with text between them | 109 M | 46.6 M | **2.3** |
| The same, 3 windows | 152 M | 52.3 M | **2.9** |
| Turn with 1,200 tool calls | 210 M, 80 s | 91 M, 45 s | **2.3**, 1.8 in time |
| **4. Idle** | | | |
| No window | 0.16 ms CPU/s, 4.7 wakeups/s | same | same |
| Window and 10 open sessions | 0.66 ms/s, 23 wakeups/s, 158 MB | 0.73 ms/s, 24 wakeups/s, 159 MB | same |
| 10 sessions after a turn each | 340 MB | 343 MB | same |
| **5. Routes, CLIs answer at once** | | | |
| Project git status | 30 ms | 31 ms | same, one git process |
| Everything else on start and switch | under 13 ms | under 13 ms | same |

The 1,200-call times were taken back to back at load 20.

## Commits

| Commit | What it does |
|---|---|
| `515ff8dde` | Asks all provider CLIs for their version at once instead of one after another. |
| `8ddb6cf33` | Keeps each message's source list as values while a turn is rebuilt, and writes it to JSON once. |
| `5126280fc` | Stops each window's state from storing an item again when it did not change. |
| `faa4c27bc` | Wraps an item's metadata without serialising it a second time. |
| `9ef3cf87c` | Reads the streaming kind without copying the last message. |
| `a953e4006` | Finds a chat's adapters with one small query instead of loading the chat, its segments, sessions and handoffs on every update. |
| `d924d95df` | Regroups tool calls without copying each tool's input four times. |
| `a79c197bb` | Applies an update to an open window without copying the whole turn. |

Turn with 450 calls and text: 109 M before, 57.2 M with the first six commits, 46.8 M with all eight. The commits were not measured one by one.

## Checks

- Tests of the seven crates touched, on the final commit: 3,573 passed, 0 failed.
- Clippy with warnings as errors on those crates, formatting and the verify gate pass. The full workspace suite did not run.
- New: `every_provider_is_probed_at_the_same_time`. It fails without the fix and passes with it.
- New: `adapters_used_follows_a_switch_and_forgets_a_deleted_chat`, which guards against a stale answer after a provider switch.
- Order of messages, missed events and turn content were already covered: the display equivalence and random-sequence tests compare the fast path with a full rebuild, and the window and container-delta tests cover floors, resyncs and vanished items. Nothing was added there.

One behaviour differs, only when the database fails: if a chat's sessions cannot be read, the update reports the error and groups no tools. Before, it fell back to the current provider's grouping.

## Ruled out

- **Switching:** the daemon answers in 5.5 to 7.7 ms with 2 KB, whatever the chat length.
- **First open of a 5 to 40 MB chat:** 26 to 37 ms, once per chat.
- **Short chats:** about 12 ms, a third of it scanning the project's transcript folder. Not noticeable next to the UI.
- **Idle:** under 0.1% of one core with 10 sessions.
- **Shell:** the window and daemon already start in parallel, the login environment is cached and the build is already optimised. This is from reading the code. A measurement would open a second app window and touch the single-instance lock and keychain.

## Larger changes, not made

1. **Rebuild only the changed part of a turn.** Each tool event still walks the whole turn, so cost grows with turn length. Fixing that would make a 450-call turn cost about as much as a 50-call one, roughly 6 times less. It touches the projector, the encoder and the per-window comparison.
2. **Share one copy of each item.** Raw messages, display list and encoded items hold the same text. Live data is about 206 MB with 10 open chats; sharing could save perhaps a third to a half. That is an estimate. It would also remove most of the comparison cost for each extra window.
3. **Skip rewriting a stored chat tail that did not change.** A full reopen writes and syncs it every time. The gain is disk writes, not visible time.

## Run it again

See the daemon part of [the harness](../harness/README.md).
