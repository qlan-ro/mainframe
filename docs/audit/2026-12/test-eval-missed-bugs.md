# Planted bugs that no test catches

**Related PRs and patches** (status as of 12 Dec 2026)

- Source: the 10 Dec bug checks in [test-eval.md](test-eval.md), run on the rewrites that became [#1259](https://github.com/qlan-ro/mainframe/pull/1259) and [#1260](https://github.com/qlan-ro/mainframe/pull/1260), both merged 10 Dec.
- Lines that name a covering test are closed. No PR or patch adds tests for the rest.

From the bug checks of 10 Dec. Each line is a small change to production code that both the original and the rewritten tests let through. Each one is a candidate for one new test. 104 in total.

## Daemon: mainframe-acp (part 1 of 3)

- `mainframe-acp/src/capabilities.rs:106`: Windowed history opt-in needs either the windowed-history key or the revision-cursors key, instead of both (&& to ||) (covered by `client_options.rs::windowed_history_needs_revision_cursors_too`)
- `mainframe-acp/src/encoder/result_content.rs:91`: Diff operation is Add for any tool without an original file, not only for Write (since 21 Dec covered by a row in `encoder_tests_tools.rs`)
- `mainframe-acp/src/encoder/turns_answers.rs:37`: A segment that ends in a question or plan is read as a finished one, so earlier prose followed by a tool step is marked as the answer (since 21 Dec covered by a row in `encoder/turns_tests.rs`)

## Daemon: mainframe-plugins

- `todos/repo.rs:16 (INSERT)`: Dropped `WHERE project_id = ?2` from the next-number subquery, so todo numbers run across all projects instead of per project
- `todos/routes.rs:128 (warn_open_dependencies)`: Filter `status != Done` became `status == Open`, so in_progress dependencies are left out of the open-dependencies warning

## Daemon: mainframe-automations (part 1 of 3)

- `mainframe-automations/src/credentials/boot.rs:89`: `migrated != labels.len()` became `migrated == 0`, so the plaintext credentials file is deleted after a partial keychain migration.
- `mainframe-automations/src/engine/blocks/loop_condition.rs:30`: First-pass rule changed from `all` to `any`: a loop with one unresolved and one resolved condition is evaluated before its first pass instead of running it.
- `mainframe-automations/src/engine/blocks_concurrent_repeat.rs:126`: Removed the effect of the failure gate (`!has_failure` became `!has_failure || outstanding < concurrency`), so a concurrent repeat keeps starting new items after one has failed.

## Daemon: mainframe-adapter-codex (part 1 of 3)

- `mainframe-adapter-codex/src/jsonrpc/process.rs:139`: `code == Some(0) && !panicked` became `code == Some(0)`, so an app-server that panicked on stderr and still exited 0 reports no error
- `mainframe-adapter-codex/src/compaction.rs:41`: `pending_idle_legacy` is set to false instead of `vendor_id.is_some()` after an idle compaction, so the trailing legacy `thread/compacted` is no longer swallowed there

## Daemon: mainframe-chat (part 4 of 5)

- `src/event_handler/sink_result.rs:143`: Context-size filter `v > 0` became `v >= 0`, so a zero report overwrites the stored context size.
- `src/external_session_service/scan.rs:28`: Each adapter is asked for a prefix of `limit` instead of `offset + limit`, so every page after the first comes back empty or short.
- `src/fork_cut.rs:41`: The ordinal fallback accepts `on_disk.len() >= sent.len()` instead of `==`, so a transcript with extra user messages forks at the wrong point instead of being refused.
- `src/resolve_tuning_for_chat.rs:20`: For an unknown model id, tuning falls back to the first catalog model instead of the one marked default.

## Daemon: mainframe-adapter-claude (part 1 of 3)

- `src/event_system.rs:204 (finish_task)`: Guard removed, so a notification for an earlier tool call finishes the task's current round
- `src/event_control.rs:36 (handle_control_request_event)`: Permission request loses decision_reason (always None)
- `src/history_agent_facts.rs:281 (tail_fact)`: end_turn check removed, so a sub-agent whose transcript stops mid-turn is reported completed
- `src/history_child.rs:191 (ParseState::observe)`: isMeta filter removed, so hidden meta entries show up in a sub-agent transcript

## Daemon: mainframe-server (part 3 of 8)

- `mainframe-server/src/path_utils.rs:43`: Dropped "AGENTS.override.md" from the Codex global instruction files a read may reach, so opening it is refused as outside the project
- `mainframe-server/src/routes/adapter_catalog.rs:79`: A failed skills/agents listing is swallowed: returns 200 with an empty list instead of the 500 error
- `mainframe-server/src/routes/automation_webhook.rs:38`: Removed the X-Signature fallback, so a webhook sender that signs with the documented X-Signature header is rejected
- `mainframe-server/src/routes/background_tasks.rs:85`: Off-by-one on the output size limit (bytes > MAX -> bytes >= MAX), so the exact 1 MiB request the shared client always sends gets a 400
- `mainframe-server/src/routes/chats.rs:129`: Archive's deleteWorktree default flipped from true to false when the query parameter is absent
- `mainframe-server/src/orchestration_deps/launch.rs:55`: When worktree provisioning fails, the newly created chat is no longer archived, leaving a stray chat in the project root

## UI: ui-chat-parts

- `features/chat/parts/markdown-code.tsx:35`: Fence language regex /language-(\S+)/ narrowed to /language-(\w+)/, so 'c++' or 'objective-c' is labelled and highlighted as 'c' / 'objective'
- `features/chat/parts/markdown-url-transform.ts:58`: remarkAppLinks no longer skips text already inside a link, so an app URL after other text (and an <slack://x> autolink) becomes a link nested in a link
- `features/chat/parts/selection-hold.ts:101`: Multi-part selection holds only its first and last part; the parts in between are no longer marked held

## UI: ui-chat-controller-2

- `acp-chat-controller.ts:234`: announceUserSend emits only `[this.daemonId]`, not `[this.threadId, this.daemonId]`, so listeners keyed by the local thread id of a chat created this session miss the send

## UI: ui-setup-advisor

- `features/setup-advisor/skills/InstallBand.tsx:76-77`: Dropped the 'if (!ok) return' guard, so a failed install still clears the source, the picked skills and the manual name

## UI: ui-url-tab

- `tunnel-consumer-id.ts:29`: Removed localStorage.setItem for the client id, so a reload gets a new consumer id and the old consumer is never released (replacement for a discarded mutation, see note)

## UI: ui-layout-tests

- `layout/SurfaceHost.tsx:122`: Switching session no longer resets the narrow-row selection to the chat (select('chat') replaced by return).
- `layout/WorkspaceEmptyState.tsx:82`: The Recent group shows only with more than one recent file (recent.length > 0 changed to > 1), so a single recent file is hidden.
- `layout/WorkspaceTabs.tsx:61`: useLaunchActions gets undefined instead of the active chatId, so launch start and stop from the tabs and the + menu lose the session scope.
- `layout/RailUpdateMenu.tsx:79`: When a provider CLI update fails to start, the error is only logged and Provider settings no longer opens.

## UI: ui-automations-1

- `AutomationsView.tsx:71`: showDetailsHeader drops the editor/describe checks, so an empty details header bar shows above an editor opened from details
- `details/AutomationDetails.tsx:46`: Auto-select of the latest run drops the selectedRunId != null guard, so a toast's 'View run' on an older run is replaced by the latest run
- `editor/ConditionRow.tsx:150-153`: Picking another token keeps the old comparator and value instead of resetting to the first comparator valid for the new token type

## UI: ui-chat-composer-2

- `features/chat/composer/lexical/lexical-edits.ts:64`: After a trigger pick, an existing space is reused only when the next text is exactly ' ' (was startsWith(' ')), so a pick in front of ' more text' gets a double space
- `features/chat/composer/strips/ActivityStrip.tsx:220`: A strip unfolded for one request stays unfolded for the next one (expandedFor == null instead of expandedFor !== front.entry.requestId)

## UI: ui-chat-messages-1

- `features/chat/messages/assistant-fork-point.ts:50`: Dropped the `!current.hasMoreHistory &&` guard, so the first loaded user message counts as the thread's first even when older history is not loaded
- `features/chat/messages/UserAttachments.tsx:73`: Matched an attachment's preview by name only instead of by id first, so two files with the same name show the same size
- `features/chat/messages/TurnBookmarkAction.tsx:33`: Took the bookmark excerpt and time from the thread's first user message instead of the bookmarked turn's own prompt
- `features/chat/messages/turn/AgentRow.tsx:205`: Dropped `launched ||`, so a background agent's launch receipt is passed on as the agent's result
- `features/chat/messages/turn/GroupRow.tsx:80`: Changed `lastIndexOf('running')` to `indexOf('running')`, so the oldest running call names the group instead of the newest

## UI: ui-chat-composer-1

- `composer/config-toolbar/ModelMenu.tsx:96`: A folded model section (Older models or a catalog group) that holds the selected model starts closed: `useState(containsCurrent)` became `useState(false)`
- `composer/config-toolbar/tuning-warning.ts:50`: resolveTuningChange computes the current effort without the provider defaults (passes undefined), so re-picking an effort inherited from provider settings asks for confirmation

## UI: ui-sessions-1

- `features/sessions/SessionRow.tsx:124`: "Open in Workspace" no longer falls back to switchToThread when openSessionBeside returns false
- `features/sessions/use-session-meta-card.ts:53`: dropped the !menuOpen.current guard, so the hover card may open over an open context menu
- `features/sessions/use-parent-chat.ts:39`: any HTTP error (status >= 400) instead of only 404 reports the parent chat as deleted

## UI: ui-small-5

- `features/skills/use-chat-skills.tsx:129`: Removed the cancelled check on the skills result, so a late response for the previous project or adapter overwrites the current skills

## UI: ui-sessions-2

- `features/sessions/new-thread/resolve-draft-defaults.ts:37`: planMode uses Boolean(provider?.defaultPlanMode) instead of === 'true', so the stored string 'false' turns plan mode on

## UI: ui-chat-view-model

- `aui-bridge.ts:81`: remapSources: presentation sources keep the original part index (sources[index]) instead of being re-indexed past a dropped blank part
- `aui-bridge.ts:82`: remapSources: part keys are read at the new index (partKeys[nextIndex]), so after a dropped part each key names the wrong part
- `aui-bridge.ts:118-120`: normalizeRepository returns each entry.message without re-indexing (the path nested sub-agent transcripts use)
- `aui-bridge.ts:134`: toAuiRepository: parent-chain off by one (index > 1), so the second message also gets parentId null
- `message-data.ts:42`: useIsMessageRunning: the isLast check is dropped, so every message counts as running while the thread runs
- `message-data.ts:63`: useThreadMessagesReader captures the messages at render time instead of reading them on each call, so the reader returns a stale list

## UI: files

- `DirectoryPickerModal.tsx`: Directory mode accepts a selected file.
- `use-file-tree-memory.ts`: Collapsing a folder leaves its inner folders remembered as open.

## UI: shared components, app shell and embed

- `app/useConnectionState.ts`: The health check always asks the local daemon, also while a remote one is active.
- `app/App.tsx`: The reconnect overlay also covers the app for a remote daemon.
- `components/ui/sidebar/sidebar.tsx`: Dragging the sidebar edge to resize it also collapses it.

## UI: layout, host and daemon client

- `layout/surfaces/WorkspaceSurface.tsx`: The empty state shows while the workspace is closing.

## UI: daemon switcher

- `daemon/active-daemon-context.tsx`: A remote daemon is not remembered as the last one used.
- `daemon/reset-daemon-scoped-stores.ts`: Switching daemons keeps the previous daemon's project list.
- `daemon/pair-daemon.ts`: An error response from the health check no longer counts as unreachable.
- `daemon/use-daemon-registry.ts`: Removing the remote daemon in use does not switch back to the local one.

## UI: chat thread

- `chat/thread/OwnedChatThreadViewport.tsx`: The jump to the latest message does not load the tail of the chat when it isn't loaded.
- `chat/thread/DegradedChatCard.tsx`: Continue here is offered for a chat whose folder is gone.

## UI: quota, toasts, review, run and settings

- `request-toasts/RequestToasts.tsx`: A request kind with no stored notification setting shows a toast.
- `request-toasts/RequestToastBody.tsx`: A toast offers Allow although it cannot show what is being allowed.
- `settings/panes/notifications/NotificationsPane.tsx`: A notification setting that failed to save stays switched instead of going back to the stored value.
- `settings/panes/external-clients/ClientForm.tsx`: A client without control access is saved with permission to answer prompts.

## UI: workspace chat

- `workspace-chat/SubagentTabBody.tsx`: Export is offered for a sub-agent that is still running.
- `workspace-chat/DraftKeeper.tsx`: A draft holding only attachments is lost.
- `workspace-chat/conversation-tabs.ts`: Opening a tab in a session that isn't on screen brings the workspace forward in the current one.

## UI: session panel

- `features/session-panel/use-activity-entries.ts`: While the task list has not loaded, or failed to load, running background tasks reported live by the session are missing from the activity list.
- `features/session-panel/plan-view.ts`: An unfinished step before the one in progress is marked Next, so the folded plan shows that step instead of the one the agent is working on.
- `features/session-panel/PanelAttachmentsGrid.tsx`: Clicking an image that comes after a file or an unloaded image opens the wrong picture in the lightbox, because the index counts every tile.
- `features/session-panel/use-activity-actions.ts`: Clicking an agent that needs you does nothing when no request shows above the composer, instead of opening the agent's tab.

## UI: composer, third part

- `features/chat/composer/strips/DraftBranchPicker.tsx`: Picking a branch while a previous worktree is selected checks the branch out but the new session still runs in that worktree.
- `features/chat/composer/triggers/mention-adapter.ts`: After a file search or folder listing fails once, the same query is never asked again, so its results stay empty.
- `features/chat/composer/unsent/unsent-store.ts`: After a first send whose delivery is unknown, a retry that is refused says the message was not delivered, although the agent may have the first one.
- `features/chat/composer/unsent/unsent-store.ts`: A retry that fails before the prompt is handed over, after a refused first try, warns that the agent may have the message although it was never delivered.

## UI: chat controller, first half

- `features/chat/controller/acp-session-attachment.ts`: When the user leaves a chat and comes back, a late failure of the first attach tears down the new one and shows a history error on a working chat.
- `features/chat/controller/acp-session-listeners.ts`: A cursor notification that arrives during a resume moves the saved position forward, so if the connection drops before the resume ends the next one skips content that was never received.
- `features/chat/controller/acp-session-plane.ts`: Loading an older page of history while a message is still being sent removes its pending bubble when an old message has the same text.

## UI: chat messages, second half

- `features/chat/messages/turn/AgentSteps.tsx`: A running delegated task with exactly three steps offers an Earlier steps button although nothing earlier exists.
- `features/chat/messages/turn/live-children.ts`: A background command that has ended keeps its row running with a ticking clock until the daemon's task list is read again.
- `features/chat/messages/turn/live-children.ts`: After the user answers a sub-agent's request, the turn's header keeps saying that the agent needs them.
- `features/chat/messages/turn/transcript-scope.tsx`: A step of a delegated task that waits for approval does not show as waiting, because the requests pending in the task's own chat are ignored.

## UI: sessions, third part

- `features/sessions/runtime/draft-config.ts`: Changing a setting a draft already has (model, permission mode, project branch) before the first send is ignored: the old value wins.
- `features/sessions/sidebar/use-draft-row.ts`: Discarding a draft opens the first session in the list instead of the one the user came from.

## UI: client-core, first half

- `controller/acp-history-around.ts`: A jump that was overtaken by a newer jump (or a reconnect) while the live window was being trimmed still shows its own window, replacing the newer one.

## UI: language server client, scrollbars and styles

- `lib/lsp/lsp-client.ts`: Two callers that ask for the same language client while it is still connecting each open their own socket and language server.
- `lib/lsp/lsp-client.ts`: A workspace symbol from a sibling folder whose name starts with the project folder name (app-old next to app) gets a cut, wrong relative path, so opening it fails.
- `lib/overlay-scrollbars/manager.ts`: After the pointer leaves the window and comes back over the same element, the thumb of that scroll area does not appear.
- `lib/overlay-scrollbars/thumb.ts`: When content loads above during a drag that was pulled past the end, the leftover pull is applied to the new content and the view jumps.
- `lib/overlay-scrollbars/thumb.ts`: A right or middle click on the thumb starts a scroll drag.
- `lib/ui/use-menu-copy-feedback.ts`: A second copy in the same menu does not restart the close delay, so the first copy's timer closes the menu before the second result can be read.

## UI: smaller chat folders

- `features/chat/orchestration/TaskChatSteps.tsx`: When loading a task's earlier steps reports failure, the row shows no error; the click seems to do nothing.
- `features/chat/tools/bodies/BackgroundOutput.tsx`: Closing a running background command's row while a read is in flight keeps polling the daemon forever, and a late read for another call can replace the shown output.
- `features/chat/tools/bodies/code-lines.ts`: A read of a one-line file followed by a system reminder shows the raw line-number prefix and prints the reminder as if it were part of the file.
- `features/chat/tools/bodies/ToolBody.tsx`: A file read that the daemon cut short shows only the first part, with no way to load the whole result.
