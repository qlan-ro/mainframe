---
version: 1
slug: "src-features-chat-composer"
primary_target: "src/features/chat/composer"
related_targets: ["src/features/chat/gates","src/features/chat/commands"]
---

# Composer & gates

## Scope and mode
Operate. The composer card, its top strip (activity, queue), bottom strip (where it runs, branch, changes), the new-session empty state, draft content (files, captures, code annotations, quotes) and the gates pinned above it (permission, question, plan). Canvas page "Composer & gates". Spec rows: C, K, G in `design/redesign/DECISIONS.md`.

## Audience and job
Tell an agent what to do next, steer or queue while it runs, and answer what it asks. All of this happens without leaving the input.

## Constraints
Keyboard first: Enter, ⌥↵, ⇧⇥, ⌘.. Gates are answered one at a time, oldest first, whoever asks: the session, a sub-agent or a delegated task. Steer needs an adapter that can take a message mid-turn; otherwise both choices queue and the menu says so. Draft content keeps today's segment model and highlight to quote. The workspace adds to the draft and never sends for the user: a preview capture or a code annotation becomes a tile, its note edited there. A draft's first message that failed is the user's to restore, from a notice above the field: nothing is merged or sent again by itself. Switching a draft's project, worktree or daemon keeps prose and quotes, removes what belongs to the old place, and says so with an Undo.
The empty state claims only what it knows: no branch until it is read, nothing of one project under another's name, and a list that failed says so. A task's text goes under what was typed.
Text a gate asks the user to approve shows whole, with nothing hidden, in stored order (`stored-order`, `visible-text.ts`). What overflows is not allowed unread: the allowing answers are locked until its end was in view (`use-shown-to-end.ts`). The bottom strip belongs to the thread footer, so a chat with no composer keeps it.
Chips (preview, Settings › Chat, off by default). With the setting on, a picked or finished `@` or `/` token is one chip: the transcript's session-chip shape (20 px, `muted` fill, hairline, full pill), mono 12 px, a 12 px kind icon, Blue Ink for commands and paths and the directive hues for skills and sessions, truncating at 230 px with the full token as its title. The caret steps over a chip in one press and Backspace deletes it whole. A token typed by hand becomes a chip once a space or line break follows it. Chips follow the transcript's grammar wherever text comes from (typing, paste, a restored draft): a `/command` is a chip only when it opens the whole message, and an `@` mention only after whitespace or at the start of the text. Quote segments and a queued message being edited show chips too, and never a menu. The text the agent receives is the same with chips on or off. The textarea and its colour overlay stay the default until input methods, dictation and VoiceOver are checked in the app.
The gate slot carries `data-chat-gate`: an Activity row that needs you moves focus into it (R13).

Whatever the user sends from here moves the transcript to its bottom, even when they had scrolled up: a send, queue or steer, Send now on a held row, Resume on a paused queue and Compact conversation. A queued prompt the daemon releases at turn end does not move the view.

The read dialog has a title, a labelled scroll region at least 64 px tall, and a reserved footer row. If the request text grows while the dialog is open, the reader must reach the new end. The manual confirmation appears only when the scroll region has no client rectangles. Closing returns focus to Show or the first available answer. If the request went away, focus moves to the next gate as a whole, or to the thread when none is left, never to an answer or the composer.

The chat column owns the Changes button and the review it opens. The active writable conversation has its own composer Stop. A live read-only delegated task uses the header Stop. Focusing an Agent tab leaves the composer Stop shortcut inactive.

The model control names the effort the chat runs at: its own, else the provider setting, else the one in the Codex config, else the model's default. While a session runs, the control names the effort its next turn runs at, even if the settings or the config changed since. It names no effort, and the menu selects none, when the session cannot tell, and when no session runs and the Codex config has not been read. A re-read keeps the last label.

A decorative middle dot separates the environment and branch buttons. The environment opens the worktree menu and the branch opens the branch manager. A matching live branch with a recorded creation base includes `from <base>` inside the branch button and a From row in the worktree menu.

## Direction contract
THESIS: one calm card that carries its context with it, never a toolbar of switches. Project above the input, where it runs below it, ongoing work tucked in a strip on top.
OWN-WORLD: white card on grey, 16 px radius, hairline and soft shadow, solid focus line. Tiles in one 172 × 40 shape. Requests pinned above in warning tone.
STORY: the user sees what the agent is doing, adds to it (Steer) or lines it up (Queue), and answers requests where they type.
FIRST VIEWPORT: before the first message, "What's next for <project>?" with recent sessions and project tasks, then the card with project and branch pickers.
FORM: seed: none (pinned) "calm Mac atmosphere", project above the input (Antigravity).
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Memorable moment
A sub-agent's request appearing above the composer on its own, saying how many more wait.

## Unresolved
None.

Claude and Codex release the oldest queued prompt after each successful turn. Stop, interrupt, error and exit pause the queue. Each held row shows “Paused” and the reason (“Stopped”, “Interrupted”, “Error: <short>” or “Session ended”). Edit and remove stay available. One keyboard-accessible Resume action sends the oldest held prompt as the next turn and restores the usual release order. Sending while paused starts a new turn and leaves the held rows visible and paused. Use the same behavior in light and dark.

If Claude exits before its echo or 30 seconds pass without an echo, the head becomes Uncertain. It says "Not confirmed by the agent. It may have been received." and offers Mark as sent, Copy to composer and Remove. Later rows say "Waiting on the message above". Mark as sent keeps the prompt in the transcript and advances the queue. Copy to composer appends the text below any draft with a blank line and adds available attachments. The row stays in place. The notice says "Copied to the composer. Remove the queued message once you've sent it." and identifies failed attachments. Remove or Mark as sent releases the block on later rows. A late echo confirms the original in place and releases the next prompt if the turn already ended. Resume stays hidden while the head is uncertain. A pending head can be resumed once the provider is ready. A rejected head offers Retry. Stop is checked at dispatch and again before Claude writes a queued prompt. Cold history still reconciles interrupted deliveries using the provider input ID.

The transcript embed leaves composition to its native host. Its shared footer displays transcript gates when present. See the Chat transcript embed board on the Transcript page.

## Touch mode

Live gates inside the transcript embed use the full card width for choices and
request details. Actions wrap, primary question and plan actions get a full row,
and interactive controls have a minimum 44 CSS pixel target. The Other field and
plan feedback use at least 16 CSS pixels to avoid WebKit focus zoom.
