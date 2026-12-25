# How the desktop and mobile clients use the ACP facade

The [facade guide](acp-facade.md) is the wire contract. This page covers how Mainframe's own clients use it and where they still call REST.

## Handshake

`initialize` sends the client's opt-ins under `capabilities._meta["_mainframe.dev"]`, heartbeats included. The client reads the daemon's flags from the same place in the reply, and the scratch root from `capabilities.session._meta["_mainframe.dev"].scratchRoot`. If the daemon did not advertise `heartbeatIntervalMs`, the client arms no silence watchdog. A `-32022` reply fails the connection attempt like any other handshake error, and the next connect tries again.

## Working directory

Each `session/new` and `session/resume` sends the session's absolute cwd on the daemon's machine. A `session/new` without a project names the advertised `scratchRoot`. For `session/resume`, `sessionCwd` in `client-core/sessions/session-cwd.ts` reads the cwd from the chat record:

| Chat              | cwd                  |
| ----------------- | -------------------- |
| In a worktree     | `worktreePath`       |
| Without a project | `scratchPath`        |
| In a project      | the project's `path` |

`scratchPath` is the directory the daemon stored for the chat. A side chat stores its parent's directory, and so does a delegated task's chat, so a client must not build one from the root and its own id. The desktop loads the project list when a project is missing. Mobile reads its projects store and falls back to `GET /api/projects`. When no cwd is known, the action fails before `session/new` or `session/resume` is sent.

## Creating a chat

Desktop and mobile both create chats with `session/new` (`createAcpSession` in `ui/src/lib/daemon/acp-sessions.ts`, `createSession` in `mobile/lib/acp-session.ts`). The desktop's request carries the project, the worktree and branch pair, model, permission mode and the temporary flag in `_meta["_mainframe.dev"]`; mobile's carries the project. Neither client calls `POST /api/chats` any more.

**Bridge:** the reply holds only the session id and its home, while the sidebar and the thread need the full chat record. Each client reads that record with `GET /api/chats/{id}` right after the reply.

## Listing chats

The sidebar still lists chats with REST `listChats`. `session/list` leaves out archived, temporary and automation chats, and it carries no pins, tags or badges. `listSessions` and `listAllSessions` in `client-core/acp-session-requests.ts` wrap the standard method for any caller that needs only resumable sessions.

## Renaming and deleting

Both apps rename with `session/set_title` on the chat's adapter connection: `renameAcpSession` in `ui/src/lib/daemon/acp-sessions.ts` and `renameSession` in `mobile/lib/rename-session.ts`. Each shows the title the daemon stored. Mobile shows the trimmed title at once and rolls it back if the call fails. `setSessionTitle` and `deleteSession` in `client-core` send nothing when the daemon did not advertise `capabilities.session.title` or `capabilities.session.delete`. A `-32002` for a close or a delete counts as done.

Neither app sends `session/delete`. Their "Delete chat" and archive actions archive over REST, and a temporary chat is discarded over REST. Both stay, because they differ from `session/delete`: an archive can be undone and can remove the worktree, and a discard erases the temporary chat's files.

A delete, archive or discard from any client, a plain ACP client included, reaches every window and phone as the side-band `chat.ended`, whether or not it subscribed to the chat. The desktop drops the chat's held messages and unsent drafts and reloads its list. Mobile hides the chat at once and reloads. A `session/close`, a detach or a provider exit sends no `chat.ended` and removes nothing.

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
- While the connection waits for its next try, a prompt or a Stop connects at once (`AcpFacadeClient.connectNow`). It waits up to 15 seconds for that connection. After that it closes that attempt and fails with `NotSentError`. Nothing is written later, and the next call opens a new connection.

Mobile opens a short-lived connection for each send, so `sendDraftPrompt` always sends a state-only resume (`activateSession`) before `session/prompt`. If that resume fails, no prompt goes out.

## Sending prompts

A send has one idempotency key, and each attempt of it carries that key under a new JSON-RPC id (`PromptSubmissions` in `client-core/controller/acp-prompt-submissions.ts`). The daemon answers when it inserts the message, and the bubble reconciles by the `messageId` in that answer. The other outcomes:

- **Withdrawn** (`-32800`): a prompt that a Stop or a closed session took back returns to the composer. When the reply carries a `draft`, the composer gets the daemon's last copy. A prompt the user removed stays removed.
- **Refused**: an error answer, or a prompt that was never written. The bubble offers Retry and says "Failed to send", or "Not confirmed" when the answer does not rule out that the agent got it.
- **Uncertain**: the connection closed after the prompt was written and before any answer. The daemon may have inserted it or may still hold it. Another device may also have stopped or removed it, which leaves the key unused. The client never sends it again on its own, after a reconnect or a reload. The bubble says "Not confirmed" and offers Retry.

If the sender disconnected before Stop, the daemon keeps its queued message and attachments marked “Stopped”. Reconnecting leaves them there. The queue's Resume action releases them. Retrying the same key while the message is still stopped returns the latest draft to the composer without sending it.

Retry sends the same prompt under the same key, down to the uploaded attachment ids. The daemon keeps uploads until the chat is deleted, so nothing is uploaded twice. A daemon that has the key answers with its message, or the retry joins the held prompt. The UI never promises that a retry runs once, because a daemon may forget the key of a command it handled itself. A changed message or a new send gets a new key, so two identical messages are two prompts.

A held row stores the key its prompt went out under, so sending it again after a lost reply or a reload carries the same key. Editing its text drops the key. A Stop is written before any send made while it is on its way.

Mobile's draft path keeps the key and, once uploaded, the attachment ids with the draft (`sendAs` in `mobile/store/composer-drafts.ts`). A lost reply there shows a "Not confirmed" alert and keeps the message in the composer. The draft also remembers the session it opened, by worker, across an app restart. Sending again uses that session, unless the worker no longer has it.

### When a sent message is settled on the phone

The embedded transcript page is a web view that the phone can close at any time, and a bubble lives only in its memory. So the phone keeps its own copy of each message until the page says it is settled.

- **The daemon's word decides.** A message is delivered when its prompt is answered as inserted, or when the daemon's transcript shows the message id its key derives (`keyedMessageId`). The page asks the daemon for that id when older history is not loaded. In the daemon's queue it is safe but not settled, because a steer can still be refused. Silence, a closed socket, a written frame or a closed page prove nothing.
- **A message that is going out is kept by itself until it is answered.** Whatever the user does to the composer meanwhile, a send that fails puts the message back ahead of what was written since. Text written on from the end of the sent text is kept once. The quote and the sessions the message names come back as part of its text. A copy that comes back during a send waits for that send to end.
- **The copy goes only when that message is settled:** inserted, moved to the page's held rows, or removed by the user. It does not matter which chat is open.
- **When the page goes, the message goes back to the composer,** unless the daemon had it queued. Then the copy stays, and the next page that opens the chat says what became of it.
- **A message that is back in the composer can still turn out to be delivered.** The phone names its key to the next page. When the daemon shows the message, the unchanged draft goes away.
- **One message keeps one idempotency key,** also when the phone sends its copy again.
- **A new session is reused only for its own first message.** The same message, sent again unchanged, goes to the session of the first try. Any other message goes there only while that session has not started and is not archived. Once the prompt is accepted, the phone forgets the draft and its session.

| What the page reports (`unsettledSends`) | When | If the page goes |
| --- | --- | --- |
| `sending` | No answer yet | Back in the composer, "Not confirmed" |
| `unknown` | Failed, and the agent may have it | Back in the composer, "Not confirmed" |
| `refused` | Failed, and the agent did not get it | Back in the composer |
| `queued` | The daemon's queue shows it | The copy waits for the next page |
| `delivered` | The transcript shows a message that was back in the composer | Nothing to do: the draft is gone |
| Not listed | Settled | Nothing to do: the copy is gone |

The phone chooses the key of each send. A draft that comes back unchanged is sent again under its key. Any change to its text or photos, or a new quote, drops the key, and so does joining it with other text. Typing the same words again later is a new message with a new key. Keys and text survive an app restart. Photos do not, so a message that had photos comes back as a new one, and the phone says that its photos are gone.

The rules live in `mobile/store/send-copies.ts` and `ui/src/embed/unsettled-sends.ts`, each with a table test.

## Slash commands

Each `AcpFacadeClient` keeps the commands of its active sessions in `commands` (`SessionCommandStore` in `client-core/sessions/session-commands.ts`). The `session/new` and `session/resume` replies fill a session's list, and each `available_commands_update` replaces it. The list follows the same lifecycle as the [session settings](#session-settings). Both clients send a command as typed text and never set `_meta["_mainframe.dev"].command`.

- **Desktop:** while a chat's session is set up, the `/` picker lists that session's commands, and an empty list offers none. `slashListFromSession` in `client-core/sessions/slash-list.ts` maps them, and a skill the project's skills list also has keeps that richer record. A draft chat has no session yet, so its picker uses `GET /api/commands` and the skills route.
- **Mobile:** the embedded transcript page holds the chat's facade connection, so it posts the list to the native composer as a `commands` bridge event (`embedSessionCommands` in `client-core/embed/bridge.ts`), and `null` once the session leaves the page's connection. The native picker uses that list for the open chat. It falls back to the REST lists before the first event, after a `null`, after the page starts again and in a draft.

## Session settings

Each `AcpFacadeClient` keeps the settings list of its active sessions in `config` (`SessionConfigStore` in `client-core/sessions/session-config.ts`). The `session/new`, `session/resume` and `session/set_config_option` replies fill a session's list inside the reply's own frame handler, and each `config_option_update` replaces it. The daemon sends a chat's update before its setter reply on the same connection, so a reply never undoes a later update. Both stores share `SessionListStore` in `client-core/sessions/session-list-store.ts`. A session's lists are dropped after a detach, `session/close`, `session/delete` or a `-32002`, and every list is dropped on a new connection, until the session is set up there again. An update or setter reply for a session whose lists were dropped is ignored, so a late frame cannot bring a list back. A refused close keeps the lists, since the session stays active.

`readSessionConfig` and `withSessionConfig` in `client-core/sessions/session-config-view.ts` read a list into chat fields. ACP leaves three things to the chat record and the provider catalog:

- **Requested plan mode.** When the CLI reports the mode that was requested, the list cannot tell the two apart. The record says whether the CLI has reported a mode, and keeps the requested plan mode once it has.
- **Model details.** The list names the model and the efforts and features it offers. Labels, descriptions and context windows come from the catalog (`withSessionModels`, `withSessionCaps`). A model only the session lists shows under its ACP name.
- **Other providers.** The list covers the chat's own provider, so the provider tabs keep the catalogs of the others.

Each client shows the list where it holds the session:

- **Desktop:** the composer toolbar shows the list of the chat's session on the window's connection (`useSessionConfig` in `ui/src/features/chat/composer/config-toolbar/use-session-config.ts`). Until the session is set up there, and in a draft, it shows the chat record and the catalog. A change waits for the list the session sends back. A new chat's draft settings go out after `session/new` answers (`applySetupConfig` in `ui/src/lib/daemon/acp-session-config.ts`), and only the values that differ from the list are sent. If a reconnect came between the two, the client first sends a state-only `session/resume` under the chat's current cwd, which replays nothing and creates no session.
- **Mobile:** the embedded page posts the open chat's list to the native composer as a `config` bridge event (`embedSessionConfig` in `client-core/embed/bridge.ts`). The event names the provider whose connection listed it, and carries `null` once the session leaves that connection. The native controls use a list only for the open chat on that provider, and a page that starts again clears it. A change made on the phone shows at once over the list (`holdConfigValue` in `mobile/store/session-config.ts`) and goes out over a short-lived connection. The page's next list settles it, and a refusal puts the list's value back. The short-lived connection's reply is not shown, because it is not ordered against the page's lists and can arrive after a newer one.

## Gates

The desktop advertises `capabilities.elicitation.form`, so the agent's questions reach it as forms; mobile's short-lived native connections advertise none and show no gates, because its chat thread is the embedded desktop UI. `client-core` tracks each request the daemon sends until it is answered:

- Disconnecting clears the cards on that device without sending answers. Detaching a chat clears only its cards and those of its children. On resume, the daemon sends any requests still awaiting an answer.
- A `$/cancel_request` for a request still open gets its cancelled result (`cancelled`, or `cancel` for a form) and removes its card. An answer the user gives after that, or to a request of an earlier connection, is dropped.
- Any request the client cannot take gets `-32601`; a malformed permission request or form gets `-32602`, which the daemon reads as a deny.

The thread shows one card at a time (`useGateQueue` in `ui/src/features/chat/gates`): the oldest request the turn waits on, and only then the rest, oldest first. The rest are delegated tasks' requests and background agents' requests, which the client recognises by the agent's launching call: `run_in_background`, or a result saying the agent started. Several requests can be open at once, so a background agent's request never hides one of the turn's.

The question card renders a form from the `ControlRequest` in its `_meta`, as before, and answers with each picked choice's value in its field and typed text in the question's free-text field. A form without that `_meta` is cancelled. A card that answers without picking an option, such as the plan card, sends the offered one-time option of the same effect, and `cancelled` when none is offered.

## Subagents

`client-core` records each child that a `subagent_update` announces, under the session it arrived on (`AcpChildSessions`), and `AcpFacadeClient.rootSessionOf` resolves a child to its root chat. A new connection clears the record, and the daemon announces each child again before naming it. The thread shows a child's work inside its launching call's card, where flat subagent items show (`frameForChat` in `client-core/controller/acp-child-frames.ts`):

- The child's items apply to the root's transcript unchanged. Item ids are unique across a root and its children, so a live child frame and the root-scoped copy in a turn-row snapshot or replay batch update the same item.
- A `session_message` from no known sender shows as the user-role item the snapshots carry for it. The parent's launch prompt already shows as the card's input and is left out.
- A nested `subagent_update` joins the root's list of children (`AcpSessionState.subagents`), which also holds each child's mirrored state.
- The child's own `state_update`, `replay_complete`, usage and settings never reach the root, so a child cannot end the chat's turn or close its replay window.
- A child's permission requests, questions and `$/cancel_request`s show on its root chat's cards and are answered under their own request ids.

Neither client sends a request for a child session. The only message either sends to one is the `session/cancel` that stops a background agent (see [Background work](#background-work)).

## Background work

The activity bar still lists background work from the side-band `background.*` events and REST. `client-core` keeps the ACP data without showing the work twice:

- `AcpRunState` acts on a state only when its foreground changes, so a state repeated for a new `background` list neither restarts the run nor ends it again.
- The tool call the daemon starts for a task (`_meta["_mainframe.dev"].backgroundTask`) stays in the accumulator but is not a rendered item. It never shows in the thread or becomes a resume cursor.
- `toolCallResult` leaves a launching call's `terminal` and `session` entries out of its result.
- `AcpSessionState.terminals` keeps the newest 64 KiB of each terminal's output.
- A child's `terminal_update` and `state_update`, its own `background` list included, never reach the root.
- A background agent's permission request keeps its card on the root chat when a Stop cancels the turn and when the turn ends, and the root never reads `requires_action` for it.

Stop follows the same split. The chat's Stop sends one `session/cancel` (`ChatStop`), whether a turn runs or not. It ends the turn and leaves background shells, agents and workflows running.

A Stop on one task, in the desktop or in mobile's embedded transcript, ends that task over ACP. `AcpFacadeClient.work` (`client-core/acp-work-targets.ts`) records each terminal, tool call and child that advertises `capabilities.cancel` on the connection. It matches a task from the side-band list to one of them, and to nothing else:

- A shell to the terminal whose `terminalId` is the task id.
- A workflow, or an agent whose child the daemon could not name, to the tool call whose `_meta["_mainframe.dev"].backgroundTask.taskId` is the task id.
- An agent to the child its launching call names. The launching call's `sourceToolCallId` is the task's `toolUseId`, and its `session` content entry names the child.
- An agent whose launching call this connection never received, as after a resume without history, to the child whose `subagent_update` carries `_meta["_mainframe.dev"].backgroundTask.taskId` equal to the task id. The standard fields above are tried first, and the client never builds a child id from a task.

`work.stop` (`client-core/acp-work-stop.ts`) sends `terminal/cancel` or `tool_call/cancel` to the session that reported the item, or `session/cancel` to the child. A `{}` reply only means the daemon accepted the stop. The control says the task stopped once the item's end arrives: an exit whose `_meta["_mainframe.dev"].status` is `stopped`, a `cancelled` final status, or the child's `idle` with `stopReason: cancelled`. Any other end means the task finished first, and the control says nothing. With no end after 10 seconds the stop is unconfirmed, and the control offers Stop again.

A target goes when its item ends or withdraws `cancel`, when the client detaches, closes, deletes or resumes its chat, and when the connection closes or the daemon changes. A task with no current target shows no Stop, and the client never stops it over REST instead. REST stays for two kinds of work. The first is foreground work the daemon does not put on ACP: a shell the turn waits on, and an agent the turn waits on whose child the daemon could not name. Their Stop still calls the kill route. A foreground agent with a named child offers `cancel` on that child as a background one does, so its Stop goes over ACP. The second is a delegated task, which is a chat of its own; its Stop still calls the delegated task's `cancel` route.

The daemon tells only the client that asked how a stop went wrong. A `terminal/cancel` or `tool_call/cancel` that failed gets `-32603`, and its message says the work may still be running, which the control shows as an error. A child's failed `session/cancel` gets an `error` notice on the child, and a stop that left some process running gets a `warning` notice. Both clients show a notice from one of the chat's announced children as a toast, as they show the chat's own.

The composer's Stop ends the turn and every sub-agent at once. The turn gets its `session/cancel`, each background agent and workflow gets its own stop on Claude, the only adapter that stops tasks one by one, and each delegated task gets its REST `cancel`. A foreground agent ends with the turn. Background shells and monitors keep running; each has its own Stop. The toast counts only the agents seen to stop.

## Leaving a session

When the desktop stops showing a thread, for example because its tab closed, it sends `_mainframe.dev/session_detach`. The chat's turn keeps running. Neither client sends `session/close`: on the daemon it also stops the turn, child agents and background tasks. `closeSession` in `client-core` is available to a caller that means to stop the session.
