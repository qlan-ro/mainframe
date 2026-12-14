---
version: 1
slug: "src-features-chat-composer"
primary_target: "src/features/chat/composer"
related_targets: ["src/features/chat/gates","src/features/chat/commands"]
---

# Composer & gates

Keep project and activity above the input, delivery controls on the card and the environment below. The thread footer owns the bottom strip even without a composer.

## Draft and delivery

- Show only confirmed project, branch, checkout and list data. Append a picked task below existing text. Changing project, worktree or daemon preserves prose and quotes, drops context tied to the previous selection and offers Undo.
- Captures and annotations become editable draft tiles. Highlight to quote. Recover failed first messages explicitly, without merging or resending automatically.
- The environment and branch buttons open separate menus. Show a recorded creation base on a matching live branch and in the worktree menu.
- With three or more provider tabs, shorten Claude Code to Claude and Google Antigravity to Google. Keep the full names in the catalog headings, tooltips and accessible labels.
- Resolve effort from chat, provider, Codex config, then model default. Show the next turn’s effective effort during a run. Leave unknown effort unselected and unlabelled. Keep the last known label during a refresh. Size effort buttons to their labels so longer choices such as Extra-high stay readable.
- The chip preview defaults off. Keep the same outgoing text. Recognise opening slash commands and mentions at whitespace or start. Commit typed chips on whitespace. Treat each chip as one caret or deletion step. Preserve chips on paste, restore, quote and queued edits. Quotes and queued edits open no suggestion menu. Truncate at 230 px with full text available. Check input methods, dictation and VoiceOver before changing the default.
- Steer requires adapter support. Otherwise both choices queue and explain the fallback. Explicit send, queue, steer, Send now, Resume and Compact conversation return to the transcript tail. A daemon release preserves reading position.
- The chat column owns Changes. Stop targets the writable conversation. Read-only delegated tasks use header Stop. Focusing an Agent tab disables the composer Stop shortcut.
- Stop ends the turn and every sub-agent with no confirmation: the turn's cancel, a stop for each background agent and workflow on Claude, and a cancel for each delegated task. Background shells and monitors keep their own Stop. The toast counts only the sub-agents seen to stop, and a partial failure says what could not be stopped.
- Once the chat's session is set up on this window, the toolbar and model menu show the settings that session lists, and a change waits for the session's new list before it shows. A draft shows the chat record and catalog, and its settings are applied after the first send creates the session.
- The `/` picker lists the open session's commands once it is set up, and an empty list offers none. A draft lists the daemon's commands and the project's skills.

## Queue recovery

Release the oldest prompt after each successful turn. Stop takes back every prompt the daemon has not inserted and returns it to its sender's composer. A queued prompt whose sender is offline stays as a paused row instead. Interruption, error and exit pause delivery. Show Paused and the reason on each held row. Keep Edit and Remove. One keyboard-accessible Resume sends the oldest prompt and restores ordering. Sending while paused leaves the queue held.

If Claude exits before echo or no echo arrives in 30 seconds, mark the head Uncertain and block later rows. Warn that delivery is possible. Hide Resume. Offer Mark as sent, Copy to composer and Remove. Copy appends text and available attachments without removing the row. Identify missing attachments. Mark as sent retains the transcript entry. A late echo confirms in place and releases the next row if the turn already ended. Pending rows can resume once ready. Rejected rows offer Retry. A held row sent again unchanged reuses its first send's key, so the daemon cannot run it twice. Editing the row gives it a new key. Check Stop before dispatch and again before writing. Reconcile interrupted deliveries by provider input ID.

## Gates

- Pin the oldest request the turn waits on above the composer, then the rest oldest first, so a background agent's or delegated task's request never hides it. A request the daemon withdraws, or one held when the chat loses its connection, closes without an answer. Focus the `data-chat-gate` slot from Activity. Show how many requests remain.
- Display approval text in full stored order. Keep allowing actions locked until the end has appeared. Recheck if the text grows. Manual confirmation is available only when the scroll region has no client rectangles.
- Give the read dialog a title, labelled scroll region at least 64 px high and reserved footer. Return focus to Show or the first available answer. If the request disappears, focus the next gate as a whole or the thread.
- The embed keeps gates in the shared footer. Its native host owns composition.

## Touch mode

Live gates inside the transcript embed use the full card width for choices and
request details. Actions wrap, primary question and plan actions get a full row,
and interactive controls have a minimum 44 CSS pixel target. The Other field and
plan feedback use at least 16 CSS pixels to avoid WebKit focus zoom.
