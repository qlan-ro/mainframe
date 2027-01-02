# Mainframe bug hunt, round 2

**Related PRs and patches** (status as of 2 Jan 2027)

- Many were fixed in [#1356](https://github.com/qlan-ro/mainframe/pull/1356), [#1358](https://github.com/qlan-ro/mainframe/pull/1358), [#1374](https://github.com/qlan-ro/mainframe/pull/1374), [#1375](https://github.com/qlan-ro/mainframe/pull/1375) and [#1376](https://github.com/qlan-ro/mainframe/pull/1376), merged 22 to 24 Dec. This report does not mark which bugs, so check the code on `main` before you work on one. Round 1 is [bug-hunt.md](bug-hunt.md).
- `chat-manager-3` (a stalled task result in the chat queue gets no notice or retry): [#1269](https://github.com/qlan-ro/mainframe/pull/1269) "fix(orchestration): deliver task results to idle parents past a stale pause", merged 11 Dec, says the stalled-result notice and Retry now cover results in the chat queue. Not checked against this bug's failing test.
- Each verified bug's failing-test patch and note (`round2/<id>.patch`, `round2/<id>.md`) are working files, not kept in the repo.

Base `origin/main` at `84b9d9df9`, 9 Dec 2026. The daemon, UI, `client-core`, mobile app and Tauri shell were cut into 76 slices of 20 to 60 files. One agent hunted each slice. The slices that produced the most were hunted again (51 repeat passes) by an agent told what was already found. That gave 269 candidates. A second agent tried to disprove each one by reading. A third wrote a failing test for each survivor. A fourth, independent agent then re-rated the 16 bugs first rated high: it kept 7 at high, moved 8 to medium and found 1 to be behaviour a spec records as intended.

| Result | Count |
|---|---|
| Verified with a failing test | 210 (7 high, 169 medium, 34 low) |
| Failing test, but a spec records the behaviour as intended | 1 |
| Confirmed by a second reading only | 2 |
| Survived disproving, no test yet | 1 |
| Test passed, so not a bug | 0 |
| Disproved by reading | 19 |
| Low severity, parked unchecked | 24 |

Each verified bug has `round2/<id>.patch` (the failing test) and `round2/<id>.md` (trigger, expected, actual, failing output, fix direction), both working files, not kept in the repo. Apply a patch on `84b9d9df9` with `git apply`, then run the command given.

## Verified: Daemon, high (3)

### Two "Any automation" chaining triggers re-fire each other forever

`auto-triggers.p2-1` · packages/core-rs/crates/mainframe-automations/src/triggers/router.rs:110-120 (only filters source == self) with triggers/completion.rs:65-73 (every succeeded/failed finalize routes AutomationCompleted) and router.rs:99 (dedup_source = run_id, fresh per run)

Only the direct self-match is excluded. Each hop has a new run_id as dedup source, so uq_runs_dedup never rejects. The pair ping-pongs without bound, starting a new run (and its side effects: agent chats, GitHub/HTTP/Notion actions, notifications) every time the previous one finishes, until the user disables one.

Second review: confirmed high (ordinary use). In the desktop Automations view (shipped in the nav rail, no flag), the user makes two enabled automations whose trigger is "Another automation finishes" (or "fails"). The source picker defaults to "Any automation", so the user changes nothing else. When either automation runs, by hand, on a schedule or from a webhook, each one's finish starts the other, with no end. Every hop runs all of that automation's steps again: new agent chats that cost tokens, HTTP calls, GitHub or Notion writes, notifications. This goes on until the user notices and disables one automation, and side effects already sent to outside services cannot be taken back.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-automations any_source_finished_selectors`

### Changing the permission mode during planning takes the live Claude CLI out of plan mode while chat.plan_mode stays true

`claude-3-1` · packages/core-rs/crates/mainframe-adapter-claude/src/session_controls.rs:51-55 (non-Auto branch) and :57-64 (Auto branch via request_live_auto); caller packages/core-rs/crates/mainframe-chat/src/config_manager/live.rs:62-74

set_permission_mode writes control_request set_permission_mode {mode:'acceptEdits'|'bypassPermissions'|'default'} to stdin, or 'auto' through request_live_auto, without checking for plan mode. The CLI leaves plan mode at once, so the agent can edit files and run commands, unattended ones included. chat.plan_mode stays true in the daemon and the DB, and only a 'Requested:' hint on the effective mode shows the mismatch.

Second review: confirmed high (ordinary use). In a running Claude chat with plan mode on, the user picks Auto-Edits, Unattended or Auto from the composer permission menu, or presses Shift+Tab, which only cycles the permission mode. The menu says "Plan mode is active. Your choice applies once the plan is approved", but the client sends PATCH {permissionMode} with no planMode, and the daemon passes it straight to the live CLI. The CLI leaves plan mode at once, so the agent can edit files or, under Unattended, run commands without asking, before the user has seen or approved a plan, while chat.plan_mode stays true in memory and in the DB. The user can recover by interrupting and reverting the changes, but any command that already ran is not undone.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-chat plan_r2`

### Any web page can open the daemon's event, ACP and LSP sockets: the upgrade has no Origin or Host check

`server-root.p2-1` · packages/core-rs/crates/mainframe-server/src/websocket.rs:55-77 (authenticate_ws_upgrade), used by ws_handler at websocket.rs:79-94, acp_ws_handler at acp_ws.rs:39-58 and lsp_ws_handler; is_ws_auth_required at websocket.rs:48-53

authenticate_ws_upgrade looks only at the derived client IP. A loopback peer with no forwarding header returns Ok(()) before any token check. With no secret configured it returns Ok(()) for every peer. Neither handler reads the Origin or Host header. The upgrade succeeds. The page can read transcripts and stream events, and it can send prompts into existing chats over the ACP facade. Those prompts run the agent, which can edit files and run commands, at that chat's permission mode, including auto or yolo. It can…

Second review: confirmed high (ordinary use). While the Mainframe desktop app is running, with its daemon on 127.0.0.1:31415 by default, the user opens any web page, and that page calls new WebSocket('ws://127.0.0.1:31415/') or '/acp/claude'. The daemon skips auth for loopback peers and never checks Origin or Host, so it accepts the page, whether or not AUTH_TOKEN_SECRET is set. The page gets chat ids from connection-global events and can subscribe to any chat's live content. Over the ACP facade it can send prompts and answer permission gates, so it can make the user's agents run commands in their projects; the user cannot undo a leak or a command that already ran.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-server --lib websocket::tests`

## Verified: Daemon, medium (71)

### Todos GitHub sync sends an expired GitHub App token without refreshing it

`auto-actions.p2-2` · packages/core-rs/crates/mainframe-server/src/wiring/github_issues_port.rs:37-48 (token() reads the raw CredentialStore); wired at bootstrap/assemble.rs:151 with engine.credentials() (the plain store), while RefreshingCredentialStore is built only for…

DaemonGitHubIssuesPort sends the expired access token, GitHub answers 401, and sync, import and publish fail with an auth error. The UI still shows the credential as connected. Sync works again only after an automation GitHub step happens to refresh the label, or after the user reconnects or pastes a PAT.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-server github_issues_port`

### http.request cannot send JSON from the engine: body arrives as a string with no Content-Type, and the headers and timeoutMs params never parse

`auto-actions.p2-3` · packages/core-rs/crates/mainframe-automations/src/engine/run_action_verb.rs:139-145 (every param is rendered to Value::String) feeding actions/http_action.rs:53-59 (headers: BTreeMap, timeout_ms: u64) and :130-138 (Content-Type: application/json is added…

RunActionStep.params is BTreeMap<String, ChipText> (domain/step_verbs.rs:123), so the body always arrives as Value::String and goes out through request.body(text) with no Content-Type. JSON-only endpoints reject it or parse it wrong. The only fix would be a header, but headers renders to a string, and parse_input fails with "invalid type: string ..., expected a map". timeoutMs fails the same way ("expected u64"). So a JSON POST that needs the header has no workaround.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-automations run_action_http`

### github.list_prs returns at most 30 PRs: it reads only the first page of search results

`auto-actions.p2-4` · packages/core-rs/crates/mainframe-automations/src/actions/github/github_list_prs.rs:110-122

The request sends only q=..., with no per_page and no Link or total_count handling. GitHub's /search/issues default page size is 30, so the list is silently cut at 30 and a repeat block skips the rest. The output gives no sign that it was truncated.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-automations list_prs`

### Cancelling a run_command step kills only the shell; the command the script is running keeps going

`auto-actions.p2-5` · packages/core-rs/crates/mainframe-automations/src/actions/shell.rs:28-35 (spawns zsh -lc with no process group); mainframe-runtime/src/process/capture.rs:107-112 (kill_on_drop only)

Dropping the future triggers kill_on_drop, which SIGKILLs only the zsh pid. zsh forked the running command (pnpm, node, deploy.sh) as a child, and that child is in no killed process group, so it keeps running under launchd: tests keep burning CPU, and a deploy or publish script runs to completion after the run shows Cancelled. Later && or ; steps in the script do not run.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-automations --lib cancelling_run_command_kills`

### Cancelling a run lets its interrupted ask_agent chat fire session.finished and start new runs

`auto-engine-1` · packages/core-rs/crates/mainframe-automations/src/engine/agent.rs:208-222 (clear_for_run drops the wait registration, then interrupts the chat); exclusion that depends on it at .../mainframe-automations/src/triggers/router.rs:28-29 and :79-82

Ownership is only the live wait-map entry (router.rs:28-29: wait_key(chat_id).is_some()). clear_for_run removes that entry before it interrupts the chat, so the terminal event the interrupt causes always arrives for an unowned chat and fires session.finished automations. There is no self-exclusion for this event: router.rs:103-113 sets source_automation to None for SessionFinished, and the dedup key is '{trigger_id}|{chat_id}' with a chat id that is new each time. The user's cancel therefore launches another run…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-automations agent_cancel_router`

### A dropped form-submit request strands the automation run (respond advances inline in the HTTP future)

`auto-engine-2` · packages/core-rs/crates/mainframe-automations/src/interactions.rs:236 (respond awaits advance_run inline); caller packages/core-rs/crates/mainframe-server/src/routes/automation_admin.rs:58

Dropping the request future drops the walk mid-step. The run_command child dies (kill_on_drop), its entry stays Running, the run stays 'running' with no wake_at, and nothing re-advances it: the 30 s sweep only picks runs with a due wake_at. The interaction is already Answered, so re-submitting returns 409. The next advance of that run, at boot or from another branch settling, hits resolve_stale_running and fails the run with 'engine restarted mid-action; effect unknown' although the engine never restarted. If the…

Second review: moved from high to medium (unusual setup). In the desktop Automations view, the user submits an ask_me form through RunInlineForm, which calls POST /api/automation-interactions/{id}/respond. The next step is a slow run_action such as a build, and the webview reloads or the renderer crashes while that step is running. Closing the app does not count, because it also stops the daemon, and the mobile app has no automations UI. The step that is running is killed, and the run stays in "running" with nothing left to advance it until the daemon restarts. At that point the run fails with the misleading "engine restarted mid-action" error. The form answers are already saved, so the user can cancel the run and start it again, which redoes the earlier steps.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-automations a_dropped_respond`

### Validation rejects a loop whose condition reads a step inside the loop (the documented poll-until shape)

`auto-engine-3` · packages/core-rs/crates/mainframe-automations/src/domain/validate.rs:185-187 with packages/core-rs/crates/mainframe-automations/src/domain/scoped_walk.rs:25 (the loop's own condition refs are checked against the scope before the loop)

validate returns an Error-level issue 'This step uses "Exit code" from "...", which comes later - move that step above this one.' (validate.rs:335-339, level Error at 351), and service.rs:279-292 rejects the save. The advice is impossible to follow, since the step is inside the loop. A loop that can be saved may only test pre-loop tokens or builtins, which do not change between passes (body outputs do not escape). Such a loop either runs zero passes or runs to maxIterations and then fails with 'stopped after N…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-automations r2_auto_engine_3`

### Date conditions with < or > never match: Today and Now are compared as numbers and become NaN

`auto-engine-4` · packages/core-rs/crates/mainframe-automations/src/domain/comparators.rs:30-35 (Lt and Gt offered for Date tokens); evaluation at packages/core-rs/crates/mainframe-automations/src/tokens/compare.rs:57-58 and :99-121 (outside the slice)

Always false. Date builtins render as text ('%Y-%m-%d' or RFC 3339, tokens/scope.rs:87-98). Lt and Gt call operand_number, which runs js_parse_number on the text and gets NaN for '2026-12-09'; NaN < x and NaN > x are both false. An `if` always takes the otherwise branch, `while now < X` runs zero passes, and `until now > X` runs to maxIterations and fails. Since loops can only test builtins or pre-loop tokens (previous candidate), a time-bounded loop is the obvious thing to write and it cannot work.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-automations compare_tests`

### A cancelled or failed run never emits interaction.resolved for the forms it sweeps

`auto-engine-5` · packages/core-rs/crates/mainframe-automations/src/engine/advance.rs:92 (cancel_run) and :242 (finalize_and_emit) discard the cancelled interaction ids

Both callers bind the ids to an unused name (`_cancelled_interactions` at advance.rs:92, `_` at :242) and emit only the run update. InteractionResolved is emitted in exactly one place, interactions.rs:232, on an answer. The client removes a pending interaction only on that event, so the form stays rendered on the cancelled run's step (the entry is still 'waiting'), the pending count and nav-rail dot stay on, and submitting the form returns 409 'already cancelled'. Workaround: reload the app.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-automations swept_forms`

### A concurrent repeat stops refilling slots after its first window and then runs one item at a time

`auto-engine.p2-1` · packages/core-rs/crates/mainframe-automations/src/engine/blocks_concurrent_repeat.rs:41-72 (returns on the first Parked) together with :106-135 (concurrent_window counts a settled-but-unmarked branch as outstanding)

In step 2, concurrent_window runs before branch 0 has a marker. Branch 0 still counts as outstanding (outstanding=2), so nothing new is admitted. run_branches then writes branch 0's Succeeded marker and sees branch 1 Parked. run_repeat_concurrent returns Parked right away and never recomputes the window, so agent#2 does not start. It starts only on the advance after agent#1 settles, and that advance admits just one item (2). Each later settle admits one more. After the first window only one agent runs at a time.…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-automations an_out_of_band_settle_refills`

### Cancelling a run while an ask_agent step is starting its chat leaves that chat running, hidden and never interrupted

`auto-engine.p2-2` · packages/core-rs/crates/mainframe-automations/src/engine/advance.rs:132-148 (select! drops the walk on cancel) with engine/agent.rs:62-118 (the chat is registered only after port.start returns) and agent.rs:207-224 (clear_for_run interrupts only registered…

request_cancel makes the select! in advance_inner drop the walk future in the middle of port.start. finalize marks the run Cancelled. clear_for_run finds no registration, because register() runs only after start returns and the park succeeds, so it interrupts nothing. Depending on where the drop lands, the chat row stays (created by create_chat with automation_run_id, so the default sidebar hides it) with the CLI spawned and the prompt possibly sent. The agent then runs a full turn in the project or worktree with…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-automations cancel_during_start`

### session.finished trigger fires only on a chat's first turn end; later turn ends are silently deduped

`auto-triggers-1` · packages/core-rs/crates/mainframe-automations/src/triggers/router.rs:86 (dedup_source = chat_id) and :171 (dedup key `<triggerId>|<chatId>`); producer packages/core-rs/crates/mainframe-server/src/automations_deps/bridges.rs:124-133

DaemonEventSource turns every turn-end chat.updated(reason) into SessionFinished (mainframe-chat/src/event_handler/sink_result.rs:36 `emit_result_state` runs on every result). The router keys dedup by chat id, so the second and later turn ends hit uq_runs_dedup (automation_id, trigger_dedup_key), TriggerFirer maps DuplicateFire to Ok(None), and nothing runs or logs. The automation fires once per chat ever, on the first turn end, which is usually mid-conversation. Either the event is per turn and the dedup is…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-automations each_turn_end_of_one_chat`

### Chained ⟨its result⟩ is empty when the source automation ends in a Retry or Parallel block, because an engine marker is picked as the last-finished step

`auto-triggers.p2-2` · packages/core-rs/crates/mainframe-automations/src/triggers/completion.rs:98-105 (max_by_key over all checkpoint.steps, markers included); markers written by engine/blocks.rs:124 (RetryAttempt) and engine/blocks_concurrent.rs:53 (BranchOutcome) via…

B receives trigger.payload {"result": ""} and the automation.completed WS event carries result "". Same for an automation whose last block is a Parallel (BranchOutcome marker) or concurrent repeat (RepeatWatermark).

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-automations summarize_run_result`

### Spool cwd encoding keeps '_' but the Claude CLI turns it into '-', so spool paths and restart reconcile break for such workspaces

`bg-runtime-1` · packages/core-rs/crates/mainframe-background-tasks/src/encoding.rs:3-8 (only '/' and '.' become '-'; test `preserves_underscores` at :39 pins the wrong behaviour). Callers: mainframe-adapter-claude/src/task_events.rs:205-211 (live output_path),…

output_path names a file that does not exist. The GET output route fails because is_spool_task_output can't canonicalize the path (background_tasks.rs:95), so the user sees no output for the task. lsof on a missing path exits 1 with stderr, which counts as a probe failure: liveness never ends a task whose shell died, and the signal fallback in stop_task returns ProbeFailed, so a task with no live CLI can't be stopped. After a restart, reconcile drops every spool entry of the chat because the cwd_seg comparison at…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-background-tasks cli`

### Codex `git worktree add` never triggers the worktree rescan because the shell wrapper's quote sticks to `git`

`chat-events-1` · packages/core-rs/crates/mainframe-chat/src/event_handler/worktree_tool.rs:34-49 (runs_git_worktree_add), reached from sink_messages.rs:97 (track_tools) and sink_tools.rs:54-56 (emit_tool_effects)

runs_git_worktree_add splits only on newline ; & | ( ). It then lowercases each whitespace-separated word and needs a word equal to `git` or ending in `/git`. In the wrapped form that word is `'git` (or `"git` with double quotes), so no word matches. creates_worktree returns false, no trigger is recorded, and no rescan runs. Nothing else calls `on_trigger`: grep finds only sink_tools.rs:55. So a Codex chat that creates a worktree with a leading `git worktree add` gets no offer. It still works when the command…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-chat worktree`

### Plan approval with clear context pauses the held queue as "Session ended" even though the turn continues

`chat-events.p2-1` · packages/core-rs/crates/mainframe-chat/src/event_handler/sink_exit.rs:42 (handle_exit calls pause_held_queue("Session ended") before checking expected/continues_turn at :54-65)

The queue gets the "Session ended" pause, stored in queue_pauses and persisted through idle_queue_set_pause. persist_queue_pause lets the first pause win, and only resume_maintenance_queue (the Resume button, maintenance_queue_pause.rs:72-110) clears it. The successful result's schedule_maintenance_drain then finds the queue paused (queue_input_paused(chat, false) is true for user input, maintenance_queue.rs:187). The follow-up is never sent. The chat goes idle with the row marked paused "Session ended", which…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-chat maintenance_queue_pause`

### The provider's default plan mode is saved to the database but never reaches the live chat, so the first session starts without plan mode

`chat-lifecycle-1` · packages/core-rs/crates/mainframe-chat/src/lifecycle_manager/create.rs:74-86 (the cell is inserted at :33-36 and ChatCreated emitted at :38-41, before plan mode is applied)

create_chat has already put the chat into active_chats and emitted ChatCreated with plan_mode unset. create_chat_with_defaults then sets plan_mode only on its local return value and on the DB row. Variant A: the spawn reads the cell (lifecycle_manager/spawn_prep.rs:182-188) and session_spawn_options passes plan_mode: Some(chat.plan_mode.unwrap_or(false)) (lifecycle_manager/session_helpers.rs:67), so the CLI starts without plan mode and the agent can edit. GET /api/chats/:id reads the cell first…

Second review: moved from high to medium (unusual setup). The user turns on Settings > Providers > "default plan mode" (off by default), then starts a chat from the mobile app (DraftChat.tsx calls createChat and never sends planMode), from an automation, or through chat_launch/delegate_task without plan_mode. The first message spawns the agent without plan mode, while the POST response says plan mode is on. The first session skips the plan step the user asked for, so the agent can start editing right away. Those edits still go through the chat's permission mode, so in the default mode the user approves each one, and git can undo them. A restart or idle offload rebuilds the cell from the database row and plan mode comes back without anyone asking. Nothing is corrupted, but plan mode shows the wrong state and does not…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-chat default_plan_mode_reaches`

### Switching to a model on another endpoint through PATCH /config kills a running turn without notice

`chat-lifecycle-2` · packages/core-rs/crates/mainframe-chat/src/config_manager/update.rs:93-99 (entry at :10-32 has no busy check); the kill is at config_manager/live.rs:113-122

apply_changes refuses only for live background tasks (respawn_refusal, config_respawn_guard.rs:17-24), then respawn_with_config kills the CLI as an expected exit and starts a new one. The exit handler's clear_exit_state with expected = true (event_handler/sink_exit.rs:136-180) sets the chat idle with no reason, no error message and no TurnFinished. The answer is cut off and nothing tells the user.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-chat an_endpoint_model_change_does_not_kill`

### Attaching a worktree to a switched chat that hasn't sent yet leaves its earlier sessions' transcripts behind

`chat-lifecycle-3` · packages/core-rs/crates/mainframe-chat/src/config_manager/worktree.rs:25 and :51-60

attach_worktree decides on vendor_session_id alone. With None it only detaches the session and writes the binding. S1's transcript stays keyed under the project root while the chat now runs --resume S1 (mainframe-adapter-claude/src/session_spawn.rs:247-250) with the worktree as its working directory, so the earlier Claude session cannot be resumed from where the chat now lives.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-chat attaching_a_worktree_to_a_switched`

### Moving one chat out of a shared worktree stops launch processes other chats still use

`chat-lifecycle-4` · packages/core-rs/crates/mainframe-chat/src/config_manager/rebind.rs:84-91

move_for_rebind calls stop_launch_processes(project_id, old_worktree) with no check. The production stopper runs manager.stop_all() for the whole scope (mainframe-server/src/chat_seams.rs:66-76), which ends the processes Y still shows and uses.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-chat rebinding_`

### A worktree rebind kills the CLI while background agents or commands are still running

`chat-lifecycle.p2-1` · packages/core-rs/crates/mainframe-chat/src/config_manager/rebind.rs:45 (stop_chat, then start_chat at :75). Entry guards at chat_manager/config_api.rs:48-51 (enable_worktree), :65-68 (enable_or_reuse_worktree), :82-85 (attach_worktree) and :113-115…

is_chat_working is false, so the rebind goes ahead and kills the CLI that owns the background work. The UI only disables the popover while thread.isRunning (BottomStrip.tsx:76, WorktreePopover BUSY_NOTE), and that is false between turns.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-chat worktree_live_tasks`

### A rename made while the first title is being generated gets overwritten

`chat-lifecycle.p2-2` · packages/core-rs/crates/mainframe-chat/src/lifecycle_manager/title.rs:40-46 and :57-71 (apply_generated_title writes unconditionally). It is spawned from chat_manager/send.rs:59-65.

apply_generated_title sets cell.chat.title to the generated title and persists it with prepare_live_update(title), so the user's chosen name is replaced in the DB and in every client. Nothing compares the current title with the fallback captured at spawn time.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-chat user_rename_during_first_message`

### Provider-switch handoff skipped when the segment's first input is delivered through the maintenance queue (task result or queued send)

`chat-manager-1` · packages/core-rs/crates/mainframe-chat/src/chat_manager/send_entry.rs:46-52 and :115-124; packages/core-rs/crates/mainframe-chat/src/chat_manager/maintenance_queue_payload.rs:7-44 and :160-168;…

The fresh provider session gets only the raw task-result (or queued) text and runs a turn with no history of the chat. No handoff row is recorded. The block is built only on a later direct send, after the provider has already acted without context. A user message sent while that task-result turn runs is queued and also goes out without the block.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-chat provider_switch_queue`

### Removing the paused rows leaves the queue pause in place, so later prompts and task results stay held

`chat-manager-2` · packages/core-rs/crates/mainframe-chat/src/chat_manager/maintenance_queue_edit.rs:116-144 (and :83-112); packages/core-rs/crates/mainframe-chat/src/chat_manager/maintenance_queue_pause.rs:108-111;…

The pause stays in ChatShared.queue_pauses and in the database, and restore_queue_pause reloads it after a restart. dispatchable_head filters the head out, so M2 sits as 'Paused · Error: Turn failed' until the user presses Resume. With any reason other than 'Session ended', a delegated task's result that arrives while the queue has no user row is held as well (queue_input_paused(chat, true), maintenance_queue_pause.rs:11-15), and since task results have no queued ref there is no row that offers Resume.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-chat r2_`

### A stalled delegated task result in the chat queue stays Unconfirmed forever, with no toast and no working retry

`chat-manager-3` · packages/core-rs/crates/mainframe-chat/src/chat_manager/enrich.rs:48-60 and :64-72; packages/core-rs/crates/mainframe-chat/src/chat_manager/maintenance_queue_recovery.rs:156-190;…

The row is never dispatched again and nothing shows it. An Unconfirmed task result with no awaited echo fails participates_in_dispatch (mainframe-db/src/idle_compaction_queue.rs:56-58 with maintenance_queue_quiescence.rs:33-37); event_handler/sink_exit.rs:40 drops the awaited echo on exit; reconcile_idle_queue (idle_compaction_history.rs:132-135) only re-appends the message on reload; lifecycle_manager/session_helpers.rs:14-25 drains only Pending results on spawn. put_task_result already set…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-chat r2_chat_manager_3 -- --nocapture`

### A direct send whose Codex turn/start went out unanswered is rolled back as refused: the user message is dropped and the chat is reset to Idle

`chat-manager.p2-1` · packages/core-rs/crates/mainframe-chat/src/chat_manager/send/delivery.rs:81-87 (deliver_turn) and :22-49 (roll_back_refused_turn); mapping in packages/core-rs/crates/mainframe-adapter-codex/src/session_prompt.rs:65-74

deliver_turn ignores the error kind. roll_back_refused_turn removes the stored user message from the live cache, writes process_state back to the prior state (Idle) in the DB and the live cell, and returns the error. The client shows its failed-send bubble with Retry, but Codex may already be running that turn. Retry starts the same prompt again. The message is also missing from the live view until a reload reads it back from the transcript. Until the turn's first assistant message sets Working again…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-chat r2_chat_manager_p2_1`

### Idle offload kills a Claude session that still has a live background task

`chat-root-1-1` · packages/core-rs/crates/mainframe-chat/src/idle_offload.rs:166-217 (recheck has no background-task check; the kill is at :99-100). Default that lets it through: packages/core-rs/crates/mainframe-adapter-api/src/adapter/adapter_session.rs:77…

The CLI process is killed, and its background work with it. On exit, event_handler/sink_exit.rs:51 calls tracker_end_all_running, which marks every task Stopped with summary "session ended" (mainframe-background-tasks/src/tracker.rs:251-267: "its agents and workflows die with it"). The user comes back to a dead dev server or an aborted job, with no warning and no way to have prevented it.

Second review: moved from high to medium (ordinary use). In a desktop Claude chat, the agent starts a long-lived background Bash command (run_in_background, for example `npm run dev`), the turn ends, and nobody sends to that chat for 2 hours. The idle scanner is on by default, and it kills the Claude CLI. Watching the chat does not prevent it, because the viewer guard only applies to Codex. The background process (usually a dev server or watcher) dies with the CLI, and its tracker row ends as Stopped with the summary "session ended". No files or transcript are lost: the next message resumes the chat with --resume, and the user or agent can start the command again.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-chat a_live_background_task`

### Unarchive remedy always returns 404 for a no-project chat, so its archived Codex thread can never be unarchived from Mainframe

`chat-root-1.p2-1` · packages/core-rs/crates/mainframe-chat/src/chat_manager/unarchive.rs:45-49 (bypasses crate::chat_cwd::chat_cwd, whose module doc at chat_cwd.rs:1-8 says it is the single resolver every cwd consumer uses)

unarchive_native_session calls projects_get_path(NO_PROJECT_ID). ProjectsRepo::get returns None for the hidden scratch row (mainframe-db/src/projects.rs:47-50), so `.ok_or_else(not_found)?` returns UnarchiveNativeSessionError::NotFound (404) before reaching the adapter. The retry fails again with the same remedy, so every retry loops. The user can only unarchive the thread in the Codex app.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-chat unarchive`

### The Trust action on the 'Workspace not trusted' toast does nothing for a no-project Claude chat

`chat-root-1.p2-2` · packages/core-rs/crates/mainframe-chat/src/chat_manager/lifecycle_api.rs:46-51 (trust_workspace resolves the path through projects_get_path, with no scratch fallback)

projects_get_path(NO_PROJECT_ID) returns None, so trust_workspace returns TrustWorkspaceError::ProjectNotFound, which the route maps to 404. The client fires `void trustWorkspace(...)` and ignores the rejection. The workspace stays untrusted, Claude keeps ignoring the permission rules, and the toast comes back on every spawn.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-chat trust_workspace`

### @-mention transcript resolution returns "unknown" for every no-project chat

`chat-root-1.p2-3` · packages/core-rs/crates/mainframe-server/src/routes/session_transcripts.rs:79-88 (Ok(None) => Unknown); packages/core-rs/crates/mainframe-server/src/routes/chat_tool_result.rs:70-79

Case A: db.projects.get(NO_PROJECT_ID) returns Ok(None), so resolve_one returns TranscriptResolution::Unknown for every no-project chat, and the mention carries no transcript. Case B: `chat.worktree_path.or(project_path)` is None, so the route returns 404 'No session file for chat' and the full tool result cannot be opened.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-server session_transcripts`

### "Continue in project root" leaves a Claude chat resuming a session the CLI cannot find

`chat-root-2-1` · packages/core-rs/crates/mainframe-chat/src/degraded_recovery.rs:96-114 (continue_in_project_root); compare config_manager/rebind.rs:80-107 and config_transcripts.rs:1-4

continue_in_project_root only calls chats_clear_worktree (which nulls worktree_path, branch_name and base_branch) and updates the in-memory mirror. It keeps vendor_session_id and session_file_path and moves no transcript. do_start_chat (lifecycle_manager/spawn_prep.rs:200-230) then creates a fresh session with cwd = project root. resolve_resume (adapter-claude fork.rs:51) picks ResumeTarget::Own(id) without any transcript check, so the CLI gets `--resume <id>` in a project folder that has no file for that id. The…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-chat degraded_recovery`

### A permission placeholder restored from history keeps the front of the queue after a new send, so the CLI's first real permission request is never raised

`chat-root-3-1` · packages/core-rs/crates/mainframe-chat/src/permission_manager.rs:134-141 (enqueue returns is_first only for len==1), placeholder inserted at :176-228; consumed in event_handler/sink_permissions.rs:4-21

r1 sits behind the placeholder. Clients still show the stale card for the old tool (resume_snapshot reads get_pending, which is the placeholder), and the CLI blocks on r1. The turn hangs until the user answers the stale card. That answer is forwarded to the live CLI with request_id "" (matches_pending("") is true), and only then does shift promote r1 and raise its card. An Allow or Deny on the stale card goes to no real request. If the client dropped the stale card, the chat shows Waiting with nothing to answer.

Test: `cd packages/core-rs && cargo test -p mainframe-chat restored_gate_send`

No write-up file: the prover hung while cleaning up, and the patch was saved by hand.

### External-session cache hit skips the wrong-cwd hide rule, so another project's Claude sessions appear in this project's import list

`claude-1-1` · packages/core-rs/crates/mainframe-adapter-claude/src/external_sessions.rs:114 (get_cached short-circuit); filter lives at external_session_enrich.rs:229; cache key at external_session_cache.rs:28

S is listed under /x/app, still carrying project_path "/x/app-web". Importing it (external_session_service.rs import_session) creates a chat under /x/app's project_id with S as its vendor session, so resuming that chat runs it from /x/app's cwd. Whether the list shows S depends on which project was scanned first.

Test: `cd packages/core-rs && cargo test -p mainframe-adapter-claude external_sessions_tests_cache_scope`

No write-up file: the prover hung while cleaning up, and the patch was saved by hand.

### Deleting a legacy command removes its whole commands group, and deleting a symlinked skill removes the symlink target's parent directory

`claude-3-2` · packages/core-rs/crates/mainframe-adapter-claude/src/skills/crud.rs:88-92 (remove_dir_all on file_path.parent()); file_path comes from skills/scan.rs:157-185 (commands: <group>/<cmd>.md) and scan.rs:95-132 (skills: canonicalized SKILL.md)

A) remove_dir_all deletes .claude/commands/team, so every command in the group is lost. B) file_path is the canonicalized target, so its parent is ~/notes (the whole folder) or ~/.agents/skills/review (the real shared skill, which leaves dangling links for other tools). Either way, files outside .claude are deleted recursively.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-adapter-claude delete_`

### A plugin skill resolves to whichever cached version read_dir lists first, often a stale one, not the installed version

`claude-3.p2-1` · packages/core-rs/crates/mainframe-adapter-claude/src/skill_path.rs:213-255 (add_cached_candidates), used by resolve_existing_skill_path :38-85 and resolve_skill_path :134-170; callers user_event.rs:120-137 (handle_user_text), user_event_tools.rs:103-116,…

add_cached_candidates pushes one candidate per version directory in raw read_dir order. resolve_existing_skill_path returns the first candidate that exists, which here is 1.0.0's SKILL.md. on_skill_loaded then carries the stale path and the stale body from read_skill_content, on_skill_file records the stale path, and the context panel opens the old file. The two SKILL.md files differ on this machine (diff -q confirms it for claude-code-setup and for slack 1.4.1 vs 1.9.0).

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-adapter-claude skill_path -- --nocapture`

### Flat command files (.claude/commands/<name>.md) never appear in the skills list or the / picker

`claude-3.p2-2` · packages/core-rs/crates/mainframe-adapter-claude/src/skills/scan.rs:140-192 (scan_commands_dir)

scan_commands_dir treats every entry of commands/ as a group directory and calls read_dir_names(group_dir). For a file, read_dir fails, returns None, and the loop continues. Only files nested one level deep (commands/<group>/<name>.md) are listed. Flat commands are missing from the picker and cannot be edited through the skills update route (update_skill finds no id).

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-adapter-claude lists_flat_command_file`

### Codex "Fork from here" fails on prompts Mainframe sent: the pin matches the item id, but the cut carries the clientId

`codex-1-1` · packages/core-rs/crates/mainframe-adapter-codex/src/fork_pin.rs:58-62 (turn_has_user_message compares m.id only); id source at src/history.rs:285-290 (prompt_id) and mainframe-chat/src/fork_cut.rs:38-40

No turn matches. ForkPinError::PointNotFound("Couldn't find this message in the chat's transcript") reaches the user as a 409. Fork from a message never works for prompts Mainframe sent while the CLI echoes clientId. It works only for prompts without a clientId, such as ones typed in the Codex CLI itself or sent on older CLIs.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-adapter-codex --lib r2_codex_1_1`

### Codex import list skips every compressed rollout (*.jsonl.zst), so finished sessions started outside Mainframe never appear

`codex-1.p2-1` · packages/core-rs/crates/mainframe-adapter-codex/src/external_sessions.rs:92-123 (parse_rollout_uuid requires the name to end in `.jsonl`); also :165-172 (read_head reads raw bytes with no zstd decoding)

walk_rollouts sends each file name to parse_rollout_uuid. That function needs the last 6 characters to be `.jsonl`, so a `...jsonl.zst` name returns None and the file is skipped (`continue`). Only sessions whose rollout is still uncompressed (live or recent ones) get listed. `total` and the paging leave out every compressed session. If the suffix check were relaxed, read_head would still hand compressed bytes to parse_lines, so cwd would come back None and cwd_belongs_to_project would filter the session out.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-adapter-codex --test external_sessions`

### Codex Personality and Reasoning Summary provider settings never reach turn/start

`codex-3-1` · packages/core-rs/crates/mainframe-adapter-codex/src/session.rs:53 (PendingConfig.codex_provider_tuning, only ever set to Default at :70); read at session_prompt.rs:108-113 and :130-135; session_spawn.rs:83-91 (configure_spawn copies model, permission mode,…

cfg.codex_provider_tuning is always CodexProviderTuning::default(), so turn_cfg.personality and turn_cfg.summary are always None and turn/start never sends them. The setting saves and shows in the UI but has no effect. grep finds no writer of codex_provider_tuning, and no daemon code reads ProviderConfig.personality or .reasoning_summary (the only hits are validation in provider_update.rs). SessionSpawnOptions has no field that could carry them.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-adapter-codex provider_personality_and_summary`

### Idle offload kills a Codex session whose unified-exec terminal (or busy child) is still running

`codex-3-2` · packages/core-rs/crates/mainframe-adapter-codex/src/session_adapter.rs:74-82 (blocks_idle_offload) and session_state.rs:111-124 (CodexSessionState::blocks_idle_offload). Neither checks live_terminals or busy_children (child_work.rs:52-58 documents these as…

recheck finds process_state not Working, no running_since/turn_started_at, and blocks_idle_offload()==false: it checks no_persistence, pending approvals, turn_start_pending, current_turn_id, maintenance, agent_task_ids, open cards and BackgroundTaskTracker rows, and unified-exec terminals are never tracker rows. try_reserve_idle_close succeeds and session.kill() closes the app-server. jsonrpc/process.rs wait_for_group then SIGTERMs and sweeps the process group, and even a setsid PTY child loses its master. The…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-adapter-codex idle_activity`

### Removing a device resets its auth epoch, so a token revoked by the remove works again after re-pairing

`db-1` · packages/core-rs/crates/mainframe-db/src/devices.rs:31 (remove deletes the row and its auth_epoch) together with :21-27 (add inserts auth_epoch at the column default 0) and :64-75 (increment_auth_epoch); used by mainframe-server/src/routes/auth.rs:262…

Remove deletes the epoch high-water mark with the row. The next pairing of the same client_device_id restarts at epoch 1, so every token minted at epoch 1 under the first pairing authenticates again. Removing the device and then re-pairing it is weaker than re-pairing without removing it.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-db --test integration devices_epoch_after_remove_r2_db1`

### A later turn's duration overwrites the duration of an earlier turn

`display-2-1` · packages/core-rs/crates/mainframe-display/src/message_grouping.rs:148 (patch_nearest_assistant_group); mirrored in incremental/refold.rs:125-141 (on_duration patches last mergeable group in new_groups or existing)

patch_nearest_assistant_group walks back past B's User message and Error row to A's assistant group and runs meta.insert("turnDurationMs", 120000). A now shows B's duration. The incremental projector does the same (on_duration -> last_mergeable_index(existing) -> patch_duration_in_place), so both paths agree on the wrong value.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-display later_turn_duration`

### A resumed subagent round (SendMessage) silently drops its TaskCreate/TaskUpdate progress tools

`display-2-2` · packages/core-rs/crates/mainframe-display/src/tool_grouping.rs:190-201 (resumes branch of group_tool_call_parts)

Parts whose parent is in `resumes` take the special branch, which checks only is_hidden_tool_part. TaskCreate and TaskUpdate are hidden, so they are dropped and never reach collect_task_item. The resumed round's task group has no progress feed, and those items get no subject backfill or timing.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-display tool_grouping`

### Assistant prose that mentions `<mainframe-command` is cut off or replaced in the transcript (Claude and Codex)

`display-2.p2-1` · packages/core-rs/crates/mainframe-display/src/message_parsing.rs:139-187 (strip_mainframe_command_tags / remove_mainframe_wrapper / capture_mainframe_response), reached from display_assistant.rs:70 (convert_leaf) and…

strip_mainframe_command_tags runs on every assistant text leaf of every chat, live and on reload, with no check that the turn came from a Mainframe command. (1) If `<mainframe-command` appears with no `</mainframe-command>` after it, remove_mainframe_wrapper returns text[..tag_start], so everything after the mention is dropped. The `<mainframe-command na` / unclosed-body tests pin this 'streaming-safe' behaviour. (2) If `<mainframe-command-response...>` and its close both appear anywhere, only the text between…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-display message_parsing`

### Commit is killed after 30 s, so a slow pre-commit hook makes every app commit fail

`git-1` · packages/core-rs/crates/mainframe-git/src/git_service/commit.rs:59 (commit_locked runs through self.git, which uses GitTimeout::Default, 30 s, at git_service.rs:117-121); the kill is in mainframe-runtime/src/process/capture.rs:163

After 30 s run_captured returns ExecError::Timeout and own_capture calls child.kill() on the git process only. No commit is made and the route returns 'Command failed: git commit -m ... timed out'. The hook shell and its children (lint-staged and its eslint/prettier processes) are not in a killed process group, so they keep running and can rewrite and `git add` files after the request has already failed. A retry while they are still running can hit index.lock contention.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-git r2_git1 -- --include-ignored`

### Update All reports 'up to date' when pulling the current branch failed (diverged branch, no upstream)

`git-2` · packages/core-rs/crates/mainframe-git/src/git_service/update.rs:31-43 (a failed pull is mapped to PullResult::UpToDate); shown by packages/ui/src/features/git/use-branch-actions.ts:247-254

`git pull --ff-only` fails with 'Not possible to fast-forward' or 'no tracking information'. conflicts_after finds no unmerged paths and returns Err, and pull_current_for_update logs a warning and returns PullResult::UpToDate. When no other branch moved, the UI shows a success toast, 'All up to date', so the user believes the branch matches the remote. `fetched: false` and per-branch `error` statuses are also never shown.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-git update_all`

### Checking out a local branch whose prefix matches a remote name lands on a different branch

`git-4` · packages/core-rs/crates/mainframe-git/src/git_service/branches.rs:111-135

split_once('/') gives remote 'upstream', which `git remote` lists, so the code runs `git checkout --track -b sync --end-of-options upstream/sync`. That creates a new branch `sync`, or, if `sync` already exists ('already exists'), checks out the unrelated existing `sync`. The user ends up on the wrong branch.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-git checkout_local_branch_shadowing_remote`

### Working-stat counts 0 lines for untracked files when the project folder is a subdirectory of the repository

`git.p2-3` · packages/core-rs/crates/mainframe-git/src/git_service/commit.rs:69-79

`git status --porcelain -z` prints paths relative to the repository root (porcelain ignores status.relativePaths), so the entry is 'packages/app/new.ts'. working_stat joins it to project_path, giving /mono/packages/app/packages/app/new.ts. That file does not exist, count_untracked_lines returns 0, and the file shows +0 and drops out of total_additions. Tracked numstat paths are also repo-root relative, so the file list does not match the project-relative paths that other routes expect.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-git working_stat`

### Launch stop never SIGKILLs group members that outlive the leader

`launch-1` · packages/core-rs/crates/mainframe-launch/src/launch_manager/lifecycle.rs:23-38 (exit future = wait_until_exited on the leader's exit_rx); exit_rx is set at launch_manager/process.rs:137-139 when the leader alone is reaped; the record is forgotten at…

signal_group sends SIGTERM to the group. The sh leader dies at once, so wait_until_exited resolves, terminate_with returns Terminated::Exited and SIGKILL is never sent. The surviving member keeps running in the group, holding the port. The entry is removed from `processes`, so a second stop is a no-op. forget_spawn deletes the pidfile record, so the next boot sweep cannot reap it either. The UI shows Stopped. A restart then has wait_for_port connect to the orphan (false Running) while the new server fails with…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-launch exit_order`

### Boot sweep prunes, without killing, an orphaned launch whose leader renamed itself after spawn (npm process.title)

`launch.p2-1` · packages/core-rs/crates/mainframe-launch/src/launch_manager/state.rs:28-32 (record_spawn stores `ps -o command=` read a few ms after spawn); process/sweep.rs:86-92 and 214-225 (exact string compare, then Reap::Prune on mismatch)

identity_matches compares the live `npm run dev` to the stored `node …/npm run dev`, gets false, and returns Reap::Prune. The record is deleted without any signal being sent. The orphaned group keeps the port, and the next launch start fails with EADDRINUSE, or wait_for_port connects to the orphan. The same happens with a wrapper script that does `exec pnpm dev`, and with any leader that rewrites its argv after spawn.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-launch child_registry_rename -- --nocapture`

### A restart during the old process's pipe drain mixes the old run's last output into the new run's buffer and live console

`launch.p2-2` · packages/core-rs/crates/mainframe-launch/src/launch_manager/process.rs:138-150 (exit published before finish_output_pumps); launch_manager/start.rs:17-29 (wait_previous returns on the leader's exit, then state.reset); process.rs:12-21 (pump_output writes by…

The old pumps keep calling inner.state.buffer_output(&name, …) and emit_output(&name, …) after the reset. The old run's shutdown output lands in the new run's replay buffer, and LaunchOutput events for the new run's name go to every client. A console that has just cleared for the restart shows the previous process's last lines as new output.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-launch restart_during_the_drain`

### A Stop while a message is queued leaves the orchestration "stopping" flag set, so the chat's next turn can't use any mutating tool

`orchestration-1` · packages/core-rs/crates/mainframe-orchestration/src/turn_flags.rs:76 (flag is removed only when the port reports working != true); refusal at packages/core-rs/crates/mainframe-orchestration/src/service.rs:162; the view that keeps it set at…

active_caller returns caller_not_active ("Mutating tools may only be called during the caller's active turn.") for every mutating tool during the whole resumed turn. In the variant where the user types a new message instead of resuming, the paused row stays, so the flag survives every turn end and the refusals continue until the paused rows are resumed or removed and a later chat event finds the chat with no turn and an empty queue. While the flag is set, flush.rs:101 also stops steering finished task results…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-orchestration stopping_`

### Reading a steered task by id acknowledges it, so the parent gets the result twice

`orchestration.p2-1` · packages/core-rs/crates/mainframe-orchestration/src/delivery.rs:83-90 (acknowledge_locked drops the entry with outbox.drop_task, which ignores entry.steer); outbox.rs:246-253 (drop_task); compare outbox.rs:257-262 (cancel refuses entries whose steer is set:…

acknowledge_locked sees delivery==Owed and sets Acknowledged. outbox.drop_task removes the steered entry, and tasks.update clears steer_input_id. The tool reply carries the full summary. Claude still reads the queued stdin line at its next tool boundary, so the same <mainframe-task-result> also arrives as a user message in the parent's turn. The parent agent then acts on the result twice.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-orchestration steer_delivery`

### A sync that changes any label deletes GitHub's 'wontfix' label (and any other workflow-shaped label) from the issue

`plugins-github-1` · packages/core-rs/crates/mainframe-plugins/src/todos_github/reconcile/labels.rs:18-23,57-61 (outbound set) + run/apply.rs:53-75 (labels PATCH replaces the whole set)

remote_syncable filters 'wontfix' out. merged = ['bug','ui'] differs from remote_syncable, so remote_writes.labels = Some(merged). build_issue_patch sends `labels: ['bug','ui']`, and GitHub's PATCH /issues replaces the whole label set, which deletes 'wontfix' from the GitHub issue. This happens on every later label change, so the label never stays.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-plugins reconcile_tests::labels`

### A repo-wide 301/404 marks every GitHub pair remotely-unlinked, and they stay that way

`plugins-github-2` · packages/core-rs/crates/mainframe-plugins/src/todos_github/run/mod.rs:218-229 (NotFound/Moved -> RemotelyUnlinked, run continues) with run/fetch.rs:55 and store/pairs.rs:175-190 (remotely-unlinked excluded from every later run)

For each pair, get_issue returns Moved or NotFound. handle_port_error calls set_pair_state(RemotelyUnlinked) and returns Ok(false), so the run continues and marks every pair. pairs_for_project then skips all of them on every later run. There is no re-pair route: DELETE /pairs/{id} followed by /import creates a new duplicate todo, /publish creates a new duplicate issue, and unlinking and relinking deletes every pair. The fix-up after a rename leaves the whole board's GitHub pairing destroyed.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-plugins repo_level`

### Publish leaves an orphan GitHub issue when the close call or the pair insert fails, and retrying creates a duplicate issue

`plugins-github-3` · packages/core-rs/crates/mainframe-plugins/src/todos_github/pairing/mod.rs:174-187

`.map_err(port_err)?` returns before build_published_pair and insert_pair, so the created issue (left open, although the task is done) is never recorded. The retry passes the AlreadyPaired check and creates a second issue. In the race, the losing request's insert hits the github_pairs primary key, returns 500, and leaves its issue behind.

Test: `cd packages/core-rs && cargo test -p mainframe-plugins publish_close_failure`

No write-up file: the prover hung while cleaning up, and the patch was saved by hand.

### A deleted GitHub issue (410 Gone) marks its pair 'errored' instead of 'remotely-unlinked', so every later run fetches it again

`plugins-github.p2-2` · packages/core-rs/crates/mainframe-github/src/issues.rs:206-232 (only 404 maps to NotFound; 410 falls through to Request) together with packages/core-rs/crates/mainframe-plugins/src/todos_github/run/mod.rs:218-222 (Request -> PairState::Errored)

check_status returns GitHubError::Request{status:410}. handle_port_error maps Request to PairState::Errored with reason 'request failed (410): ...'. Errored pairs stay in pairs_for_project, so every run calls GitHub for the deleted issue again and shows it as a transient error instead of 'remotely unlinked'.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-plugins ac25_`

### A gate resolved during the 100 ms throttle hold reaches the client after its own resolution, leaving a dead permission card

`server-acp-ws-1` · packages/core-rs/crates/mainframe-server/src/acp_ws/hub/handlers.rs:130-144 (handle_gate_resolved sends gate_resolved directly with send_json); raise side: acp_ws/hub/fanout.rs:142-161 (raise_gate registers at once, queues the request frame in the session…

The client gets _mainframe.dev/gate_resolved first (a no-op: nothing to delete), then session/request_permission. AcpGateTracker.handleGate (packages/ui/src/features/chat/controller/acp-session-gates.ts:40-53) always dispatches permission.requested and keeps no memory of resolved ids, and the reducer (packages/client-core/src/controller/chat-thread-reducer.ts:89-111) re-adds the entry; run.stopped does not clear it. The chat shows a live permission card for a request nobody is waiting on. When the user answers,…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-server a_gate_resolved_inside_the_throttle_hold`

### LSP for a worktree chat reuses the server rooted at another chat's checkout

`server-root-1` · packages/core-rs/crates/mainframe-server/src/lsp_websocket.rs:38-48 (scope resolved per chat, then manager.connect reuses the handle keyed only by project and language: mainframe-lsp/src/manager.rs:83 key(), manager/spawn.rs:48-57). The client side has the…

One server and one client entry exist per (project, language) for the whole app run, rooted at whichever chat connected first. In a worktree chat on another branch, positions, hovers, definitions and references come from the main checkout's content (or the other way round), and go-to-definition can open paths in the other checkout. The only fix is a reload or the idle reaper.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-lsp connect_with_a_second_scope`

### The context and session-file routes return 404 for every no-project chat

`server-routes-1-2` · packages/core-rs/crates/mainframe-server/src/routes/context.rs:26 (also session_file at :56)

ctx.require_project(&chat.project_id) calls db.projects.get, which returns None for NO_PROJECT_ID (mainframe-db/src/projects.rs:48). The route answers 404 'Project not found'. use-session-context.ts only logs a warning and context stays null. MemorySection, MentionsSection and the attachments grid stay hidden, and Skills shows 'No skills used', for every no-project chat. GET /session-file fails the same way.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-server routes::context`

### Workflow agent files, agent transcripts and the disk backfill of workflow runs are unreachable for no-project chats

`server-routes-1-3` · packages/core-rs/crates/mainframe-server/src/routes/chat_workflow_runs.rs:44-52 (resolve_session); same pattern in chat_tool_result.rs:70-80

resolve_session calls db.projects.get(NO_PROJECT_ID), which returns None, so the function returns None. agent_files answers 404 'Chat has no Claude session'. workflow_agent_messages returns 'Workflow agent transcript is unavailable'. After a restart the in-memory store is empty and no records are read from disk, so the workflow cards render Unavailable. The tool-result fallback (no session_file_path yet) also loses its cwd and returns 404.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-server chat_workflow_runs`

### Git diff of a deleted file returns 403 'Path outside project', so the Review panel cannot show any deletion

`server-routes-2-1` · packages/core-rs/crates/mainframe-server/src/routes/git_diff.rs:90 (diff_sides -> resolve_and_validate_path)

resolve_and_validate_path canonicalizes base.join(file). For a missing file that fails, so the function returns None and the route answers 403 {"error":"Path outside project"}. The UI shows 'Failed to load diff. Please try again.' for every deleted file. That makes the NotFound arm at git_diff.rs:97 unreachable.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-server --test integration diff_of_deleted`

### Project in a repo subdirectory: Review diff returns 403 and stage returns 400 for every changed file, because status paths are relative to the repo root

`server-routes-2.p2-1` · packages/core-rs/crates/mainframe-server/src/routes/git_diff.rs:90 (diff_sides -> resolve_and_validate_path(base_path, file)) and :106 (`{commit}:{head_path}`); same path handling in routes/git_chat.rs:84-92 (resolve_chat_ctx validate_paths) and…

diff_sides joins the root-relative path onto the project dir, which gives /mono/packages/app/packages/app/src/a.ts. canonicalize fails, so resolve_and_validate_path returns None and the route answers 403 'Path outside project'. The `git diff -- <file>` pathspec runs from the subdirectory cwd and also matches nothing. POST /api/git/stage and /api/git/commit with the same status-provided paths fail the same validation in resolve_chat_ctx and return 400 'Path outside project: packages/app/src/a.ts'. Every changed…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-server --test integration _for_a_project_in_a_repo_subdirectory`

### A Yarn global CLI install is labelled npm and upgraded with `npm install -g`

`server-setup-1` · packages/core-rs/crates/mainframe-server/src/cli_update/install.rs:154-171 (node_plan's else branch), path via sibling_npm at :216

Mainframe runs `npm install -g @openai/codex@latest`: the bare `npm`, or the `npm` next to the bin link when one is there, such as /opt/homebrew/bin/npm. That puts a second copy under npm's global prefix and leaves the Yarn copy alone. If the run exits 0 it is marked Succeeded, but either the old binary is still the one that runs (version_after stays old and update_available stays true) or the new npm copy now shadows the Yarn one on PATH. If the bin directories match, npm can also fail with EEXIST on the bin…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-server yarn_global`

### Python dependency names are matched case-sensitively, so a `Django==5.0.6` requirement (pip freeze spelling) or a poetry `Django = "^5.0"` key is not detected

`server-setup.p2-2` · packages/core-rs/crates/mainframe-server/src/setup_advisor/manifests.rs:155-166 (classify exact compare), called from :246 (requirements.txt) and :259 (pyproject/poetry)

requirement_name returns "Django". EXACT holds only "django", so nothing is recorded. The report omits django from the fingerprint and from every Django-driven recommendation. The same applies to other PyPI names spelled in mixed case (e.g. `FastAPI` written by hand, `OpenAI`).

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-server setup_advisor::manifests`

### Daemon panic hook kills every agent CLI and the cloudflared tunnel on any panic, including panics that are caught and that the daemon survives

`server-wiring-1` · packages/core-rs/crates/mainframe-server/src/bootstrap/resources.rs:154-166 (installed at :143)

`std::panic::set_hook` runs on every panic before unwinding, whether or not anything catches it. The hook calls `AdapterRegistry::kill_all()` and `TunnelManager::signal_all_on_panic()`. Claude's `kill_all` (`mainframe-adapter-claude/src/adapter/contract.rs:173`) kills every session and clears the adapter's session map. Every running agent turn in every chat is killed and the cloudflared tunnel gets SIGTERM, while the daemon keeps serving with `tunnel_url` still set.

Second review: moved from high to medium (unusual setup). Something in the daemon has to panic first and the panic has to be caught, for example in an ACP history request (acp_ws/dispatch/history.rs), an automation store call that catches panics (mainframe-automations store/db.rs:138), or any spawned tokio task. No user action leads to such a panic today, and none of the round 1 or round 2 findings is a production panic, so this only happens when an unrelated latent bug… The hook in bootstrap/resources.rs:154-166 runs on every panic, including ones that are caught, so it kills every live Claude and Codex session in every chat and signals the cloudflared tunnel, while the daemon itself keeps running. In-flight turns stop mid-work across all chats and the tunnel goes down; transcripts and file edits survive and the chats can be resumed by hand.

Test: `cd packages/core-rs && cargo test -p mainframe-server --lib panic_cleanup`

No write-up file: the prover hung while cleaning up, and the patch was saved by hand.

### delegate_task from a non-project chat always fails with WORKSPACE_INVALID, because place() refuses the default inherit (Shared{None,None})

`server-wiring-2` · packages/core-rs/crates/mainframe-server/src/orchestration_deps/launch.rs:68-73

`build_request` in `mainframe-orchestration/src/tools/delegate_task/create.rs:100` resolves the default `WorkspaceMode::Inherit` to `LaunchWorkspace::Shared { worktree_path: caller.worktree_path (None), branch_name: None }`. `place()` then takes the NO_PROJECT_ID branch, accepts only `ProjectRoot`, and returns `invalid("A non-project chat has no worktree to use")`. delegate_task's validation (`delegate_task.rs:96-104`) allows only `inherit` or `new_worktree`, and both are refused for a no-project caller, so no…

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-server r2_delegate_inherit`

### An ask_agent step settles on the interim turn while its async delegate is still running

`server-wiring.p2-1` · packages/core-rs/crates/mainframe-server/src/automations_deps/agent.rs:92-110 (wait_terminal); settle at mainframe-automations/src/engine/agent.rs:155 and engine/agent_settle.rs:24

The step output is the interim text from the turn that ended to wait for the delegate. Later steps render tokens from it. If the step has an expected-output contract, a correction message is sent mid-delegation. The real result arrives later, runs a paid turn in the hidden automation chat, and is discarded.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-server automation_settle`

### A daemon restart drops push tokens, so mobile pushes stop until the phone app is cold-started

`services-1` · packages/core-rs/crates/mainframe-services/src/push/push_service.rs:76-81 (Inner.devices HashMap), :101-112 (new() starts empty), :230-244 (collect_push_messages sends to nothing when empty); registration only via mainframe-server/src/routes/auth.rs:227-247;…

collect_push_messages finds no tokens and returns an empty Vec, so send_push returns silently with no log above debug. No push arrives until the user cold-starts the mobile app, the only place registerForPushNotifications runs. The same gap hits a first pairing: ConnectedLayout's mount effect sends an unpaired phone to /welcome and never registers after pairing completes.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-server --test integration push_token_survives_restart`

### Reloading a chat adds PR links from any tool result, which the live scan deliberately ignores

`wire-types-1-1` · packages/core-rs/crates/mainframe-adapter-api/src/pr_detection/history.rs:23 (scan_history_for_prs; the live gate it skips is pr_detection/command.rs:44 should_scan_tool_result_for_pr, called from live.rs scan_path_a)

scan_history_for_prs runs extract_pr_from_tool_result on every ToolResult block, with no check of the originating tool or command. So acme/lib#42 is persisted into chats.detectedPrs as 'mentioned' and chat.prDetected is emitted. The chat then shows a PR, and the sidebar gets the has-pr chip and the PR list, for a PR the chat never touched. Which PRs a chat shows depends on whether the daemon restarted. The detected PR is persisted (add_detected_prs) and has no removal path.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-adapter-api --test pr_detection_history`

### Sidebar row stays 'working' after a background task ends in an unopened chat: background_task.* is withheld from unsubscribed clients

`wire-types-2-2` · packages/core-rs/crates/mainframe-types/src/events/scope.rs:19-21 (BackgroundTaskStarted/Updated/Ended are chat-scoped, not global); bridge in packages/core-rs/crates/mainframe-server/src/wiring/events.rs:13-21; displayStatus depends on live tasks in…

fanout sends background_task.ended only to clients subscribed to A. Nobody is subscribed once A is not open, and no ChatUpdated is emitted when a task ends. The enriched displayStatus (shared.rs:28-34) changes on the daemon side, but the sidebar keeps 'working' until an unrelated global event (some other chat.updated or chat.created) triggers a full reload. On a quiet daemon that can be indefinite. The mirror case also exists: a background task starting on an unopened, idle chat leaves its row idle.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-server --test integration ws_integration::background_task`

## Verified: UI, client-core and Tauri shell, high (4)

### Agent steps inside retry, loop or parallel blocks are never given the automation's project and run in an arbitrary project

`ui-auto-editor-1` · packages/ui/src/features/automations/editor/stamp-agent-project-id.ts:15-31 (stampAgentProjectId) and :40-53 (stepsNeedProject)

The switch handles only ask_agent, if and repeat. `default: return step` leaves loop, retry and parallel bodies untouched, so the nested step goes on the wire with no projectId (or with a stale one). At run time `engine/agent.rs:242` passes `step.project_id` through, and `automations_deps/agent.rs:46-60` `resolve_project_id` falls back to the first project in `projects.list()`. The agent chat and worktree are created in an unrelated project. stepsNeedProject has the same gap, so a global ('All projects')…

Second review: confirmed high (ordinary use). In the automation editor, the user uses the built-in "Add structure" menu (verb-meta.ts:180 lists retry, loop and parallel) to add a Retry, Loop or Parallel block, puts an "Ask agent" step inside it, then saves and runs. The same applies with "All projects": Save is not blocked, because stepsNeedProject never looks inside those blocks. The nested agent step is saved with no projectId, or keeps a stale one. The daemon then starts the agent chat, plus a worktree if the step asks for one, in whichever project was opened most recently (projects.list orders by last_opened_at DESC), so it can edit an unrelated repository and the user has to find and undo those edits by hand.

Test: `cd packages/ui && pnpm exec vitest run src/features/automations/editor/__tests__/stamp-agent-project-id.r2-ui-auto-editor-1.test.ts`

### Delete Worktree / New Session on Worktree picks the wrong worktree when two linked worktrees share a directory basename

`ui-git-review-1` · packages/ui/src/features/git/worktree-resolve.ts:23-26 (called from use-worktree-actions.ts:39-45 and use-worktree-session.ts:21-29)

The daemon reports each branch's worktree as its basename only (mainframe-git branches.rs:91-101, which also dedups dir_names). resolveWorktree returns the first entry whose basename matches and never compares branchName, even though the row passes it. With a collision it picks branch A's path. Delete then calls deleteWorktree(A path, branchName B), and the daemon runs `git worktree remove --force` on A's directory (mainframe-services worktree.rs:231-251), which discards A's uncommitted work. `git branch -D B`…

Second review: confirmed high (unusual setup). The project needs two linked worktrees that are on branches and whose folders have the same name. Codex app worktrees (~/.codex/worktrees/<id>/<repo>) look like that once a branch is created in them, and Mainframe's own `.worktrees/<slug>` worktrees never do. The user opens the branch menu, picks Delete Worktree (or New Session on Worktree) on the second branch and confirms a dialog that names the correct branch. The daemon runs `git worktree remove --force` on the other checkout and wipes its uncommitted and untracked files, which cannot be recovered. Commits on that branch survive: the follow-up `git branch -D` targets the requested branch, which is still checked out elsewhere, so it fails. New Session puts a chat with branch B into A's checkout, where it edits the wrong tree.

Test: `cd packages/ui && pnpm exec vitest run src/features/git/__tests__/worktree-resolve.r2-ui-git-review-1.test.ts`

### "Quote in reply" in a workspace tab moves the column chat's draft into the tab's chat and clears it

`ui-messages-2-1` · packages/ui/src/features/chat/messages/use-quote-message.ts:23-25

threadId is B: ChatTabBody rebinds threadListItem to the tab's item, and SideChatScope supplies sideChatId. But the composer is reached through `aui.threads.thread('main').composer()`. The tab's `<AuiProvider extends={aui} config={config}>` overrides only `thread` (and `threadListItem`), not `threads`, so this resolves to the root thread list's main thread, which is chat A in the column. append(B, {quote, liveText: <A's draft>}) runs appendQuote. Because liveText is not blank, A's draft becomes a committed…

Second review: confirmed high (ordinary use). The user has unsent text in the chat column's composer and opens a side chat, fork or delegated-task tab in the workspace. They pick More, then "Quote in reply", on a message in that tab. Both the More menu and side chat/fork tabs ship on by default, and only the embed build avoids this path. The column chat's draft is removed from its own composer and placed in the tab's chat as a committed segment, so the next message in that other chat carries it. The user can only recover by spotting the stray text in the tab's composer and moving it back by hand, and the tab's own typed text is never committed ahead of the quote.

Test: `cd packages/ui && pnpm exec vitest run src/features/chat/messages/__tests__/quote-in-reply.r2-ui-messages-2-1.test.tsx`

### Editor buffer cache is keyed only by relative path, so one worktree's unsaved edits open and save into another's file

`ui-store-1` · packages/ui/src/features/editor/EditorTab.tsx:112 (cache hit), :183 (setBuffer), :198 (save); store keyed in packages/ui/src/store/editor.ts:99-117; key produced in packages/ui/src/store/intent-subscriber.ts:113-114 (toFileRef(...).relative)

Every buffer key is the base-relative path, which file-ref.ts:22 says is 'the canonical key used for tabs + editor buffers'. The cache is a global, unscoped Map. Tabs are scoped (each tab carries a scopeKey and filterRunByScope hides other scopes), but buffers are not. W2's editor shows W1's dirty content, and a save overwrites W2's file on disk: silent cross-worktree corruption of user work. Also, isDirty (EditorTab.tsx:61) and use-file-watch-reload.ts:73 read the other scope's dirty flag, so a disk change in W2…

Second review: confirmed high (ordinary use). In the desktop app, the user edits a file in one chat without saving, switches to a chat in another worktree or project, and opens a file at the same relative path there (README.md, package.json, or the same source file). The editor shows the first chat's unsaved text as if it were this file, and Cmd+S writes it into the second worktree. The second worktree's file is overwritten with the first chat's text, which wipes any differences on that branch. Only git can bring them back, and only if they were committed. The first chat's edits never reach their own worktree, because the save marks the shared buffer clean and closing the tab then deletes it.

Test: `cd packages/ui && pnpm exec vitest run src/features/editor/__tests__/EditorTab.r2-ui-store-1.test.tsx`

## Verified: UI, client-core and Tauri shell, medium (98)

### A run_command or ado.create_item step left on the default 'Run in' or 'Type' select is saved without runIn or type, so the step fails at run time

`auto-actions.p2-1` · packages/ui/src/features/automations/steps/AutoForm.tsx:69 (Select shows options[0] but never writes it); consumed at packages/core-rs/crates/mainframe-automations/src/actions/run_command.rs:57-59 (run_in: RunIn, not Option, no serde default) and…

params has no runIn (or type) key. build_action_input (engine/run_action_verb.rs:138-146) forwards only the keys that exist, and parse_input fails the step with "invalid input for 'run_command': missing field `runIn`" (for ADO, missing field `type`). Nothing catches it before the run: domain/validate.rs:211-214 checks only that action_id is not empty, and nothing on the server checks params against params_schema.required.

Test: `cd packages/ui && pnpm exec vitest run src/features/automations/steps/__tests__/AutoForm.r2-auto-actions.p2-1.test.tsx`

### Every http.request step shares one credential label, 'HTTP request'. A new step shows as connected but runs without auth

`auto-actions.p3-1` · packages/ui/src/features/automations/steps/ActionConfig.tsx:101 (service = credentialLabelHint ?? action.title); CredentialConnect.tsx:38 (connected = global label list contains service, step.credential ignored);…

After step 2, the bar step runs with no Authorization header: run_action_verb finds credential None and hint None, so creds is None, and the endpoint answers 401. The UI said it was connected. After step 3, automation 1's foo calls send token U, which was meant for api.bar, as a Bearer token: a credential reaches the wrong endpoint. Between the delete and the re-paste, automation 1 fails with credential 'HTTP request' not found.

Test: `cd packages/ui && pnpm exec vitest run src/features/automations/steps/__tests__/ActionConfig.r2-auto-actions.p3-1.test.tsx`

### disconnect() during an in-flight auto-reconnect is undone: the client schedules another reconnect and comes back to life

`client-core-1-1` · packages/client-core/src/acp-client.ts:296 (scheduleReconnect catch), :288 (no manuallyClosed check), :103 (ensureConnected clears manuallyClosed)

The rejection reaches `.catch(() => this.scheduleReconnect())`. scheduleReconnect never checks manuallyClosed, and disconnect() already cancelled the old timer (it was null), so a new timer is armed. When it fires, ensureConnected() sets manuallyClosed=false, connects through deps.url() and installs the connection and watchdog. On desktop deps.url() is defaultUrl() and reads getActiveDaemon() at call time, so the orphan connects to the new daemon. The client is no longer in the registry, it reconnects forever…

Test: `cd packages/client-core && pnpm exec vitest run tests/acp-client-disconnect-reconnect.r2-client-core-1-1.test.ts`

### Heartbeat silence never replaces a wedged /acp socket, so the client stays connected and every resume or prompt times out after 30 s

`client-core-1-2` · packages/client-core/src/acp-heartbeat-watchdog.ts:38-46 with packages/client-core/src/acp-client.ts:272-278

onGap only calls the gap listeners. AcpSessionAttachment.resumeFromGap (packages/ui/src/features/chat/controller/acp-session-attachment.ts:146-163) sends session/resume over the same wedged RpcConnection. The request times out after REQUEST_DEADLINE_MS (30 s) and the failure is only logged. Nothing calls connection.close() or scheduleReconnect, so `connected` stays true. prompt() keeps writing into the dead socket and each send fails after 30 s with 'request timed out'. This repeats until the OS tears down the…

Test: `cd packages/client-core && pnpm exec vitest run tests/acp-client-silence.r2-client-core-1-2.test.ts`

### A window refresh that finishes during a jump cancels the jump, and the jump reports the message as missing

`client-core-1.p2-1` · packages/client-core/src/controller/acp-history-around.ts:116 (open() epoch check after trimLive) with :233 (refresh() bumps epoch); the trigger is packages/ui/src/features/chat/controller/acp-chat-controller.ts:291-292 (run.stopped calls resnapshot)

open(B) returns false and the window shows A. AroundWindow.open's doc says false means 'the daemon does not know the item'. locateSource (packages/ui/src/features/session-panel/activity-source.ts:84-91) finds that historyGeneration (aroundGeneration) has not changed, because a refresh never bumps it, so the jump resolves to 'missing'. The UI then treats a message that exists as not in the history. The live window has also been trimmed. The workaround is to click again.

Test: `cd packages/client-core && pnpm exec vitest run tests/controller/acp-history-around.r2-client-core-1.p2-1.test.ts`

### Mobile sends its push token only on cold start and the daemon keeps it only in memory, so pushes stop after pairing, a server switch or a daemon restart

`mobile-1-1` · packages/mobile/app/_layout.tsx:49-53 (only caller of registerForPushNotifications); packages/core-rs/crates/mainframe-services/src/push/push_service.rs:123-128 (in-memory HashMap)

registerForPushNotifications runs only inside the boot effect of ConnectedLayout, and only when a token and URL already exist at launch. welcome.tsx, AddServerSheet, RepairSheet, switchServer and useAppInit's reconnect handler never call it. register_push stores the token in PushService.devices, a HashMap with no persistence or reload. So a newly paired device, a restarted daemon or a newly added server gets no pushes until the user kills and relaunches the app with that server active.

Test: `cd packages/mobile && pnpm exec vitest run lib/__tests__/push-reregister.r2-mobile-1-1.test.ts`

### Removing the active server leaves its socket open and its chats listed, and sets no server active while others are still paired

`mobile-1-2` · packages/mobile/components/daemon/RemoveConfirm.tsx:18 (wired from app/(tabs)/sessions/index.tsx:207-210); packages/mobile/store/servers.ts removeServer sets activeId null; packages/mobile/lib/auth.ts:126-132

removeServer only drops the entry, sets activeId to null and clears the token. daemonClient is not disconnected: its DaemonWsClient and socket stay open, and its events keep reaching routeEvent and the chats store. The chats and projects stores keep A's data, so the Sessions list still shows A's sessions. Every HTTP call now throws 'No active server configured'. DaemonOverlays shows no overlay because `!active` makes it return only the switcher. After a cold start, _layout's getAuthToken() returns null because…

Test: `cd packages/mobile && pnpm exec vitest run components/daemon/__tests__/RemoveConfirm.r2-mobile-1-2.test.tsx`

### Tapping a push notification opens the chat id on whichever server is active, not the server that sent it

`mobile-1-3` · packages/mobile/lib/notifications.ts:69-79

The handler reads only chatId/taskChatId and calls router.push(`/chat/${chatId}`) against the active server B. That chat does not exist in B's store or daemon, so the transcript opens empty or fails, the user cannot answer the permission, and nothing says the prompt is on another server.

Test: `cd packages/mobile && pnpm exec vitest run lib/__tests__/notifications.r2-mobile-1-3.test.ts`

### Sandbox header Refresh reloads the last-mounted preview page, not the visible one, when a project has several preview configs

`mobile-1-4` · packages/mobile/app/sandbox.tsx:23,103-105,201-206; packages/mobile/components/sandbox/PreviewPage.tsx:108-118

Every PreviewPage gets the same previewRefreshRef and sets refreshRef.current = handleRefresh in an effect. handleRefresh is a stable useCallback([]), so the effect runs once per page at mount and the last mounted page ('docs') wins. PagerView mounts all children. Refresh therefore bumps the webViewKey of the off-screen page, and the visible page never reloads. Unmount cleanup sets the ref to null, which can disable Refresh entirely.

Test: `cd packages/mobile && pnpm exec vitest run components/sandbox/__tests__/PreviewPage.r2-mobile-1-4.test.tsx`

### Tapping a push notification while the app is killed opens the Sessions list, not the chat

`mobile-1.p2-1` · packages/mobile/lib/notifications.ts:67-79 (only handler); packages/mobile/app/_layout.tsx:44-59 (registers it inside a mount effect, and renders null until `ready`)

The app opens on /(tabs)/sessions (app/index.tsx redirect). The tap's chat id is never read. setupNotificationHandlers only subscribes with addNotificationResponseReceivedListener. On iOS, expo-notifications' EmitterModule receives the launch response in OnCreate, through NotificationCenterManager.addDelegate replaying its pending responses. That is before any JS listener exists, so sendEvent drops the event, and only `lastResponse` keeps it…

Test: `cd packages/mobile && pnpm exec vitest run lib/__tests__/notifications.r2-mobile-1.p2-1.test.ts`

### Mobile Sandbox shows 'Loading launch configurations...' forever when a project has no configs or the fetch fails

`mobile-1.p2-2` · packages/mobile/app/sandbox.tsx:68-89,183-217

launchConfigs stays [], so sortedConfigs.length === 0 and the page renders 'Loading launch configurations...' with no end. The auto-open effect (lines 85-89) runs only when launchConfigs.length > 0, so the sheet with the real empty state never opens by itself. A fetch error is only console.warn'd (line 72), so the same spinner text stays up for a network or 500 error. Workaround: tap the Run tab to open the sheet by hand.

Test: `cd packages/mobile && pnpm exec vitest run app/sandbox.r2-mobile-1.p2-2.test.tsx`

### Rename Session sheet resets the typed title whenever the chat gets a daemon update

`mobile-2-2` · packages/mobile/components/sessions/RenameSessionSheet.tsx:18-20

The effect `if (visible && chat) setTitle(chat.title ?? '')` depends on the `chat` object. sessions/index.tsx:145-147 recomputes renameSessionChat from `chats`, and every updateChat or applyChatSnapshot rebuilds the chat object (store/chats.ts:93-96, `{ ...c, ...update }`). So each daemon update to that chat writes the old title back into the input and the user's edit is lost. Save then sends the old title, which renameSession skips as unchanged.

Test: `cd packages/mobile && pnpm exec vitest run components/sessions/__tests__/RenameSessionSheet.r2-mobile-2-2.test.tsx`

### Editing a queued message on mobile destroys the unsent composer draft

`mobile-2-3` · packages/mobile/components/chat/embed/EmbeddedComposer.tsx:40-44 together with packages/mobile/components/chat/Composer.tsx:115-121

Edit calls setPrefill(row.content), and Composer's prefill effect runs setText(prefillText), replacing whatever the user typed. Nothing stashes or restores it. Saving the edit then clears the text (Composer.tsx:158). Cancelling (onCancelEdit = setEditing(null)) leaves the queued message's text in the composer instead of the draft, and pressing Send then sends a duplicate of the queued message. Either way the typed draft is gone.

Test: `cd packages/mobile && pnpm exec vitest run components/chat/embed/EmbeddedComposer.r2-mobile-2-3.test.tsx`

### Sandbox console stops auto-scrolling to new output once a config has logged 501 lines

`mobile-2.p2-1` · packages/mobile/components/sandbox/ConsolePage.tsx:47-51 and packages/mobile/components/sandbox/ConsoleSheet.tsx:60-64 (with the cap in packages/mobile/store/sandbox.ts:41)

appendLog stores `[...current.slice(-500), entry]`, so a config's array stays at exactly 501 entries once it is full. Both auto-scroll effects depend only on `logs.length` (ConsolePage `[logs.length]`, ConsoleSheet `[visible, logs.length]`). The length stops changing, so scrollToEnd never fires again. New lines are appended below the view, and the visible window shows stale output, which looks like a quiet or hung process. The user has to scroll down by hand every time.

Test: `cd packages/mobile && pnpm exec vitest run components/sandbox/__tests__/ConsolePage.r2-mobile-2.p2-1.test.tsx`

### Add server sheet duplicates a host that is already paired

`mobile-2.p2-2` · packages/mobile/components/daemon/AddServerSheet.tsx:101 (calls store/servers.ts:62-67 addServer)

handlePair always calls `useServersStore.getState().addServer({label, host: url})`. addServer always adds a new random-UUID entry and never checks the host. The switcher then lists two rows for the same daemon with the same label. The new token is stored only under the new id, so the old entry keeps the stale token: it shows 'Re-pair needed' or 'Offline' when picked. Push and per-server status are split between two ids for one daemon.

Test: `cd packages/mobile && pnpm exec vitest run components/daemon/__tests__/AddServerSheet.r2-mobile-2.p2-2.test.tsx`

### The mobile composer's slash and @ picker keeps the first adapter's and project's skills and agents after a provider or project change

`mobile-3-3` · packages/mobile/hooks/useContextPicker.ts:79-95 (fetchedRef guard)

fetchedRef.current is true after the first fetch, so the effect returns early when adapterId or projectPath changes. The picker still lists Claude skills. parseCommandMetadata gets {name, source:'claude'} from resolveCommand, and the daemon dispatches it through session.send_command to the Codex session (mainframe-chat/src/chat_manager/send/command.rs:42), invoking a skill the provider does not have. In the draft, changing project also keeps the old project's agents and skills.

Test: `cd packages/mobile && pnpm exec vitest run hooks/__tests__/useContextPicker.r2-mobile-3-3.test.tsx`

### A failed send drops chat references, so the retry sends a bare @label with no transcript line

`mobile-3-4` · packages/mobile/hooks/useContextPicker.ts:275-283 (refs.clear()), called at packages/mobile/components/chat/Composer.tsx:155

expandSessionReferences ran refs.clear() before the failing await. On retry refs.size is 0, so the draft goes out unchanged: the agent gets '@Fix login bug' as plain text and no transcript path. In the draft-chat path, extractMentions then registers '@Fix' as an agent mention (send-draft-prompt.ts:59). The user sees the same text and cannot tell the reference was lost.

Test: `cd packages/mobile && pnpm exec vitest run hooks/__tests__/useContextPicker.r2-mobile-3-4.test.tsx`

### A pending composer quote leaks into a fork opened on top of its source chat, and Back from the fork deletes it

`mobile-3.p2-2` · packages/mobile/store/composer-quote.ts:14-18 (one global quote); packages/mobile/components/chat/Composer.tsx:131-135,155-160

useComposerQuoteStore keeps one quote with no chatId. The cleanup at line 135 runs only when a Composer unmounts or its chatId changes. A pushed screen doesn't unmount P, so the quote carries into the fork, formatQuotedMessage(quote, trimmed) at line 155 puts it in the fork's outgoing message, and the fork's unmount cleanup then wipes P's quote.

Test: `cd packages/mobile && pnpm exec vitest run components/chat/__tests__/Composer.r2-mobile-3.p2-2.test.tsx`

### Clearing a todo's milestone in the edit modal is silently dropped: the milestone stays

`plugins-todos-1` · packages/ui/src/features/tasks/sidebar/use-task-form.ts:70 together with packages/core-rs/crates/mainframe-plugins/src/todos/input.rs:76 and todos/repo.rs:167

The milestone is still "v2". The form sends `milestone: milestone.trim() || undefined`. JSON.stringify drops the undefined key (client-core http.ts:96), so the PATCH body has no milestone. PatchTodo.milestone is Option<String>, and assignments() writes the column only when it is Some. The server also treats an explicit null as "leave as is", and the test tests_mutations.rs:55 patch_null_fields_are_left_untouched pins that. So no PATCH body from the UI can clear a milestone. The save returns 200 and the modal…

Test: `cd packages/ui && pnpm exec vitest run src/features/tasks/sidebar/__tests__/use-task-form.r2-plugins-todos-1.test.ts`

### A failed update download leaves the rail stuck on 'Downloading… N%' and unclickable

`tauri-shell-2` · packages/app-tauri/src-tauri/src/updater.rs:117-141

updater_download returns Err through `?` and emits no UpdateStatus::Error or other status. The last emitted status is Downloading{percent}, so RailUpdateButton keeps showing 'Downloading the update… N%' with aria-disabled. Its click handler ignores the 'downloading' state, and `void host.updates.download()` drops the rejection. Only the next scheduled check, up to 4 h later, or a manual menu check clears it.

Test: `cd packages/ui && pnpm exec vitest run src/layout/__tests__/RailUpdateButton.r2-tauri-shell-2.test.tsx`

### Producers inside retry, loop or parallel bodies never get an outputName, so inserting a step silently retargets existing $agent_result refs

`ui-auto-editor-2` · packages/types/src/automation-domain/output-name.ts:52-62 (eachStep), 174-192 (mintWalk), 210-222 (stampStep); reached from packages/ui/src/features/automations/editor/definition-actions.ts:71 and draft.ts:36

mintWalk, stampStep and reservedNames recurse only into `if` and `repeat`, so A never receives an outputName. buildVariableNamespace then falls back to position-ordered suffixing over scopeAt's list, which does walk loop, retry and parallel bodies. After the insert B takes the bare `agent_result` and A becomes `agent_result_2`. N's text '$agent_result' now resolves to B, validate sees nothing wrong, and definitionTextToRefs (chip-text-convert.ts) saves a structural token pointing at B. The automation then reports…

Test: `cd packages/ui && pnpm exec vitest run src/features/automations/editor/__tests__/output-name.r2-ui-auto-editor-2.test.ts`

No write-up file: the prover hung while cleaning up, and the patch was saved by hand.

### Renaming a set-value step inside a retry, loop or parallel body does not rewrite its $name references

`ui-auto-editor-3` · packages/ui/src/features/automations/editor/definition-actions.ts:16-26 (setValueNames)

setValueNames collects set_variable names only from top level, `if` arms and `repeat` bodies. A step inside loop, retry or parallel is missing from both maps, so applyVariableRenames never sees the rename and the Notify text stays '$headline'. That ref no longer resolves: textToRefs leaves it as literal text on save, and the run prints '$headline' literally. The clash guard has the same gap: variableNamesInDefinition (types output-name.ts eachStep) skips those bodies, so renaming a top-level value onto a name…

Test: `cd packages/ui && pnpm exec vitest run src/features/automations/editor/__tests__/definition-actions.r2-ui-auto-editor-3.test.ts`

### A choice condition shows its first option but saves no value, so 'is' never matches and 'is not' always matches

`ui-auto-editor.p2-1` · packages/ui/src/features/automations/editor/ConditionRow.tsx:184-187 (choice Select value fallback); value omitted at ConditionRow.tsx:153 (handleTokenPick) and IfBody.tsx:50 / LoopBody.tsx:50 (addCondition)

The saved ConditionRow has no `value`. The daemon's value_string(None) returns the sentinel "\u0000unset\u0000" (core-rs/crates/mainframe-automations/src/tokens/compare.rs:73-87), so `is` is always false and `is_not` is always true. The run takes the wrong branch while the editor shows 'Approve is Yes' and the footer says 'Looks good'. The same happens when switching from is_one_of back to is, because the array value is kept, the Select falls back to options[0], and the daemon's scalar-only guard returns false.

Test: `cd packages/ui && pnpm exec vitest run src/features/automations/editor/__tests__/ConditionRow.r2-ui-auto-editor.p2-1.test.tsx`

### Finishing GitHub device-flow sign-in reverts step edits made while waiting for approval

`ui-auto-editor.p2-2` · packages/ui/src/features/automations/steps/GithubDeviceConnect.tsx:62-87 (poll/schedulePoll closures call the render-time onChange); chain: ActionConfig.tsx:102 `{...step, credential}` -> Recipe.tsx:91-96 setAt(steps slice) -> AutomationEditor.tsx:255-256…

The captured onChange is ActionConfig's `(credential) => onChange({...step, credential})` with the old `step`, passed through Recipe.setAt with the old `steps` array up to the root. The root updater discards d.definition.steps and writes the stale tree, so params typed during the flow and any other step changes made meanwhile disappear without notice. Name, description and triggers survive.

Test: `cd packages/ui && pnpm exec vitest run src/features/automations/editor/__tests__/AutomationEditor.r2-ui-auto-editor.p2-2.test.tsx`

### Changing the session scope while the automation editor is open repoints the project-scoped pickers to another project

`ui-auto-editor.p2-3` · packages/ui/src/features/automations/AutomationsSurface.tsx:19-22 (re-sets scopeProjectId on every loadProjectId change) vs editor/AutomationEditor.tsx:127-129 (sets it only when the editor's projectId changes); editor/AutomationProjectPicker.tsx:56 (label…

AutomationsSurface's effect runs again and sets scopeProjectId = B. The editor's effect does not run again because projectId did not change. WorktreeMenu's BranchSelect (useProjectBranches) lists B's branches, and skills and file mentions come from B. The automation still saves with project A, so a base branch picked from B's list can be missing in A and the run's worktree creation fails. scopedProjects no longer contains A, so no chip is selected and the picker caption reads 'All projects' while the save target…

Test: `cd packages/ui && pnpm exec vitest run src/features/automations/__tests__/AutomationsSurface.r2-ui-auto-editor.p2-3.test.tsx`

### An Agent step with no adapterId shows the first installed provider, but the daemon runs it on 'claude'

`ui-auto-editor.p2-4` · packages/ui/src/features/automations/steps/agent/resolve-step-adapter.ts:8-10 vs core-rs/crates/mainframe-automations/src/engine/agent.rs:236-238

resolveStepAdapter falls back to adapters.find(installed) ?? adapters[0], but build_request uses `unwrap_or_else(|| "claude")` and model None. The run starts a Claude chat that cannot start, or uses a different model from the one shown. The permission chip shows Codex's modes.

Test: `cd packages/ui && pnpm exec vitest run src/features/automations/steps/agent/__tests__/ModelMenu.r2-ui-auto-editor.p2-4.test.tsx`

### A toast's 'View run' for an automation outside the current single-project scope opens 'This automation couldn't be found'

`ui-auto-rest-1` · packages/ui/src/features/automations/details/AutomationDetails.tsx:30 and :52; packages/ui/src/features/automations/data/use-automations-store.ts:190-200; packages/ui/src/features/automations/data/library-cache.ts:81-89

openHost and openDetails(autoB, runId) run. selectAutomationById finds B in no loaded entry, so AutomationDetails shows 'This automation couldn't be found.' The run is not cached either, because patchRunInCache drops a run whose definition is in no loaded entry. Nothing fetches the automation by id (gateway.getAutomation exists but is never called here). The user cannot reach the run they were told about without changing the scope first.

Test: `cd packages/ui && pnpm exec vitest run src/features/automations/details/__tests__/AutomationDetails.r2-ui-auto-rest-1.test.tsx`

### The Ask me form sends a number answer as a string, so the daemon rejects it

`ui-auto-rest.p2-1` · packages/ui/src/features/automations/run/RunInlineForm.tsx:118-125 and :152-157 (rejected by packages/core-rs/crates/mainframe-automations/src/interactions/form.rs:42)

FieldControl renders <Input type=number> and stores e.target.value, which is a string. handleSubmit copies it as-is into response, so it POSTs {response:{n:"5"}}. validate_form/check_type returns "'n' must be a number". The route answers 400 and the UI shows the 'Could not submit the answer' toast. When the field is required (the default, see the next candidate), nothing can be sent that passes, so the run stays waiting until it is cancelled.

Second review: moved from high to medium (ordinary use). In the desktop automation editor the user adds an Ask me step with a Number field (FormFieldRow.tsx offers 'number'), runs the automation, types a number into the inline form in the run trace and presses Submit. The UI sends "5" as a string through http-gateway to POST /automation-interactions/:id/respond, form.rs check_type rejects it with "'n' must be a number", and the user sees the "Could not submit the answer"… No number field typed into the form is ever accepted, so a run paused on a required number field can't continue from the UI and stays waiting until the user cancels it. Nothing that already exists is corrupted or lost, the error toast is shown clearly, and the user can cancel and switch the field to text (or make it optional), so this is a broken feature with a workaround, not lost work.

Test: `cd packages/ui && pnpm exec vitest run src/features/automations/run/__tests__/RunInlineForm.r2-ui-auto-rest.p2-1.test.tsx`

### A form field saved without 'required' is optional in the UI but required by the daemon, so an empty submit is rejected with no hint

`ui-auto-rest.p2-2` · packages/ui/src/features/automations/run/RunInlineForm.tsx:142 and :177 (also steps/AskMeConfig.tsx:31, steps/FormFieldRow.tsx:68; daemon form.rs:26-29)

The UI uses `f.required && isEmpty`, so undefined counts as optional: no *, Submit is enabled, and the empty value is dropped from the response. The daemon's validate_form treats an absent `required` as required ('Tri-state on purpose') and returns 400 "missing required field 'field_1'". The user sees an error toast for a field the editor and the form both showed as optional.

Test: `cd packages/ui && pnpm exec vitest run src/features/automations/run/__tests__/RunInlineForm.r2-ui-auto-rest.p2-2.test.tsx`

### Pending automation interactions are never refetched after a WebSocket reconnect

`ui-auto-rest.p2-3` · packages/ui/src/features/automations/AutomationsRuntime.tsx:17-19 and data/use-automation-events.ts:23-45

loadInteractions runs only once, when AutomationsRuntime mounts. Nothing in the automations feature subscribes to daemonWs.subscribeConnection. RunStepRow:78-80 renders RunInlineForm only when a matching pending interaction is in the store, so the waiting step shows no form and the rail shows no badge until a full app restart, and the run cannot be answered from the UI. Runs that finished during the gap stay 'running' in the sidebar row and RunsColumn until something remounts the list and triggers loadLibrary.

Test: `cd packages/ui && pnpm exec vitest run src/features/automations/__tests__/AutomationsRuntime.r2-ui-auto-rest.p2-3.test.tsx`

### A daemon switch keeps the automations stores, so Details can keep showing daemon A's automation and send its actions to daemon B

`ui-auto-rest.p2-5` · packages/ui/src/features/daemon/reset-daemon-scoped-stores.ts:35-91 (no automations reset); data/use-automations-nav.ts, data/library-cache.ts:101-107

useAutomationsNav keeps detailsAutomationId = Q, and useAutomationsStore keeps A's library entries. Session filters reset to 'all', so only the 'all' entry is refetched. A's 'X' entry survives, and selectAutomationById searches every entry, so Details still shows Q with A's runs. Run now, toggle and delete go to B's REST API with A's ids and fail with 404 toasts. While B's 'all' load is in flight, or if it fails, the sidebar also lists A's automations, because loadLibrary keeps the prior rows.

Test: `cd packages/ui && pnpm exec vitest run src/features/daemon/__tests__/reset-daemon-scoped-stores.r2-ui-auto-rest.p2-5.test.ts`

### Unsaved automation editor draft is reset when the user leaves the Automations rail and comes back

`ui-auto-rest.p3-1` · packages/ui/src/app/AppShell.tsx:82-87 (MainSurface unmounts AutomationsSurface when the view is not 'automations'); packages/ui/src/features/automations/editor/AutomationEditor.tsx:93-98 (draft held only in useState);…

Path A: useAutomationsNav keeps editorTarget, so the editor remounts in the same 'new' or 'edit' mode, but its useState initializer reseeds from EMPTY_DRAFT, or from the saved definition or the Describe draft. Every unsaved edit is gone, with no prompt and no indication. Path B: openDetails nulls editorTarget, the editor unmounts and the edits are lost with no prompt.

Test: `cd packages/ui && pnpm exec vitest run src/features/automations/__tests__/AutomationsView.r2-ui-auto-rest.p3-1.test.tsx`

### Run now / Run again overwrites a WS-delivered 'waiting' run status with the stale 'running' 202 body

`ui-auto-rest.p3-3` · packages/ui/src/features/automations/data/use-automations-store.ts:152-162 (the guard protects only terminal statuses); callers details/DetailsHeaderActions.tsx:62-63 and run/RunTrace.tsx:71-72

patchRun replaces 'waiting' with 'running' because only the terminal-to-non-terminal transition is guarded. A paused run emits no further run.updated until someone answers, so the details header shows '· running', and the runs column and sidebar row status show a spinner and 'Running' instead of waiting, indefinitely.

Test: `cd packages/ui && pnpm exec vitest run src/features/automations/details/__tests__/DetailsHeaderActions.r2-ui-auto-rest.p3-3.test.tsx`

### Cmd+K, Cmd+Shift+R, Cmd+B and the title-bar Search button do nothing outside the Chats view

`ui-components-2-1` · packages/ui/src/layout/SurfaceHost.tsx:58 (subscribeToFileIntents mounted only inside SurfaceHost); packages/ui/src/app/use-app-shortcut-actions.ts:18-21; packages/ui/src/store/intent-subscriber.ts:172-195; packages/ui/src/layout/TitleBarActions.tsx:18

Each action only emits a surface intent (open-search-palette, open-review, toggle-sidebar). The one subscriber that turns these into setPaletteOpen, setReviewOpen and toggleSidebar is subscribeToFileIntents, and only SurfaceHost's useSurfaceIntents subscribes it (SurfaceHost.tsx:58). With SurfaceHost unmounted, emitSurfaceIntent iterates an empty listener set and the press is silently lost. Workaround: go back to Chats first.

Test: `cd packages/ui && pnpm exec vitest run src/app/__tests__/app-shortcut-actions.r2-ui-components-2-1.test.tsx`

### Un-splitting a workspace pane kills hidden terminals from another scope

`ui-components-2-2` · packages/ui/src/layout/WorkspaceTabStrip.tsx:27 calls the global closePane(pane.id); packages/ui/src/store/layout.ts:211-219 (killAndDisposeCachedTerminals(tabIdsInPane(run, paneId, 'terminal')) with no scope filter)

closePane takes the global pane id and kills and disposes every terminal in that pane, hidden other-scope terminals included. It also releases their URL tunnels. The user ends a running shell or process they never saw.

Test: `cd packages/ui && pnpm exec vitest run src/store/__tests__/layout.closepane-scope.r2-ui-components-2-2.test.ts`

### Toolbar changes made on a draft while its first send is creating the chat are silently dropped

`ui-composer-1-1` · packages/ui/src/features/chat/composer/config-toolbar/use-composer-tuning.ts:87-89, 212-220 (draftMode setters -> patchDraftConfig); discarded at packages/ui/src/features/sessions/runtime/new-thread-coordinator.ts:95-104 (snapshot) and :88 (clearDraftConfig)

During the window realChat is null and the draft config still exists, so useComposerTuning stays in draftMode. Every setter writes patchDraftConfig, which updates the stored draft, so the toolbar shows and announces the new value. createChat already used the frozen workflow.cfg (permissionMode, model, adapterId) and applyDraftTuning uses it for effort and plan. clearDraftConfig then deletes the edited draft. The chat runs its first turn in the old mode: Unattended in the step-down case, though the user was told…

Test: `cd packages/ui && pnpm exec vitest run src/features/sessions/runtime/__tests__/new-thread-coordinator.r2-ui-composer-1-1.test.ts`

### New-worktree branch field saves the last valid prefix of an invalid name, so the worktree is created on a branch the user never chose

`ui-composer-2.p2-1` · packages/ui/src/features/chat/composer/strips/DraftBranchPicker.tsx:143-146 (NewBranchName onChange), with :335 (set({...env, branchName})) and sessions/runtime/new-thread-creation-settings.ts:36-40 (applyPendingWorktree)

onChange calls patchDraftConfig on every keystroke whose text is valid. Typing 'f','fi','fix' commits each one, and 'fix ' and everything after it is refused, so pendingWorktree.branchName ends as 'fix'. The trigger label only shows 'New worktree from <base>', and NewBranchName unmounts when the popover closes, so the error disappears. Reopening shows 'fix'. On send, applyPendingWorktree runs `git worktree add -b fix`. If 'fix' already exists as a branch, the add fails and the session runs in the main checkout,…

Test: `cd packages/ui && pnpm exec vitest run src/features/chat/composer/strips/__tests__/DraftBranchPicker.r2-ui-composer-2.p2-1.test.tsx`

### The new-worktree name field in the draft accepts an existing local branch name. `worktree add -b` then fails and the session runs in the main checkout.

`ui-composer-2.p2-2` · packages/ui/src/features/chat/composer/strips/DraftBranchPicker.tsx:130-152 (NewBranchName validates syntax only) and :335; daemon packages/core-rs/crates/mainframe-services/src/workspace/worktree.rs:92-111 (create_worktree always passes -b); UI fallback…

The draft stores branchName 'feat/x'. After the chat is created, applyPendingWorktree calls enableWorktree. The daemon runs `git worktree add -b feat/x ...`, which fails because the branch exists. The UI catches the error, shows a toast that the session continues in the main repository, and the first prompt runs in the user's own checkout, which the user chose a worktree to protect.

Test: `cd packages/ui && pnpm exec vitest run src/features/chat/composer/strips/__tests__/DraftBranchPicker.r2-ui-composer-2.p2-2.test.tsx`

### Dismissing the Add-remote dialog while 'Pairing…' is in flight still adds the daemon and auto-switches to it 800 ms later

`ui-daemon-1` · packages/ui/src/features/daemon/AddRemoteDialog.tsx:212-243 (switch at :236-239); dismissal path :246-250 and DaemonSwitcher.tsx:149-155

handleConfirm keeps going: applyPairing runs registry.add, onDone fires, and the 800 ms timer calls onClose (a no-op by now) and then registry.switchTo(addedId). The app switches to the new daemon with no visible dialog. switchTo runs disposeDaemonSession: the WS is disconnected, controllers are disposed and the cached terminal PTYs are killed (killAndDisposeCachedTerminals). The daemon-scoped stores are reset and the shell remounts. Nothing checks whether the dialog is still open, and the dialog has no cancel…

Test: `cd packages/ui && pnpm exec vitest run src/features/daemon/__tests__/AddRemoteDialog.r2-ui-daemon-1.test.tsx`

### A network failure while pairing shows no error: the dialog quietly goes back to the 'Pair daemon' button

`ui-daemon.p2-1` · packages/ui/src/features/daemon/AddRemoteDialog.tsx:128-132 and :240-241 (sets step1Phase 'unreachable'); packages/ui/src/features/daemon/pairing-steps.tsx:101-183 (Step1Body has no 'unreachable' branch) and :235-265 (FooterStep1 treats it as idle)

handleConfirm sets step1Phase to 'unreachable' through STEP1_PHASE_BY_ERROR.network. Step1Body renders notices only for 'invalid', 'insecure', 'storage' and 'done'. FooterStep1 only checks isConfirming and isDone. So the button label goes from 'Pairing…' back to 'Pair daemon' with no message. The user cannot tell a network failure from a click that did nothing. They may think pairing failed for no reason, or that the code was taken.

Test: `cd packages/ui && pnpm exec vitest run src/features/daemon/__tests__/AddRemoteDialog.r2-ui-daemon.p2-1.test.tsx`

### A jump into the file already open does nothing, and the stale target later moves the cursor

`ui-editor-1` · packages/ui/src/features/editor/CmEditor.tsx:168 (reveal target read only in the mount-only effect); stashed by packages/ui/src/store/intent-subscriber.ts:124-126

cm-lsp-extensions emits open-file with a line. openFileTab finds the active tab (focusExisting: same tab id, so no remount). setRevealTarget stores the target for that path, but only CmEditor's mount effect calls consumeRevealTarget, so nothing moves. The target stays in the store. File tabs mount only while active (WorkspaceSurface.tsx:89), so the next time the user returns to that tab, the old target is consumed and the cursor jumps there instead of the saved position being restored.

Test: `cd packages/ui && pnpm exec vitest run src/features/editor/__tests__/CmEditor.r2-ui-editor-1.test.tsx`

### Typing during a save's round trip is lost: save success resets the buffer to the saved snapshot

`ui-editor-2` · packages/ui/src/features/editor/EditorTab.tsx:198-201 (setBuffer(path, value, false) with the value captured at Cmd+S)

The save's .then calls setBuffer(path, 'abc', false). Markdown/HTML: liveBufferValue becomes 'abc', CmEditor's value effect runs applyValueUpdate(view, 'abc') with the externalValueUpdate annotation, so 'd' disappears from the editor and onChange never fires. Plain code: the buffer reads clean 'abc' while the view shows 'abcd', and the chip says saved. The watcher echo then finds a clean buffer (use-file-watch-reload.ts:73-82) and applies the disk content 'abc' to the view, which wipes 'd'. Closing the tab first…

Second review: moved from high to medium (ordinary use). In the desktop editor, a user presses Cmd+S and keeps typing before the save request to the daemon comes back. Any editable project file can hit this, and no flag or setting is needed. EditorTab.tsx:194-209 marks the buffer clean using the text captured at the moment Cmd+S was pressed. Only the characters typed while the save was in flight are lost. In Markdown Source mode and in HTML files they disappear from the editor at once, through the value prop and CmEditor's sync effect. In other code files they stay on screen while the store says the file is saved, and the next disk-change reload can then remove them. The user can retype them if they notice, and the file on disk still holds everything…

Test: `cd packages/ui && pnpm exec vitest run src/features/editor/__tests__/EditorTab.r2-ui-editor-2.test.tsx`

### The watcher echo of your own save is treated as an external change: a false conflict banner, or silent loss of edits typed during the save

`ui-editor-3` · packages/ui/src/features/editor/use-file-watch-reload.ts:68-77

The daemon broadcasts file:changed for the app's own write. The hook refetches, finds the buffer dirty again from the new keystrokes and sets diskConflict, so the 'File changed on disk' banner appears. Clicking Reload (the first action) replaces the buffer and view with the saved snapshot and loses the keystrokes typed after the save.

Test: `cd packages/ui && pnpm exec vitest run src/features/editor/__tests__/EditorTab.r2-ui-editor-3.test.tsx`

### Cancelling an inline review comment keeps its text, the next Submit review sends it, and the comment cannot be deleted

`ui-editor-4` · packages/ui/src/features/editor/inline-comments/InlineCommentWidget.tsx:61-62 (onDelete voided, no delete control) and use-comment-gutter.tsx:209 (Cancel maps to closePortal only)

Cancel only closes the portal. The note stays in the model and its draft stays in the drafts map. buildItem (use-review-actions.ts:42-44) prefers the draft, so the review sent to the agent includes 'ignore this' for A. The widget renders no delete button (onDelete is voided), so the user's only way to remove a note is to send it.

Test: `cd packages/ui && pnpm exec vitest run src/features/editor/inline-comments/__tests__/use-comment-gutter.r2-ui-editor-4.test.tsx`

### The LSP server keeps the first opened text because no didChange is ever sent, so hover, definition and references go stale after edits or agent rewrites

`ui-editor-5` · packages/ui/src/features/editor/use-lsp-document.ts:82-90 (didOpen version 1 only); dedup in packages/ui/src/lib/lsp/lsp-client.ts:417-418

Positions come from the live CM document, but the server's copy is the didOpen text. For an open document the server ignores the disk, so go-to-definition and hover hit the wrong token, references are shifted and diagnostics are stale. Reopening the tab does not help: openedUris dedups per URI until the client is disposed.

Test: `cd packages/ui && pnpm exec vitest run src/lib/lsp/__tests__/lsp-client.r2-ui-editor-5.test.ts`

### Typed inline review notes on a file tab disappear when you switch tabs, because inactive file tabs unmount and the notes exist only in component state

`ui-editor.p2-1` · packages/ui/src/layout/surfaces/WorkspaceSurface.tsx:96 (`if (!active) return null` for file tabs) together with packages/ui/src/features/editor/inline-comments/use-inline-comments.ts:50 and use-file-notes.ts:44 (notes and drafts held in useState inside…

WorkspaceTabBody returns null for any inactive file tab, so EditorTab and its notes model unmount. useInlineComments/useFileNotes keep notes and drafts only in React state, with no store, persistence or confirm prompt. Returning to the tab remounts with an empty model: every typed note is gone with no warning. The same happens for Markdown/HTML Preview-mode notes (useFileTabNotes in MarkdownEditorTab/HtmlEditorTab) and DiffTab notes.

Test: `cd packages/ui && pnpm exec vitest run src/layout/surfaces/__tests__/WorkspaceSurface.r2-ui-editor.p2-1.test.tsx`

### Code and diff editor review cites stale line numbers after edits above a note (anchor moves, model startLine/endLine do not)

`ui-editor.p2-2` · packages/ui/src/features/editor/inline-comments/use-comment-gutter.tsx:80 (useCommentViewSync gets `model: injectedModel`, so write-back is inert for the code/diff editor's own model) and use-comment-view-sync.ts:63-65; the stale values are sent from…

The CM anchor moves to line 60, but the model entry keeps startLine/endLine 50. useReviewActions.buildItem sends note.startLine/endLine, so the agent receives 'File: x.ts / At line 50:' and is pointed at the wrong code. The widget header (lineNumber={comment?.startLine}) also shows 'line 50' while it renders under line 60. Only lifted hosts (markdown/html/CSV/SVG Source mode) get the write-back.

Test: `cd packages/ui && pnpm exec vitest run src/features/editor/inline-comments/__tests__/use-comment-gutter.r2-ui-editor.p2-2.test.tsx`

### The Diff Prev/Next buttons stop working after the Review dialog closes, and with two diffs mounted they drive the wrong one (global MergeView singleton)

`ui-editor.p2-3` · packages/ui/src/features/editor/diff-nav.ts:21-39 (single activeMergeView) and CmDiffEditor.tsx:225 (setActiveMergeView on mount) / :246 (clearActiveMergeView on unmount)

A) activeMergeView is null, so nextChange/prevChange return early and the buttons do nothing until the tab is remounted (switched away and back). B) The click scrolls and moves the selection in the other pane's diff. DiffTab passes the module functions directly (DiffTab.tsx:119-120 onPrev={prevChange} onNext={nextChange}), with no binding to its own MergeView.

Test: `cd packages/ui && pnpm exec vitest run src/features/editor/__tests__/diff-nav-singleton.r2-ui-editor.p2-3.test.tsx`

### Revealing the same file a second time does nothing: the tree doesn't re-expand or scroll

`ui-files-1` · packages/ui/src/features/files/use-file-tree-reveal.ts:19-23 and packages/ui/src/features/files/FileTreeNode.tsx:135-141,188-196

Nothing happens in the tree. showInFileTree sets the store's revealTarget back to the same string. The effect calls setSelection(sameString), which React drops because selection already holds that string. revealPath does not change, so the latch in useRevealFolder (autoExpandedRevealRef === reveal) returns early, and the deps of useRevealRow do not change, so scrollIntoView never runs again.

Test: `cd packages/ui && pnpm exec vitest run src/features/files/__tests__/FileTree.r2-ui-files-1.test.tsx`

### Empty or failed root listing hides the Refresh button, so the tree is stuck until a chat switch

`ui-files-2` · packages/ui/src/features/files/FileTree.tsx:135-143

FileTreeView returns a bare 'Couldn't load files.' or 'No files.' div without FileTreeHeader, so neither the Refresh button nor the panel's close X is rendered. The root fetch effect depends only on [port, projectId, chatId, refreshKey], and only the missing Refresh button bumps refreshKey. The panel stays mounted (collapsible offcanvas), so closing and reopening it does not refetch either. The tree stays stuck until the user switches chat or project.

Test: `cd packages/ui && pnpm exec vitest run src/features/files/__tests__/FileTree.r2-ui-files-2.test.tsx`

### Cmd+P file picker and Find in Path open a result from the previous query when Enter is pressed during the 300 ms debounce

`ui-files.p2-1` · packages/ui/src/features/files/use-file-search.tsx:62-95 (results kept while the new query debounces); packages/ui/src/features/files/FilePickerDialog.tsx:46-49,63,84-88; packages/ui/src/features/files/FindInPathModal.tsx:48,64-90,106-109,142

`useDebounce` holds `debounced` at `foo` for 300 ms. useFileSearch neither clears `results` nor sets `loading` while the query is out of date, and it keeps the old results until the new response lands. cmdk is controlled with `value={selected}`, which still points at `src/foo.ts`, so Enter fires that item's onSelect. That emits `open-file` for the stale match and closes the dialog. FindInPathModal behaves the same way: it keeps the old `results` and `selected` until the new searchContent resolves, so Enter opens…

Test: `cd packages/ui && pnpm exec vitest run src/features/files/__tests__/FilePickerDialog.r2-ui-files.p2-1.test.tsx src/features/files/__tests__/FindInPathModal.r2-ui-files.p2-1.test.tsx`

### ImageViewer stays on 'PNG · Loading…' forever when the image fails to decode

`ui-files.p2-2` · packages/ui/src/features/viewers/ImageViewer.tsx:70-78,143

`meta` is set only in `handleLoad`, and no `onError` is passed to ZoomableImage, even though ZoomableImage accepts and forwards one (ZoomableImage.tsx:25,41). The <img> fires `error`, `meta` stays null, and the footer shows `${EXT} · Loading…` forever above an empty white card. The user sees a viewer that is still loading, not one that failed.

Test: `cd packages/ui && pnpm exec vitest run src/features/viewers/__tests__/ImageViewer.r2-ui-files.p2-2.test.tsx`

### Closing the side-chat tab removes a delegated task's pending permission card from the parent chat

`ui-gates-1` · packages/ui/src/features/chat/gates/DelegatedGateProbes.tsx:70 (unmount cleanup clears a key another mounted probe still owns) and :98 (parent id read from s.threadListItem, not side-chat aware); key defined at…

The side tab's ChatThread also mounts ThreadFooter -> ChatGateMount -> DelegatedGateProbes (ThreadFooter.tsx:58, ChatGateMount.tsx:82, both unconditional). Inside the side tab `threadListItem` is left unbound and resolves to the parent's item, so DesktopDelegatedGateProbes (line 98) computes chatId = M and mounts a second DelegatedGateProbe with parentChatId = M for the same task. Both probes write the same store key `M:T`. When the side tab unmounts, its cleanup (line 70) runs `clear(M, T)` and deletes the…

Test: `cd packages/ui && pnpm exec vitest run src/features/chat/gates/__tests__/DelegatedGateProbes.r2-ui-gates-1.test.tsx`

### A permission that closes while its chat is detached comes back as a live card and hides Stop

`ui-gates-2` · packages/client-core/src/controller/chat-thread-reducer.ts:107-111 (the only removal path for interactions.permissions) with packages/ui/src/features/chat/controller/acp-session-attachment.ts:119-127 (detach drops the listeners and keeps the state) and…

handle_gate_resolved notifies only connections whose remove_gate returns Some (handlers.rs:138-143); M's entry was forgotten at detach, so no gate_resolved is sent, and the client had removed its listener anyway. On resume the daemon redelivers only gates still open, and the client never prunes entries that were not redelivered: state is created once per controller (acp-chat-controller.ts:60) and permission.resolved is dispatched only from handleGateResolved and replyToPermission. The stale entry therefore…

Test: `cd packages/ui && pnpm exec vitest run src/features/chat/controller/__tests__/chat-thread-controller-dormancy.r2-ui-gates-2.test.ts`

### Review modal commits the whole working tree from the Session and Branch scopes

`ui-git-review-2` · packages/ui/src/features/review/ReviewPanel.tsx:126-139, 194-205 (button label in ReviewCommitRail.tsx:107-110)

gitCommit goes to the daemon's commit_all, which runs `git add -A` then commit (mainframe-git commit.rs:46-53). Every uncommitted change is committed, including files never shown in that scope. In Branch scope the button counts already-committed branch files ('Commit 12 files') and stays enabled even when nothing is uncommitted. The 'N files not yet reviewed' warning also counts the wrong set.

Test: `cd packages/ui && pnpm exec vitest run src/features/review/__tests__/ReviewPanel.r2-ui-git-review-2.test.tsx`

### New Branch dialog stays stuck on its spinner after a failed create

`ui-git-review-3` · packages/ui/src/features/git/NewBranchDialog.tsx:83-90 with BranchPopover.tsx:106-115

onCreate is handleCreate, which awaits handleCreateBranch. withBusy catches the error, toasts it and returns false, so onCreate resolves normally and never throws. The dialog's catch never runs, so `creating` stays true. The input, start select, Create and Cancel buttons stay disabled with a spinner until the user dismisses the dialog with Escape or the overlay and opens it again.

Test: `cd packages/ui && pnpm exec vitest run src/features/git/__tests__/BranchPopover.r2-ui-git-review-3.test.tsx`

### A merge or rebase that hits a conflict gives no feedback; the conflict dialog only appears on the next menu open

`ui-git-review-4` · packages/ui/src/features/git/use-branch-actions.ts:161-187 and BranchPopover.tsx:96-101

Selecting the DropdownMenuItem closes the menu (no preventDefault in BranchSubmenu.tsx:189). On status 'conflict', handleMerge and handleRebase show no toast at all. loadBranches then sets conflictFiles, but the effect that opens the conflict dialog requires `open`, which is now false. The repository is left mid-merge or mid-rebase with no message. The conflict dialog only appears the next time the user opens the menu.

Test: `cd packages/ui && pnpm exec vitest run src/features/git/__tests__/BranchPopover.r2-ui-git-review-4.test.tsx`

### Opening the branch menu again shows an empty conflict dialog left from the previous load

`ui-git-review.p2-1` · packages/ui/src/features/git/BranchPopover.tsx:87 and :96-101 (state in use-branch-actions.ts:67-68, 76-92)

`conflictFiles` and `branches.activeOperation` still hold the previous load's values. On the render where `open` turns true, the effect at :96-101 sees `open && hasConflict`, closes the menu and sets conflictOpen=true before the new loadBranches resolves. When the fresh load lands with no conflict, nothing resets `conflictOpen`. The user gets a dialog titled 'Merge / Rebase Conflicts' with no files and an Abort button, which runs `git abort` against the current chat's checkout. The branch menu is unreachable…

Test: `cd packages/ui && pnpm exec vitest run src/features/git/__tests__/BranchPopover.r2-ui-git-review.p2-1.test.tsx`

### 'Create branch "<search>"' opens the New Branch dialog empty and drops the typed name

`ui-git-review.p2-2` · packages/ui/src/features/git/BranchPopover.tsx:182 (label in BranchListView.tsx:96-98; reset in NewBranchDialog.tsx:63-70)

onNewBranch calls setDialog({ kind: 'new-branch' }) and does not pass the search text. NewBranchDialog has no initial-name prop, and its open effect runs setName(''). The dialog opens empty with Create disabled, and the user has to retype the name.

Test: `cd packages/ui && pnpm exec vitest run src/features/git/__tests__/BranchPopover.r2-ui-git-review.p2-2.test.tsx`

### LSP client is cached per project and language, ignoring chatId, so a second chat reuses the first chat's worktree LSP client

`ui-lib-2-1` · packages/ui/src/lib/lsp/lsp-client.ts:145 (makeKey), :205-207 (ensureClient returns early on an existing key), :479-485 (toLspUri uses entry.resolvedBase); callers packages/ui/src/features/editor/use-lsp-document.ts:53 and…

Chat B shares chat A's client. didOpen for B's buffer goes out under A's worktree URI (toLspUri prefixes entry.resolvedBase), so B's text replaces A's file in the server's overlay. Definition URIs point into A's worktree. cm-lsp-extensions.ts:154-159 sends an open-file for that absolute path. intent-subscriber.ts:112 relativizes it against B's bases: with worktrees under the repo it becomes `.worktrees/a/src/y.ts`, a tab in B whose save (saveProjectFile with B's chatId) writes into A's worktree, and otherwise it…

Second review: moved from high to medium (ordinary use). Open a .ts file in the editor of a worktree chat, then open a .ts file in another chat of the same project that runs on the main checkout or on a different worktree. The second editor reuses the first chat's LSP client: hasClient(projectId, language) short-circuits in use-lsp-document.ts:53, ensureClient ignores chatId (lsp-client.ts:145, 205-207), and the daemon also keys servers by project:language (mainframe-lsp… Hover, go-to-definition, references and workspace symbols in the second chat come from the first chat's checkout, so they can show stale or wrong results. Nothing is written or lost: the client sends only didOpen and read-only requests (no didChange, rename or applyEdit). fromLspUri strips the first base, so navigation opens the same relative path in the current chat's own checkout. Reloading the app or switching…

Test: `cd packages/ui && pnpm exec vitest run src/lib/lsp/__tests__/lsp-client.r2-ui-lib-2-1.test.ts`

### didOpen sends languageId 'typescript' for .tsx/.js/.jsx files, so the language server treats TSX as plain TS

`ui-lib-2-2` · packages/ui/src/lib/lsp/lsp-client.ts:455 (preloadDocument uses languageId: language); packages/ui/src/features/editor/use-lsp-document.ts:84-89 (languageId: lspLanguage); mapping at packages/ui/src/lib/lsp/language-detection.ts:7-10

typescript-language-server turns didOpen.languageId into tsserver's scriptKindName (mode2ScriptKind: 'typescript' to TS). A .tsx buffer then opens as ScriptKind TS, JSX does not parse, and hover and go-to-definition inside JSX return nothing or wrong results. .js files open as TS too.

Test: `cd packages/ui && pnpm exec vitest run src/lib/lsp/__tests__/lsp-client.r2-ui-lib-2-2.test.ts`

### In a worktree chat, opening a main-checkout absolute path opens and edits the worktree's file of the same name

`ui-lib-2.p2-1` · packages/ui/src/store/intent-subscriber.ts:112-121 (open-file) and :136-149 (open-diff), via packages/ui/src/lib/files/file-ref.ts:88-96 (project base tried after the worktree base); the load and save happen in…

The worktree's src/a.ts opens, editable, under the name of the clicked file. The hover preview (FileRefLink.tsx:102, FilePreview with path={relative}) shows the worktree file too. A save writes the worktree file, not the one the user clicked. A file that exists only in the main checkout shows 'File not found or unreadable' instead of opening read-only. open-diff and the non-scoped reveal-file (:160) map the path the same way.

Test: `cd packages/ui && pnpm exec vitest run src/store/__tests__/intent-subscriber.r2-ui-lib-2.p2-1.test.ts`

### Fork from a side-chat reply forks the parent session instead of the side chat

`ui-messages-1-1` · packages/ui/src/features/chat/messages/AssistantForkAction.tsx:78-83 (chatId = embeddedChat?.id ?? sessionId, sessionId from s.threadListItem.remoteId); call at :54 via use-fork-chat.ts:43-45

SideChatTabBody nests an AuiProvider that leaves threadListItem unbound. DegradedChatCard.tsx:174-179 documents that s.threadListItem therefore resolves to the PARENT/main item from the extended root. AssistantForkAction reads s.threadListItem.remoteId and activeSessionCustom(s.threadListItem, ...) without consulting useSideChatScope (UserAttachments.tsx:44 and transcript-scope.tsx do consult it). For point.kind==='current' (the newest reply) it calls forkChat(port, <parent id>) with no fromMessageId, so the…

Test: `cd packages/ui && pnpm exec vitest run src/features/chat/messages/__tests__/AssistantForkAction.r2-ui-messages-1-1.test.tsx`

### Pasted-text preview in a delegated task's inline transcript fetches from the parent chat

`ui-messages-1.p2-1` · packages/ui/src/features/chat/messages/UserAttachments.tsx:41-48 (SentPasteTrigger: chatId = useSideChatScope()?.sideChatId ?? threadListItem.remoteId)

SentPasteTrigger takes the chat id from the side-chat scope or from the aui threadListItem.remoteId. Inside TaskChatSteps neither is C: there is no side-chat scope, and remoteId is P (or undefined under the nested ReadonlyThreadProvider). load() calls getAttachment(port, P, id). The daemon stores attachments per chat (routes/attachments.rs serve -> attachments.get(chat_id, id) reads that chat's entity dir), so the call returns 404, or load throws 'Session is unavailable'. PastedTextPreview shows 'Could not load…

Test: `cd packages/ui && pnpm exec vitest run src/features/chat/messages/__tests__/UserAttachments.r2-ui-messages-1.p2-1.test.tsx`

### Reopening a running sub-agent's steps reuses the cached page, so steps streamed while closed are missing

`ui-messages-2.p2-1` · packages/ui/src/features/chat/messages/turn/use-historical-steps.ts:48 (refresh=false while outcome is 'going'), packages/ui/src/features/chat/messages/turn/subagent-history-store.ts:231 (early return on a cached, non-error entry)

useStepsOpen calls load('open', refresh = follows || (outcome !== undefined && outcome !== 'going') = false, preserve = true). loadSubagentPage finds the cached entry and returns at line 231 (`side === 'open' && existing && !existing.error && !refresh`), so nothing is requested. The remounted useStreamedSteps starts empty, so useShownSteps returns mergeLivePreview(saved s1..s4, streamed s8..s10). s5..s7 are missing, with no gap marker or loading line, until the agent's outcome changes and the settle refresh runs.…

Test: `cd packages/ui && pnpm exec vitest run src/features/chat/messages/turn/__tests__/HistoricalAgentSteps.r2-ui-messages-2.p2-1.test.tsx`

### Artifact publish refreshes only the active session's workspace tabs; previews in other sessions stay on the old version

`ui-misc-1` · packages/ui/src/features/artifacts/refresh-artifact-tabs.ts:12-23 (reads useLayoutStore.getState().run only; setUrlTabTarget at store/layout.ts:188-193 writes only the active workspace)

refreshArtifactTabs filters `useLayoutStore.getState().run?.panes`, which is B's workspace. It finds no matching tab and returns before calling prepareArtifactPreview. A's persisted workspace in `sessions` is never touched, so on return A's tab still points at /api/artifact-preview/<slug>/<oldVersion>/ and shows stale content. Nothing re-checks on session switch.

Test: `cd packages/ui && pnpm exec vitest run src/features/artifacts/__tests__/refresh-artifact-tabs.r2-ui-misc-1.test.ts`

### Remote URL tab: Enter in the address bar saves the tunnel URL as the tab's address and drops its tunnel claim

`ui-preview-1` · packages/ui/src/features/preview/PreviewUrlBar.tsx:44-49 (commit), use-preview-address.ts:27-30 (onNavigate overwrites currentUrl), url-tab/use-url-tab-tunnel.ts:61 and :92-95 (port null leads to release)

classifyLocalhostUrl(tunnelUrl) returns null, so port becomes null (use-url-tab-tunnel.ts:61). The registration effect calls releaseUrlTunnelConsumers([tabId]) (line 93), which drops the claim and sends release to the daemon. The daemon stops the tunnel once its last consumer leaves (tunnel-consumers.ts header, #438). resolveUrlTabTarget returns 'direct' for the tunnel URL (resolve-url-target.ts:119), so the webview loads a tunnel that is being torn down. The tunnel URL is also saved into the persisted layout,…

Test: `cd packages/ui && pnpm exec vitest run src/features/url-tab/__tests__/UrlTabInstance.r2-ui-preview-1.test.tsx`

### Device toggle or project change reloads the preview webview to its seed URL and loses in-page navigation

`ui-preview-2` · packages/ui/src/features/preview/use-webview-mount.ts:65-72

preview_navigate does a full wv.navigate (app-tauri preview/mod.rs:249-257) back to the seed URL. The user loses the current route, scroll position and any unsaved form input in the previewed app. The same happens whenever `projectId` changes while the tab is mounted (for example, switching the active chat to another project while a URL tab with no projectId prop relies on identity.projectId).

Test: `cd packages/ui && pnpm exec vitest run src/features/preview/__tests__/use-webview-mount.r2-ui-preview-2.test.ts`

### URL tab stays on a dead tunnel instead of "stopped" after a Retry or replacement rejoin over an existing entry

`ui-preview.p2-1` · packages/ui/src/features/url-tab/use-tunnel-attempt.ts:146-152 (with resolve-url-target.ts:75-77)

The everHadEntry effect depends only on `entry`. After the attempt bump the entry object has not changed, so the effect does not run again and everHadEntry stays false for the whole attempt. When the entry goes undefined, resolveEntryTarget returns { kind: 'tunnelled', url: composeTunnelUrl(startUrl, url) }. The webview stays on the dead trycloudflare URL and the tab offers no Retry. Committing the same address again changes nothing.

Test: `cd packages/ui && pnpm exec vitest run src/features/url-tab/__tests__/UrlTabInstance.r2-ui-preview.p2-1.test.tsx`

### A tunnelled URL tab fails with 'Open a chat to tunnel port N' and loses its webview when the active thread has no chat id (new draft in the same project)

`ui-preview.p2-2` · packages/ui/src/features/url-tab/resolve-url-target.ts:70-73 (hasChat checked before entry/startUrl), fed by use-tunnel-attempt.ts:69 and use-url-tab-tunnel.ts:57

resolveEntryTarget returns failed with 'Open a chat to tunnel port 5173: a tunnel is started for a chat' before it looks at entry or startUrl. loadUrl becomes null and useWebviewMount destroys the webview. When the user switches back to a chat, or sends the draft's first message, the webview is recreated at the committed address and in-page navigation and state are lost. Meanwhile the tab shows a failure for a tunnel that is still live.

Test: `cd packages/ui && pnpm exec vitest run src/features/url-tab/__tests__/resolve-url-target.r2-ui-preview.p2-2.test.ts`

### Taking a chord from the ⌘1-⌘9 tab family leaves it with two holders, and the new binding never fires

`ui-run-1` · packages/ui/src/features/shortcuts/effective-bindings.ts:83-93 (bindWithSteal), with effective-bindings.ts:19-21 (isRebindable) and :37 (override ignored when not rebindable); reached from…

bindWithSteal writes overrides['sessions.tab-by-index'] = null. effectiveBindings ignores overrides for non-rebindable entries (an array chord, or fixed: true), so the tab family keeps ⌘3. The dispatcher (use-shortcut-dispatcher.ts:37-49) walks entries in registry order. tab-by-index comes second and has a handler, so ⌘3 still switches tabs and app.settings never fires on ⌘3. The cheat sheet shows ⌘3 on both rows. A dead `null` override is also stored for an id the UI cannot reset or show.

Test: `cd packages/ui && pnpm exec vitest run src/features/shortcuts/__tests__/effective-bindings.r2-ui-run-1.test.ts`

### Previous chat's launch configs and status stay on screen after switching to a no-project chat or to a chat whose fetch fails

`ui-run-2` · packages/ui/src/features/run/use-launch-configs.ts:98-150 (early return at :99, catch at :150 never resets configs/statusData); consumed by packages/ui/src/features/run/use-launch-actions.ts:37-45

Case A: the effect returns at `if (!projectId) return;` and leaves `configs` set to the previous project's list. LaunchSection renders those rows instead of the no-project label, and the Workspace add menu lists them. Clicking does nothing because handleLaunch and handleStop return on !projectId. Case B: the catch only logs, so `configs` and `statusData` (chat A's effectivePath) remain. scopeKey becomes buildLaunchScope(P, A's path), so A's running process shows as live in B's panel. Its Stop sends…

Test: `cd packages/ui && pnpm exec vitest run src/features/run/__tests__/use-launch-configs.r2-ui-run-2.test.ts`

### Launch controls stay on the old checkout after the current chat moves into a worktree

`ui-run.p2-1` · packages/ui/src/features/run/use-launch-configs.ts:98-155 (the fetch effect depends only on [port, projectId, chatId, tick]); consumed at packages/ui/src/features/run/use-launch-actions.ts:43-45 (scopeKey from the stale statusData.effectivePath) and :65…

useLaunchConfigs does not refetch because none of its deps changed, so statusData.effectivePath is still /repo. scopeStatuses (use-launch-actions.ts:45) still reads P:/repo, so the panel and pills show 'dev' as running with a Stop button for a process the chat no longer owns. Stop calls stopLaunchConfig(chatId), which the daemon resolves to the worktree, so nothing is stopped and the main-checkout process keeps running. Run calls addRunTab with the stale scope P:/repo, and useScopedRun/filterRunByScope…

Test: `cd packages/ui && pnpm exec vitest run src/features/run/__tests__/use-launch-actions.r2-ui-run.p2-1.test.ts`

### Project tasks quick-add keeps its draft across a chat switch, so Enter creates the task in the newly active project

`ui-session-panel-1` · packages/ui/src/features/session-panel/TasksSection.tsx:104 (QuickAddRow not keyed by projectId); state in packages/ui/src/features/tasks/use-quick-add-todo.ts:28-30,64

SessionPanel is rendered once in ChatSurface (features/sessions/new-thread/ChatSurface.tsx:176) and is not keyed by chat or project. TasksSection keeps the same tree position, and QuickAddRow is rendered as <QuickAddRow port projectId={projectId} /> with no key, so useQuickAddTodo's useState draft and pending survive while only the projectId prop changes. submit() reads the current projectId and calls create(port, { title }, projectId), then uploads the pending images to that todo. The task typed for project A is…

Test: `cd packages/ui && pnpm exec vitest run src/features/session-panel/__tests__/TasksSection.r2-ui-session-panel-1.test.tsx`

### Re-picking the draft's current project resets its setup (adapter, model, worktree) and drops worktree-bound captures

`ui-sessions-new-1` · packages/ui/src/features/sessions/new-thread/use-select-draft-project.ts:43 (no same-project guard before rescope + initializeDraft); reached from packages/ui/src/features/sessions/new-thread/WelcomeProjectPicker.tsx:79 via…

Radix MenuRadioItem calls onValueChange(value) even for the checked item (node_modules @radix-ui/react-menu dist/index.mjs:562-565, onSelect composes context.onValueChange?.(value)). So selectProject(P) runs: moveDraft -> rescopeNewThreadDraft clears the draft config, ready flag and initialization, then initializeDraft(P) rebuilds it from defaults with no adapterId. The user's adapter, model, effort, permission mode, plan mode, worktreePath, branchName and pendingWorktree are silently replaced with defaults. Only…

Test: `cd packages/ui && pnpm exec vitest run src/features/sessions/new-thread/__tests__/use-select-draft-project.r2-ui-sessions-new-1.test.tsx src/features/sessions/new-thread/__tests__/WelcomeProjectPicker.r2-ui-sessions-new-1.test.tsx`

### Two quick tag picks drop the first tag: the toggle uses a stale currentTags

`ui-sessions-root-1` · packages/ui/src/features/sessions/use-tag-mutations.ts:71-80 (toggle), 82-91 (createAndApply); fed by TagPopoverHost.tsx:34-38,58

Both toggles compute `next` from the same `currentTags` closure ([]). The first PUTs ['a']. The second PUTs ['b']. PUT /api/chats/:id/tags is a full replace (mainframe-db test set_for_chat_replaces_user_tags_atomically), so 'a' is silently removed. The checkbox for 'a' shows checked briefly, then clears on reload. Double-clicking one tag likewise sends add twice instead of add then remove. No error is shown.

Test: `cd packages/ui && pnpm exec vitest run src/features/sessions/__tests__/use-tag-mutations.r2-ui-sessions-root-1.test.tsx`

### Archived or discarded chat stays a live sidebar row on clients not subscribed to it (chat.ended is not connection-global)

`ui-sessions-runtime-1` · packages/ui/src/features/sessions/ws/session-list-router.ts:75-82 (reload and cleanup hang on chat.ended); packages/ui/src/features/sessions/runtime/new-thread-coordinator.ts:42-54 (abandon archive relies on that reload); daemon side:…

No event reaches the client, so scheduleReload never runs. The row stays a regular live session that can be opened, and lines 77-80 never run for it. It only corrects itself when an unrelated connection-wide chat event (any chat.created or chat.updated) or a socket reconnect triggers a reload; on a quiet daemon that is indefinite.

Test: `cd packages/core-rs && CARGO_INCREMENTAL=0 cargo test -p mainframe-server chat_ended_reaches`

### Two keybinding rows can record at once, so one chord rebinds the row the user abandoned

`ui-settings-1` · packages/ui/src/features/settings/panes/keybindings/KeybindingRow.tsx:32-52 (also 93-96)

Both rows add their own capture keydown listener on window. Nothing cancels A's recording when B starts: A stops only on Escape, on a valid chord or on unmount. stopPropagation does not stop other listeners on the same target, so both handlers run for the same keydown. A runs first, calls onBind and takes the chord, because setOverrides updates the zustand store synchronously. B then finds A holding the chord and shows 'Already <A>' with 'Use it anyway'. A, the row the user abandoned, ends up rebound. If the user…

Test: `cd packages/ui && pnpm exec vitest run src/features/settings/panes/keybindings/__tests__/keybindings-two-recorders.r2-ui-settings-1.test.tsx`

### New chats ignore the saved Default provider until Settings is opened, and again after every daemon switch

`ui-settings.p2-1` · packages/ui/src/features/settings/SettingsSurface.tsx:23-43 (the only loader of general settings); packages/ui/src/store/settings.ts:42; packages/ui/src/features/daemon/reset-daemon-scoped-stores.ts:50-56; consumers in…

useSettingsStore.general is still GENERAL_DEFAULTS, where defaultAdapterId is null. resolveDefaultAdapterId (default-adapter.ts:13) falls back to the first installed adapter (Claude), so the chat starts on the wrong provider. The saved value only takes effect after the user opens the Settings view, which mounts SettingsSurface and calls getGeneralSettings.

Test: `cd packages/ui && pnpm exec vitest run src/features/sessions/new-thread/__tests__/default-provider.r2-ui-settings.p2-1.test.tsx`

### A failed general-settings load is swallowed, so the settings panes show built-in defaults as if they were the saved values

`ui-settings.p2-2` · packages/ui/src/features/settings/SettingsSurface.tsx:26-39

The catch only calls console.warn, and setLoading(false) runs. GeneralPane, IdleCompactionSettings, HistoryReleaseSettings, NotificationsPane and DefaultProviderPicker all render GENERAL_DEFAULTS as current state: update channel Stable, default provider Auto, default notification toggles and idle-compaction default. The user sees, for example, Pre-release shown as Stable or a notification shown as on when it is saved off. Acting on it writes a leaf patch based on a value the user never saw. No pane reads the…

Test: `cd packages/ui && pnpm exec vitest run src/features/settings/__tests__/SettingsSurface.r2-ui-settings.p2-2.test.tsx`

### Skills section shows the previous project's installed list, with live actions, after a project switch

`ui-setup-advisor-1` · packages/ui/src/features/setup-advisor/skills/SkillsSection.tsx:67-69 with use-skills-cli-store.ts:88-99 (reset at :161 is never called in production)

loadManifest only sets status:'loading'. `loaded` stays true and `entries` keep A's rows, so SkillsList renders A's installed rows, including the project-scoped X, under project B. Their Uninstall and Install buttons stay enabled, because busy covers only installing/uninstallingKey. Clicking Uninstall on X runs uninstall(B, ['X'], 'project'). Registry rows for skills B already has show 'Install'. A's `failure` banner also stays shown under B until the next attempt. The store's reset(), which would clear all of…

Test: `cd packages/ui && pnpm exec vitest run src/features/setup-advisor/skills/__tests__/SkillsSection.r2-ui-setup-advisor-1.test.tsx`

### A failed manifest re-read keeps stale Installed/Uninstall marks under the "none are marked here" message

`ui-setup-advisor.p2-1` · packages/ui/src/features/setup-advisor/skills/use-skills-cli-store.ts:100-106 (catch leaves `entries` untouched), rendered by SkillsSection.tsx:65 and :145-149

The catch branch sets only status 'error', loaded and error. `entries` keeps the pre-uninstall list, so buildSkillRows still builds X with scopes=[...]. X renders as "Installed" with a live Uninstall action right under the message that says none are marked. Clicking Uninstall again runs the CLI on a skill that is no longer there. Any nonce-driven refresh that fails, such as one after an install elsewhere in the app, also leaves stale marks under the same contradicting message.

Test: `cd packages/ui && pnpm exec vitest run src/features/setup-advisor/skills/__tests__/SkillsSection.r2-ui-setup-advisor.p2-1.test.tsx`

### Archiving a chat that is not on screen leaves its terminal PTYs and URL tunnel claims alive: releaseRunScope and pruneSessions only clean up the active session's run

`ui-store.p2-1` · packages/ui/src/store/layout.ts:223-233 (releaseRunScope reads only get().run, the active session); packages/ui/src/store/layout.ts:235-239 with packages/ui/src/store/layout-persist.ts:100-108 (pruneSessions/prunePersistedSessions drop entries with no kill…

A's terminal tab exists only in sessions.get(A).run. releaseRunScope never looks at it, and pruneSessions removes the entry without calling killAndDisposeCachedTerminals or releaseUrlTunnels. The host PTY (a shell or dev server, often with a cwd in a worktree that was just deleted) keeps running, and no tab can reach it until the app quits. URL-tab tunnel consumer claims are never released either, so a cloudflared tunnel this client holds is not stopped. disposeDaemonSession…

Test: `cd packages/ui && pnpm exec vitest run src/store/__tests__/layout.r2-ui-store.p2-1.test.ts`

### Layout and last-session stores are not reloaded on a daemon switch, so a remote round trip wipes Local's saved workspace tabs and a remote's layout and last session never restore

`ui-store.p2-2` · packages/ui/src/store/layout-persist.ts:192-235 (daemonScopedKey storage, read once at store creation); packages/ui/src/store/layout.ts:99 and :235-239; packages/ui/src/store/last-session.ts:24-47; packages/ui/src/store/workspace-files-panel.ts:39-58; the…

(A) For a remote-daemon user, workspace tabs and 'restore last session' never survive a restart. pickInitialSession gets local's lastSessionId and falls back to the most recent chat. (B) A round trip remote and back to local wipes local's persisted workspace layouts and chat/agent tabs for every session. The files-panel openByScope and lastByProject maps also bleed one daemon's entries into the other's key.

Test: `cd packages/ui && pnpm exec vitest run src/store/__tests__/layout-daemon-switch.r2-ui-store.p2-2.test.ts`

### Closing the only tab while it is the draft empties the tab strip, with the draft still on screen

`ui-tabs-1` · packages/ui/src/features/session-tabs/use-session-tab-handlers.ts:55-60 together with packages/ui/src/features/session-tabs/use-session-tabs-sync.ts:107-118

closeTab(draftId) sets draftId to null, and then newSession() runs. useStartNewSession either returns early (the draft is still initializing with projectId null) or calls openNewThreadDraft, and that calls switchToNewThread(). aui reuses the same newThreadId (RemoteThreadListThreadListRuntimeCore._switchToNewThread reuses state.newThreadId, and _switchToThread returns early when _mainThreadId === data.id), so mainThreadId does not change. The only effect that adds tabs is the membership effect in…

Test: `cd packages/ui && pnpm exec vitest run src/features/session-tabs/__tests__/use-session-tabs-sync.r2-ui-tabs-1.test.tsx`

### Multi-project Tasks scope keeps the previous project's GitHub link, so a card can be published to the wrong project's repo

`ui-tasks-github-1` · packages/ui/src/features/tasks/TasksBoard.tsx:74-78; packages/ui/src/features/tasks/github/use-github-sync-store.ts:116,194-199; packages/ui/src/features/tasks/TaskCard.tsx:59,190;…

PublishTaskDialog says 'Publish task #N to ownerA/repoA?'. Confirming calls publishTask(port, 'A', todoB.id). The daemon's publish_task reads A's link, never checks that todo.project_id == project_id, creates a real GitHub issue in repoA from B's title and body, and stores a pair with project_id A and todo_id B. A's later syncs then reconcile a task from another project. The stale SyncRunBanner and the UnlinkPairButton/PairGlyph state from A also stay on the merged board.

Second review: moved from high to medium (ordinary use). In the desktop Tasks board, the user scopes to one project that is linked to GitHub, then widens or clears the scope strip. Clearing the scope means "all projects", which is the default. Cards from the other projects now show a "Publish to GitHub" icon on hover, and clicking it and confirming publishes that task to the first project's repo. A todo from project B, with its title, body and labels, becomes an issue in project A's repo, and a pair is stored that links A's project to B's todo. The user can close the issue and unlink the pair, but anyone watching the repo may already have seen the text. Nothing local is lost.

Test: `cd packages/ui && pnpm exec vitest run src/features/tasks/__tests__/TasksBoard.multi.r2-ui-tasks-github-1.test.tsx`

### Switching projects keeps the previous project's sync banner, last run and report

`ui-tasks-github-2` · packages/ui/src/features/tasks/github/use-github-sync-store.ts:116 (init), 208-221 (sync), 145-149

B's board shows A's banner and counts. 'View report' calls loadReport for B, so the dialog shows B's latest report (another run), or 'Loading the report…' forever when B has none (getReport returns null). If B is linked, the 'Last sync report' menu item is enabled because A's lastRun is non-null. A stale report from A also stays in the store and flashes in B's dialog until the refetch lands.

Test: `cd packages/ui && pnpm exec vitest run src/features/tasks/github/__tests__/use-github-sync-store-switch.r2-ui-tasks-github-2.test.ts`

### Import dialog shows the last cached issue list and hides fetch errors, including the 'Update GitHub token' path

`ui-tasks-github-3` · packages/ui/src/features/tasks/github/use-github-sync-store.ts:167-185; packages/ui/src/features/tasks/github/ImportIssuesDialog.tsx:114-153

The dialog renders the error branch only when issues.length === 0, so it shows the stale list, never shows the error, and hides the token-fix button. Selecting and importing either fails with a toast carrying the raw daemon message (which the code says embeds GitHub's JSON body and must not be shown), or, after a project switch, sends issue numbers from repo A to import_issues for project B. The daemon then creates tasks from whatever issues carry those numbers in B's repo (pairing/mod.rs:106-145 imports by…

Test: `cd packages/ui && pnpm exec vitest run src/features/tasks/github/__tests__/ImportIssuesDialog.r2-ui-tasks-github-3.test.tsx`

### Double-clicking 'Create issue' in the publish dialog sends two publish requests, so GitHub gets two issues and one is orphaned

`ui-tasks-github.p2-1` · packages/ui/src/features/tasks/github/PublishTaskDialog.tsx:33-37,83 (no in-flight guard); daemon check-then-act at packages/core-rs/crates/mainframe-plugins/src/todos_github/pairing/mod.rs:150-192

Each click runs runPublish -> store.publish -> POST /publish. The button has no busy or disabled state, and the dialog closes only after the await. Both daemon requests pass `read_pair_by_todo(...).is_none()` before either inserts a pair, so both call `ctx.github.create_issue`. Two real issues get created; for a done task, both are also closed. The second `insert_pair` hits the `github_pairs.todo_id PRIMARY KEY` and returns a 500, so the user gets a 'Publish failed' toast for a publish that actually succeeded. A…

Test: `cd packages/ui && pnpm exec vitest run src/features/tasks/github/__tests__/PublishTaskDialog.r2-ui-tasks-github.p2-1.test.tsx`

### Kanban drop finds the dragged card by its per-project number, so on a merged board it moves another project's task

`ui-tasks-root-2` · packages/ui/src/features/tasks/TaskBoardView.tsx:40-44; packages/ui/src/features/tasks/TaskCard.tsx:62; packages/ui/src/features/tasks/TaskColumn.tsx:67-69

dataTransfer carries only '5'. handleDrop runs todos.find(t => t.number === 5), which returns A#5, and calls onMove with A#5's id and project. A's task is closed and B's is untouched. If A#5 is already done, the drop of B#5 into Done is silently ignored by the status-equality check.

Test: `cd packages/ui && pnpm exec vitest run src/features/tasks/__tests__/TaskBoardView.r2-ui-tasks-root-2.test.tsx`

### Image pasted into the description of an existing task is shown as an attachment but dropped on Save

`ui-tasks-root-3` · packages/ui/src/features/tasks/sidebar/use-task-form.ts:36-52,74-75

attachPasted always appends to `pending`, whatever the todo. The grid renders it as a tile, because items include pending. submit's `if (todo)` branch only calls update() and never uploads pending, then onClose() unmounts the form and the image is lost with no error.

Test: `cd packages/ui && pnpm exec vitest run src/features/tasks/sidebar/__tests__/TaskEditModal.r2-ui-tasks-root-3.test.tsx`

### A failed tasks load reads as "No tasks yet." and an empty board

`ui-tasks-root.p2-1` · packages/ui/src/features/tasks/sidebar-list/TasksSidebarList.tsx:100,118-131; packages/ui/src/features/tasks/TasksBoard.tsx:62,159-178; error stored at packages/ui/src/features/tasks/use-todos-store.ts:125-131

useMergedTodos returns { todos, loading, error }, but both consumers destructure only { todos, loading }. With loading=false and todos=[], the sidebar renders 'No tasks yet.' (data-testid tasks-sidebar-empty) and every board column renders 'Nothing here'. The header badge reads '0 active · 0 done'. The user sees a project whose tasks all appear to be gone, with no error and no retry. In a multi-project scope the failing project's tasks silently drop out of the merged list.

Test: `cd packages/ui && pnpm exec vitest run src/features/tasks/sidebar-list/__tests__/TasksSidebarList.r2-ui-tasks-root.p2-1.test.tsx src/features/tasks/__tests__/TasksBoard.r2-ui-tasks-root.p2-1.test.tsx`

### If start-session fails, the task stays In progress and the user sees nothing

`ui-tasks-root.p2-2` · packages/ui/src/features/tasks/use-start-todo-session.ts:37-51; callers TasksSidebarList.tsx:150, TasksSurface.tsx:27, TasksModalHost.tsx:63 (all `void startSession(...)`)

moveTodo(open -> in_progress) and a reload run first, so the task now shows under 'In progress'. startTodoSession then rejects. Every caller discards the promise with `void`, and the hook has no try/catch, so the click shows no toast and opens no chat. The task stays In progress with no session behind it, and the sidebar's hover hint then says 'Resume session'.

Test: `cd packages/ui && pnpm exec vitest run src/features/tasks/__tests__/use-start-todo-session.r2-ui-tasks-root.p2-2.test.ts`

### Failed task moves and deletes give no feedback

`ui-tasks-root.p2-3` · packages/ui/src/features/tasks/sidebar-list/TasksSidebarList.tsx:148; packages/ui/src/features/tasks/TaskBoardView.tsx:43; packages/ui/src/features/tasks/TasksBoard.tsx:103; packages/ui/src/features/tasks/sidebar/use-task-form.ts:108-112

The store's move/remove awaits the API call and throws before its reload. The sidebar cycle, board drop and card delete all `void` the promise. The modal's destroy() has no try/catch, so the modal stays open with no feedback. The card stays where it was, so the click looks ignored. After a 404 the list also stays stale, because the reload that would drop the deleted row never runs.

Test: `cd packages/ui && pnpm exec vitest run src/features/tasks/__tests__/todo-mutation-failures.r2-ui-tasks-root.p2-3.test.tsx`

### A ticked label that no longer exists hides every card and cannot be unticked

`ui-tasks-root.p2-4` · packages/ui/src/features/tasks/TasksFilterBar.tsx:71-81,133-135 (contrast buildTypeOptions/buildPriorityOptions :53-69); labels from TasksBoard.tsx:80

buildLabelOptions lists only allLabels, which come from the current todos, so 'ui' disappears from the menu. If no labels remain, the Label menu is not rendered at all, and its count badge goes with it. matchesFilters still requires 'ui', so every column shows 'No matches'. Only the global Clear button gets out, and it also wipes search, type and priority. Nothing shows which hidden filter is active.

Test: `cd packages/ui && pnpm exec vitest run src/features/tasks/__tests__/TasksFilterBar.r2-ui-tasks-root.p2-4.test.tsx`

### Saving the task edit modal writes every field from a stale snapshot, reverting status, labels, body and dependencies that an agent changed

`ui-tasks-root.p3-1` · packages/ui/src/features/tasks/sidebar/use-task-form.ts:23-31,59-75 (form seeded once from `todo`, submit sends all fields); packages/ui/src/features/tasks/TasksModalHost.tsx:44-58 (todo read from the cached bucket, no refetch on open);…

useTaskForm seeds useState from the cached todo and submit always sends title, body, status, type, priority, labels, assignees, milestone and dependencies. The daemon PATCH (repo.rs `assignments`) writes every field present, so the agent's changes are silently reverted. Even when a reload lands while the modal is open (opening TaskEditHost mounts useProjects, which reloads projects and can re-run the list's load effect), the form's useState keeps the stale values, so the save still overwrites the fresh row.

Test: `cd packages/ui && pnpm exec vitest run src/features/tasks/sidebar/__tests__/TaskEditModal.r2-ui-tasks-root.p3-1.test.tsx`

### A failed send from a workspace chat tab loses its attachments, and Retry sends the text alone

`ui-workspace-chat-1` · packages/ui/src/features/workspace-chat/use-conversation-thread.ts:50-55

The tab's onNew is `void controller.sendMessage(message)`, so the rejection is never handled. aui has already reset the composer. The 'local.message.failed' reducer (client-core/src/controller/chat-reconcile.ts:145-158) strips `attachments` from the pending message unless retainAttachmentsForRetry is set, and the tab never sets it. The files are therefore neither in the composer nor on the failed row. retryChatMessage (chat-actions.ts:146) uses `pending.attachments ?? []`, so Retry sends the text with no files.…

Test: `cd packages/ui && pnpm exec vitest run src/features/workspace-chat/__tests__/use-conversation-thread.r2-ui-workspace-chat-1.test.tsx`

### A chat tab in a hidden workspace (narrow single-pane layout) still counts as viewed, so its chat gets no unread dot

`ui-workspace-chat-2` · packages/ui/src/layout/surfaces/WorkspaceSurface.tsx:94 (with workspace-chat/ConversationTabBody.tsx:50-76 and ChatTabBody.tsx:203)

WorkspaceTabBody passes only `active={t.id === pane.active}` to ConversationTabBody and ignores the `visible` prop it receives. ChatTabBody's useDeclareConversation(itemId, chatId, active) and SideChatTabBody therefore keep the chat in `viewed`. use-session-list-router.ts:93-103 then puts it in the viewed set and calls clearUnread on it, so a chat the user cannot see shows no unread dot. ConversationVisibility is also set to true, and SubagentTabBody's useChatTasks(visible=active) keeps polling.

Test: `cd packages/ui && pnpm exec vitest run src/layout/surfaces/__tests__/WorkspaceSurface.r2-ui-workspace-chat-2.test.tsx`

## Verified: low (34)

- `auto-actions.p3-2` A partly failed migration of the plaintext credential file overwrites newer keychain credentials on every boot (packages/core-rs/crates/mainframe-automations/src/credentials/boot.rs:74-90 (loops over every legacy label…)
- `chat-events-2` Task Complete notification and push show an earlier turn's reply when the finished turn has no assistant text (packages/core-rs/crates/mainframe-chat/src/event_handler/sink_result_notifications.rs:60-74…)
- `chat-root-3-2` A failed `git worktree list` (empty listing) expires every pending worktree switch offer (packages/core-rs/crates/mainframe-chat/src/worktree_offer_scan.rs:43-49, applied in worktree_offer/rescan.rs…)
- `codex-1-2` A wait naming several unseen children gives every child the same CollabAgent card id (packages/core-rs/crates/mainframe-adapter-codex/src/collab_resolve.rs:67-79 and :101-108 (open_card(child,…)
- `plugins-github.p2-1` A sync keeps writing to pairs that were unlinked during the run (packages/core-rs/crates/mainframe-plugins/src/todos_github/run/mod.rs:100-131 (pairs snapshot taken once at…)
- `server-root-2` A directory symlink to the project root makes walk_project_files report every root file twice (packages/core-rs/crates/mainframe-server/src/fs_utils.rs:144-196 (the root is never inserted into `entered`))
- `server-routes-2-2` Deleting a worktree whose directory is already gone returns 400 and leaves it registered (packages/core-rs/crates/mainframe-server/src/routes/worktree.rs:171-174 (validate_and_delete_worktree))
- `server-setup-2` Typecheck-on-edit hook blocks on errors in another file whose path contains the edited path (packages/core-rs/crates/mainframe-server/src/setup_advisor/rules/hooks.rs:159)
- `server-setup-3` The "Run related tests" hook gives pytest the edited source file, not the tests that cover it (packages/core-rs/crates/mainframe-server/src/setup_advisor/rules/hooks.rs:188)
- `ui-auto-rest-3` RunTrace keeps the previous run's timeline when you switch runs, and accepts a stale timeline response (packages/ui/src/features/automations/run/RunTrace.tsx:47-65 and :151)
- `ui-auto-rest-4` Run now selects A's new run after the user has moved to automation B, and B's Run now stays disabled (packages/ui/src/features/automations/details/DetailsHeaderActions.tsx:58-70 (also run/RunTrace.tsx:67-79))
- `ui-auto-rest.p2-4` A library load overwrites a terminal run update that arrived during the fetch, leaving the run stuck as 'running' (packages/ui/src/features/automations/data/use-automations-store.ts:138-141 (patchEntry replaces runs…)
- `ui-chat-rest-1` A lost workflow run opens a panel that says Running, while its row says "No result recorded" (packages/ui/src/features/chat/workflow/WorkflowRow.tsx:112 (the lost/unavailable view is built at :73-74 but…)
- `ui-composer-1-2` Switching to a chat whose draft has captures or code notes moves focus into the composer (packages/ui/src/features/chat/composer/attachments/ComposerAttachmentStrip.tsx:111-125)
- `ui-composer-2-2` In a draft pointed at an existing worktree, @ file search and @dir/ drill-down list the main checkout instead of the chosen worktree (packages/ui/src/features/chat/composer/triggers/resolve-draft-chat-context.ts:42-44 used by…)
- `ui-composer-2-3` Copy to composer can put a queued message's attachments in another chat's draft (packages/ui/src/features/chat/composer/queue/copy-queued-to-composer.ts:28-44 (called from…)
- `ui-daemon.p2-2` A failed keychain write after pairing still saves a remote with no token, and a retry adds a duplicate (packages/ui/src/features/daemon/use-daemon-registry.ts:97-104 (upsert before setToken, no rollback);…)
- `ui-files-4` SVG viewer footer says 'Loading…' for loaded SVGs without a double-quoted viewBox (packages/ui/src/features/viewers/SvgViewer.tsx:42-55,78-82)
- `ui-git-review-5` 'New Session on Worktree' fails silently: createChat rejections go unhandled and a worktree that doesn't resolve shows no feedback (packages/ui/src/features/git/use-new-session-action.ts:27-32 and use-worktree-session.ts:20-23)
- `ui-messages-1-2` MessageRenderBoundary loops on a persistent child error and escalates 'Maximum update depth exceeded' to the ancestor boundary (packages/ui/src/features/chat/messages/MessageRenderBoundary.tsx:28-30)
- `ui-messages-2-2` A closed sub-agent turn record reopens by itself when the chat's live children change (packages/ui/src/features/chat/messages/turn/nested-turns.tsx:36-51)
- `ui-preview-3` Inspect and region-select toggles stay lit after the preview webview is replaced or reloaded (packages/ui/src/features/preview/use-preview-capture.ts:37-83 (no reset of inspectActive/regionSelectActive…)
- `ui-preview-4` URL tab: Enter on the tab's own committed address after in-page navigation does nothing (packages/ui/src/features/url-tab/UrlTabInstance.tsx:96 with PreviewUrlBar.tsx:44-49 and…)
- `ui-settings-2` Remote Access pane stays on 'Loading...' if a tunnel:status event arrives during the first status fetch (packages/ui/src/features/settings/panes/remote-access/use-tunnel-status.ts:63-78 and 84-93;…)
- `ui-settings-3` Provider settings keep an unsaved value after the PUT fails (packages/ui/src/features/settings/panes/providers/ProviderConfigForm.tsx:31-42)
- `ui-settings-4` A late config-conflicts reply shows Claude's settings.json warning on the Codex pane (packages/ui/src/features/settings/panes/providers/ProviderConfigForm.tsx:67-71; ProvidersPane.tsx:96-97)
- `ui-settings-5` If the tunnel config fetch fails, the Remote Access pane renders nothing, including the port-tunnel kill switch (packages/ui/src/features/settings/panes/remote-access/TunnelControl.tsx:19-28, 44)
- `ui-setup-advisor-2` A failed skill install/uninstall that finishes after a project switch replaces the new project's list with the old one's (packages/ui/src/features/setup-advisor/skills/use-skills-cli-store.ts:139 and :157)
- `ui-setup-advisor-3` An older skill search lands as the result for the newer query, and the loading mark disappears (packages/ui/src/features/setup-advisor/skills/use-skills-browse-store.ts:108-111 and :131-136)
- `ui-tasks-github-4` Sync report dialog spins on 'Loading the report…' forever when the report fetch fails (packages/ui/src/features/tasks/github/use-github-sync-store.ts:223-231;…)
- `ui-tasks-root-4` Retrying after a failed attachment upload in the task create modal creates a duplicate task (packages/ui/src/features/tasks/sidebar/use-task-form.ts:76-85;…)
- `ui-tasks-root-5` Retargeting a new task's project keeps dependencies and label suggestions from the original project (packages/ui/src/features/tasks/sidebar/TaskEditModal.tsx:108,143,186,192-194;…)
- `ui-tasks-root.p2-5` Sidebar 'Resume session' on an in-progress task creates a new empty chat on every click (packages/ui/src/features/tasks/sidebar-list/TaskSidebarRow.tsx:88; path use-start-todo-session.ts:41 ->…)
- `ui-thread-1` DegradedChatCard: one shared error state, so any failed action hides 'Recreate worktree', and the error is never cleared (packages/ui/src/features/chat/thread/DegradedChatCard.tsx:70-78 (run sets recreateError for every action)…)

## Found twice (12)

Reported twice: by two hunters from different slices, or once from the daemon side and once from the UI side. Counted once above. Both patches exist.

- `git.p2-1` is the same bug as `ui-git-review-1`
- `auto-actions-1` is the same bug as `ui-auto-editor-1`
- `ui-tasks-root-1` is the same bug as `ui-tasks-github-1`
- `auto-triggers-2` is the same bug as `auto-engine-1`
- `chat-root-1-3` is the same bug as `chat-lifecycle-1`
- `daemon-misc-1` is the same bug as `server-root-1`
- `git-3` is the same bug as `plugins-github-2`
- `server-routes-1-1` is the same bug as `db-1`
- `wire-types-2-1` is the same bug as `ui-sessions-runtime-1`
- `mobile-2-1` is the same bug as `mobile-1-2`
- `mobile-3-1` is the same bug as `mobile-1-1`
- `mobile-3-2` is the same bug as `mobile-1-2`

## Failing test, but a spec records the behaviour as intended (1)

- `chat-root-1-2` [low] Idle offload wipes a temporary (no-persistence) Claude chat: its context and the only copy of its messages (packages/core-rs/crates/mainframe-chat/src/idle_offload.rs:166-217 (recheck never looks at chat.temporary or…): The failing test is real and the trigger is easy to reach, but the decision records say this behaviour is intended. In docs/specs/2026-09-27-todo-344-side-chats.md, line 83 says "A daemon restart, a CLI exit, or an idle offload therefore loses the conversation". Lines 148-150 cover the edge case "Side chat idle past the offload threshold (a Claude side chat with no persistence): it is offloaded like any chat. Reopening it shows an empty transcript and the compact not-preserved note". Lines 125 and 127 list "Preserving... a side chat's conversation across... an offload" and "Keeping a side chat's CLI alive past the idle-offload threshold" as declined. The decision at line 303 reads "Idle…

## Confirmed by a second reading only (2)

- `tauri-shell-1` [medium] "Restart to update" checks and downloads the update again, and does not restart if that fails, although the new bundle is already installed (packages/app-tauri/src-tauri/src/updater.rs:138 (updater_download installs) and :148-157 (updater_install…): I read the path again on base 84b9d9df9 in hunt-read, and it is confirmed. `updater_download` (updater.rs:117-141) runs `update.install(bytes)` and then emits `Downloaded`. The locked tauri-plugin-updater is 2.14.1. On macOS its `install_inner` swaps the `.app` bundle in place at once.…
- `tauri-shell-3` [medium] HTML previews from a remote daemon paired in-session are blocked by CSP frame-src until reload/restart (packages/app-tauri/src-tauri/src/preview_frame_policy.rs:21-23 (called from app_setup.rs:56-61)): Confirmed by an independent read of hunt-read. allow_daemon_frames (preview_frame_policy.rs:10-27) reads the registry only when a response is served, through the main window's on_web_resource_request hook (app_setup.rs:56-62). tauri.conf.json:31 ships frame-src 'none'. daemons_upsert…

## Survived disproving, no test yet (1)

- `ui-sessions-root.p2-1` [high] Importing an external session that ran in a worktree or subdirectory drops its cwd, so the imported chat resumes in the project root (packages/ui/src/features/sessions/ImportSessionList.tsx:102-108 (the body carries no cwd);…)

## Disproved by reading (19)

- `chat-root-3.p2-1` [medium] Idle offload of a Claude chat kills its live background tasks (for example a dev server) and marks them 'session ended'. The display release, a much milder step, refuses any chat with a live background task. (packages/core-rs/crates/mainframe-chat/src/idle_offload.rs:166-217 (recheck checks no background tasks).…): Duplicate of a proven round 2 finding. chat-root-1-1, "Idle offload kills a Claude session that still has a live background task", reports the same defect: ChatOffload::recheck in idle_offload.rs:166-217 never asks the…
- `git.p2-2` [medium] A 404 from GitHub, which is also what a token without repo access gets, marks every paired todo RemotelyUnlinked and the run keeps going (packages/core-rs/crates/mainframe-github/src/issues.rs:214-216 (every 404 becomes GitHubError::NotFound);…): The code path is real. check_status maps every 404 to NotFound (issues.rs:214-216), and handle_port_error turns NotFound into PairState::RemotelyUnlinked while the run carries on (run/mod.rs:209-229). But round 2 has…
- `mobile-3.p2-1` [medium] Tapping a push from a paired server that is not the active one opens a chat id the active server doesn't have, and no server switch happens (packages/mobile/lib/notifications.ts:67-77 (tap handler); packages/mobile/lib/push-target.ts:6-11; daemon…): This duplicates round-2 finding mobile-1-3 ("Tapping a push opens the chat id on the active server, not the server that sent it"). That finding is already proven with a failing test, at OUT/mobile-1-3.md and…
- `ui-auto-rest.p3-2` [medium] Changing the session scope while the editor is open overrides the editor's chosen project in store.scopeProjectId, so the worktree branch, skill and file pickers query the wrong project (packages/ui/src/features/automations/AutomationsSurface.tsx:19-22 (re-runs setScopeProjectId(loadProjectId)…): The mechanism is real. AutomationsSurface.tsx:19-22 writes scopeProjectId = loadProjectId again on every scope change. AutomationEditor.tsx:127-129 writes it only when its own projectId changes. WorktreeMenu and…
- `ui-store.p2-3` [medium] The configured default provider (general.defaultAdapterId) is ignored for new sessions until the user opens Settings during that app run (packages/ui/src/store/settings.ts:38-52 (general starts at GENERAL_DEFAULTS, defaultAdapterId null); loaded…): The code supports the claim, but this exact bug has already been proven and written up. Only SettingsSurface.tsx:30 loads general settings, plus the two Settings panes. The store starts at GENERAL_DEFAULTS, where…
- `ui-tasks-root.p3-2` [medium] Session panel quick-add keeps its draft and pasted attachments when the active chat switches to another project, so Enter creates the task in the wrong project (packages/ui/src/features/session-panel/TasksSection.tsx:50-51,104 (QuickAddRow is not keyed by projectId);…): The code reading holds up. ChatSurface renders a single SessionPanel that is not keyed by chat. TasksSection is keyed only by 'tasks'. QuickAddRow at TasksSection.tsx:104 has no key, and useQuickAddTodo keeps draft and…
- `auto-actions-2` [low] run_command 'project root' in an 'All projects' automation runs in whichever project was opened most recently (packages/core-rs/crates/mainframe-server/src/automations_deps/mod.rs:44-61…): The trigger does not work as described. `last_opened_at` is written only on INSERT (mainframe-db/src/projects.rs:87-96, plus the scratch-row seed in migrations/special.rs:133). No `UPDATE projects SET last_opened_at`…
- `claude-1-2` [low] A TodoWrite call with an empty list never clears the session todo card (packages/core-rs/crates/mainframe-adapter-claude/src/assistant_event_tools.rs:27): The code does what the candidate says: assistant_event_tools.rs:27 `if !valid.is_empty()` drops a TodoWrite whose list is empty, so `{"todos": []}` never reaches on_todo_update. That alone does not prove a bug under…
- `claude-2-1` [low] Retired Opus 4.1 is still offered in the Claude model picker, against the catalog's own rule (packages/core-rs/crates/mainframe-adapter-claude/src/models_catalog.rs:182-190 (rule stated at :121-126);…): The evidence does not show that Opus 4.1 is retired on the first-party API, so the 404 trigger is not shown. The candidate leans on the entry's own description, "Retires August 5, 2026" (models_catalog.rs:184). The…
- `orchestration.p2-2` [low] Queued chat_send messages from a stopped or cancelled chat are still delivered later and start turns in other chats (packages/core-rs/crates/mainframe-orchestration/src/tasks_ops.rs:40-55 (cascade_stop) and 80-104…): The code does what the spec says. docs/specs/2026-10-06-mcp-orchestration-server.md, "Stop cascade" step 3, reads: "Drop every outbox entry owed **to** the stopped chat, both task results and queued agent messages."…
- `server-setup.p2-1` [low] A Node CLI installed as an npm global under a keg-only Homebrew node (node@20, node@22) is labelled Homebrew. Its update runs `brew upgrade node@NN`, and the latest-version check compares node's version with the CLI's (packages/core-rs/crates/mainframe-server/src/cli_update/install.rs:108 (plan checks homebrew_plan first) and…): The trigger rests on a false premise. The candidate says keg-only node@NN "ships no npmrc prefix override, so npm's global prefix is the keg." The current homebrew-core Formula/n/node@20.rb shows the opposite. Its…
- `ui-auto-rest-2` [low] Moving an automation to another project in the editor leaves it listed under the old project (packages/ui/src/features/automations/data/library-cache.ts:57-65): The trigger as written cannot happen. The pure helper does skip belongsTo() for an entry that already holds the definition (library-cache.ts:59-61), but the UI cannot reach that with a stale list on screen.…
- `ui-chat-rest-2` [low] Daemon find in chat never shows results while the chat is streaming: each new search discards the one in flight (packages/ui/src/features/chat/find/DaemonFind.tsx:86-92 (with the revision bump at :19-27)): The mechanism is in the code. In DaemonFind.tsx, the revision bump at :26 re-runs the search effect at :84-106. Once the previous timer has fired, a new timer is scheduled, and its callback does `++sequence.current` at…
- `ui-composer-2-1` [low] New-worktree draft defaults its base branch to a hard-coded 'main' when the checkout's branch is unknown, so the worktree fails and the session runs in the main checkout (packages/ui/src/features/chat/composer/strips/DraftBranchPicker.tsx:195 (toggleNewWorktree); base flows to…): Both triggers fail on real paths. The fallback `current ?? 'main'` is at DraftBranchPicker.tsx:195 as described, but `current` is almost never null or undefined when the user clicks. (1) Detached HEAD: the candidate…
- `ui-composer-2-4` [low] Picking a detached worktree for a draft stores the made-up branch name 'detached' on the chat (packages/ui/src/features/chat/composer/strips/DraftBranchPicker.tsx:107 and :304, with…): The code path reads as the candidate says, but I don't think it's a real bug. DraftBranchPicker.tsx:107 gives a detached worktree the name 'detached'. draft-environment.ts:35 writes that name into branchName.…
- `ui-files-3` [low] Unscoped reveal highlight never clears, leaving two rows highlighted (packages/ui/src/features/files/FileTreeNode.tsx:95-116;…): The mechanics are as described. Nothing clears the reveal selection in use-file-tree-reveal.ts except clearReveal, which only collapse-all calls, plus Refresh (which drops only a verified reveal) and a remount. But the…
- `ui-sessions-runtime.p2-1` [low] Idle offload disposes the controller behind an on-screen delegate_task card, so the card's transcript stops updating when the child chat runs again (packages/ui/src/features/sessions/runtime/offload-release.ts:83-101 (considerRelease decides 'on screen'…): The release path is real. OffloadRelease.considerRelease (offload-release.ts:83-101) never checks controller.isInUse(), and useTaskChat never declares the chat 'held'. ChatOffloaded is connection-global…
- `ui-store-2` [low] A terminal requested in one chat lands, hidden, in whichever chat is active when the PTY spawn resolves (packages/ui/src/store/terminal-intent-subscriber.ts:37-54): The mechanism is real. spawnTerminal (packages/ui/src/store/terminal-intent-subscriber.ts:37-54) reads scopeKey before two awaits. After them, toggleSurface and addRunTab write through writeWorkspace…
- `ui-tasks-github.p2-2` [low] After 'Unlink repo', the sync banner and its 'View report' button stay up for a run the daemon just deleted, and after a re-link 'Last sync report' is enabled with no report behind it (packages/ui/src/features/tasks/github/use-github-sync-store.ts:153-158 (unlinkRepo only reloads; lastRun,…): The code path is real: in use-github-sync-store.ts, unlinkRepo (160-165) calls apiUnlinkRepo and then reload(). load() (118-137) writes only link, running, workflowLabels, pairs and loading. lastRun and report are…

## Low severity, parked unchecked (24)

- `auto-triggers-3` [low] A daily or weekly schedule set inside the spring-forward gap never fires on the DST day under the default 'skip', contrary to the snap-forward doc (packages/core-rs/crates/mainframe-automations/src/triggers/sweep.rs:62-79 with…): Europe/Bucharest (or any zone with DST). A daily schedule at 03:30 (or once at 2026-03-29T03:30) with onMissed=skip, the UI default. On the spring-forward night, local time jumps from 03:00 EET to 04:00…
- `chat-lifecycle-5` [low] The generated title of an imported session is not written to the loaded chat, so clients show it and then lose it on the next update (packages/core-rs/crates/mainframe-chat/src/external_session_service/scan.rs:96-106 (the snapshot is cloned…): (1) Import an external session (packages/ui/src/features/sessions/ImportSessionList.tsx:102). (2) Open the imported chat before title generation returns; generation shells out to the CLI and takes seconds. Opening creates the active cell from the DB row with the truncated title. (3) Title generation finishes. (4) Any later update that comes from the cell, for example sending a…
- `chat-manager-4` [low] Editing a queued /launch-config changes the queue row and the transcript text, but the agent still receives the launch-config prompt (packages/core-rs/crates/mainframe-chat/src/chat_manager/maintenance_queue_edit.rs:147-182;…): 1. A turn is running. The user sends the draft '/launch-config'. The UI attaches command { name, source: 'mainframe' } (packages/ui/src/features/chat/controller/chat-actions.ts:77-78); send_turn -> enqueue_when_reserved(.., command) stores the row with command Some (maintenance_queue.rs:61-63, maintenance_queue_payload.rs:93-97). 2. The queue row shows '/launch-config' with the Edit pencil (QueuedRows.tsx:210-224 offers Edit whenever the ref has no delivery label). The user edits it to other text, for example '/launch-config for the api package' or an unrelated prompt, and saves: PATCH /api/chats/{id}/queue/{messageId} -> edit_queued_message -> edit_input. 3. The turn ends and the drain dispatches the…
- `chat-root-1-4` [low] A rename made while the first-message title is being generated is overwritten by the generated title (packages/core-rs/crates/mainframe-chat/src/lifecycle_manager/title.rs:57-72 (apply_generated_title sets the…): 1. Send the first message in an untitled chat: the fallback title is stored and a detached task starts do_generate_title, which shells out to the CLI and takes seconds. 2. Rename the chat before that returns (rename_chat, chat_manager/lifecycle_api.rs:182-201). 3. Generation returns: apply_generated_title writes the generated title to the cell and the row and emits…
- `codex-2-1` [low] Codex quota is stored under two identities for one account: the pull keys it by email, the push and boot resolver key it by auth.json account_id, so after a restart the gauge can show the older blob (packages/core-rs/crates/mainframe-adapter-codex/src/quota_identity.rs:92…): Logged in to Codex with ChatGPT (email present, auth.json has account_id). A pull writes codex:<email> and a turn push writes codex:<account_id>, then a later pull refreshes codex:<email>. On restart, load() plus apply_boot_identity select codex:<account_id>, which is older. The boot warm-up pull (lifecycle.rs:93-99) then switches back to the email blob unless that pull…
- `launch-2` [low] Boot sweep cannot SIGKILL a launch group whose leader died on SIGTERM, and prunes group records whose leader is already dead (packages/core-rs/crates/mainframe-launch/src/process/sweep.rs:248-256 (re-check before SIGKILL uses the…): A daemon crash during a launch whose group holds a leader that dies on SIGTERM plus a member that ignores SIGTERM. On the next boot the sweep sends only SIGTERM to the group. This matches the documented contract and the test…
- `orchestration-2` [low] delegate_task and chat_launch with plan mode off still store plan_mode = true when the provider's "default plan mode" is on; the child turns into a plan-mode chat after a reload (packages/core-rs/crates/mainframe-server/src/orchestration_deps/launch.rs:115 (finish only ever applies plan…): 1. Settings, Providers, Claude (or Codex): turn on Default plan mode (provider.<adapter>.defaultPlanMode = "true", packages/ui/src/features/settings/panes/providers/ProviderConfigForm.tsx:188). 2. A chat that is not in plan mode calls delegate_task or chat_launch without planMode, or with planMode false. resolve_privileges (tools/launch_common.rs:115) resolves plan = false and LaunchRequest.plan_mode is false. 3. The child is created and runs its first turn without plan mode, because the live cell still has plan_mode None. 4. The daemon restarts, or the child stays idle for 2 hours and is offloaded (IDLE_THRESHOLD_MS, mainframe-chat/src/idle_scanner.rs:19). 5. The parent sends the child a follow-up with chat_send, or the user writes in the child…
- `ui-daemon-2` [low] 'Refresh usage' started on daemon A writes A's quota into daemon B's store after a daemon switch (packages/ui/src/features/quota/SidebarUsage.tsx:96-105): 1) On daemon A, click 'Refresh usage'. The POST /api/providers/:id/quota/refresh runs a provider puller (a CLI probe) and can take seconds. 2) Before it answers, switch to daemon B in the rail picker. switchTo calls resetQuota() and B's seedQuota starts. 3) A's refresh…
- `ui-daemon-3` [low] Rapid daemon picks resolve out of order: a remote pick waiting on the keyring overrides a later 'This Mac' pick (packages/ui/src/features/daemon/use-daemon-registry.ts:130-153 (await buildRemoteTarget at :148);…): 1) Active daemon is local or remote A. 2) Pick remote B. registry.switchTo awaits getHost().daemons.getToken(B), the system keyring, which can be slow or show a macOS keychain prompt. 3) While that is pending, pick 'This Mac' (or the fallback 'Use This Mac'). The local target builds synchronously and contextSwitchTo(local) runs at once. 4) B's getToken…
- `ui-daemon-4` [low] Undo on the 'Draft changed' toast after removing the active remote switches back to the deleted daemon (packages/ui/src/features/daemon/active-daemon-context.tsx:46-56 together with use-daemon-registry.ts:119-128): 1) A remote daemon R is active, and the open new-thread draft holds daemon-bound content (for example a file reference), so boundSummary is non-empty. 2) Manage R, then Remove, then confirm. remove() deletes R's entry and token from the keyring, then contextSwitchTo(local). bringDraftAlong shows 'Draft changed' with Undo. 3) Click Undo within the toast…
- `ui-misc-2` [low] Concurrent artifact refreshes resolve out of order and can retarget the tab back to an older version (packages/ui/src/features/artifacts/refresh-artifact-tabs.ts:18-24 (no sequence or version guard); daemon…): An agent publishes v2 and then v3 of the same artifact in quick succession while its preview tab is open. Each artifact.published event fires its own refreshArtifactTabs, giving two concurrent POST /api/artifacts/preview calls. Call A lists v2 and downloads it. Call B lists v3, and its download finishes first (fewer or smaller files, or network…
- `ui-misc-3` [low] SkillsProvider keeps the previous chat's skills and a stuck loading flag when the next chat's config is not yet loaded or fails to load (packages/ui/src/features/skills/use-chat-skills.tsx:103-104 (early return without clearing state when…): 1) Open chat A in project X; skills load. Optionally switch while A's fetch is in flight, so setLoading(true) has already run. 2) Switch to chat B, which has not been visited this run, through the main ChatSurface. ChatThread and SkillsProvider are not keyed per chat, and B's controller has chatConfig == null until its load completes. B is not a __LOCALID_ draft, so resolveDraftChatContext returns projectId and adapterId…
- `ui-run-3` [low] Console auto-scroll stops once the global log cap is reached (packages/ui/src/features/run/ConsolePane.tsx:147-151 (effect keyed on entries.length), with…): Launch a dev server that prints more than 500 lines, such as a watch build or request logging, and keep its console tab open. Optionally run a second…
- `ui-run-4` [low] Cleared console output comes back on the next launch-status refetch (packages/ui/src/features/run/use-launch-configs.ts:77-85 (seedOutputBuffer), triggered from…): 1. Run a config that prints output and then goes quiet, or one that has exited. 2. Click Clear in its console (clearLogsForProcess). 3. Click Stop, start another config, or do anything else that calls refetch() or remounts…
- `ui-sessions-new-2` [low] Discarding the only draft while a single project filter is active leaves the pane stuck on 'Initializing session…' with no Retry (packages/ui/src/features/sessions/sidebar/use-draft-row.ts:43-47 together with…): 1) Have one or more projects and no listed sessions (first use), with the active thread being the boot draft slot, so the draft-return target is null. 2) Select a single project pill X in the sidebar. 3) Start or keep a draft so it has a draft config (New defaults to No project, so the draft row stays visible). 4) Click the ✕ on the draft…
- `ui-sessions-new-3` [low] Failed archive from the sidebar row is an unhandled rejection with no error shown, after the user was already moved off the chat (packages/ui/src/features/sessions/sidebar/use-archive-session.ts:88-89): Archive a non-temporary session from its sidebar row while the daemon rejects the archive, for example a network error, a 4xx/5xx from archiveChat, or the thread status changing under the open worktree dialog so that aui throws…
- `ui-sessions-root-2` [low] A selected tag filter that leaves 'in use' can no longer be unticked and empties the list (packages/ui/src/features/sessions/SessionsFilterMenu.tsx:115-127 with SessionSidebar.tsx:111 (tagsInUse) and…): Filter the sidebar by tag 'foo' (filter menu > Tags > foo). Then do any of these: (a) rename 'foo' to 'bar' or delete it in the tag popover; (b) untag the last session that carries 'foo'; (c) change the project scope to a project with no 'foo' session (tagsInUse follows the scope, selectedTags does…
- `ui-sessions-root-3` [low] A failed import 'load more' page leaves the spinner forever with no error and no retry (packages/ui/src/features/sessions/use-external-sessions.ts:57-81): Open Import external sessions for a project with more than 50 transcripts and scroll to the bottom. The page-2 GET fails (daemon busy or timeout, socket…
- `ui-sessions-root-4` [low] useParentChat caches a transient failure or race result as 'loading' for the life of the app (packages/ui/src/features/sessions/use-parent-chat.ts:27-45): The parent of a fork or delegated chat is not in the sidebar list (archived or deleted). GET /api/chats/:id then fails with a non-404 (daemon restarting, network error, 500), or answers non-archived because the archive has not landed yet (archive is optimistic in the aui list, so hovering right after archiving the parent can hit…
- `ui-sessions-root-5` [low] Restore in Archived sessions and Import in the import dialog fail silently (packages/ui/src/features/sessions/ArchivedSessionsDialog.tsx:113-128; ImportSessionList.tsx:97-117): Click Restore on an archived row, or Import on a transcript, and the daemon call rejects (e.g. a 4xx or 5xx from unarchive or…
- `ui-sessions-runtime-2` [low] Sidebar status of a chat that is not on screen is not refreshed when its background work ends: the background_task.* reload trigger is subscriber-scoped and no chat.updated follows (packages/ui/src/features/sessions/ws/session-list-router.ts:23-26 (doc claim) and :102-103;…): 1. In chat A the agent starts a background task (a background shell) and the turn ends; the turn-end chat.updated carries displayStatus 'working' because the task is live, so row A shows running. 2. Select chat B (A not in a tab or task card); the desktop unsubscribes from A. 3. The task ends without the agent starting another turn: the liveness sweep ends it ('process gone', mainframe-background-tasks/src/liveness.rs:118), or it is killed through POST /api/chats/A/background-tasks/{taskId}/kill from another client. 4. No other chat changes…
- `ui-tools-parts-1` [low] Open in the diff editor puts the '\ No newline at end of file' marker into both sides of the diff as a line of code (packages/ui/src/features/chat/tools/use-open-edit.ts:18-22 (calls…): 1) A Codex chat edits a file whose last line has no trailing newline. parse_unified_diff (mainframe-display/src/parse_unified_diff.rs:35) keeps the line '\ No newline at end of file' in hunk.lines, and Codex results carry no originalFile/modifiedFile (mainframe-adapter-codex/src/history.rs:161 modified_file: None). 2) The user opens the Edit row and clicks 'Open in the diff editor' (DiffBody chat-edit-diff-open-diff, or ToolRow…
- `ui-tools-parts-2` [low] Background command output never polls if its row was opened before the daemon registered the task (packages/ui/src/features/chat/tools/bodies/BackgroundOutput.tsx:29-49): 1) The agent calls Bash with run_in_background: true. hasToolBody is already true from the args (ToolBody.tsx:36, runsInBackground), so the row can open while the call is still running. 2) The user opens the row before the Claude task_started event has reached the tracker (mainframe-adapter-claude/src/task_events.rs handle_task_started calls tracker.start). 3) The task then starts and runs for…
- `ui-tools-parts-3` [low] Any failed 'Show full output' fetch permanently says 'full output no longer available', with no retry (packages/ui/src/features/chat/tools/ToolResultExpand.tsx:76-79,133-134): 1) A truncated tool result renders with the 'Show full output · N KB' button. 2) The user clicks it while the request fails for a transient reason: the socket drops, the daemon restarts, or a…

## Not covered

Also not hunted: the mobile app, `packages/ui/src/components` and `layout`, the mock adapter, and anything that needs a running daemon, a real CLI session or the e2e suites.

Files the hunters say they did not read, per slice:

- `acp-core-1`: I read these in full: resume.rs, resume/{legacy,persisted,port,replay_types,revision,seed_copy,windowed,windowed_selection}.rs, item_window.rs, history_window.rs, history_page.rs, history_page_items.rs, history_around.rs, history_around_cut.rs, history_search.rs, replay_batch.rs, replay_previews.rs, container_index.rs, gates.rs, gate_registry.rs, connection.rs, prompt.rs, binary_frame.rs, capabilities.rs and…
- `acp-core-2`: I read every non-test file in the slice in full: revision_log.rs, revision_log/delta.rs, rpc.rs, session_state.rs, session_state/{containers,subagent_shape,tool_patch,updates}.rs, stream.rs, stream/window.rs, throttle.rs, tool_images.rs, turn_rows.rs, turn_rows_{batches,changed,stamp,window}.rs, turn_user_container.rs and turn_window.rs. To confirm paths I also read callers outside the slice: container_index.rs,…
- `acp-encoder`: I found no candidate I would bet on. I read every non-test source file in the slice in full: accum, content, delta, idle_marker, presentation, result_content, subagent_preview, tool_call, all turn_facts*.rs and all turns*.rs source files. To confirm paths I also read encoder.rs, turn_window.rs (head), turn_user_container.rs, hub/live_turns.rs, hub/handlers.rs (handle_display_revision), tool_timing.rs…
- `auto-actions`: I read every non-test source file in the slice in full, except the second half of actions/manifest.rs (builder helpers only). I only grepped the slice's *_tests.rs files: run_command_tests and parts of the UI stamp test. Considered and dropped as low or already known: (1) the run_command customPath placeholder '~/code/my-project' can never work, because resolve_and_validate_path does not expand '~', and the error…
- `auto-actions.p2`: Read in full: every non-test source file in the slice except ports/clock.rs and ports/mod.rs (trivial). I only grepped the slice's *_tests.rs files (http_tests, AutoForm test). Out of slice, to confirm paths, I read engine/run_action_verb.rs, domain/validate.rs check_step, the UI AutoForm.tsx, ActionConfig.tsx and action-fields.ts, mainframe-server wiring/github_issues_port.rs, the bootstrap/assemble.rs plugin…
- `auto-actions.p3`: Not read: actions/*_tests.rs, refreshing_tests.rs and keyring_store_tests.rs (I only grepped boot_tests.rs), tokens/mod.rs, tokens/compare_tests.rs and the other tests. Not reported because they are known or low: Notion sends every column as rich_text, which is a documented gap. files.* resolve relative paths against the daemon's cwd, which is documented. JS and Rust number parsing differ in compare.rs for inputs…
- `auto-engine`: Coverage: all 40 files on the auto-engine slice card were read in full (domain/form.rs and domain/trigger.rs are types only). I also read the callers needed to prove reachability: store/*, service*, triggers/*, interactions*, actions/shell.rs, mainframe-server routes/automation_admin.rs and automations_deps/{agent,bridges}.rs, and the UI/TS mirrors cited above. Nothing was built, run or tested, and I did not touch…
- `auto-engine.p2`: I read these slice files in full: engine/mod.rs, advance.rs, walk.rs, run_locks.rs, out_of_band.rs, agent.rs, agent_settle.rs, deadline.rs, blocks.rs, blocks/loop_condition.rs, checkpoint.rs, blocks_parallel.rs, blocks_concurrent.rs, blocks_concurrent_repeat.rs, markers.rs, run_action_verb.rs, interactions/form.rs, domain/comparators.rs, scoped_walk.rs, validate_concurrency.rs and validate_breaks.rs. Outside the…
- `auto-triggers`: Not read in full: error.rs, lib.rs, service/build.rs, service/summary.rs, service/verb_ports.rs, service/service_tests_additional_cases.rs, store/checkpoint_mutation.rs, store/columns.rs, store/run_rows.rs. Of store/mod.rs I read only derive_run_status and the record types; of interaction_store.rs only lines 60-240. I skimmed router_tests and sweep_tests by grep. I did not check croner's own DST behaviour beyond…
- `auto-triggers.p2`: Read in full: triggers/sweep.rs, fire.rs, mod.rs, router.rs, completion.rs, webhook.rs, webhook_ingest.rs, scheduler.rs, service.rs, service/start.rs, runs.rs, build.rs, registration.rs, summary.rs, store/automation_store.rs, checkpoint_mutation.rs, run_store.rs, db.rs, webhook_state.rs. Partly read: store/interaction_store.rs (first 80 lines). Not read: error.rs, interactions.rs, lib.rs, service/verb_ports.rs,…
- `bg-runtime`: I read in full: tracker.rs, tracker_running.rs, tracker_writers.rs, liveness.rs, kill.rs, kill/chat.rs, kill/os.rs, kill/os/send.rs, kill/os/tree.rs, kill/os/writers.rs, kill/sweep_output.rs, lsof.rs, process.rs, identity.rs, reconcile.rs, recovery_transcript.rs, spool_walker.rs, spool_root.rs, encoding.rs, lib.rs, and in mainframe-runtime sync/single_flight.rs, sync/keyed_mutex.rs, sync.rs, process/managed.rs,…
- `chat-events`: I read every non-test file in the slice in full. I did not read message_cache/projection_tests_part_1.rs or projection_tests_part_2.rs, apart from their names. Outside the slice, I only skimmed mainframe-display's incremental projector, the history load path (chat_manager/history.rs, resume_history.rs), the segment DB rules (mainframe-db chat_segments.rs) and the adapter result emitters. I did not verify whether…
- `chat-events.p2`: I did not read the test files message_cache/projection_tests_part_1.rs or projection_tests_part_2.rs in full. I read every other listed file in full. I looked at three suspicions and did not report them. (a) Chat and segment total_cost add Claude's total_cost_usd on every result, but the leaked CLI source (bootstrap/state.ts STATE.totalCostUSD, QueryEngine.ts getTotalCost) shows that value is cumulative for the…
- `chat-lifecycle`: All 34 files on the slice card were read in full. Not read, or only skimmed for names and helpers: the neighbouring test files (flight_claims_tests, history_tests, cancelled_guard_tests, the handoff tests, idle_release_tests, the worktree_offer tests, transcript_presence_tests, most of lifecycle_manager_tests_part_1/2 and config_manager_tests_worktree). Nothing was run: no build, no test, no daemon. Not verified…
- `chat-lifecycle.p2`: I did not read these slice files in full: config_manager/worktree.rs was read but not followed into relocate_transcripts; handoff/items.rs, handoff/render.rs and handoff/tool_items.rs were not read; lifecycle_manager/guards.rs and permission_handler/error.rs were not read. I skimmed chat_store/context.rs (only a DB pass-through). I set aside one candidate on purpose. disable_worktree…
- `chat-manager`: Read only; nothing was built or run, so no candidate is confirmed by execution. Slice files not read: capabilities/event_emitter.rs, capabilities/mod.rs, capabilities/project_paths.rs, capabilities/pusher.rs, deps.rs, update.rs (small trait and type files), and the test-only idle_compaction_events.rs, idle_compaction_rejections.rs, idle_test_session.rs, idle_test_write.rs. All other 48 slice files were read in…
- `chat-manager.p2`: I read these in full: steer.rs, send_queue.rs, queued_message_actions.rs, discard.rs, send.rs, send/delivery.rs, send/command.rs, send_outgoing.rs, send_entry.rs, maintenance_queue.rs, maintenance_queue_write.rs, maintenance_queue_recovery.rs, maintenance_queue_pause.rs, maintenance_queue_edit.rs, maintenance_queue_hold.rs, input_receipts.rs, lifecycle_api.rs, switch_api.rs, fork_api.rs, fork_sweep.rs,…
- `chat-root-1`: Nothing was built or run; all four candidates come from reading code, tests and specs. Slice files read in full: attachment_processor.rs, attention_request.rs, chat_cwd.rs, chat_manager.rs, chat_manager_tests_fork_sweep.rs, chat_manager_tests_offload_part_1.rs, chat_manager_tests_offload_part_2.rs, chat_manager_tests_display_release_rules.rs. Slice files only scanned by test name and module doc, not read in full:…
- `chat-root-1.p2`: I read these slice files in full: attachment_processor.rs, attention_request.rs, chat_cwd.rs and chat_manager.rs, the only non-test files. I did not read the 35 chat_manager_tests_*.rs files in full. I only searched them for no-project, scratch, unarchive and trust coverage, plus chat_manager_tests_unarchive.rs and chat_manager_tests_part_8.rs. I found no candidate of medium or higher in attachment_processor.rs or…
- `chat-root-2`: I read every production file in full: chat_store.rs (lines 1-224, partly via sed), chat_surface.rs, chat_surface_format.rs, chat_teardown.rs, config_manager.rs, config_respawn_guard.rs, config_transcripts.rs, context_tracker.rs, degraded_recovery.rs and event_handler.rs. I skimmed degraded_recovery_tests.rs, recreate_failure_tests.rs and config_transcripts_tests.rs. I did not open chat_viewers.rs (12 lines). I did…
- `chat-root-3`: I read only parts of these slice files or skimmed them: the test files event_handler_tests_storage_failures.rs, event_handler_tests_streaming.rs, event_handler_tests_support.rs, lifecycle_manager_tests_part_1.rs and lifecycle_manager_tests_part_2.rs, worktree_offer_tests_part_1.rs, worktree_offer_tests_part_2.rs (beyond lines 55-110) and worktree_offer_tests_part_3.rs. I did not read lib.rs. Outside the slice, I…
- `chat-root-3.p2`: Not read: event_handler_tests_storage_failures.rs, event_handler_tests_streaming.rs, event_handler_tests_support.rs, lifecycle_manager_tests_part_1.rs, lifecycle_manager_tests_part_2.rs, worktree_offer_tests_part_1..3.rs (test files), lib.rs, most of types.rs (read only kill_expected), the idle_compaction submodules (eligibility.rs, legacy.rs) and the message_cache submodules (projection, release, history). Checked…
- `claude-1`: I read these slice files only in part: cache_classification.rs (first 140 lines) and the test files events_tests_task_todos.rs, external_sessions_tests_pagination.rs and external_session_cache_tests.rs. I did not read artifact_client.rs, context_breakdown.rs, constants.rs, frontmatter/block_scalar.rs, history_agent_preview.rs, external_sessions_provider tests, or any other events_tests_* file. I did not report the…
- `claude-1.p2`: I read these files in full: adapter.rs, adapter/contract.rs, agent_description.rs, artifact_client.rs, artifact_publish.rs, assistant_event.rs, cache_classification.rs, cliproxy.rs, config_conflicts.rs, context_breakdown.rs, context_files.rs, effective_model.rs, event_control.rs, event_result.rs, event_system.rs, events.rs, external_session_paths.rs, external_sessions.rs, fork.rs, fork_cut.rs, frontmatter.rs,…
- `claude-2`: I read in full: history_assistant_entry, history_child, history_child_cache, history_converters, history_discovery, history_discovery_tests_order, history_entry_helpers, history_load, history_parallel, history_paths, history_prompt_cut, history_prompt_ends, history_prompt_groups, history_reader, history_source_index, history_subagents, history_tail, history_tail_checks, history_tail_held, history_tool_result,…
- `claude-3`: I read these in full: session_control.rs, session_controls.rs, session_lifecycle.rs, session_prompt.rs, session_process.rs, session_spawn.rs, session.rs, session_adapter.rs, session_compaction.rs, quiescence_write.rs, quota_parse.rs, trust_store.rs, tool_denial.rs, title_generator.rs, skills.rs, skills/crud.rs, skills/agents.rs, skills/scan.rs, skills_tests_symlink.rs, crud_tests_delete.rs,…
- `claude-3.p2`: I read every non-test production file in the slice in full. I did not read these test files: session_control_tests_cancellation.rs, session_tests_controls_tests_cancel_error.rs, session_tests_controls_tests_mode_delivery.rs, session_tests_controls_tests_permission_delivery.rs, session_tests_lifecycle.rs (skimmed only), session_tests_spawn.rs, session_tests_spawn_part_1.rs, session_tests_spawn_part_2.rs,…
- `client-core-1`: I did not read these files of the slice: acp-runtime.ts, acp-rpc-error.ts, acp-schema-issues.ts (types and small helpers), and in api/: adapters.ts, agents.ts, cli-update.ts, commands.ts, context.ts, device-auth.ts, external-mcp.ts, html-previews.ts, http-failure.ts, http-port.ts, mentions.ts, quota.ts, setup-advisor.ts, skills.ts. I read everything else in the slice. Suspicions I am leaving out as low severity or…
- `client-core-1.p2`: I read these in full: acp-binary-assembler.ts, acp-binary-frame.ts, acp-binary-responses.ts, acp-capability-state.ts, acp-client.ts, acp-heartbeat-watchdog.ts, acp-history-client.ts, acp-notification-router.ts, acp-replay-batch.ts, acp-rpc-connection.ts, acp-turn-rows.ts, controller/acp-history.ts, acp-history-around.ts, acp-history-page.ts, acp-history-ports.ts, acp-history-items.ts and acp-replay-stage.ts. In…
- `client-core-2`: I found no medium or high candidate I would bet on, so the list is empty. **Files in the slice I did not read:** - packages/client-core/src/controller/acp-session-attachment-types.ts (types only) - packages/client-core/src/index.ts (re-exports) - packages/client-core/src/controller/chat-thread-state.ts lines 1-99 (types only) I read the other 53 files in full. Outside the slice, I read the UI callers:…
- `client-core-3`: I read all 56 files on the slice card in full. I also read markers/agent-message.ts, the store that calls the accumulator (controller/acp-transcript-store.ts), and the daemon tool_call/content encoders, to confirm that parentToolCallId and item ids both use the "tool:" prefix. I checked these areas and found nothing of medium or high severity that I would bet on: - AcpItemAccumulator: patch grammar, the clear…
- `codex-1`: I did not read these slice files: adapter.rs, adapter/contract.rs, agent_message_partial.rs, chatgpt_subscription.rs, codex_error_info.rs, collab_activity.rs, collab_identity.rs, collab_protocol.rs, command_metadata.rs, command_state.rs, compaction.rs, context_files.rs, context_window.rs, effective_model.rs, error_notification.rs, external_sessions.rs, external_sessions_provider.rs. I read in full:…
- `codex-1.p2`: I read these slice files in full: history_convert.rs, external_session_parse.rs, approval_handler.rs, approval_handler/intake.rs, approval_handler/answers.rs, compaction.rs, context_window.rs, command_state.rs, event_mapper.rs, agent_message_partial.rs, error_notification.rs, effective_model.rs, fork.rs, fork_pin.rs, history.rs, child_work.rs, collab_card.rs, collab_resolve.rs, collab_activity.rs,…
- `codex-2`: Read in full: jsonrpc.rs, jsonrpc/{dispatch,parsing,process,write_guard,stderr}.rs, history_load.rs, history_page.rs, rollout_reader.rs, rollout_stream.rs, rollout_fork.rs, rollout_turns.rs, rollout_reconstruct.rs, rollout_apply_patch.rs, read_tool_result_from_rollout.rs, question_record.rs, question_log.rs, parent_id_sink.rs, presentation_sink.rs, presentation_history.rs, presentation_fields.rs,…
- `codex-3`: I read every slice file in full except: thread_item_variants.rs (skimmed; it is only serde structs), types.rs (read in full; types only), and the *_tests.rs companions (I read only idle_activity_tests and turn_steer tests). I followed calls out of the slice into idle_offload.rs, compaction_state.rs, compaction.rs, child_work.rs, jsonrpc/process.rs, effective_model.rs, rollout_reader::resolve_rollout_path and…
- `codex-3.p2`: I read every slice file in full except thread_item_variants.rs, which I only skimmed (lines 230-294 and the DynamicToolCall types). I skipped the test files: session_compaction_tests.rs, thread_request_tests.rs, transcript_tests.rs, turn_config_tests.rs, turn_error_tests.rs and turn_lifecycle_tests.rs. I traced calls out of the slice into idle_offload.rs, spawn_prep.rs, send_entry.rs, send/delivery.rs,…
- `daemon-misc`: I did not read the test-only files in full: manager_tests_signals.rs, client_tests.rs, framing_tests.rs, registry_tests.rs, journal_tests.rs, shutdown_tests.rs and the cli *_tests.rs files. Of test_fixtures.rs I read only the first 50 lines. cli/update/error.rs was not read (error enum only). Every other source file in the slice was read in full. Suspicions I did not report: (1) After a session is replaced, the old…
- `db`: I read every listed file in full except that I only skimmed sql_types.rs past line 80 (the FromSql/ToSql impls). I did not read the test files beyond devices.rs and parts of chat_segments.rs. Suspicions I dropped for lack of a confirmed trigger: (a) chat_segments.rs:121 record_native_id's Rebound branch overwrites the native id without checking backs_closed_segment. A returning provider-switch segment runs on an…
- `display-1`: I found no medium- or high-severity candidate I would bet on, so the list is empty. Read in full: decoders.rs, display_assistant.rs, display_helpers.rs, display_pipeline.rs, display_pipeline_markers.rs, display_tool_groups.rs, display_user.rs, hidden_boundary.rs, incremental/{mod,fold,group,ordinals,patches,post_process,projector,refold,result_index,rewind}.rs and…
- `display-2`: I read in full: lib.rs, projection/{mod,delta,full_rebuild,raw_changes,snapshot}.rs, message_grouping.rs, turn_boundary.rs, presentation_grouping.rs, presentation_display.rs, tool_grouping.rs, tool_grouping_children.rs, task_subject_backfill.rs, tool_call_timing.rs, truncate_tool_content.rs, message_parsing.rs, message_parsing_attachments.rs, parse_ask_user_question.rs, parse_question_reply.rs,…
- `display-2.p2`: I read in full: lib.rs, the projection/* files (delta, full_rebuild, mod, raw_changes, snapshot, and the delta/full_rebuild tests), message_grouping.rs, message_parsing.rs, message_parsing_attachments.rs, parse_ask_user_question.rs, parse_question_reply.rs, parse_unified_diff.rs, presentation_display.rs, presentation_grouping.rs, task_subject_backfill.rs, tool_call_timing.rs, tool_categorization.rs,…
- `git`: I read all 21 slice files. I did not read the test files in full. I only skimmed the names in branches_tests.rs, update_tests.rs and commit_tests.rs, and skipped device_tests.rs, issues_tests.rs, issues_errors_tests.rs and the parser tests. Worktree add and remove live outside this slice (mainframe-services workspace/worktree.rs), so I checked them only through how they use parse_worktree_list. The basename…
- `git.p2`: I read all 21 slice files in full. I did not read the slice's *_tests.rs files line by line: I checked them only for coverage of the specific triggers above. Code read outside the slice to confirm paths: mainframe-server routes git_write.rs, git_chat.rs, worktree.rs and part of git.rs; mainframe-services workspace/worktree.rs (remove_worktree, get_worktrees); mainframe-plugins todos_github run/mod.rs and…
- `launch`: I read every production file in the slice except resolve_cloudflared.rs and tunnel_error.rs. Test files I read only in part: launch_manager_tests_child_registry.rs, launch_manager_tests_start_stop.rs and launch_manager_tests_exit_order.rs, plus grep listings. I did not read launch_manager_tests_events_and_output.rs, launch_manager_tests_clean_env.rs or the sweep_tests_* files. Suspicions I dropped as low severity…
- `launch.p2`: I read every non-test source file of the slice except resolve_cloudflared.rs, tunnel_error.rs (only grepped) and lib.rs. Of the test files I skimmed launch_manager_tests_child_registry.rs, launch_manager_tests_exit_order.rs and port_tunnel_registry_tests.rs (abandon section). I did not read launch_manager_tests_clean_env.rs, launch_manager_tests_events_and_output.rs, launch_manager_tests_start_stop.rs or the…
- `mobile-1`: I did not read the 37 gallery screens (app/gallery/*); they are fixture and demo pages. I skimmed but did not study components/SessionRow.tsx, ProjectCard.tsx, FilterPills.tsx, chat/ChatQuotaPill.tsx and chat/ChatWorktreeLine.tsx. I read in full: app/_layout, welcome, chat/[chatId], (tabs) layout plus sessions, projects and settings, sandbox, settings redirect, ConnectionOverlay, PairCodeInput, Composer, DraftChat,…
- `mobile-1.p2`: I did not read most of the app/gallery/* pages (dev-only demo routes reachable only by deep link; I checked gallery/_layout and the useSeedServers fixture they share), or ProjectCard.tsx past line 40. Known or dropped: the queued-edit draft overwrite is already reported as mobile-2-3, and the picker and chat-reference bugs as mobile-3-3 and 3-4. I checked these paths and found nothing new: the server-switch races…
- `mobile-2`: I did not read: ImageLightbox, ReadOnlyFooter, AttachmentThumbs, ComposerChip, ComposerToolbar (skimmed), EditingBanner, FeaturesSheet, ProviderSegmented, PasteInputWrapper, QuotePill, SheetBackButton, config-data, TranscriptWebView, DaemonSelectorCard, status.ts, ConsolePage, ConsoleSheet, PreviewPage, SandboxHeader, SandboxTabBar, SessionListControls, ProviderCliGroup, ProviderCliRow, UsageGroup, or any of…
- `mobile-2.p2`: Skimmed or not read in full: ComposerChip.tsx, SheetBackButton.tsx, ReadOnlyFooter.tsx, RenameSessionSheet.tsx (already reported), ImageLightbox.tsx past line 80, and ui/btn.tsx, chips.tsx, code-boxes.tsx, group.tsx, nav-bar.tsx, provider-logo.tsx (presentational). Considered and dropped as low severity or a rare sequence: RepairSheet marks a non-active server 'connected' without connecting; the setPermission…
- `mobile-3`: Not read (UI-only, constants or formatting): components/ui/segmented.tsx, sheet-row.tsx, sheet.tsx, spin.tsx, tab-bar.tsx, text.tsx, toast.tsx, toggle.tsx, components/welcome/BrandMark.tsx, hooks/useNow.ts, lib/chat-segments.ts, lib/cli-update-format.ts, lib/copy.ts, lib/format-duration.ts, lib/model-tuning.ts, lib/quota-format.ts, lib/worktree-label.ts, store/index.ts. Lower-severity observations I left out: a…
- `mobile-3.p2`: I did not read these closely: components/ui/segmented.tsx, sheet-row.tsx, spin.tsx, tab-bar.tsx, text.tsx and toggle.tsx (I only skimmed their effects), components/welcome/BrandMark.tsx, lib/copy.ts, lib/cli-update-format.ts, lib/quota-format.ts, and the rest of lib/api.ts after line 150. I read everything else in the slice. These issues are real but low severity, so I left them out: chat.ended is mapped to status…
- `orchestration`: Slice files not read: test_fixture.rs, test_port_state.rs, test_port_steer.rs, test_previews.rs (test-only fakes). test_tasks.rs read only in part (lines 95-185). Of the *_tests.rs files I read service_tests.rs and lifecycle_tests.rs; the others I checked by test name only. All 38 non-test source files of the slice were read in full, plus the server port in mainframe-server/src/orchestration_deps (mod.rs,…
- `orchestration.p2`: I did not read: tools/chat_read_items.rs, errors.rs, system_prompt.rs, steer_backoff.rs, turn_flags tests, test_fixture.rs, test_port*.rs, test_previews.rs, test_tasks.rs, and most of tools/mod.rs. I read only parts of tools/chat_read.rs, input.rs, ports.rs and tools/html_render.rs. I checked these and did not report them: the permission-mode clamp and check_ceiling (sound; an explicit Codex `auto` is accepted…
- `plugins-github`: I read all the non-test source files of the slice in full (mod, schema, labels, touch, reconcile/*, run/*, pairing/*, store/*, routes/*) and the GitHub client (mainframe-github/src/issues.rs, issues/types.rs). I only grepped the test files: labels_tests, reconcile_tests_labels, pairing_tests, fake_github and acceptance_tests_resilience. I did not read in full the acceptance_tests_* files (field_sync, labels_wire,…
- `plugins-github.p2`: I read all the non-test source files of the slice in full: run/*, reconcile/*, pairing/*, routes/*, store/*, touch.rs, labels.rs, schema.rs, mod.rs. I also read the out-of-slice callers: mainframe-github issues.rs and types.rs, the daemon port wiring, todos/repo.rs, the UI sync store and control, and the client-core API. I only skimmed or grepped the test files (acceptance_tests_*, reconcile_tests_*,…
- `plugins-todos`: I read in full: repo.rs, routes.rs, input.rs, types.rs, mod.rs, respond.rs, migrations.rs, attachments.rs, attachment_context.rs, db_context.rs, context.rs, context/notification.rs, chat_service.rs, ui_context.rs, lib.rs, github_port_guard.rs and manager.rs. For tests_mutations.rs and tests_sessions.rs I read only the test names and the milestone lines. I did not read github_port.rs (types only),…
- `server-acp-ws`: Slice coverage: all 32 production files of the slice were read in full (acp_ws.rs, dispatch.rs and dispatch/*, facade_conn.rs and facade_conn/*, hub.rs and hub/*, hub/history_tail/store.rs, ports.rs), plus the test files hub_tests_part_1.rs, hub_tests_turn_start.rs, hub_tests.rs, hub_tests_gate_tests.rs, hub/row_states_tests.rs and parts of dispatch/gate_answers_tests.rs. Slice test files NOT read:…
- `server-root`: I read every external_mcp file in full (mod, auth, clients, configure, definitions, dispatch, input, mutations, prompt, reads, wait, answer) and found no defect I would bet on. Auth, the Host/Origin/forwarded checks, the tool gating and permission ceiling, the plan-approval mode, wait slots and read paging all look sound. I also read in full: websocket.rs, chat_viewers.rs, ws_file_watch.rs, ws_schemas.rs,…
- `server-root.p2`: I read every external_mcp file in full, plus websocket.rs, acp_ws.rs, chat_viewers.rs, net.rs, cors_origin.rs, http.rs, ctx.rs (lines 120-249), path_utils.rs, session_edits.rs, ws_file_watch.rs, worktree_membership.rs, session_kill_bridge.rs, ripgrep.rs, ripgrep/sink.rs, bounded_read.rs, chat_deps_segments.rs, orchestration_handoff_support.rs and most of fs_utils.rs. I did not read bootstrap.rs, db.rs,…
- `server-routes-1`: I did not read the test-only files: chats_tests_part_1/2/3.rs (only a slice of part_2), chat_side_chat_tests_part_1/2.rs, automations/automations_tests_additional_cases.rs, artifact_preview cache/recover/retention tests. Every handler file in the slice was read in full. Engine-side logic behind automations, webhook, interaction and credential routes was not followed (it lives in mainframe-automations). The…
- `server-routes-1.p2`: I read every non-test source file in the slice in full: adapter_catalog, adapter_model, adapters, agent_outbox, artifact_preview with cache, compose, recover and retention, attachments, auth, auth/confirm, automation_admin, automation_credentials_github, automation_webhook, automations, automations/registration, background_tasks, body, chat_commands, chat_commands_queue, chat_create/mod, chat_discard, chat_fork,…
- `server-routes-2`: I did not read these test-only files in full: git_remotes_tests.rs, git_write/branch_identity/tests.rs (I read only its function names and asserts), branch_identity/remote_delete_test.rs, branch_identity/test_fixtures.rs, html_previews/document_test_support.rs, worktree/attach_tests.rs. I read every non-test file in the slice. Leads I set aside: rename_branch and delete_branch clear worktree bases before git runs,…
- `server-routes-2.p2`: I did not read device.rs, external_sessions.rs, files/external.rs, files/search.rs, git_remotes.rs, health.rs, lsp_routes.rs, mcp.rs, mod.rs, notifications.rs, quota.rs, search.rs, session_transcripts.rs, settings.rs, settings/idle_settings.rs, settings/providers.rs, setup_advisor.rs, skills_registry.rs, suggestions.rs, tunnel.rs, tunnel/store.rs or git_write/branch_identity/test_fixtures.rs. I checked and set…
- `server-setup`: I read in full all of cli_update (mod, install, latest, status, generation, env, run) and all of skills_cli (mod, run, locks, args, validate, manifest, resolve, probe_parse, catalog, catalog_parse), plus fingerprint.rs, manifests.rs, recommend.rs, rule.rs, rules/hooks.rs, routes/skills_cli.rs, routes/setup_advisor.rs and part of rules_tests_hook_snippets.rs and install_tests.rs. Not read:…
- `server-setup.p2`: I read these in full: cli_update mod/env/install/latest/status/generation/run; skills_cli mod/run/args/locks/validate/resolve/manifest/catalog/catalog_parse/probe_parse; setup_advisor mod/fingerprint/manifests/rule/recommend/rules/hooks; routes skills_cli.rs and setup_advisor.rs. I only grepped command lines in rules/mcp.rs, plugins.rs, subagents.rs and skills/aggregator_*.rs. I did not read…
- `server-wiring`: I skimmed or did not open these: ctx/builder/test_defaults.rs (read only its first 60 lines, test-only), wiring/shutdown/fixture.rs (test fixture), and the *_tests.rs files beside the slice (I checked them only by grep). I spotted a possible issue outside this slice and did not pursue it. `DaemonEventSource` forwards every terminal chat.updated, including automation-created chats. `AgentVerb::register` runs only…
- `server-wiring.p2`: I skimmed or did not read: ctx/builder/test_defaults.rs (test-only), wiring/shutdown/fixture.rs (test fixture), suggestions/mod.rs (re-exports), middleware/mod.rs (3 lines). I read every other slice file in full. I found other issues and left them out, because the brief asks only for medium or high and these are low or design questions. (a) DbProjectRegistry's doc says it falls back to the daemon cwd, but with no…
- `services`: I read every production file in the slice in full. Not read: the test files attachment_store_tests_part_1/2, quota manager_tests_part_1/2/3, merge_tests, scheduler_tests, status_tests, window_lifecycle_tests, backoff_tests, keying_tests, file_watcher_tests, notification_config_tests, push_service_tests, provider_config_tests, scope_tests, worktree_tests, worktree_checkout_tests, and…
- `tauri-shell`: Not read, or only skimmed: memory_logger.rs, memory_logger/macos.rs, graphite.rs, preview/bridge.rs (BRIDGE_JS), preview/capture_macos.rs, preview/capture_stub.rs, preview/crop.rs, shell_env/kill.rs, presence/idle_macos.rs, presence/idle_stub.rs, main.rs, commands/mod.rs, the second half of shell_env/cache.rs (the write and startup-file checks), and most of log_sink.rs (read only data_dir and the purge and host_log…
- `ui-auto-editor`: I read these slice files in full: AutomationEditor.tsx, draft.ts, definition-actions.ts, stamp-agent-project-id.ts, retry-idempotency.ts, save-issues.ts, use-project-branches.ts, use-automation-trigger-sources.ts and GithubDeviceConnect.tsx. I read AddStepMenu.tsx up to line 120 and grepped Recipe.tsx, WhenCard.tsx, RetryBody.tsx and LoopBody.tsx. Outside the slice I read packages/types output-name.ts,…
- `ui-auto-editor.p2`: Read in full: AutomationEditor, draft, definition-actions, Recipe, BlockCard, StepCard, ParallelBody, AutomationProjectPicker, stamp-agent-project-id, GithubDeviceConnect, GithubCredentialConnect, CredentialConnect, AgentConfig, WorktreeMenu, ModelMenu, resolve-step-adapter, TriggerTextField, use-automation-trigger-sources, VariablePickerButton, use-project-branches, WaitConfig. Read in part: WebhookTriggerCard,…
- `ui-auto-rest`: I read all 43 files of the slice in full. Out of slice, I read parts of editor/AutomationEditor.tsx to confirm that the project can change on save, and the list of test names. I did not check how the client-core WebSocket client reconnects. Nothing in the automations store refetches after a reconnect, so automation events missed while disconnected may leave runs looking stale, but I did not confirm this. I did not…
- `ui-auto-rest.p2`: I did not read these slice files in full: describe/DescribeFlow.tsx, describe/DraftPreview.tsx, details/DetailsOverview.tsx, the domain/* files (chip-parts, chip-text-convert, command-preview, comparators, output-name, tokens, trigger-summary, validate), run/RunTrace.tsx (only grepped, since the first pass covered it), run/RunStepRow.tsx (lines 78-80 and 137-139 only), run/RunRepeatGroup.tsx (grepped),…
- `ui-auto-rest.p3`: Not read: contract.ts, data/gateway.ts (types only), domain/*.ts (5-10 line re-export modules), library/BlankState.tsx, library/LastRunPill.tsx, library/TriggerChips.tsx, parts/SegmentedControl.tsx. A re-click on the already-open automation in the sidebar lands on Overview instead of the latest run (AutomationDetails effect keyed on automationId alone). I judged it low and did not report it, per the budget notice.
- `ui-chat-rest`: Not read: links/FootnoteLink.tsx, links/WebLink.tsx, smart-actions/InstructionChip.tsx, smart-actions/SmartLink.tsx, smart-actions/remark-smart-actions.ts, smart-actions/smart-actions-context.tsx, transcript-density.ts, format-duration.ts, format-step.ts, view-model/convert-acp-item.ts, workflow/WorkflowAgentRow.tsx, workflow/WorkflowPhaseList.tsx (only its keys grepped), workflow/WorkflowPip.tsx,…
- `ui-components-1`: I read every stateful file in full: ConfirmDialogHost, ToastDetailsHost, picker-tree-model, use-picker-tree, all of trigger-engine (detect, navigation, selection, types, use-trigger-field, TriggerFieldPopover), questionnaire, disclosure-state, dialog-resize, assistant-ui/attachment, directive-text, quote, project-chip, fade-label, and the copy button in code-block. To confirm paths I followed calls out of the slice…
- `ui-components-2`: I read all layout files in full except NavRailButton, TitleBarButton and surface-icons, which I only grepped for state, effects and handlers. I did not read these components/ui primitives in full: select, tabs, separator, skeleton, spinner, switch, textarea, toggle, toggle-group, tooltip, section-header, sidebar/menu, sidebar/sections, sidebar/index. Of those I only grepped for state, effects and timers.…
- `ui-composer-1`: I read every listed file except these, which I did not open or only skimmed as presentational or constants: draft-content/DraftTile.tsx, lexical/ComposerChip.tsx, config-toolbar/ContextBreakdownView.tsx, WorktreeNotice.tsx, toolbar-button.ts, tuning-warning-copy.ts, composer-card-context.tsx. I followed calls out of the slice into use-submit-composition.ts, use-chat-thread-runtime.ts (onNew/restoreAttachments),…
- `ui-composer-2`: I read every listed file in full except for lexical/ComposerChip.tsx and lexical/ChipTextEditor.tsx (not listed; I only skimmed ComposerLexicalField). For these I relied on reading rather than checking library behaviour: assistant-ui's composer client proxy and react-lexical SyncPlugin behaviour (node_modules not opened); composer-field.tsx and Composer.tsx, which are outside the slice; and the daemon side of…
- `ui-composer-2.p2`: I did not read lazy-fields.ts, chip-editor-class.ts, TopStrip.tsx, strip-chrome.ts, command-trigger-wiring.tsx or trigger-field-aria-context.tsx. I read SegmentQuotePill.tsx only in part. I skimmed the remaining lexical files (lexical-edits, typed-chips, composer-chip-formatter, composer-lexical-plugins, chip-plugins, chip-caret) for state and scoping problems only and did not trace their edge-case grammar. Files…
- `ui-daemon`: I read every slice file in full except pairing-steps.tsx, which I read through grep plus the Step0Body and FooterStep1 sections. I did not open the RequestToastBody and request-model tests, the daemon tests beyond their test names, or the draft-carry internals beyond canUndo, leave and return. RequestToasts and project-scope were checked and nothing in them would hold up. The quota merge rules out duplicate…
- `ui-daemon.p2`: I skimmed daemon-status.tsx and pairing-shared.tsx (status and phase constants plus presentational parts) and did not read them line by line. I read all other slice files in full. Out of slice, I did not trace the Tauri host bridge (daemonsRemove and whether it erases the keyring token), the client-core ws-client's reaction to retoken, or the quota store's merge of partial rate-limit pushes. Request-toasts and…
- `ui-editor`: I did not read these slice files: MarkdownPreview.tsx, SaveStatusChip.tsx, cm-setup.ts, comment-gutter-markers.ts, comment-gutter.ts, resolve-comment-range.ts, lsp/references-panel.tsx, markdown-block-range.ts and markdown-notes-context.ts. I read only the first ~200 lines of lsp/cm-lsp-extensions.ts. I also found a weaker candidate I chose not to report: in split panes, diff-nav.ts uses a global last-mount-wins…
- `ui-editor.p2`: Not read, or only skimmed: CmDiffEditor.tsx lines 1-200, CmEditor.tsx lines 1-60, DiffHeader.tsx (only grepped), SaveStatusChip.tsx, cm-setup.ts (only applyValueUpdate, via lib), context-menu/EditorContextMenu.tsx, editor-banners.tsx, InlineCommentWidget.tsx, comment-gutter-markers.ts, comment-gutter.ts, resolve-comment-range.ts, lsp/cm-lsp-extensions.ts, lsp/references-panel.tsx, use-file-watch-reload.ts and…
- `ui-files`: I read all 33 slice files. I also read use-picker-tree.ts, intent-subscriber.ts (the reveal paths) and store/files.ts. I did not check whether viewer tabs from another scope can render under the active identity (layout/run-pane scoping). I did not follow the note semantics in useFileTabNotes or CmEditorWithComments. The file-tree-memory store internals I read only through their callers.
- `ui-files.p2`: I read all 33 slice files in full. Segmented.tsx I read only through its usage (it is a presentational toggle). Outside the slice I read only what I needed to confirm paths: EditorTab/EditorTabBody, WorkspaceSurface, intent-subscriber reveal/open handling, use-picker-tree, use-file-notes, the ZoomableImage props and client-core getFileForView. I followed the daemon search route only far enough to see that results…
- `ui-gates`: All 50 slice files were read in full; none skipped. Outside the slice I read only what was needed to confirm the two paths (client-core reducer and state, acp-client, side-chat and workspace-chat tab bodies, ThreadFooter, RequestToasts, chat-extras, and the daemon's acp_ws hub/handlers, dispatch, gate_answers, facade_conn, chat_viewers). Nothing was built or run, so both candidates rest on reading. Not verified in…
- `ui-gates.p2`: I found no candidate at medium or high severity that I would bet on. I checked these paths: - The answer path end to end: ChatGateMount's FrontGate guard, AcpChatController.replyToPermission, AcpGateTracker and AcpClient.respondPermission. When the socket is lost, requireConnection throws synchronously, so the card stays and the user gets a toast. The fallback id gate-{requestId} matches the Rust gate_request_id.…
- `ui-git-review`: I did not read these slice files (all presentational): packages/ui/src/features/git/BranchGroupSection.tsx, packages/ui/src/features/review/ReviewPanelHeader.tsx, ReviewScopeSwitcher.tsx and ReviewFileToolbar.tsx. Lower-value observations I did not pursue: (1) with search text typed, the quick-action label reads 'Create branch "<search>"', but onNewBranch opens the dialog with an empty name…
- `ui-git-review.p2`: I read all 31 slice files in full, plus ChangesButton, BottomStrip (BranchPart, SessionLocation), part of DraftBranchPicker, after-first-paint, BranchPopover.test.tsx, and the daemon's git branches, worktree-delete and branch-diffs routes. I did not report these because they are low severity or I could not confirm them: - The conflict dialog's `aborting` spinner never shows: handleAbort calls withBusy without the…
- `ui-lib-1`: I read every file in the slice. Most of packages/ui/src/lib/api/*.ts are one-line bindings to client-core factories. I did not follow those into client-core except for http, the side-band ws-client and the acp-client reconnect logic. Leads I checked and rejected: (1) disposeDaemonSession calls daemonWs.disconnect(), which leaves pendingMessages and the file-watch registry in place, so daemon A's buffered frames are…
- `ui-lib-2`: I skimmed or did not read in full: editor/file-types.ts, editor/format-line-comment.ts, format-line-comment.ts, error-message.ts, git-status-kind.ts, host/fake-adapter.ts, icons/bot-filled.tsx, lsp/symbol-kind.ts, overlay-scrollbars/geometry.ts, scroller.ts, thumb.ts, terminal-lines.tsx, utils.ts. All of these are pure helpers or constants with little state. I looked at and dropped: preview…
- `ui-lib-2.p2`: I read these closely: daemon/ws-client.ts, use-daemon-is-local.ts, editor/apply-value-update.ts, copy-reference.ts, both format-line-comment.ts, files/* (file-href, file-ref, file-uri, local-image), host/index.ts, tauri-adapter.ts, tauri-preview.ts, launch-scope.ts, lsp/auto-connect.ts, lsp/index.ts, lsp/lsp-client.ts lines 130-633, model-catalog.ts, model-tuning.ts, session-nav.ts, tauri/bridge.ts,…
- `ui-messages-1`: I did not read UserBubble.tsx, action-icon-button.tsx, file-ext-colors.ts or turn/RowGlyph.tsx, which are presentational or constants. Hooks outside the slice I did not follow: use-historical-steps, agent-world useAgentStop, use-row-open and chat-extras retryMessage (round 1 suspicion 9 covers retry). For candidate 1, I did not confirm in a running app that the nested side-chat AuiProvider resolves threadListItem…
- `ui-messages-1.p2`: I did not read these slice files: ProviderSwitchMarker.tsx, ReviewCommentCard.tsx, UserBubble.tsx, action-icon-button.tsx, code-snippet.tsx, file-ext-colors.ts, nested-transcript-context.tsx, MessageRenderBoundary.tsx (already reported), turn/RowGlyph.tsx. I skimmed AgentSteps, HistoricalAgentSteps and AgentRow but did not trace their helpers (use-historical-steps, subagent-result-round, agent-result-view). I saw…
- `ui-messages-2`: I read every file on the slice except tool-icons.ts, which holds only constants. I followed calls out of the slice into AgentRow, HistoricalAgentSteps, AgentSteps, DelegateRow, use-conversation-thread, ChatTabBody, SideChatTabBody, the segment store and model, store/layout.ts closeRunTab, session-list-router and bottom-pin beginLock. I dropped two suspicions because SubagentTabBody.history.test.tsx:138-158 pins the…
- `ui-messages-2.p2`: I did not read these slice files in full: tool-icons.ts and transcript-glyphs.ts (constants), and use-trace-turn-state.ts beyond its trace-only effects. I read nested-turns.tsx, use-quote-message.ts, turn-context.tsx and chat-turns.ts, but I did not hunt again for the two candidates the first pass already reported there. I looked at the paging math in subagent-window.ts and the gap handling in…
- `ui-misc`: I read all 25 slice files. I followed calls into store/layout.ts, store/tutorial.ts, DelegatedGateProbes.tsx, agent-provenance (client-core), the client-core embed bridge schema, the mobile useTranscriptBridge, and the daemon artifact_preview prepare and download path. The embed bridge (send dedupe by requestId, observe, act), use-delegated-gate-sessions, use-scroll-memory, use-sticky-insets, ConfirmDialog and…
- `ui-preview`: I read all 34 files in the slice in full, except url-tab/UrlTabDnsNotice.tsx (26 lines, presentational only). Outside the slice I read only what I needed to confirm a path: tauri-preview.ts onNavigate, BRIDGE_JS navigation reporting, and preview_navigate in app-tauri. I did not read the store/port-tunnels.ts internals (clearPortTunnelEntry, applyPortTunnelEvent, errorOrigin) or the daemon tunnel consumer registry,…
- `ui-preview.p2`: I did not read PreviewDeviceToggle.tsx or UrlTabDnsNotice.tsx; both are trivial presentational files. I also found a possible issue in use-preview-capture.ts: annotationPopoverOpen is per instance, but captures are global, so a popover stays stale-open after another tab submits or cancels. I left it out because it is low severity. The preview tunnel fallback, launch start and stop, occlusion, geometry and…
- `ui-run`: I did not read these slice files in full: shortcuts/render-chord.ts, shortcuts/platform.ts, shortcuts/shortcut-types.ts and shortcuts/ShortcutIndexBadge.tsx (types or rendering only). I followed calls out of the slice to store/sandbox.ts, store/terminal-intent-subscriber.ts, store/terminal-cleanup.ts, the addRunTab reducer in store/run-pane.ts, layout-persist (terminal tabs are not persisted), KeybindingsPane and…
- `ui-run.p2`: I read every file in the slice except shortcut-types.ts, which is only types. I left out three other leads. The LSP client and server are keyed per project, so the palette's @ symbol search in a worktree chat uses another checkout's server, but daemon-misc-1 and server-root-1 already report that. In the ⌘J terminal-spawn race, a chat switch during PTY creation adds the tab to the other chat's run state; it is out…
- `ui-session-panel`: I did not read ActivitySpinner.tsx (6 lines, presentational). I found and dropped these as low severity or intentional: Escape not closing the overlay when two overlays are open (only the 'main' column ever renders a panel); a stale session context rendering for one frame after a chat switch, which makes the attachment grid fetch the old ids under the new chat; the output dialog reopening when you return to a chat…
- `ui-sessions-new`: I read all 38 slice files. filter/apply-session-filters.ts and filter/tags-in-use.ts only re-export client-core, and I did not follow them into packages/client-core. I followed calls out of the slice into new-thread-ready-store.ts, archive-confirm-bridge.ts, chats-remote-adapter.ts (archive path), unsent-store.ts, DraftStrip.tsx, DegradedChatCard.tsx (delete path), and the aui core archive and Radix MenuRadioItem…
- `ui-sessions-root`: I skimmed or did not read these presentational files: SessionMetaCard.tsx, SessionRowBody.tsx, ScopeSummary.tsx, SessionSortMenu.tsx, TagRecolorPanel.tsx, ProjectAvatar.tsx, NoProjectLabel.tsx, SessionGroupHeader.tsx, SessionProjectTile.tsx, lineage-glyph.ts. Two suspicions I did not pursue. First, the rename inputs (SessionRowRename and the TagRegistryRow RenameInput) commit on blur as well as on Enter or Escape;…
- `ui-sessions-root.p2`: Not read in full: SessionMetaCard.tsx (skimmed its handlers only), SessionsFilterMenu.tsx, SessionSortMenu.tsx, TagRegistryItemMenu.tsx, ProjectAvatar.tsx, NoProjectLabel.tsx, SessionGroupHeader.tsx, SessionProjectTile.tsx, SessionRowItemScope.tsx, DialogRowList.tsx, lineage-glyph.ts, ExternalSessionRow.tsx (partial). I checked these and dropped them as low or too rare: reloadProjects dedup can hand Add/Remove…
- `ui-sessions-runtime`: All 42 slice files were read in full (sessions/ws, sessions/runtime, the 17 sessions/view-model re-exports and their sources in packages/client-core/src/sessions/view-model); none skipped. The count of 105 includes out-of-slice files followed to confirm paths (daemon event scope, WS fanout, archive/discard/remove-project emitters, task tracker bridge, chat controller and WS subscription, RequestToasts, assistant-ui…
- `ui-sessions-runtime.p2`: I read in full every runtime/ and ws/ file in the slice, plus the client-core implementations behind the view-model re-exports: chat-to-thread-custom, task-chats, project-activity, session-status, session-unread, initial-session, session-fallback, group-sessions, draft-identity, archived-sessions, same-data, relative-time and fork-availability. The view-model files in packages/ui are one-line re-exports. I did not…
- `ui-settings`: I read every listed file in full except panes/shared/SettingGroup.tsx, which is presentational. I did not read the helpers outside the slice in depth: useCliModel, the store/cli-update and port-tunnels stores, effective-bindings, or the global shortcut dispatcher. So I did not confirm whether the dispatcher would also fire during two-row recording. I did not measure how long getProviderSettings takes, which bears…
- `ui-settings.p2`: I read every slice file in full except ModelDropdown.tsx, ProviderCliManualCommand.tsx, ProviderCliOutput.tsx, ConfigConflictsWarning.tsx, SettingGroup.tsx and KeybindingRow.tsx, which the first pass covered. Lower-severity suspicions I left out under the medium-or-higher budget rule: (1) NotificationsPane.tsx:28-37. When one leaf PUT fails, loadGeneral(GET) can revert a concurrent toggle whose PUT is still in…
- `ui-setup-advisor`: I did not read these slice files: skills/CliUnavailable.tsx, EvidenceDisclosure.tsx and skills/scope-label.ts. They are presentational or constants. I read only skills/__tests__/harness.ts and SkillsSection.loading.test.tsx; I listed the other test files but did not open them. I checked the open todos DB and PRs #1241-1252 only by grep on the round-1 report ([bug-hunt.md](bug-hunt.md)), which has no advisor or skills hits. I did not query the…
- `ui-setup-advisor.p2`: I read all 24 slice files in full, plus daemon skills_cli/manifest.rs and the locks grep. Dropped as low or unverifiable: (a) InstallBand's Install stays enabled while a row uninstall is in flight (canInstall ignores uninstallingKey). The daemon's per-scope lock returns Busy for the same scope, so the harm is small. (b) loadCatalog has no seq guard: a late failure after reset() leaves catalogStatus 'unavailable'…
- `ui-store`: I did not read these slice files: app/ConnectionOverlay.tsx, app/ConnectionStatusContext.tsx, app/OverlayScrollbars.tsx, app/ThemeEffect.tsx, app/main.tsx, store/theme.ts, store/ui-prefs-migrations.ts. I followed calls out of the slice into EditorTab.tsx, use-file-watch-reload.ts, WorkspaceSurface.tsx, use-session-list-router.ts, url-tab-id.ts and tunnel-consumers.ts. Other findings I judged low or intended and did…
- `ui-store.p2`: Not read in full: store/theme.ts, app/ThemeEffect.tsx, app/main.tsx, app/OverlayScrollbars.tsx, app/ConnectionStatusContext.tsx, store/agent-tab-identity.ts, store/workspace-slide.ts, store/ui-prefs-migrations.ts. Skimmed only: the outside-slice code followed to confirm paths (use-session-list-router, sandbox ws router, daemon switch/dispose, initialize-draft, Rust close.rs). Lower-confidence leads I did not…
- `ui-tabs`: I read all 23 slice files in full. I also read the aui core RemoteThreadList (switch, list, initialize), use-start-new-session, open-new-thread-draft, conversation-tabs, chats-remote-adapter, list-load-state and parts of use-session-list-router. I dropped these as low severity or not reachable: a drag ending outside the pill leaves draggedRef set, so the next click on that tab is swallowed (low); useOpenSideChat…
- `ui-tasks-github`: I did not read SyncReportRow.tsx, sync-format.ts or workflow-labels.ts in full (formatting and constants only), and I did not read the test files in full, only skimmed them to check coverage. All other slice files I read in full, along with TasksBoard.tsx, TaskCard.tsx, the client-core todos-github API, and the daemon's publish_task and import_issues.
- `ui-tasks-github.p2`: I read all 16 slice files in full. I also followed calls into TasksBoard.tsx and TaskCard.tsx (excerpts) and into the daemon's todos_github pairing, import and publish code, routes/pairs.rs, routes/link.rs, store/link.rs, store/runs.rs (prune) and schema.rs. I did not read the existing UI tests beyond grepping PublishTaskDialog and LinkRepoDialog tests for busy or disabled cases, or use-todos-store.load's error…
- `ui-tasks-root`: I skimmed or did not read: FilterMenu.tsx, SortMenu.tsx, TaskProjectBadge.tsx, task-palettes.ts (presentational/constants). The root-level DependencyPicker.tsx, LabelAutocomplete.tsx, TaskAttachments.tsx, TaskMetaFields.tsx and TaskSelectFields.tsx look like dead code: only root TaskMetaFields/TaskSelectFields import each other, and the live modal uses the sidebar/ copies. I confirmed no live importer with grep but…
- `ui-tasks-root.p2`: I did not read these files closely: SortMenu.tsx, TaskProjectBadge.tsx, task-palettes.ts, sidebar/TaskSelectFields.tsx, and the root-level duplicates DependencyPicker.tsx, LabelAutocomplete.tsx, TaskAttachments.tsx, TaskMetaFields.tsx and TaskSelectFields.tsx. A grep shows the root duplicates are reached only through the root TaskMetaFields.tsx, and nothing imports that file. I skipped two ideas as known or already…
- `ui-tasks-root.p3`: I did not read these closely: FilterMenu.tsx, SortMenu.tsx, TaskMetaFields.tsx, TaskProjectBadge.tsx, TaskSelectFields.tsx, TasksFilterBar.tsx, task-palettes.ts, sidebar/AttachmentLightbox.tsx, sidebar/TaskProjectChips.tsx and sidebar/TaskSelectFields.tsx. I skimmed TaskCard.tsx (only lines 40-120). The top-level DependencyPicker.tsx, LabelAutocomplete.tsx, TaskAttachments.tsx and TaskMetaFields.tsx look like dead…
- `ui-thread`: I did not read scroll-owner-trace.ts, scroll-trace-events.ts, scroll-trace-motion.ts, scroll-trace-reads.ts or scroll-trace-rows.ts. They are the opt-in scroll diagnostics and are off by default. I read every other file in the slice in full. Calls I followed out of the slice: ChatTabBody/SideChatTabBody (mount and keying), useTurnSelector, findByChatId, and close.rs archive_chat. In the scroll machinery…
- `ui-tools-parts`: Not read: packages/ui/src/features/chat/tools/bodies/Surface.tsx (presentational only). I read every other slice file in full. I traced FileRefLink's absolute-to-relative path handling (a main-checkout path in a worktree chat opens and previews the worktree's file), but that matches open todo #603, so I did not report it. Tests next to the code were only skimmed, and nothing was run. Multi-daemon port scoping for…
- `ui-workspace-chat`: I read all 31 slice files in full. Outside the slice I read draft-stash, use-chat-thread-runtime (send and draft parts), use-chat-runtime-hook, offload-release, chat-actions send and retry, chat-reconcile, the layout store, SurfaceHost, WorkspaceSurface and use-side-chat-tab. I opened only the list of test names, not each test file. Things I suspected and dropped: (1) closeFrontConversation (⌘\) closes the first…
- `ui-workspace-chat.p2`: I read every file in the slice except ConversationHeader.tsx past line 25, which is only presentational. To check the draft and offload paths, I also followed calls out of the slice into draft-stash.ts, use-chat-thread-runtime.ts (the takeStash and handoff effects), use-chat-runtime-hook.ts, offload-release.ts, use-offload-release.ts, use-side-chat-tab.ts, side-chat-ids.ts, side-chat-scope.tsx,…
- `wire-types-1`: I compared the Rust wire types with the TS schemas field by field for acp/{content,update,tool_call,permission,session,jsonrpc,extensions,extensions/{turn,turn_completion,history,replay,retry,prompt,capabilities}}, adapter.rs, adapter/control_update.rs, chat.rs, chat/wire.rs, chat_patch.rs, api.rs, automation.rs, automation/step_kind.rs, background_task.rs, compaction.rs, command_execution.rs and the…
- `wire-types-2`: I compared these Rust/TS pairs in full: events.rs plus events/payload.rs, client.rs and scope.rs; claude_workflow; orchestration plus orchestration_outbox; settings plus history_release and provider_update; git; display; plugin; html_preview; setup_advisor; transcript_presentation; context; skill; launch; lsp; search; command; external_mcp; device; worktree_offer; tags; suggestion; cli_update; tool_call_timing;…
- `wire-types-2.p2`: I found no medium or high candidates. I compared Rust and TS side by side for: events.rs plus events/{client,payload,scope}.rs against events.ts; claude_workflow, cli_update, command, command_execution, compaction, context, device, display, external_mcp, git, launch, lsp, html_preview, skill, suggestion, tags, search, segment, orchestration (and its outbox), worktree_offer, tool_call_timing,…
