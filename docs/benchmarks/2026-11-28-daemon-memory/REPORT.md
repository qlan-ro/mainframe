# Daemon memory breakdown (28 November 2026)

> Copied from the run folder. Raw data, built files and local paths are not in the repository. Chat ids are replaced by letters. The probe patch and scripts were not kept. The measurement was for todo #490.

This is a measurement for todo #490. It decides between two fixes:

- **(A) the cheap fix:** drop the in-memory history of chats nobody is looking at, and reload it on return;
- **(B) the positions-only index:** PR 3's suffix residency.

Code is at `874cdfd0e`. No repository change was made.

Units: **footprint** is `phys_footprint`, the number the app logs. **In use** is the bytes malloc reports as live, from `heap`. All figures are MiB unless marked otherwise.

## Verdict

1. **Each chat the user has opened stays fully resident, in four deep copies, until the 2-hour idle offload.** Per chat, the daemon holds:
   - the raw `Vec<ChatMessage>`;
   - the display projector's `groups`;
   - the projector's own `DisplaySnapshot`;
   - the facade's `RevisionLog`, which holds every item encoded.

   The resident cost is 4.4 to 5.8 times the chat's history as JSON. Opening the owner's eight most-used chats takes the isolated daemon to 1,119 MiB in use and 1.19 to 1.39 GiB footprint. That is the same range the real app logs (1.03 to 1.25 GiB).
2. **About 60% of that memory is base64 images,** and each image is held four times.
3. **Today's idle offload frees only three of the four copies.** The revision log survives offload: `ChatOffloaded` has no handler in the facade hub. After every chat had been offloaded, 310 MiB was still in use, which is 27% of the total.
4. **Recommendation:**
   - **First:** ship (A), and drop the revision log with it. On the owner's usual mix, (A) cuts the daemon from about 1.0–1.25 GiB to about 0.45–0.6 GiB.
   - **Next:** share image payloads across the copies. This is a medium change that also shrinks the active chat, by about 45%.
   - **Last:** PR 3's further memory gain is about 300 MiB, and only on the open 177 MB chat. That gain alone does not justify PR 3's 8 to 10 days. PR 3 also removes the full reparse at turn end, which causes transient spikes of +100 to +300 MiB on the big chat. Weigh both gains together with PR 3's other wins (cold open, Find, jumps).

## 1. The owner's real use (logs only)

Source: five days of the installed app's own performance log (241 samples, 5 minutes apart). Only ids, counts and timestamps were read.

- **Footprint jumps when a big chat opens.** It does not creep upward over time. It reaches 0.85 to 1.0 GiB within 5 minutes of boot, when the app opens the most recent chat (177 MB transcript) and restores another. Opening further large chats added about 270 MiB.
- **It falls only when idle offload releases chats,** for example by 442 MiB when two large chats were released two hours after boot.
- **Turns cause transient swings on a big chat.** Footprint swung +105 to +250 MiB and back at nearly every turn end. This matches the turn-end refresh, which reparses the whole transcript. That is inferred: the refresher logs only at debug level.
- **Most of the resident memory is idle.** The footprint stayed at 1,035 MiB while RSS was 146 to 168 MiB, so about 870 MiB was compressed or swapped out.
- **The working set is a few large chats,** between 42 and 177 MB, several with more than one segment. Multi-segment chats bypass the history snapshot.

## 2. What holds the memory (isolated reproduction)

**Setup.**

- **Daemon:** release builds at `874cdfd0e`, run under `sandbox-exec` with outbound TCP denied and execution limited to the daemon and git.
- **Data:** only `mainframe.db` was copied, by a read-only SQLite backup. There was no `config.json`, and no `cloudflared` child ran; the only one on the machine belongs to the owner's daemon.
- **Files the daemon could read:** `~/.claude/projects` (read-only). `~/.mainframe` and `~/.codex` were unreadable.
- **How chats were opened:** through the real UI, using the bench bundle in the WKWebView `wkbench`, clicking sidebar rows one by one.
- **Measurement after each step:** `footprint`, `vmmap --summary` and `heap` size classes.
- **Builds:** a control binary, and a scratch build with a debug census and per-structure drop endpoint. The scratch worktree was removed and `cargo clean` was run afterwards.

Three runs agree within a few MiB.

### Footprint against chats opened (run B; the control run matches)

| Step | Chat (transcript, segments) | Footprint | In use |
|---|---|---:|---:|
| Daemon alone, no UI | | 24 | 9 |
| Boot opens chat A | 177 MB, 1 | 457 (peak 609) | 323 |
| + chat B | 83 MB, 9 | 799 | 565 |
| + chat C | 42 MB, 7 | 957 | 725 |
| + chat D | 42 MB, 1 | 973 | 779 |
| + chat E | 164 MB, 4 | 1,349 | 1,048 |
| + chat F | 13 MB, 8 | 1,382 | 1,112 |
| + chat G, chat H | 7 MB and 1 MB | 1,271–1,384 | 1,119 |
| 30–120 s idle | | unchanged | unchanged |

### Per-chat resident cost by structure (in-use bytes freed by dropping each structure)

| Chat | Raw JSON | Raw `Vec<ChatMessage>` | Projection (groups + snapshot) | Revision log | **Total** | Total / JSON | Blocks of 128 KB or more |
|---|---:|---:|---:|---:|---:|---:|---:|
| chat A | 63.2 | 89 | 138 | 84 | **311** | 4.9× | 60% |
| chat E | 59.8 | 72 | 125 | 70 | **266** | 4.4× | 77% |
| chat B | 51.8 | 68 | 111 | 65 | **244** | 4.7× | 65% |
| chat C | 27.8 | 50 | 63 | 46 | **160** | 5.8× | 33% |
| chat F | 13.9 | 19 | 30 | 18 | **67** | 4.8× | 64% |
| chat D | 11.6 | 16 | 24 | 14 | **54** | 4.7× | 61% |
| Sum | 228 | 313 | 491 | 298 | **1,101** | | 60% |
| Codex fixture `bench-codex` (30.8 MB `thread/read`) | 23.7 | 37 | 62 | 0 (not seeded) | **99** | 4.2× | |

Other structures:

- **Session streams and overlays** freed 0. The desktop keeps a stream only for the chat on screen; that stream held 156 items (1.8 MB of JSON) for chat A.
- **Codex app-servers** are short-lived. None was seen at 1 s sampling. The owner's daemon has exactly one child, the `claude` CLI of the active chat, at 392 MB RSS. That is a separate process, outside the daemon's footprint.

### Images

- **Every string of 128 KB or more in the raw cache is an image `data` field.** The census measured 43.7 MB in chat A, 49.1 in chat E, 37.7 in chat B and 11.0 in chat C. These match the 128 KB-or-more heap blocks freed per copy: 46–48, 51, 39–40 and 13–16 MiB.
- **The projection frees exactly twice the raw copy's image blocks** (334 against 166 MiB over the six chats), because `IncrementalProjector` keeps both `groups` and `snapshot` (`mainframe-display/src/incremental/projector.rs:33,50`).
- **Each image is therefore resident four times.**

## 3. Option (A): drop idle chats' history

### What exists today

- **Idle offload:** `mainframe-chat/src/idle_scanner.rs:18` (2 h) and `idle_offload.rs`. It kills the CLI and drops the registry cell, the message cache, the projection and the overlays (`chat_teardown.rs`).
- **No hub handler for `ChatOffloaded`.** The event goes only to orchestration (`mainframe-orchestration/src/waiter.rs:29`, `lifecycle.rs:46`), so the facade never drops the chat's `RevisionLog`. Only `handle_chat_ended` does (`mainframe-server/src/acp_ws/hub/handlers.rs:186`), apart from the 32-chat LRU (`hub/revisions.rs:22`).
- **Run A, idle offload end to end with a 4-minute threshold:**
  - all 10 chats were released;
  - in use went from 1,119 to 310 and footprint from 1,274 to 395;
  - all 10 revision logs remained, 229 MB as JSON;
  - dropping the five orphaned logs freed 136 MiB more.

  The open "Codex idle offload" item is a separate path (`reserve_delegation`). On the real logs it explains the candidates that repeat without a release.

### What would go

For a chat with no attached viewer that has been idle for N minutes:

- the raw cache;
- the projection slot;
- the revision log.

That is all four copies. Dropping the revision log costs nothing extra: reopening already runs a Resync, which resets the epoch.

### What must stay

- The registry cell and the CLI session, so the next send does not respawn.
- The permission state.
- The worktree offers.

### Chats to skip

Skip a chat that is:

- Working;
- holding a pending permission;
- holding a queued message;
- holding a running delegated task or child, the same checks as `ChatOffload::recheck`.

The message cache is the target of live appends, so a running turn needs it.

### Savings

- **The owner's usual mix** is the active chat A plus chat B, chat C, chat D and chat F. (A) frees 244 + 160 + 54 + 67 = **525 MiB in use**. Only chat A's 311 MiB stays, and footprint falls to about 450–600 MiB (run B's boot step with chat A alone was 446–468). The owner's own 08:55 release of two chats showed −442 MiB.
- **The measured eight-chat set:** (A) frees 790 of 1,101 MiB.
- **Memory returns to the OS in bulk.** Run A's footprint followed in-use down (1,274 → 395). With partial frees, `heap` showed up to 96% fragmentation: 17 MiB in use against 420 MiB of footprint. `malloc_zone_pressure_relief` returned 0 bytes, so it is not a lever.

### Reload cost on return (measured)

- **First view after an offload:** 79–129 ms, click to message plus two frames, in run A over 3 chats. First-ever opens in the same run took 85–127 ms. The window comes from the adapter's pages, so the user sees no difference.
- **Background completion:**
  - chat A: 175 ms full parse. No snapshot was written, because the live file never settles. The baseline snapshot hit for the 149 MB fixture is about 42 ms.
  - chat D: 47 ms.
  - Multi-segment chats always parse every segment, with Codex segments going through `thread/read` (375–462 ms for 30.8 MB). In the log, chat E took 1,623 ms once.
- **Transient memory:** reloading chat A added +230 MiB in use and +269 MiB footprint while it ran.
- **Find and jumps** on a dropped chat need that reload first. The chat on screen is never dropped.

## 4. Option (B): the index's extra saving on the active chat

- **(A) cannot touch the chat on screen.** For chat A that is 311 MiB.
- **The window is small:** 156 items and 1.8 MB of JSON, against the revision log's 5,411 items and 62.5 MB. So the window is 2.9% of the bytes, and 50 of 1,259 containers.
- **Suffix residency** (raw cache, projection and revision log seeded from the suffix) would hold about 9 MiB plus the pages read; one older page is about 0.3 MB. **The extra saving is about 300 MiB on this chat** and roughly 5× the JSON size of any other open chat.
- **The index also removes two transient spikes:**
  - the boot full parse: peak 593–609 MiB against 446–468 steady;
  - the turn-end full reparse: +100 to +300 MiB per turn on the big chat in the real logs.
- **A cheaper partial alternative exists.** Holding each image once (a shared `Arc` payload or a side table, with the wire already able to send images lazily) would save about 3/4 of the 60% image share:
  - about 140 MiB on chat A;
  - about 500 MiB on the six-chat set;
  - on every chat, the active one included.

  Collapsing the projector's double copy would save up to half the projection, or 491 → about 245 MiB on the set. After both, (B)'s extra memory gain on chat A is about 160 MiB.

## 5. Other findings

- **The `RevisionLog` survives offload.** Up to 32 chats can each keep a full encoded copy. This is the one real leak found. It is bounded only by the LRU.
- **The projection holds two full display copies,** `groups` and `snapshot`, so it costs 1.57× the raw cache.
- **Fragmentation after partial frees** is high (see section 3). Bulk release returns memory.
- **Codex:** no app-server leak; history app-servers are short-lived. The owner's real multi-segment chats cost more than measured here, because their Codex segments could not load in the sandbox (see below).
- **Small structures that only grow:** `MessageCache.generations`, and adapter session registry entries for never-spawned sessions (one per reload). Both are tiny.
- **`HistorySnapshotCache` maps** evict the lexicographically first key, not the oldest (`history_validation.rs:42`). This is minor.

## Recommendation

1. **Brief (A), no-spec:**
   - release raw, projection and revision log for idle chats with no attached viewer after about 5–10 minutes, keeping the cell and the session;
   - drop the revision log on `ChatOffloaded` too.

   Expected effect: the owner's daemon goes from about 1.0–1.25 GiB to about 0.45–0.6 GiB.
2. **Then a medium follow-up:** a single copy of each image payload across raw, projection and revision log, plus a single projection copy. Expected effect: −45% on every resident chat, the active one included (chat A 311 → about 170 MiB).
3. **Keep #490's PR 3 for its cold-open, Find and turn-end reparse benefits.** Its memory gain beyond 1 and 2 is about 160 MiB, and only on a 177 MB chat. On memory alone it does not justify 8 to 10 days.

## Not measured

- **Codex segments of the owner's chats.** chat B, chat C, chat E, chat F and chat H include Codex native sessions, which failed with `Operation not permitted` because `~/.codex` is denied. Their real cost is higher than in the table. The fixture gives 99 MiB for a 30.8 MB thread.
- **Live turns.** There was no CLI and no network. Growth during a turn, and the turn-end refresh spike, are inferred from the owner's logs and the code.
- **Snapshot-hit reloads of the owner's chats.** The sandboxed daemon wrote no snapshots: chat A is live, and chat D probably failed the dependency check in the sandbox. The baseline's 42 ms figure is used instead.
- **The Claude sub-agent cache** (32 MB budget plus one unbounded oversized slot). No sub-agent was opened.
- **Non-windowed clients** such as mobile, which keep the whole transcript in their session stream.
- **The owner's daemon heap.** Profiling it was ruled out, so that side rests on logs only.
- **Four older chats** had no sidebar row and were not opened.
