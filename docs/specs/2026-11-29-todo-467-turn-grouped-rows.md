# Turn-grouped rows from the daemon; one parser per provider

Todo #467 (prerequisite #466). Written 29 November 2026 against `origin/main` at `1dc6f053`.
Sources: the transcript improvement plan and the architecture review (part 1, 1.4, 1.9 and item 14;
part 2, 3.9 item 1) in `~/Documents/Mainframe/research/`, and the wire grammar spec
(`2026-08-28-todo-350-wire-protocol-payload-grammar.md`, cited below as "grammar D<n>").

## Problem

The screen is turn-shaped and the wire is item-shaped. The daemon groups raw rows into display
containers (`mainframe-display`) and the encoder flattens each container into ACP items
(`mainframe-acp::encoder`). The UI then regroups three times: patches into items
(`acp-item-accumulator.ts`), items into one message per container (`convert-acp-item.ts`,
`convert-acp-container.ts`), and messages into turns (`turn/build-turns.ts`, `turn-drafts.ts`,
`turn-roles.ts`). Turn boundaries are decided in four places: the adapters (prompt groups,
presentation), `mainframe-display/src/turn_boundary.rs`, `mainframe-acp/src/turn_window.rs`
and `turn-drafts.ts`.

Under that, each provider has two parsers, live and history, and a sub-agent has four raw shapes:

- Claude live: `on_subagent_child` → `MessageCache::append_nested_live` appends the child's
  blocks into the parent's assistant message, found by a reverse scan.
- Claude history: no child rows; `subagentFacts` on the parent row; the child is parsed on demand
  (`history_child.rs`).
- Codex live: one `ChatMessage` per child item, tagged with the card id (`ParentIdSink`).
- Codex history: child blocks inlined into the card's message, child results split into
  `{card}:child:{i}:result` messages (`history_collab.rs`).

So the same session can look different watched and reopened, and every layer above carries code
for the variants.

## What the parity tests found

New tests in `packages/core-rs/crates/mainframe-server/tests/turn_parity_claude.rs` and
`turn_parity_codex.rs` (helpers in `turn_parity/support.rs`) run one recording both ways and compare
each turn as the ACP items the facade would send. Live goes through the real `EventHandler`,
`MessageCache` and `IncrementalProjector`; history goes through the production
`load_history` (Claude: JSONL on disk, children under `<session>/subagents/`; Codex: a fake
`codex app-server` serving `thread/read` from the same recording, with the sub-agent registry
injected through `CodexSession::set_scan_deps` so no test reads the real
`~/.codex/state_5.sqlite`; the history paths now take that registry, `None` in production as
before). "Structure" compares what the
transcript draws; "full" compares every field except the display timestamp and the
daemon-observed tool timing, which are live-only by design.

Phase A found four divergences. Phase B's first PR closes each one, and every parity test
now passes at both levels (Claude 13 with the item-stream checks, Codex 11, none ignored):

1. **Claude sub-agent rows.** Live drew the child's rows inside the parent turn; history drew
   none and stamped `subagentFacts` live never set. Now both convert a child record with one
   function (`subagent_assistant_blocks`, `subagent_user_blocks`), history appends the child's
   last steps from its transcript tail, live stamps `subagentFacts` by history's rules
   (`live_agent_facts.rs`). Turn rows carry each card with its last 3 steps
   (`trim_subagent_steps`, decision 2). On the item path the encoder trims nothing: live sends
   every step, which today's clients draw a running agent and its Agent tab from, while Claude
   history carries only what it read, a bounded set of last steps per round (up to 12 step blocks
   from the child's tail, `history_agent_preview.rs`; a resumed child's rounds each get their
   own). Today's desktop client holds back facts that reach a call already on screen
   (`held-subagent-facts.ts`, removed in PR 3b: a card now draws the steps the client holds), so a card watched live keeps its streamed steps.
2. **Claude background-task reply.** Main's #1049 settled the grouping while this work was in
   flight: both paths key a reply's provider turn by its prompt's identity (`promptId`, plus the
   record uuid for a hidden prompt), live from the CLI's `--replay-user-messages` echo, history
   from the `parentUuid` chain. Phase B keeps that design. The turn stamp below reads the key as
   a part boundary, so the reply is part 1 of the same turn (decision 3).
3. **Codex sub-agent card.** Both paths title the card by its task with the nickname as
   `agentName` (decision 4). History now emits each child step as its own message under the
   card, with the id live gives it, and stamps it with its child thread's turn, looked up in that
   child alone. A child read through `thread/read` brings its turns. A child read from its rollout
   is grouped by the rollout's `task_started`/`task_complete` events, and each rebuilt item takes
   the id (and message phase) its `item_completed` event recorded, so it matches live. A rollout
   from before those events keeps the reader's fallback ids, prefixed with the child's thread id
   so two children never share one.
4. **Codex prompt id.** `turn/start` and `turn/steer` send the daemon's message id as
   `clientUserMessageId`; the app-server echoes it as `clientId` (verified on Codex 0.170.0) and
   history uses it as the prompt's id.

A Codex child read only from its rollout is covered (`both_from_rollout`). Not covered yet, for
want of recordings: Claude compaction and `/clear` boundaries, skill loads, interrupts, plan
mode, api retries; Codex compaction and fork caps. Phase B adds a recording per kind before
changing that kind's parser.

## The turn row

A turn spans one visible user prompt to the next. Queued prompts, steered prompts and
delivered task results stay within a turn. Compaction and provider-switch markers lead the
turn after them. Anything before the first prompt is a leading turn. Within a turn, a
**part** starts when the provider resumes by itself, at a steered prompt (#526, decision 3),
or at a delivered task result. Parts do not
start rows: a turn is one row and one "Worked" fold, and each part's last prose is an answer that
stays visible.

```ts
interface TurnRow {
  turnId: string;                 // "turn:" + id of its first container; stable live, replayed and from history
  rev: number;                    // revision of this row in the chat's revision log
  origin: 'prompt' | 'leading';
  items: AcpItem[];               // the row's items in order, each exactly its complete create frame today
  itemsBefore?: number;           // only on a window's oldest row: earlier items of this turn not sent
  state: {
    phase: 'running' | 'ended';
    end?: 'finished' | 'stopped' | 'error';
    needsYou: boolean;            // a pending gate belongs to this turn or a child it started
  };
  facts: {
    durationMs?: number; costUsd?: number;
    failed: string[]; retried: string[];     // tool call ids
    children: TurnChild[];                   // sub-agents, delegated tasks, workflows it started
    absorbed: Record<string, string[]>;      // item id → call ids that show it (skill text, task results)
  };
}
```

Each item also carries `_meta["_mainframe.dev"].turn = { id, part, role }`: `part` counts from 0
at the prompt, and `role` is one of `prompt | work | marker | answer`. Answers follow #526: the
last prose of each part ended by a background reply or a steered prompt, the prose right before
a user-facing request (AskUserQuestion, a gate, ExitPlanMode), and the turn's last prose. While
a turn runs, its last part's answer is the text after the last step instead: items whose role
differs then carry `liveRole` (see "As built in PR 3a"). A steered prompt stays inline at its position
with role `prompt`. The part boundary comes from the same record on both paths: Claude's hidden
or steered user record, Codex's turn id. Presentational strings
("read 2 files") stay in the UI and are computed from `facts` and the items.

Items keep their ACP shape and ids (grammar D3, D22, D37, D40): a row is a grouping of the same
items, not a new item grammar. That keeps one encoder (`encode_container`) and lets a generic ACP
client keep receiving plain items.

## How rows travel on `/acp/{profile}`

A client opts in with `initialize` `_meta["_mainframe.dev"].turnRows: true`; the daemon advertises
`turnRows`. A connection that does not opt in is byte-identical to today.

- **Snapshot and replay.** `session/resume` (start, unknown cursor, or revision fallback) sends
  `_mainframe.dev/turn_rows { sessionId, rows: TurnRow[], replace: true }` in place of per-item
  `session/update` frames, compressed exactly as `replay_batch` (grammar D42) or as binary history
  frames where negotiated. `queue_state`, the redelivered gate and `replay_complete` (with a row
  count) follow as today. The client swaps the rows in one step; the off-screen accumulator goes.
- **Live.** Item content keeps streaming as `session/update` chunks and patches through the per-session
  diff engine and throttle (grammar criterion 3: a growing message is never re-sent whole). A new
  item's create frame carries its `turn` meta, so the client appends it to the row without
  regrouping. Row-level changes (state, facts, a role flip at turn end, a new row) go as
  `_mainframe.dev/turn_update { sessionId, turnId, rev, state?, facts?, roles? }` (patch semantics:
  omitted unchanged, null cleared) through the same throttle FIFO, so a turn's end never overtakes
  its last chunk.
- **Revision cursors (owner, 30 Nov: changed items only).** A cursor replay sends only the
  changed items, exactly as an item client gets them (so compression, previews and lazy images
  stay as they are), then a `turn_update` for each turn they touch and for the last turn. Rows
  carry no `rev` and `RevisionLog` keeps recording items only.
- **Pages, around, search.** `history_page`, `history_around` and `history_search` answer with
  `rows` sized by `turn_window` (whole turns, newest kept, the 1 MB rule unchanged). A turn too
  large for one page is sent partially from its newest item with `itemsBefore`, and the next page
  continues inside it with `before: { turnId, itemId }` (today's #867 cut inside a group, made
  explicit). `history_around` returns the target's turn plus turns either side.
- **Result previews and lazy images** apply to the items inside rows exactly as now (grammar D41,
  `lazy_tool_images`).

**As built in PR 2 (#467 phase B).** The wire is documented in `docs/API-REFERENCE.md`
("Turn rows"). Rows are built in `mainframe-acp::turn_rows` from the create frames a replay or
page already produced, so a row's items are byte for byte an item client's frames. Rows carry
`state` but not yet `facts`: the UI's turn builder still derives duration, failures and absorbed
task results, and the daemon must send `facts` before PR 3 deletes that code. `history_around`
returns `itemsAfter` on a newest row cut inside its turn, beside `itemsBefore`. Paging inside a
turn keeps using an item id as `before`. Sub-agent pages keep the item form.

Review round (PR 2). The hub keeps per chat the last turn, the run state, the open gates and
recent ends, and computes and sends every `turn_update` under that chat's one lock, so changes
reach all connections in order. Updates come from comparing the state before and after a change,
not from what was sent before. A gate is recorded before its request goes out. The last turn is
tracked whenever the hub encodes revisions (a listener or a revision log), so a turn that ends
with nobody attached keeps its end. A resume snapshot names the last turn only when no revision
came after the generation it read, so a delayed resume never rewinds it. Its stamp takes the
chat's own run state. A reconnect re-stamps every turn from the one before the oldest changed
turn through the last, which covers a turn that ended unseen. The 3-step card cut applies on
every row path: the live stream (`SessionStream::set_subagent_preview`), full and incremental
resume, and history. `history_around` cuts whole containers before the window. When the target is
a step its card does not show, it keeps every step. Edges are counted on the rendered ids. An older
history page sets `itemsAfter`. A cut row keeps its turn's `origin`. Snapshots go as bounded
`turn_rows` messages (the first replaces, the rest append). The reply's `itemCount` counts what a
rows client is sent. `turnRows` is advertised only to a client that asked.

Review round 2 (PR 2). A run's end is recorded against the turn it ran in. The hub keeps each
chat's live display handle, which every revision carries even when nothing is encoded, and reads
the last turn from it when the run ends. A queued prompt starts no turn, so that turn is the run's
own. Without a display the hub's tracked last turn is used. With neither, the end stays unknown and
is never bound to a turn learned later. Snapshot chunks hold at most 256 items and about 1 MB of
item JSON. A row that does not fit is split between items, and its later pieces carry
`continued: true` so the client appends them to the row before. Only the first piece has
`itemsBefore`, and only the last has `itemsAfter`. History batches and frames are cut the same way.
A client stages the chunks and commits the snapshot with its cursor on `replay_complete`. A windowed
resume counts `itemsBefore` up to the first item it renders, so an item budget that cuts inside a
container counts the items it dropped. That count runs only for a turn-rows connection, or for a
first window, since a stored tail may later be restored for such a client. Known contention point:
the hub enqueues a `turn_update` on each connection while holding the chat's row lock, so a
connection whose sessions mutex is busy (a resume buffering, say) delays the chat's next row change.
That lock is what keeps updates in order across connections, and releasing it before fanout would
need a per-chat sequence on every connection. That is not a contained change.

**As built in PR 3a (#467 phase B).** Facts ride the `turn` stamp instead of a
row-only `facts` object, so they reach every row path and the live stream with no
new message: `outcome` (failed or retried) on a failed step, `child` on a call that
starts lasting work, `absorbedBy` on a skill's loaded text and a delegated task's
result, and `facts {durationMs, costUsd, end}` on the turn's first item. The
encoder computes them in the turn pass (`encoder/turn_facts*.rs`) from what it
already reads of each container; `LiveTurns` keeps one contribution per container,
so a revision recomputes the touched turn's facts without re-encoding it, and a
changed fact re-sends the containers whose stamp moved, as a role flip already
does. `TurnRow.facts` copies the first item's; a window that cuts a turn's first
item carries them on its `EdgeCut` (persisted with the tail, format 5). The rules
are the desktop turn builder's (`turn-end.ts`, `turn-timing.ts`,
`task-results.ts`, the skill matcher and the failed-step pass), which PR 3b
deletes. `end` here is what the items say; `state.end` stays the end the hub saw a
run reach.

Review fixes (PR 3a, round 1), each matching the desktop exactly:

- **Answer roles and run state.** The desktop picks the last part's answer by run
  state: ended, the last run of prose; running, the prose after the last step. The
  encoder does not know run state, so `role` is always the ended rule (the final
  stamp for an ended turn), and an item whose role differs while the turn runs also
  carries `liveRole` (in practice `work` on prose a later step left behind, in each
  turn's last part). A client draws `liveRole` while the row's `state` says running
  or `needsYou`, and `role` once it has ended. We chose this over having the hub
  re-stamp roles at turn end: roles no longer depend on which turn is last, so
  closing a turn re-sends nothing, and the hub keeps no role state.
- **Task cards.** A result links to its task's card wherever it sits in the list
  encoded (last card wins, as the desktop's map does), through one card index;
  `LiveTurns` keeps it and re-reads a task's results when its card changes. A first
  window from adapter pages stops where it did before: a result whose card sits
  before it goes out unlinked (as on the desktop), and once the full history loads
  the hub re-sends the items whose stamp changed (`FacadeHub::restamp_window`). The
  result names its task, never the card's call, so no id on it can replace the index.
- **Presentation.** A part takes its presentation only when its sources map onto
  the item and cover its text completely, in order and without overlap, in UTF-16
  units (`transcript-presentation.ts`), as ported in `turn_facts_presented.rs`.
- **Retries** compare arguments by the desktop's `JSON.stringify(canonical(...))`
  equality: objects as their key-sorted `[key, value]` pairs (so `{}` equals `[]`),
  numbers by JavaScript value (`1` equals `1.0`), and `false`, `null` and `0` stay
  apart. Background launches read the whole result text; skill names are
  normalised with the desktop's `displayText` before `bare`.
- **Window budget.** The 1 MB window limit measures each item without the fact
  fields (everything in `turn` but `id`, `part` and `role`), and each `role` by the
  earlier rule (`turns_budget.rs`), so a window at its limit picks the same turns.

## One sub-agent encoding

A sub-agent is a tool call in its parent's turn plus its own transcript scope; its rows are never
inlined into the parent's message or row.

- **Stamps in its scope (PR 3c).** A sub-agent's own items keep the parent turn's `id`; their `part`,
  `role`, `liveRole`, `outcome`, `child`, `absorbedBy` and `facts` come from the same role
  and fact pass run over the card's own items (`encoder/turns_scopes.rs`): records by
  `containerId` (split where an item's kind changes or it names a provider turn other than the
  last one its record named), a turn per round (a prompt record, or a provider turn of the
  child's own: Codex renders no child prompt, so a card reopened by `sendInput`/`resumeAgent`
  shows its round only as a new turn of the child's thread, live and in history). Between
  prompts, records group by the provider turn they name in first-seen order, so a turn's late
  item joins its own round and the turn is stamped once; an item that names none stays with the
  one before it (live, Codex's tracker knows only a thread's current turn, so a late callback for
  an earlier turn arrives untagged). A task-result record opens a part and links to the cards the
  scope's own items show (kept across its rounds); each nested card is a scope of its own. Claude
  keeps every child record's uuid and role, the launch round's included, live and in history, so a
  task result handed to the agent is a user record its scope can absorb. The child's
  records carry no cost or stream time on any path (no adapter records one per record), so a
  round's duration comes from its provider turn's timing, as on the agent's own transcript. Live, full encoding and history
  windows share the pass, and the card's steps match the stamps `subagent_history_page` gives
  the same transcript. Every item of the scope also carries `round`, the round's number in the
  agent's own transcript (PR 3c-2 review): a Codex card reopened inside one parent turn keeps that
  turn's `id` on every round, so `id` alone cannot say where a round begins. Claude shows each
  round a `SendMessage` resumed on that call's own card; the card's `subagentFacts` carry the
  round's number (`round`: the launch is 0, each resume the next, live and from history) and its
  steps count from it. `subagent_history_page` numbers the agent's own turns the same way (its
  first turn and anything before it are round 0), so a page and the card's steps agree, even a
  page that starts in a later round.

- **Daemon raw layer.** `MessageCache` gets a per-call child store
  (`children: HashMap<toolUseId, Vec<ChatMessage>>`). Claude live writes `on_subagent_child` there
  (no reverse scan, no `RawChange::Nested`); Codex live routes child-thread items there instead of
  top-level messages; Claude history fills it lazily from the agent file (today's child cache);
  Codex history fills it from the child thread instead of inlining into the card.
- **Facts.** One function derives the call's facts (status, duration, tokens, tool count, last
  text, `agentId`) from the child store when present, else from the result/notification/tail
  sources `history_agent_facts.rs` uses today. Live and history stamp the same facts on the call
  item's `_meta["_mainframe.dev"].agent`.
- **Wire.** The parent row holds the call item and `agent.preview`: the child's last 3 steps,
  live and reopened alike (decision 2). The child's own rows come
  from `subagent_history_page` (as the Agent tab pages them today) and, while a client has the child open,
  stream as `turn_update`/item frames under scope `subagent:<toolCallId>`.

## One parser per provider

**Claude.** Stream-json lines and JSONL entries share the record schema for `assistant`, `user` and
`system` entries. A new `records` module turns one record into a `ParsedRecord`
(message blocks with the id claim, tool result, sub-agent child, hidden-prompt boundary,
compaction, skill load, CLI message, ignored). Live `events.rs` and history `history.rs` both call
it; only transport-specific records stay outside it (live: `control_request`, `stream_event`,
`result`, rate limits, task events; history: `queue-operation`, sidechain files, compact summaries,
duplicate uuids). This retires the three assistant converters (`assistant_event.rs`,
`history_assistant_entry.rs`, `history_subagents.rs`), the two skill parsers and the two
interrupt filters. Hidden prompts are detected from the record itself (a `<task-notification>` or
`isMeta` user record) on both paths, not from `promptId`, which live never sees (divergence 2);
each one opens a new part of the same turn, and the reply never coalesces into the earlier text.
Presentation (`ClaudePresentation` live, `PromptGroups` history) becomes one state machine fed by
the same records.

**Codex.** One `ThreadItem → rows` table replaces `thread_item_render.rs` (live) and
`history_convert.rs` (history), and one card engine replaces `collab_card.rs`/`collab_resolve.rs`
and `history_collab.rs`/`history_collab_resolve.rs`: history replays each thread's completed items
through the same engine, in order, that live feeds from `item/completed`. The card title rule is
one (decision 4). The daemon sends its prompt id as the `userMessage` `clientId` and history uses
`clientId` as the row id when present (decision 5). `todoList` stays a side effect on both paths.
Live presentation and `presentation_history.rs` share one state machine.

Where turns are built: a `turns` module in `mainframe-display` groups the projected containers by
the rule above and computes roles, state and facts. `IncrementalProjector` already knows which
containers a change touched; only the turns holding them are rebuilt (in practice the last one).
`mainframe-acp` gains `encode_turn`, built on `encode_container`, and the hub records rows in
`RevisionLog`. Gate ownership (`needsYou`) comes from the chat's permission queue.

## What the UI loses

Building on #466's Mainframe item type, the client holds `TurnRow[]` per chat. Deleted or reduced
(source lines today; tests roughly twice that):

- Replay path: `acp-full-replay.ts` staging (most of 277), `acp-replay-stage.ts` (46),
  `acp-transcript-store.ts` off-screen accumulators (most of 173), the replay half of
  `acp-item-accumulator.ts` (strict creation and staging, about 120 of 321).
- Conversion: `convert-acp-item.ts` (115) and `convert-acp-container.ts` (267) become a field
  mapping of about 60 lines; the identity caches they feed go with #466.
- Turn builder: `build-turns.ts` (179), `turn-drafts.ts` (92), `turn-cache.ts` (155),
  `turn-roles.ts` (101), `task-results.ts` (77), `turn-end.ts` (38), `turn-timing.ts` (43),
  `skill-matcher.ts` (29), most of `turn-units.ts` (44) and of `transcript-view-models.ts` (206).
- Sub-agent regrouping from `parentToolCallId` (in the conversion above) and the live/historical
  split in `AgentSteps`/`HistoricalAgentSteps`.

About 1,900–2,300 source lines and 4,000–5,000 test lines, within the todo's 2,000–3,000. Kept:
the live item accumulator (chunks and patches), tool rows and values, summaries, markers, gates,
queue, find.

**As built (PR 3c-2).** PR 3b kept the replay staging and the conversion (rows flatten into the
item path), so what went is the turn builder's rules. The converter carries each item's stamp onto
its message (`turn`) and part (`partTurns`). One drafting rule serves a chat's own transcript and a
sub-agent's: a prompt at part 0 ends the open turn, a reply stamped with another turn opens one
(in a sub-agent's steps, another `round`), and a new part starts where the stamp's part changes.
A Codex card's steps, which share the card's container, become one message per round, so each
round's facts, answer and call groups are its own; the Result block takes its answer from the
latest round alone (the highest `round`, even when an earlier round's late step comes last). Answers come from `role` (`liveRole` while the
turn runs); time, cost and end from the turn's first item's `facts`, or the row's for a window that
cut it; failed and retried steps from `outcome`; absorbed messages from `absorbedBy` while the call
that shows them is loaded. Deleted: `turn-end.ts`, `turn-timing.ts`, `skill-matcher.ts`,
`turn-answers.ts`, the provider-turn, `turnGroup`, compaction and provider-switch rules of
`turn-drafts.ts`, `durationOf`, `costOf`, `answerUnits`, `retryKey`, the task-card matching of
`task-results.ts` (its parsing moved to `markers/task-results.ts`), and the message-level cost and
stream time the footer fell back on. `build-turns.ts`, `turn-drafts.ts` and `turn-cache.ts` stay,
smaller: sub-agent transcripts and side chats build turns the same way. An auto-compact in the middle
of a run stays one turn on screen, since the daemon keeps it in the turn.

## Migration and rollout

1. Parsers first, no wire change: unify Claude, then Codex, each behind its recordings and the
   parity tests. History snapshot `format_version` and the tail cache key bump once, so every
   cached history reparses once after the upgrade.
2. Daemon rows behind the `turnRows` capability. Desktop opts in; a client that does not keeps
   today's item replay.
3. UI switches to rows and deletes the code above. The capability stays advertised so mobile
   (broken until its own facade migration, grammar D24) can adopt either.
4. Record the decisions in the todo-350 spec's decision log (rows as a grouping of items, the
   `turn` meta, `turn_rows`/`turn_update`, row cursors, the sub-agent scope).

Acceptance: parity tests un-ignored and green for Claude and Codex; transcript boards unchanged;
the #454 session-open benchmark (harness in
`~/Documents/Mainframe/benchmarks/2026-11-28-transcript-batch`) not slower on cold, warm, switch,
older page and sub-agent cases; cargo check/test, verify-gate, UI typecheck/tests, `pnpm test:e2e`.

## Decisions and open questions

Decisions 2, 3, 4, 9 and 10 are the owner's (29 November).

1. **Rows group the existing items; items stay the ACP grammar.** One encoder, generic clients
   unaffected, live streaming unchanged. `reversible`
2. **Live sub-agent steps (owner).** A sub-agent shows as its card plus its last 3 steps,
   identically live and reopened; the full steps open on expand or in the Agent tab (fits #524).
   The child is its own scope on the wire; the parent row carries the preview. `reversible`
3. **A background-task reply stays in the same turn (owner; follows #526).** It starts a new part,
   not a new turn, and the prose before it stays visible as that part's answer. A steered prompt
   is a part boundary the same way. The owner rejected the proposal to make the reply its own
   turn. Live and history agree. `reversible`
4. **Codex sub-agent card label (owner).** Title from the spawn call's description; the agent's
   nickname is a secondary label. `reversible`
5. **Codex prompt ids round-trip through `clientId`.** Needs a check that `turn/start` accepts it
   on the pinned Codex version; if not, live adopts the Codex item id when `userMessage` completes
   (an id rename the client must handle once). `reversible`
6. **The daemon owns turn state (`needsYou`, phase, end) and facts**; the UI only formats. It
   already owns gates and stop reasons. The facade hub stamps the state on each row as it sends
   it, from the run state and open gates it tracks per chat; the encoder stays pure (owner,
   30 Nov). `reversible`
7. **A turn may be sent partially at the top of a window** (`itemsBefore`, paging inside the turn),
   keeping the 1 MB window rule for very long turns. `reversible`
8. **Revision cursors resend changed items, not whole turns (owner, 30 Nov).** Supersedes the
   row-level cursor proposal; see "How rows travel". `reversible`
9. **PR shape (owner, 29 Nov).** Three stacked PRs on main after #466 (PR #1028): parsers, then
   daemon rows, then the UI switch. `reversible`
10. **The item-replay path stays (owner)** for clients without `turnRows` until mobile migrates
    (it is the same encoder, a few hundred lines). `reversible`

## Size of phase B

Large. Estimated for one agent with reviews: parsers 6–9 days (Claude 4–5, Codex 2–4, each mostly
recordings and parity work), daemon rows and facade 4–6 days, UI switch and deletions 4–6 days,
plus benchmark and e2e. Three to four weeks in total, matching the todo's "weeks, high risk".
