---
version: 1
slug: "src-features-chat-composer"
primary_target: "src/features/chat/composer"
related_targets: ["src/features/chat/gates","src/features/chat/commands"]
---

# Composer & gates

Keep project and activity above the input, delivery controls on the card and the environment below. The thread footer owns the bottom strip even without a composer.

## Draft and delivery

On first run, hide the session panel and its button. When the local provider check finds neither Claude Code nor Codex, offer setup and sign-in. While sign-in runs, let the person open the sign-in page again.

- Let the input grow with the text and shrink when cleared. Before typing a name, show up to five changed files. Opening the @ picker includes older sessions with transcripts even when the sidebar shows only recent history.
- Show only confirmed project, branch, checkout and list data. Keep the field open before project selection and wait for a destination before sending. Show up to five open tasks, with assigned team tasks first. All N open leads to the project’s tasks. A pick adds one removable task tile. Send includes its description with the draft and moves the task to In progress only when the agent accepts the message. Changing project, worktree or daemon preserves prose and quotes, drops context tied to the previous selection and offers Undo.
- Captures and annotations become editable draft tiles. Highlight to quote. Open a new note under its selection. Show selected code as numbered lines while its note is written, then fold it to its first line and where it is from. Group notes by file and offer Undo when removing the group. Recover failed messages explicitly, without merging or resending automatically.
- The environment and branch buttons open separate menus. Show a recorded creation base on a matching live branch and in the worktree menu.
- When another session works in the folder, offer a new worktree in one click. A new session’s branch menu starts with Your folder, Worktree and Temporary. Focus search where available. A valid unmatched name offers a new worktree. Ask before switching a folder where a session is working. Show the most recent session beside each worktree. The heading over the branches says what a pick does: Switch your folder to a local branch, or Start the new worktree from. List the current branch and the four others with the newest commits, say how many more there are, and let search find any. While searching, Enter takes a branch only when its whole name was typed. Any other valid name makes a new worktree, with the likely branches below it.
- List a detached-HEAD worktree by its folder, disabled, with the reason on its second line. When a new worktree cannot be made, send nothing: keep the first message with the reason, and retry or start afresh once another place is picked. The strip names the new worktree's branch. In an open session, use one field to find a worktree or name a new branch. Offer a free name before typing. Picking a base branch changes only the proposed worktree.
- The model picker is a 412 px popover above the composer, on its own palette in both themes. Top to bottom: an unboxed search across every installed provider, then the strip, then compact rows, then the model in use over its effort slider, then a footer with the model's options. The list keeps the height it opened with (3 to 10 rows), so search and tiles never move what sits below it.
- The strip holds the Favourites star, one tile per provider with the active provider named and one per endpoint group such as CLIProxyAPI, and `+`, which opens Settings › Providers. The tile shown sits on the blue tile colour. Each tile's accessible name and tooltip carry the provider's full name. Before the first message a provider tile switches the chat at once. After it, a tile only browses, and a note says a pick switches the chat in place. A blocked switch dims the other providers and says why.
- A row shows a check before the selected model’s name. Hover or keyboard focus lights a row and shows its level bars, a name and a star. A bar picks the model at that level as one change. ⌘D (Ctrl+D off the Mac) or the star toggles a favourite on this device. ↑↓ walk the list, ↑ from the top returns to search, ←→ sweep the lit row's level, Enter picks it, and Escape takes a sweep back before it closes anything.
- Resolve effort from chat, provider, Codex config, then model default. Show the next turn’s effective effort during a run. Leave unknown effort unselected and unlabelled. Keep the last known label during a refresh. The slider has one stop per level the model declares, with every name readable and the shown one in bold. An inherited level shows a dashed thumb and says where it comes from. A chosen level offers Use default, which gives it up. Ultracode locks the thumb at Extra-high. A model with fewer than two levels shows an empty well. Dragging or arrowing only previews; release, Enter or leaving the track sends, and Escape undoes.
- In a session with messages, preview model and effort together. Show the cost beside Cancel and Change. Closing the menu discards both picks. The model goes first and the effort follows only once the model is in. Picking another provider's model mid-chat switches in place in one request that carries the effort.
- Moving a chat to a worktree asks first when files in its folder have unsaved edits, and names them. Cancel keeps the popover and what was typed in it.
- Permissions are one four-stop slider (Interactive, Auto-Edits, Auto when the adapter offers it, Unattended). It sits in its own popover in a wide composer, inline in the narrow chip's picker. Each stop says what runs without asking: under Auto-Edits, Codex also runs commands in the project folder. Auto and Unattended fill amber. Unattended keeps its question, and Cancel returns focus to the slider.
- The closed model control names the model and effort the next prompt goes out with. When a live session reports a different model, such as a switch that no turn has run yet or a provider override, the tooltip and menu add the provider's last report without claiming the switch took effect. Ignore reports without a live session. A live session that started on a provider default keeps that model checked, and "Use CLI setting" still switches it. When the CLI setting cannot be read, say Use CLI setting and name no model. While the model a live session holds from a provider default is unread or unreadable, say Model unknown and check no row.
- The chip preview defaults off. Keep the same outgoing text. Recognise opening slash commands and mentions at whitespace or start. Commit typed chips on whitespace. Treat each chip as one caret or deletion step. Preserve chips on paste, restore, quote and queued edits. Quotes open no suggestion menu. Truncate at 230 px with full text available. Check input methods, dictation and VoiceOver before changing the default.
- "Ask agent to resolve" in the branch menu’s conflict dialog adds its message below what is typed and focuses the field. Only the person sends it.
- The toolbar follows one layout: `+` and permissions on the left, then the context ring, the model with its muted effort, and one action button on the right. The closed model control has no provider dot or native title; its accessible name and tooltip name the provider. When the row runs short, only the model truncates; the permissions, ring and action button keep their width. The ring's card shows the overall percentage beside the token counts. Show the usage percentage from 80%, and only in the ring's accessible name below 400 px. Hover for a summary or click for the breakdown and Compact. An agent that can't compact gets no Compact. Name the automatic threshold only when the agent reports it.
- While a turn runs, the empty field's placeholder is the only place the delivery choice shows: the default on Enter, the other on ⌥ Enter (Alt+Enter off the Mac). Typed text gets one plain ↑ that does what Enter does, with no Steer or Queue label, badge or menu. Its accessible name says the action, and its description names the other key.
- While the turn waits on an open request, the empty field says “Answer above · Enter sends when the agent finishes”.
- Steer requires adapter support. Otherwise both choices queue and the placeholder names only the queue. Explicit send, queue, steer, Send now, Resume and Compact conversation return to the transcript tail. A daemon release preserves reading position.
- The chat column owns Changes. Stop targets the writable conversation. Read-only delegated tasks use header Stop. Focusing an Agent tab disables the composer Stop shortcut.
- The action button is Stop only while something Stop would end runs, or the turn waits on an open request, and the draft is empty: no text, not even spaces, no quote, attachment (an unfinished upload included), capture or annotation. Anything in the draft makes it the send action, ↑ during a turn, disabled until the draft can be sent. Ignore a second click on Stop for one second after sending. Stopping stays on screen until the turn ends. While several things run it says Stop all and how many; a narrow box shows the number alone. ⌘. stops in every case.
- Stop ends the turn and every sub-agent with no confirmation: the turn's cancel, a stop for each background agent and workflow on Claude, and a cancel for each delegated task. Background shells and monitors keep their own Stop. The toast counts only the sub-agents seen to stop, and a partial failure says what could not be stopped.
- Once the chat's session is set up on this window, the toolbar and model menu show the settings that session lists, and a change waits for the session's new list before it shows. A draft shows the chat record and catalog, and its settings are applied after the first send creates the session.
- Show changed files and open tabs first in the @ menu. Keep recently used slash commands handy and show argument hints outside the sent text. The `/` picker lists the open session's commands once it is set up, and an empty list offers none. A draft lists the daemon's commands and the skills of its folder.
- In a draft set to another folder or worktree, the @ and / pickers and the Codex settings read that folder. With No project they offer nothing from the previous one.

## Queue recovery

Release the oldest prompt after each successful turn. Stop takes back every prompt the daemon has not inserted and returns it to its sender's composer. The composer puts them into the field in time order, below the draft and with their files, under one line that says how many were not sent. It takes back what the daemon parked for an absent sender too. The pencil does the same for one message. If the person switches sessions during recovery, keep the message for its original session. Nothing enters the field before the daemon says the message left the queue. A record survives a restart until the text is sent or cleared, and one whose delivery is unknown stays as a red row. Interruption, error and exit pause delivery. Show Paused and the reason on each held row. Keep Edit and Remove. One keyboard-accessible Resume sends the oldest prompt and restores ordering. Sending while paused leaves the queue held.

If Claude exits before echo or no echo arrives in 30 seconds, mark the head Uncertain and block later rows. Warn that delivery is possible. Hide Resume. Offer Mark as sent, Edit and Remove. Mark as sent retains the transcript entry. A late echo confirms in place and releases the next row if the turn already ended. Pending rows can resume once ready. Rejected rows offer Send now, Edit and Remove. If a worker restart erased private instructions, offer Edit and Remove. A held row sent again unchanged reuses its first send's key, so the daemon cannot run it twice. Editing the row gives it a new key. Check Stop before dispatch and again before writing. Reconcile interrupted deliveries by provider input ID.

## Gates

- Pin the oldest request the turn waits on above the composer, then the rest oldest first, so a background agent's or delegated task's request never hides it. A request the daemon withdraws, or one held when the chat loses its connection, closes without an answer. Focus the `data-chat-gate` slot from Activity. Show how many requests remain.
- The Mac app a chat uses, or asks for, is the first row of the strip above the composer. Nothing folds it away, so its Stop stays in reach. Its question is never a gate card, because only the helper’s panel on the Mac takes the answer. How it ended stays in that row until the person dismisses it or writes on. A side chat shows the row on its own.
- Stop stays in its composer slot below an open permission, plan or question. It closes the request and ends the turn, while Reject answers that one request and the agent goes on. Never put Stop among the answers.
- Keep a permission's and a plan's answers pinned to the bottom of the slot while the card scrolls, plan feedback included.
- The plan card follows the composer's permission mode until one is picked on the card. Question buttons run Back, Skip question, Skip the rest, then Next or Submit on the right.
- Keep previous answers when skipping the rest. Number keys must leave the choices alone when the message box has text.
- A request toast leads with Allow once, never with Reject. When it cannot show the whole request, Open session leads. A folded group names its requests by kind.
- A permission's heading says what will happen: the file it changes with its line counts, or how many files when there are several, or Run a command. A Codex request that names no file says so. Changed lines show unfolded in the transcript's own diff. A written file shows no counts, because the lines it replaces are unknown.
- Display approval text in full stored order. Keep allowing actions locked until the end has appeared. Recheck if the text grows. Manual confirmation is available only when the scroll region has no client rectangles.
- Give the read dialog a title, labelled scroll region at least 64 px high and reserved footer. Return focus to Show or the first available answer. If the request disappears, focus the next gate as a whole or the thread.
- The embed keeps gates in the shared footer. Its native host owns composition.

## Touch mode

Live gates inside the transcript embed use the full card width for choices and
request details. Actions wrap, primary question and plan actions get a full row,
and interactive controls have a minimum 44 CSS pixel target. The Other field and
plan feedback use at least 16 CSS pixels to avoid WebKit focus zoom.

## Voice

- The microphone dictates into the draft. Live takes the empty Send slot while idle. Captions and elapsed time occupy the empty field until the person types. The lines in the microphone's place follow the input level and stay still under reduced motion. Say Listening whenever the microphone is on, also while the agent works or speaks. After five quiet seconds say No sound and name the input. End Live before starting dictation so only one mode captures speech. Leaving the chat while voice is on moves its controls to a bar of their own.
- The first use explains what OpenAI receives and that it bills the person. A shared bot’s words wait in the draft until Send.
- Unsent words go after what the box already holds. Words that may not have arrived can be sent again without a second message.
- Read aloud is under an agent's reply. It uses the computer's own voice and needs no key.

## Bot mentions and worker choices

Reuse the inline mention picker for bots. Show a people icon and Shared on a shared chip, and identify the readers before Send. Revalidate the selected bot and audience when restoring a draft. Keep an unverified question unsent. Send a selected request once, without an approval dialog. Reserve Approve once and Decline for a coordinator’s proposals.

On a new draft, show Run on when another worker is available. If a folder or checkout needs a choice, put the comparison above the composer. Hold Send until the choice is complete. Show the selected worker and folders after the first message.
