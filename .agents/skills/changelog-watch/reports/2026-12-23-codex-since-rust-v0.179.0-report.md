# changelog-watch: codex rust-v0.179.0 → rust-v0.180.0 (2026-12-23)

Entries seen: 155 · risks: 1 (4 entries) · opportunities: 3 (4 entries) · relevant, no action: 21 · dropped as irrelevant: 126

The delta is one release: 16 curated bullets and 166 PR lines. 27 of those PRs are cited by a bullet and classified with it, which leaves 139 standalone PR entries. The installed CLI is 0.177.1, so nothing here was run live.

**Schema check.** I compared the generated app-server schema at both tags:

- One method added, for dismissing gateway organization messages. None removed.
- `ThreadItem`: `agentMessage` gains `fileEnvironment`, and `functionCallOutput` gains `kind` and `isSteer`. All are additions.
- `TurnStartParams`: only the `toolOutput` part changes, which Mainframe doesn't send.
- `ConfigReadParams` gains an optional `excludeOrigins`.
- The approval request files and `ThreadStartParams` are unchanged.
- `codex-rs/state/migrations` still ends at `0064_thread_listing_indexes.sql`, and the file is still `state_5.sqlite` (CODEX-FILE-02).

## Compatibility risks

### high — "Eligible `workspace-write` sessions now default to automatic approval review, while respecting explicit reviewer choices and managed policies." (#68884, rust-v0.180.0)

Classified with it, because they change how that reviewer behaves: #68854 "Scope Guardian scoring to the model selection that issued each tool call", #68855 "Use the issuing model's settings for Node REPL reviews" and #68856 "Allow model switches when Guardian classifier instructions differ".

- Checklist row: CODEX-RPC-02b — `src/session_thread.rs::permission_mode_policy`, `src/thread_request.rs::build_thread_request`, `src/session_prompt.rs` (the `turn/start` params).
- Why it threatens the row: Mainframe sends no `approvalsReviewer`. With none configured, Codex now picks `AutoReview` when the provider is OpenAI on an OpenAI URL, Guardian is enabled (it is by default), the policy is `on-request` and the sandbox is `workspace-write` (`codex-rs/core/src/config/mod.rs`). Accept Edits meets all of these, and so does Auto, which runs as Accept Edits.
  - **Accept Edits and Auto chats:** Codex's reviewing agent decides on sandbox escapes and network access. Mainframe gets no approval request and shows no card, and nothing errors.
  - **Default can be affected too.** The reviewer is chosen at `thread/start` and applies to later turns until a request changes it. Routing checks only the approval policy and the reviewer, not the sandbox (`codex-rs/ext/guardian-reviewer/src/routing.rs`). So a chat started in Accept Edits and then switched to Default keeps the automatic reviewer, though Default is meant to ask the user before any write.
  - **Not affected:** chats started in Default (`read-only`), Yolo (`never`), and anyone with `approvals_reviewer` in `config.toml`.
- History: rust-v0.175.0 made the same change and rust-v0.176.0 reverted it a day later. The 2026-12-12 report rated it low because it had been reverted, and recommended sending the reviewer explicitly. Mainframe still doesn't. The default is now back in the current release.
- Likely fix: send `approvalsReviewer: "user"` on `thread/start`, `thread/resume` and every `turn/start`. Sending it on each turn also corrects threads already recorded with the automatic reviewer. If Mainframe later wants Auto to use Codex's reviewer, that's a separate product decision.
- Recommended regression test: add `#[test] thread_requests_name_the_user_as_approvals_reviewer` in `src/thread_request_tests.rs`, pinning `"approvalsReviewer": "user"` in the start and resume params for each permission mode. Add a case to `tests/send_message_input.rs` that switches Accept Edits → Default and asserts the same value in the second `turn/start`.
- Verify live: .claude/skills/codex-protocol-debugger/ with codex-cli 0.180.0 and no `approvals_reviewer` in `config.toml`. Start an Accept Edits thread, trigger a network escalation, and check whether `item/commandExecution/requestApproval` arrives. Repeat after switching to Default.

## Adoption opportunities

- "Codex can follow long-running MCP tasks to completion and display live progress in the TUI and `codex exec`." (#68372, #68972). Classified with it: "Documented how app-server clients receive progress updates for long-running MCP tasks." — CODEX-FLAG-05 / CODEX-EVT-02: the app-server sends `item/mcpToolCall/progress` for these calls, and Mainframe has no arm for it. Handling it would show live status on MCP tool cards. It would land in `src/event_mapper.rs::handle_notification`. Size: small. A larger follow-up would have Mainframe's own MCP server return tasks from `delegate_task` in wait mode, in place of one long blocking call. Size: medium.
- "Set reasoning effort with `--effort` in `codex exec` and `codex review`…" (#68370, #68374, #68378) — CODEX-FLAG-04: title runs ignore the user's config and so use the model's default effort. `--effort low` could make titles faster and cheaper. It needs a version check, because an older CLI exits with rc=2 on an unknown flag. It would land in `src/title_generator.rs::title_args`. Size: small.
- #68460 Let `config/read` clients opt out of origin metadata — CODEX-RPC-08: `src/effective_model.rs::probe` reads only two config values, so `excludeOrigins: true` would shrink the reply. It would land there. Size: small, with little gain.

## Relevant, no action

- "Control service tier, approval reviewer, web search, and memory reads directly from local `codex exec` commands." (#68914, #68935, #68944, #68947) — CODEX-FLAG-04: new optional flags. The title argv is unchanged and its sandbox is `read-only`.
- "Automatic context compaction now accounts for incoming prompt text before starting a turn, reducing context overflows." (#68618) — CODEX-EVT-01: `thread/compacted` can arrive earlier, in the same shape.
- "Fixed Linux sandbox permission enforcement across symlinks and bind mounts, and prevented concurrent sandbox runs from removing mount points still in use." (#68890, #68907) — CODEX-RPC-02b: stricter enforcement of the sandbox Mainframe already asks for.
- #68392 Add opt-in support for mixed output from direct MCP tool calls — CODEX-FLAG-05: off by default.
- #68507 Upgrade SQLx to 0.9.1 and drop the Git patches — CODEX-FILE-02: no new migration, same filename.
- #68597 Prevent premature process ID reuse in unified exec — CODEX-CTRL-01: a fix to the session IDs that terminal-input approvals show.
- #68641 Use bundled settings for models omitted from the OpenAI catalog — CODEX-RPC-08: better defaults for a configured model the catalog omits. The picker list is unchanged.
- #68654 Use bundled defaults for unknown ChatGPT models — CODEX-RPC-08: the same, for an unknown model ID.
- #68665 Enable `incremental_exec_tools` by default — CODEX-FILE-04: changes how tool catalog updates reach the model. The PR describes no change to the recorded `exec` call.
- #68674 Add a deduplicating SQLite store for rollout images — CODEX-FILE-01: storage behind the opt-in below.
- #68685 Support storing paginated rollout images by content hash — CODEX-FILE-01: opt-in, and inline storage stays the default.
- #68704 Add opt-in image blob storage for local rollouts — CODEX-FILE-01: `rollout_image_blobs` is off by default. If upstream turns it on, rollouts will hold references where `src/history_children_rollout.rs::image_slot` expects image data. Watch for that.
- #68696 Add `--forced-login-method` to `codex app-server` — CODEX-FLAG-01: optional. Mainframe doesn't restrict the login method.
- #68702 Hide redundant `skills.read` handles in the host skill catalog — CODEX-RPC-13: the model's skill catalog, not the `skills/list` RPC.
- #68943 Omit cloud and executor skill paths in read-by-name catalogs — CODEX-RPC-13: the same.
- #68719 Distinguish delegations and automation prompts from tool results — CODEX-ITEM-01: new fields on `functionCallOutput`, an item Mainframe doesn't model and already skips.
- #68872 Show scheduled task instructions in thread previews and the TUI — CODEX-ITEM-01: display only. The history item is unchanged.
- #68771 Preserve text elements on blank legacy user messages — CODEX-RPC-04: a history fix. The message text is still blank.
- #68845 Capture the file environment for each agent message — CODEX-ITEM-01: an added field that Mainframe's lenient parsing ignores. It could later resolve relative file links in replies.
- #68979 Use the first request as the reasoning effort baseline for new threads — CODEX-RPC-03: internal to the model request. Mainframe still sends the effort on each turn.
- #68998 Allow the app server to save generated images in the workspace — CODEX-ITEM-01: opt-in, and the default is still the Codex home. With it on, `savedPath` falls outside the folder `src/generated_image.rs` accepts, so an image with no inline `result` would show only its prompt.

Dropped (126): 7 curated bullets (switching sessions during a turn, split-view file links, `/export`, Cloud threads, Windows external editors, right-to-left text, OpenTelemetry examples) plus the two chores, and 117 standalone PRs. The PRs cover:

- **TUI and Codex Recap.**
- **Codex Cloud and executors.**
- **Windows, Linux and macOS sandbox internals.**
- **Guardian shadow reviews and analytics.**
- **Host feature policy and managed requirements.**
- **Daybreak model programs.**
- **Remote plugins, realtime voice, workload identity.**
- **Refactors, performance work and test changes.**

## Unannounced surface changes

Codex ships compiled binaries, so there is no binary diff. The schema check above covers the app-server protocol.
