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

## Slash commands

Each `AcpFacadeClient` keeps the commands of its sessions in `commands` (`SessionCommandStore` in `client-core/sessions/session-commands.ts`). The `session/new` and `session/resume` replies fill a session's list, and each `available_commands_update` replaces it. Both clients send a command as typed text and never set `_meta["_mainframe.dev"].command`.

- **Desktop:** once a chat's session is set up, the `/` picker lists that session's commands. `slashListFromSession` in `client-core/sessions/slash-list.ts` maps them, and a skill the project's skills list also has keeps that richer record. A draft chat has no session yet, so its picker uses `GET /api/commands` and the skills route.
- **Mobile:** the embedded transcript page holds the chat's facade connection, so it posts the list to the native composer as a `commands` bridge event (`embedSessionCommands` in `client-core/embed/bridge.ts`). The native picker uses that list for the open chat and falls back to the REST lists before the first event and in a draft.

## Leaving a session

When the desktop stops showing a thread, for example because its tab closed, it sends `_mainframe.dev/session_detach`. The chat's turn keeps running. Neither client sends `session/close`: on the daemon it also stops the turn, child agents and background tasks. `closeSession` in `client-core` is available to a caller that means to stop the session.
