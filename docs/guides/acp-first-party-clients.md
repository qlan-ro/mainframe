# How the desktop and mobile clients use the ACP facade

The [facade guide](acp-facade.md) is the wire contract. This page covers how Mainframe's own clients use it and where they still call REST.

## Handshake

`initialize` sends the client's opt-ins under `capabilities._meta["_mainframe.dev"]`, heartbeats included. The client reads the daemon's flags from the same place in the reply, and the scratch root from `capabilities.session._meta["_mainframe.dev"].scratchRoot`. If the daemon did not advertise `heartbeatIntervalMs`, the client arms no silence watchdog. A `-32022` reply fails the connection attempt like any other handshake error, and the next connect tries again.

## Working directory

Each `session/new` and `session/resume` sends the session's absolute cwd on the daemon's machine. `sessionCwd` in `client-core/sessions/session-cwd.ts` picks it:

| Chat              | cwd                      |
| ----------------- | ------------------------ |
| In a worktree     | `worktreePath`           |
| Without a project | `<scratchRoot>/<chatId>` |
| In a project      | the project's `path`     |

The desktop loads the project list when a project is missing. Mobile reads its projects store and falls back to `GET /api/projects`. When no cwd is known, the action fails before `session/new` or `session/resume` is sent.

## Creating a chat

Desktop and mobile both create chats with `session/new` (`createAcpSession` in `ui/src/lib/daemon/acp-sessions.ts`, `createSession` in `mobile/lib/acp-session.ts`). The desktop's request carries the project, the worktree and branch pair, model, permission mode and the temporary flag in `_meta["_mainframe.dev"]`; mobile's carries the project. Neither client calls `POST /api/chats` any more.

**Bridge:** the reply holds only the session id and its home, while the sidebar and the thread need the full chat record. Each client reads that record with `GET /api/chats/{id}` right after the reply.

## Listing chats

The sidebar still lists chats with REST `listChats`. `session/list` leaves out archived, temporary and automation chats, and it carries no pins, tags or badges. `listSessions` and `listAllSessions` in `client-core/acp-session-requests.ts` wrap the standard method for any caller that needs only resumable sessions.

## Renaming and deleting

Both apps rename with `session/set_title` on the chat's adapter connection: `renameAcpSession` in `ui/src/lib/daemon/acp-sessions.ts` and `renameSession` in `mobile/lib/rename-session.ts`. Each shows the title the daemon stored. Mobile shows the trimmed title at once and rolls it back if the call fails. `setSessionTitle` and `deleteSession` in `client-core` send nothing when the daemon did not advertise `capabilities.session.title` or `capabilities.session.delete`. A `-32002` for a delete counts as done.

Neither app sends `session/delete`. Their "Delete chat" and archive actions archive over REST, and a temporary chat is discarded over REST. Both stay, because they differ from `session/delete`: an archive can be undone and can remove the worktree, and a discard erases the temporary chat's files.

## Attaching and replay

The thread controller opens a replay window before it sends `session/resume`. The window buffers every frame of that session until the reply settles it.

- **Full replay** (`replayFrom: { type: "start" }`): items go into an off-screen stage, which the reply publishes in one step, so the visible thread never redraws frame by frame. The standard `replay_complete` update marks where history ends and current state begins.
- **Cursor catch-up** (an item or revision cursor): items apply onto the visible transcript.
- **State only** (no `replayFrom`): frames apply live. The client sends this resume when it needs the session active but holds nothing to catch up on.
- **Error reply:** the client discards the stage and keeps what was on screen. A `-32603` failure is retried from the resync that follows. When the client's own deadline passes first, the window keeps absorbing frames until `replay_complete`, since the daemon may still be sending history.

A heartbeat gap or a transcript wipe aborts any open window. The aborted window keeps absorbing frames until its own reply arrives, so a late frame cannot land on the next window. A reconnect cancels the windows of the dead connection, and the catch-up starts over on the new one. Each buffered frame records the send revision it arrived under, so a replayed idle cannot end a send the user made while the window was open.

## Before a prompt

A session takes prompts only while it is active on the connection. The desktop's `sendPrompt` awaits `ensureActive()` first:

- A subscribed session that is still live goes ahead at once.
- After a reconnect it waits for the catch-up resume, or starts one if the gap has not been seen yet.
- A session that was never attached gets a state-only resume.

Mobile opens a short-lived connection for each send, so `sendDraftPrompt` always sends a state-only resume (`activateSession`) before `session/prompt`. If that resume fails, no prompt goes out.

## Gates

The desktop advertises `capabilities.elicitation.form`, so the agent's questions reach it as forms; mobile's short-lived native connections advertise none and show no gates, because its chat thread is the embedded desktop UI. `client-core` tracks each request the daemon sends until it is answered:

- A `$/cancel_request` for a request still open gets its cancelled result (`cancelled`, or `cancel` for a form) and removes its card. An answer the user gives after that, or to a request of an earlier connection, is dropped.
- Any request the client cannot take gets `-32601`; a malformed permission request or form gets `-32602`, which the daemon reads as a deny.

The question card renders a form from the `ControlRequest` in its `_meta`, as before, and answers with each picked choice's value in its field and typed text in the question's free-text field. A form without that `_meta` is cancelled. A card that answers without picking an option, such as the plan card, sends the offered one-time option of the same effect, and `cancelled` when none is offered.

## Subagents

`client-core` records each child that a `subagent_update` announces, under the session it arrived on (`AcpChildSessions`), and `AcpFacadeClient.rootSessionOf` resolves a child to its root chat. A new connection clears the record, and the daemon announces each child again before naming it. The thread shows a child's work inside its launching call's card, where flat subagent items show (`frameForChat` in `client-core/controller/acp-child-frames.ts`):

- The child's items apply to the root's transcript unchanged. Item ids are unique across a root and its children, so a live child frame and the root-scoped copy in a turn-row snapshot or replay batch update the same item.
- A `session_message` from no known sender shows as the user-role item the snapshots carry for it. The parent's launch prompt already shows as the card's input and is left out.
- A nested `subagent_update` joins the root's list of children (`AcpSessionState.subagents`), which also holds each child's mirrored state.
- The child's own `state_update`, `replay_complete`, usage and settings never reach the root, so a child cannot end the chat's turn or close its replay window.
- A child's permission requests, questions and `$/cancel_request`s show on its root chat's cards and are answered under their own request ids.

Neither client sends a request for a child session.

## Background work

The activity bar still lists background work from the side-band `background.*` events and REST, and stopping a task still calls the REST kill route. Neither client sends `tool_call/cancel` or `terminal/cancel` yet. `client-core` keeps the ACP data without showing the work twice:

- `AcpRunState` acts on a state only when its foreground changes, so a state repeated for a new `background` list neither restarts the run nor ends it again.
- The tool call the daemon starts for a task (`_meta["_mainframe.dev"].backgroundTask`) stays in the accumulator but is not a rendered item. It never shows in the thread or becomes a resume cursor.
- `toolCallResult` leaves a launching call's `terminal` and `session` entries out of its result.
- `AcpSessionState.terminals` keeps the newest 64 KiB of each terminal's output.
- A child's `terminal_update` and `state_update`, its own `background` list included, never reach the root.

Stop follows the same split. While a turn runs, the desktop's Stop sends `session/cancel`, which stops the turn and leaves background shells, agents and workflows running. While the chat is idle, the desktop's Stop on a Claude chat calls the REST `interrupt` route, which still stops everything.

## Leaving a session

When the desktop stops showing a thread, for example because its tab closed, it sends `_mainframe.dev/session_detach`. The chat's turn keeps running. Neither client sends `session/close`: on the daemon it also stops the turn, child agents and background tasks. `closeSession` in `client-core` is available to a caller that means to stop the session.
