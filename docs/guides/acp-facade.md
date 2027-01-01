# Driving Mainframe over ACP

The Mainframe daemon speaks the [Agent Client Protocol](https://agentclientprotocol.com) (ACP, protocol version 2) to chat clients. If you want to drive Mainframe-managed agents from your own UI, a bot, an editor plugin, or a script, this is the socket to use. Everything the desktop app does in a chat (send, stream, approve tool calls, reconnect) goes through it.

This guide is for integrators. It covers the wire contract and the behaviors a client has to get right. To get a plain ACP client running first, start with the [ACP quickstart](./acp-quickstart.md). For the route-by-route reference, see the [API reference](../API-REFERENCE.md#acp-chat-facade-acpprofile); for the design rationale, the [protocol spec](../specs/2026-08-28-todo-350-wire-protocol-payload-grammar.md).

Mainframe follows ACP wherever ACP has a construct, held prompts included. Where it does not (queue snapshots and queue edits, heartbeats, rich permission answers, display fidelity), the extra data rides a `_mainframe.dev` namespace inside ACP's `_meta` fields or arrives as `_mainframe.dev/*` notifications. A stock ACP client that ignores that namespace still gets a coherent chat. A Mainframe-aware client gets the full experience.

## Before you start

You need a running daemon (see [Running the daemon](./running-the-daemon.md)) with at least one agent CLI installed. ACP sessions in Mainframe are chats, and a chat lives in a registered project. ACP has no call that registers one, so add the folder as a project in the Mainframe app first, or over REST from the daemon's machine:

```bash
curl -s -X POST http://127.0.0.1:31415/api/projects -H 'content-type: application/json' \
  -d '{"path":"/path/to/repo"}'
```

Then create sessions on the socket with `session/new` (see [Sessions](#sessions)). Chats created over REST with `POST /api/chats` are sessions too. `GET /api/adapters` lists the adapter ids you can connect to and whether each CLI is installed.

Authentication follows the daemon's usual rule. The daemon listens on loopback only, and a loopback caller never needs a token. A remote caller (through the tunnel) needs a paired device token, passed as `?token=` on the upgrade URL because browser WebSocket clients cannot set headers. The [quickstart](./acp-quickstart.md#connect) walks through pairing, and [Authentication](../API-REFERENCE.md#authentication) has the routes.

## Connect

```
GET ws://127.0.0.1:31415/acp/{profile}[?token=<device token>]
```

`profile` is an adapter id (`claude`, `codex`). Connect to the profile of the chats you intend to drive. An unauthenticated remote upgrade gets `401`; an unknown profile gets `404`, checked after auth so the adapter list cannot be probed anonymously.

Every frame is one JSON-RPC 2.0 message in a WebSocket text frame. Requests carry an `id`, notifications do not, and the daemon sends requests of its own (permission gates) that you answer with a response frame. Binary frames are ignored.

## Handshake

Send `initialize` first. Before it, a request gets `-32600 initialize required` and a notification is dropped. You may send `initialize` again until your first other request, and the latest successful one sets the connection's options. After that, `initialize` gets `-32600`.

```json
{ "jsonrpc": "2.0", "id": 1, "method": "initialize",
  "params": { "protocolVersion": 2, "info": { "name": "my-client", "version": "0.1.0" },
              "capabilities": { "_meta": { "_mainframe.dev": { "heartbeat": true } } } } }
```

```json
{ "jsonrpc": "2.0", "id": 1, "result": {
    "protocolVersion": 2,
    "info": { "name": "mainframe-daemon", "version": "2.2.0" },
    "capabilities": {
      "session": {
        "title": {}, "delete": {},
        "prompt": { "_meta": { "_mainframe.dev": {
          "delivery": ["hold", "steer", "steer_only"], "attachmentIds": true } } },
        "_meta": { "_mainframe.dev": { "scratchRoot": "/home/me/.mainframe/scratch" } } },
      "_meta": { "_mainframe.dev": {
        "richPermissionAnswers": true, "retryMarkers": true, "heartbeatIntervalMs": 15000 } } } } }
```

`protocolVersion` must be an integer from 0 to 65535, or the request gets `-32602`. A version below 2 gets `-32022 Unsupported protocol version` with `data: { requested, supported: [2] }`, and the connection stays open so you can retry. A newer version is answered with 2; go on only if you speak version 2. `info.name` and `info.version` are required.

`capabilities.session.title` and `capabilities.session.delete` advertise the standard `session/set_title` and `session/delete` (see [Rename](#rename) and [Delete](#delete)). `capabilities._meta["_mainframe.dev"]` lists the extensions this daemon has, and `capabilities.session._meta["_mainframe.dev"].scratchRoot` is where chats without a project live. A plain ACP client can ignore both of these.

A client that renders forms puts the standard `elicitation: { form: {} }` in its `initialize` request's `capabilities`. The agent's questions then arrive as `elicitation/create` forms instead of permission requests (see [Questions](#questions)). The daemon sends no URL elicitation.

An extension that changes what the daemon sends stays off until you opt in under `capabilities._meta["_mainframe.dev"]` in your `initialize` request. Each key is a boolean; any other value reads as off.

| Key | Effect |
|---|---|
| `heartbeat` | `_mainframe.dev/heartbeat` every `heartbeatIntervalMs` (see [Stay in sync](#stay-in-sync)). |
| `revisionCursors` | Revision resume cursors and `_mainframe.dev/cursor`. |
| `replayResultPreviews` | Old tool results replayed as 2 KB previews. |
| `compressedReplay` | Replayed items as `_mainframe.dev/replay_batch`. |
| `windowedHistory` | Windowed resumes and `_mainframe.dev/history_page`; needs `revisionCursors`. |
| `binaryHistoryFrames` | History pages as binary frames. |
| `turnRows` | Turn rows in place of per-item replays. |
| `lazyToolImages` | Tool images as references to fetch. |
| `queuedPrompts` | `_mainframe.dev/queue_state`, and the `draft` on a withdrawn queued prompt's `-32800` (see [Queued prompts](#queued-prompts)). |
| `retryMarkers` | `_mainframe.dev/retry_status` while a provider call is retried. The retry marker in item `_meta` needs no key. |
| `resync` | `_mainframe.dev/resync`. |
| `transcriptCleared` | `_mainframe.dev/transcript_cleared`. |

A client that sends none of these keys receives no `_mainframe.dev/*` notification.

## Sessions

A session is a Mainframe chat, and its id is the chat id. A connection drives a session only while the session is active on it: from a successful `session/new` or `session/resume` reply until `session/close`, `session/delete`, `_mainframe.dev/session_detach`, the end of the connection, or a provider switch that moves the chat to another adapter. An active session streams its `session/update` frames and permission gates to the connection, and one connection can hold any number of them. A `session/prompt` for a session that is not active gets `-32002 session not found` with `data.sessionId`, and a `session/cancel` for one is ignored, so create or resume the session first. The desktop first waits for [transcript readiness](transcript-readiness.md), allowing metadata scans and provider warmup to continue while ACP replay loads.

### Create

```json
{ "jsonrpc": "2.0", "id": 2, "method": "session/new",
  "params": { "cwd": "/path/to/repo", "mcpServers": [] } }
```

```json
{ "jsonrpc": "2.0", "id": 2, "result": { "sessionId": "chat_9f2a3b1c",
    "_meta": { "_mainframe.dev": { "projectId": "proj_1" } } } }
```

`cwd` must be absolute and the root of exactly one registered project, and the chat uses this connection's adapter. Mainframe takes no MCP servers or system prompt from the client: a non-empty `mcpServers` or any `systemPrompt` gets `-32602`, as does a `cwd` no project is registered at. `additionalDirectories` is ignored. The session is active when the reply arrives.

A Mainframe-aware client can choose the chat's home with `_meta["_mainframe.dev"]` on the request:

| Field | Meaning |
|---|---|
| `projectId` | The project, when several share `cwd`. `cwd` must still be its root, or `worktreePath` when given. |
| `worktreePath`, `branchName` | An existing worktree of `projectId`. Send both or neither. |
| `boundProjectPath` | The linked folder of `projectId` that `worktreePath` belongs to. Send it only with a worktree. |
| `noProject: true` | A chat with no project. `cwd` must be the advertised `scratchRoot`; the chat runs in a new directory below it, returned as `cwd` in the reply's `_meta["_mainframe.dev"]`. |
| `model`, `permissionMode`, `temporary` | As on `POST /api/chats`. |

### List

```json
{ "jsonrpc": "2.0", "id": 3, "method": "session/list", "params": { "cwd": "/path/to/repo" } }
```

```json
{ "jsonrpc": "2.0", "id": 3, "result": { "sessions": [
    { "sessionId": "chat_9f2a3b1c", "cwd": "/path/to/repo", "title": "Fix the tests",
      "updatedAt": "2026-12-13T10:15:30.000Z",
      "_meta": { "_mainframe.dev": { "projectId": "proj_1" } } } ],
  "nextCursor": "v1.7b22…" } }
```

The list holds this adapter's chats, newest activity first, 50 to a page. Archived, temporary and automation chats are left out. `cwd` is optional, must be absolute, and keeps only the sessions that run there. Send `nextCursor` back as `cursor` for the next page; it is opaque, and a cursor the daemon did not issue gets `-32602`. Each entry's `cwd` is the directory `session/resume` expects.

### Close

```json
{ "jsonrpc": "2.0", "id": 4, "method": "session/close", "params": { "sessionId": "chat_9f2a3b1c" } }
```

The session stops being active at once, so your later prompts for it are refused. Like `session/cancel`, the close withdraws every prompt the session holds that is not inserted yet, from every device: yours get `-32800` with `withdrawn: "closed"`, other devices' get `withdrawn: "session_cancel"`. A prompt whose sender has disconnected is parked instead, as with `session/cancel` (see [Send a prompt](#send-a-prompt)), and stays in the chat's queue. The close then waits for your earlier requests on the session and for prompts already being admitted, stops its turn, delegated children and background tasks, withdraws each permission request or form this connection still holds for it with `$/cancel_request { requestId }`, and replies `{}` after the turn's last updates. A withdrawn prompt's `-32800` can arrive before or after the close's reply. Nothing else arrives for the session after the reply. Prompts other devices send after the close wait for the stopped turn to end, then run. Closing a session that is not active on this connection, or does not exist, replies `{}` and does nothing. The chat itself stays, and `session/resume` makes it active again. `-32603` means the session would not stop, or did not stop within fifteen seconds. It then stays active on this connection with the requests it still holds, so you can close it again; the prompts the close withdrew stay withdrawn.

`_mainframe.dev/session_detach` is the lighter step: it ends the session's membership and stream on this connection and leaves the turn running (see [Several sessions on one connection](#several-sessions-on-one-connection)).

### Rename

```json
{ "jsonrpc": "2.0", "id": 5, "method": "session/set_title",
  "params": { "sessionId": "chat_9f2a3b1c", "title": "  Fix the   flaky test " } }
```

```json
{ "jsonrpc": "2.0", "id": 5, "result": { "title": "Fix the flaky test" } }
```

Any session of this connection's adapter can be renamed, whether it is active here or not, including the archived and temporary chats that `session/list` leaves out. The daemon trims the title and turns each run of whitespace into one space. Show the `title` in the reply, not the one you sent. A title that is empty after that gets `-32602`. An unknown session, or one of another adapter, gets `-32002`.

Every connection where the session is active gets a `session/update` with `{ "sessionUpdate": "session_info_update", "title": "Fix the flaky test" }`. On the renaming connection it arrives before the reply. The same update reports the title the daemon gives a new chat. Once a session is renamed, no generated title replaces it, including one that was still being generated when the rename arrived.

### Delete

```json
{ "jsonrpc": "2.0", "id": 6, "method": "session/delete", "params": { "sessionId": "chat_9f2a3b1c" } }
```

Any connection can delete a session of its adapter, whether the session is active there or not. The daemon first does on every connection what `session/close` does there. The session stops being active everywhere, every prompt it holds that is not inserted yet, from any connection, gets `-32800` with `withdrawn: "closed"`, a running turn is cancelled and its last updates go out, and each permission request a connection holds for it is withdrawn with `$/cancel_request`. Then the session leaves `session/list`, and `session/resume`, `session/prompt` and `session/set_title` for it get `-32002`. Prompts a Stop parked go with it. The reply is `{}`. Deleting the session again, or deleting an unknown session or one of another adapter, also replies `{}` and changes nothing. A side chat gets `-32602`, since it goes with its parent.

The delete is soft. The chat stays in the database, marked deleted, and its worktree, branch, attachments and the provider's own transcript stay where they are. Nothing in Mainframe shows it again, and its provider session is not offered for import again. If the session will not stop, the reply is `-32603` and nothing is deleted: the session stays listed, and every connection that had it active keeps it active. The prompts the delete withdrew stay withdrawn, but a permission request is withdrawn only once its turn has stopped. Retry the delete.

`session/delete` is neither archive nor discard. Archiving (`POST /api/chats/{id}/archive`) can be undone and can remove the worktree. Discarding a temporary chat (`POST /api/chats/{id}/discard`) erases its record, its scratch directory and its attachments. The directory stays when a chat its agent launched still runs there. The apps archive and discard over REST, and no app action sends `session/delete`.

## Session settings

The chat's model, effort, speed and permission settings are standard ACP config options. Every `session/new` and `session/resume` reply carries `configOptions`, which replaces the list the client held. Change one value with `session/set_config_option`:

```json
{ "jsonrpc": "2.0", "id": 5, "method": "session/set_config_option",
  "params": { "sessionId": "chat_9f2a3b1c", "configId": "effort", "type": "id", "value": "high" } }
```

The reply is the full refreshed list, `{ "configOptions": [ … ] }`. Every connection where the session is active gets the same list in a `config_option_update`, and the caller gets its copy before the reply. Changes made elsewhere reach active connections the same way: the REST config and tuning routes, a catalog refresh, or the CLI reporting the mode it actually runs in. The desktop and mobile apps change these settings through `session/set_config_option` too; only moving a chat to another provider stays on REST, because a session lives on one provider's connection. Once the chat moves, every connection of the old profile drops it as a detach would and withdraws its open requests with `$/cancel_request`, and later requests there get `-32002`. ACP has no frame for this, so follow the side-band `chat.updated`, or read the chat again after a `-32002` resume, and resume it on the new adapter's socket.

| `configId` | Type | Category | Values |
|---|---|---|---|
| `model` | select | `model` | `default` first: the provider's model, named in its label when Mainframe knows it. Then the adapter's catalog, grouped as `current`, `group-…` and `older` when the catalog groups models. A stored model the catalog no longer lists stays as a value. |
| `effort` | select | `thought_level` | `default` first, which clears a chosen effort so the model's default applies, then the running model's efforts, lowest first. `currentValue` is the effort the session runs, or `default` when Mainframe does not know it. Only `xhigh` while Ultracode is on. Absent when the model has no effort control. |
| `fast` | boolean | `speed` | Only for a model that supports it. |
| `ultracode` | boolean | `model_config` | Only for a model that supports it. On forces `xhigh`. |
| `adaptive_thinking` | boolean | `model_config` | Only for a model that supports it. |
| `mode` | select | `mode` | `default`, `acceptEdits`, `auto` (only when the adapter supports it) and `yolo`. `currentValue` is the mode the CLI reports. While it differs from the requested mode, `_meta["_mainframe.dev"].requested` holds the request. |
| `plan` | boolean | `mode` | Only when the adapter has a plan mode. |

The options come in this order. One change can move other values: a model without the current effort falls back to its default effort, and a model with no efforts drops `effort`.

`-32602` means nothing changed, and `message` says why. That covers an unknown `configId`, a value the session does not list right now (a stale list included), a mismatched or unsupported `type`, and a change the chat refuses. The chat refuses a model switch that needs a restart while a turn or permission request is open, one with queued messages, one that would lose a temporary chat's context, and a model the CLI rejects. `-32002` means the session is not active on this connection.

## Send a prompt

```json
{ "jsonrpc": "2.0", "id": 2, "method": "session/prompt",
  "params": { "sessionId": "chat_9f2a3b1c", "prompt": [ { "type": "text", "text": "Run the tests" } ] } }
```

Prompts follow the ACP [prompt lifecycle](https://agentclientprotocol.com/protocol/v2/prompt-lifecycle). The daemon replies once your message is in the conversation, and the reply names it:

```json
{ "jsonrpc": "2.0", "id": 2, "result": { "messageId": "message:0:top:dmsg_0004" } }
```

The `user_message` update for that message carries the same `messageId`, and either may arrive first. The reply does not mean the turn finished; read run state from `state_update`.

While a turn runs, a new prompt waits in the chat's queue. The daemon answers `session/prompt` when it inserts that message, so give the call a long timeout or none. Clients that opt into [queue updates](#queued-prompts) see waiting prompts in `_mainframe.dev/queue_state`. To stop a running turn, the desktop sends `session/cancel`. It withdraws waiting prompts and keeps a stopped copy of queued input whose sender disconnected. When only sub-agents are running, Stop targets those agents individually.

`idempotencyKey` (optional, 1 to 255 characters) makes a retry safe:

```json
"params": { "sessionId": "chat_9f2a3b1c", "idempotencyKey": "draft-7f3a-send-1",
  "prompt": [ { "type": "text", "text": "Run the tests" } ] }
```

Send the same key after a lost reply or a reconnect. If the message was inserted, the reply names it at once. If it is still waiting, the retry waits with it and gets the same reply. An error leaves the key unused, so a retry after one runs again. Use a new key when the prompt changes. After a daemon restart, the daemon finds an inserted message by its key once it has loaded the chat's history. Keys are never sent back.

The agent reads the blocks as one text, in order. Adjacent `text` blocks join without a separator. A `resource_link` becomes a Markdown link, `[title](uri)` or `[name](uri)`, set off by a space from a word or link next to it, and is never fetched. The prompt's `user_message`, live and in replay, keeps the `text` and `resource_link` blocks in order, with adjacent text joined. A link keeps `uri`, `name`, `title`, `description`, `mimeType` and `size`; its `annotations`, `icons` and `_meta` are dropped. Editing a held prompt replaces its text and its links together. Once the daemon reloads the chat from the provider's own history, after a restart for example, a sent message shows the Markdown text instead. `image`, `audio` and `resource` blocks get `-32602`, and nothing is stored. To attach files, upload them to `POST /api/chats/{id}/attachments` first and name the returned ids in the request's `_meta`:

```json
"_meta": { "_mainframe.dev": {
  "attachmentIds": ["att_01HZY3A"],
  "delivery": "hold" } }
```

`delivery` says what happens while a turn or background agents run:

- `hold`, the default, waits for the running turn and its background agents to end and starts the next turn.
- `steer` hands the prompt to the agent at once, past the prompts `hold` queued. It folds into the running turn. With no turn running it starts one, and background agents go on working. While Mainframe compacts the session the prompt waits, and goes out first when that ends. An agent that cannot be steered gets it as `hold` does.
- `steer_only` folds the prompt into the running turn or refuses it.

A prompt that runs a built-in, or a skill the daemon selects for Codex (see [Slash commands](#slash-commands)), starts a turn of its own and never joins a running one: `steer` holds it as `hold` does, and `steer_only` refuses it with `-31001` and `neverDelivered: true`, whether or not a turn is running. `initialize` lists the modes in `capabilities.session.prompt._meta["_mainframe.dev"]`. When the daemon cannot tell whether the agent received a steer, it refuses the prompt instead of sending it twice. A steer Claude has not read yet keeps its reply waiting, and `queue_state` lists it with `"steered": true`. If Claude's process ends before reading it, the steer may be lost with the process: the prompt gets `-31001` without `neverDelivered`, or `-32800` when a cancel or close withdrew it first, and its message leaves the conversation. The daemon never sends it again by itself. `AdapterInfo.capabilities.steer` (REST) says whether an adapter can be steered.

| Error | Meaning |
|---|---|
| `-32602` | Malformed params, a key outside 1 to 255 characters, a prompt with no text, unsupported content, or a malformed `_meta["_mainframe.dev"]`. |
| `-32002` | The session does not exist or is not active on this connection; `data.sessionId` names it. |
| `-32800` | The prompt was withdrawn before it was inserted. `data["_mainframe.dev"].withdrawn` says how: `session_cancel`, `request_cancel`, `removed` (taken out of the queue, from any device) or `closed` (the session or chat closed first). With `queuedPrompts`, a prompt the withdrawal took back out of the queue also carries `draft`; a `removed` one never does. |
| `-31001` | The agent refused the prompt, or its process ended before confirming it. `data["_mainframe.dev"]` holds `reason`, an optional `remedy`, and `neverDelivered: true` when the agent certainly did not get it. Without that flag, check the conversation before sending again. |
| `-32603` | The daemon failed. |

No error leaves the message in the conversation, so on any of them restore the text as a draft. When `-32800` carries a `draft`, restore that instead of the text you sent: it is the prompt as the queue last held it, so it keeps an edit made on another device.

```json
{ "jsonrpc": "2.0", "id": 2, "error": { "code": -32800, "message": "Prompt cancelled before it was inserted",
  "data": { "_mainframe.dev": { "withdrawn": "session_cancel", "draft": {
    "content": "Run the tests again, then the linter", "attachmentIds": ["att_01HZY3A"],
    "messageId": "4f0b6c1e-8a2d-8c3f-9e41-0d7a5b6c2f19", "timestamp": "2026-12-13T09:41:07.512Z" } } } } }
```

`messageId` is the id the prompt's `queue_state` ref carried, and `attachmentIds` is left out when it had none. Only the connection that sent the prompt gets the draft, and only when it opted into `queuedPrompts`.

Send `session/cancel` to stop the current turn. This notification has no reply. A successful Stop ends the turn with `cancelled` and sends `$/cancel_request` to each connection holding a request from that turn. Requests from [background work](#background-work) remain open. The daemon ignores answers to foreground requests during Stop. If Stop fails, those requests remain answerable.

Cancellation applies across devices. Every earlier prompt still waiting for insertion gets `-32800` with `withdrawn: "session_cancel"`, even if Stop fails. Inserted prompts keep their replies. Later prompts wait until the turn ends or Stop fails. If Stop fails, the daemon restores the previous pause settings for input queued outside ACP. The daemon ignores cancellation from a connection where the session is inactive.

If the sender disconnected and no other connection is waiting for the reply, the daemon keeps the queued prompt and its attachments. This parked prompt appears in `queue_state` with `pauseReason: "Stopped"`. It stays unsent across reconnects and daemon restarts, even if Stop failed. Later prompts can still run. Editing it keeps it parked. Removing it discards it.

The queue's Resume action (`POST /api/chats/{id}/queue/resume`) releases parked prompts in order. Retrying a parked prompt with the same `idempotencyKey` instead removes it from the queue and returns the missed `-32800` withdrawal. A client that opted into `queuedPrompts` also gets the latest edited draft. A client without that option should retain its own copy.

The daemon pauses dispatch as soon as it receives `session/cancel`. This prevents a finishing turn from releasing a queued message while Stop is still taking effect.

```json
{ "jsonrpc": "2.0", "method": "session/cancel", "params": { "sessionId": "chat_9f2a3b1c" } }
```

A cancel that stops the turn, or finds nothing to stop, raises no notice. Two outcomes add one `notice` with `severity: "warning"` for every connection that has the session active:

- **The provider process had to be closed.** Codex closes its app-server when a turn does not stop within five seconds. The turn still ends `cancelled` once, and a compaction it was running ends `cancelled` once. The next prompt starts the provider again.
- **The Stop failed and the turn goes on.** No `idle` is sent. Right after the notice, the turn's current `state_update` is sent again: `running`, or `requires_action` while it waits on a gate of its own. If you showed the turn as stopping, show it running again and let the user send `session/cancel` again. Take the state from that `state_update`, not from the notice text. When Codex closed its app-server but could not confirm the process exited, the Stop counts as failed; if the process exits later, the turn ends `cancelled` then.

To withdraw one waiting prompt, send `$/cancel_request` with its request id. Every attempt waiting on that prompt's key gets `-32800`. An inserted prompt or an unknown id is left alone. Closing the connection withdraws nothing: waiting prompts stay queued, and a retry with the same key picks up the wait. If a Stop parked the prompt meanwhile, the retry gets its withdrawal instead.

```json
{ "jsonrpc": "2.0", "method": "$/cancel_request", "params": { "requestId": 2 } }
```

## Slash commands

The `session/new` and `session/resume` replies list the session's commands in `availableCommands`, as in ACP [slash commands](https://agentclientprotocol.com/protocol/v2/slash-commands). When the list changes, every connection where the session is active gets an `available_commands_update` with the complete new list, which replaces the old one:

```json
{ "jsonrpc": "2.0", "method": "session/update", "params": { "sessionId": "chat_9f2a3b1c",
  "update": { "sessionUpdate": "available_commands_update", "availableCommands": [
    { "type": "command", "name": "launch-config", "description": "Generate .mainframe/launch.json for this project",
      "input": { "type": "text", "hint": "additional instructions (optional)" },
      "_meta": { "_mainframe.dev": { "source": "mainframe" } } },
    { "type": "command", "name": "review", "description": "Review the diff",
      "input": { "type": "text", "hint": "arguments (optional)" },
      "_meta": { "_mainframe.dev": { "source": "skill", "adapterId": "claude", "displayName": "Review", "scope": "project" } } }
  ] } } }
```

The list draws on three sources, in this order:

1. Mainframe's built-ins, the set `GET /api/commands` returns.
2. Commands the running agent reports. Claude reports its slash commands each time a turn starts, and ACP agents such as Gemini and Grok send their own updates. Codex reports none.
3. The skills the chat's adapter loads in the session's working directory, sorted by name, with a project skill before a user skill before a plugin's.

Once the agent has reported a list, that list decides which skills appear: a skill it lacks is left out, and a reported name that matches a skill is listed as that skill. Before the first report, and for an agent that never reports, every loaded skill is listed. When the agent's process exits, its report is dropped, and the list falls back to built-ins and skills until the next process reports.

Each name appears once, from the first source that has it. A name that is empty or contains whitespace or `/` is left out. `_meta["_mainframe.dev"]` says where a command comes from: `source` (`mainframe`, `provider` or `skill`), `adapterId`, and for a skill its `displayName` and `scope`. `argumentHint` is there only when the command or skill declares one; `input.hint` falls back to a general text. A plain client can ignore it.

To run a command, start the prompt's first text block with `/name`, followed by whitespace or the end of the block. The rest of the prompt, resource links included, is the command's input: `/launch-config for the api package` runs `launch-config` with `for the api package`. `/launch-configx`, `run /launch-config` and any name the list lacks are ordinary prompts. The prompt follows the usual lifecycle: the reply names the inserted user message, which holds the blocks as typed, and a retry with the same `idempotencyKey` runs the command once. The new text of an edited queued prompt is read the same way (see [Queued prompts](#queued-prompts)).

The daemon runs a built-in itself: the agent gets the built-in's prompt, then `The user added:` and the input. Codex never reads `/name` in text, so a listed Codex skill goes out as the typed text plus a selection of the skill's file. Before sending, the daemon checks that Codex still has the skill enabled in the session's directory; if not, the prompt gets `-31001` with `neverDelivered: true`. Every other agent gets its commands and skills as typed and runs them itself. Only the text decides what runs: a prompt's `_meta` cannot name a command.

Skills come from a cache. A skill created, edited or deleted through the REST skill routes or the skills CLI routes updates every active session's list. The daemon also rescans when a session is set up and its cache is more than 30 seconds old, which is how changes made outside Mainframe appear. A reply never waits for a scan, so the first reply may list no skills, and an update follows when the scan finds some.

## Read the stream

Turn output arrives as `session/update` notifications:

```json
{ "jsonrpc": "2.0", "method": "session/update",
  "params": { "sessionId": "chat_9f2a3b1c", "update": { "sessionUpdate": "agent_message_chunk",
    "messageId": "msg_agent_01", "content": { "type": "text", "text": "Looking into it" } } } }
```

The daemon coalesces updates per connection every 100 ms, so several chunks for the same item can arrive as one, and it never re-sends an item's accumulated content after that item's first frame. Your job is to keep an accumulator keyed by item type and id and apply each update to it. Ignore a `sessionUpdate` type you do not recognise: later protocol versions add new ones.

| `sessionUpdate` | Payload | Effect on your accumulator |
|---|---|---|
| `user_message_chunk`, `agent_message_chunk`, `agent_thought_chunk` | `messageId`, one `content` block | Append. A text chunk extends the trailing text block; anything else starts a new block. |
| `user_message`, `agent_message`, `agent_thought` | `messageId`, `content?`, `_meta?` | Upsert. `content` omitted leaves it, an array replaces it wholesale. |
| `tool_call_update` | `toolCallId` plus patch fields | Create or patch (see below). |
| `tool_call_content_chunk` | `toolCallId`, one `content` entry | Append one entry to the tool call's content. |
| `state_update` | `state`, `stopReason?` | The session's run state. |
| `usage_update` | `used?`, `size?`, `cost?` | Context-window occupancy. Each field patches on its own. |
| `subagent_update` | a child's `sessionId`, patch fields `title`, `description`, `state`, `cwd` | Announces a child session or updates it. See "Subagents". |
| `session_message`, `session_message_chunk` | `messageId`, `senderSessionId?`, `recipientSessionId?`, `content` | A message a child session received. See "Subagents". |
| `compaction_update` | `compactionId`, patch fields `status`, `summary`, `error` | Create or patch one compaction. See "Compaction". |
| `notice` | `severity`, `title`, `description?` | Nothing to store. See "Notices". |

### Items and ids

Every message, thought, and tool call has a stable id. The same id identifies the item in the live stream, in a `session/resume` replay, and in `GET /api/chats/{id}/messages`. Treat ids as opaque strings; their shape depends on the adapter. User messages, agent messages, thoughts and tool calls each have their own id space, so one id can name an item of each type. Because ids are stable, you can apply a replay on top of what you already hold without duplicating anything.

### Chunks, upserts, and the clear frame

An item's first frame is always an upsert carrying its full content and `_meta`, and — when the daemon advertises `itemCreationMarkers` — `_meta["_mainframe.dev"].created: true`. Nothing else carries that marker: not a chunk, not a metadata-only patch, not a full-revision upsert, not the clear frame. If you hold `itemCreationMarkers`, create an item only from a frame carrying it; any other frame naming an id you do not hold is a sign your accumulator missed a creation, and you should fall back to the bounded resync `session/resume` gives you (see "Stay in sync") rather than fabricate an item from the patch. After the create, text that extends the last block arrives as chunks when the adapter streams tokens (Claude Code 1.0.109 or newer); an adapter without token streaming sends one frame per completed block instead. A frame with no `content` key is a metadata-only patch, which is how turn cost and duration land on a message after it ends, and how changed metadata arrives ahead of the chunks that extend an item. An upsert's `_meta` patches by top-level key: a key set to `null` is removed and `_meta: null` clears it all. The daemon removes keys one at a time and sends `_meta: null` only in the clear frame below. A chunk's `_meta` describes that chunk only and never changes the item's stored metadata. A revision that rewrites earlier content (a provider retry, for example) arrives as a full upsert, and the retry is marked:

```json
{ "sessionUpdate": "agent_message", "messageId": "msg_agent_01",
  "content": [ { "type": "text", "text": "Looking into it" } ],
  "_meta": { "_mainframe.dev": { "attempt": 2, "reason": "overloaded_error" } } }
```

When a partial message is abandoned (retry, interrupt, adapter death), the daemon sends one clear frame so you do not keep text the transcript never got. The clear frame is exactly `content: []` together with `_meta: null`; delete the item on that pair and only that pair. An empty `content` alone is a legitimate empty item.

Only `text` and `image` content blocks are used. Images carry base64 `data` and a `mimeType`.

### Tool calls

A tool call starts with a `tool_call_update` carrying `title`, `kind`, `status: "pending"`, `locations`, and `rawInput`, then patches follow. Patch fields use three states: a field omitted from the frame is unchanged, `null` clears it, a value replaces it. `content` on a `tool_call_update` replaces the whole list; `tool_call_content_chunk` appends one entry. `_meta` patches by top-level key, as on messages; a patch that changes `content` restates every key, so the frame names the native result id.

Results arrive as `content` entries. A plain result is `{ type: "content", content: { type: "text", ... } }`. An edit result adds a `diff` entry with the affected path in `changes` and a git patch in `patch`; its own `_meta["_mainframe.dev"]` carries the structured hunks and the full before/after file text if you want to render a richer diff than the patch. A truncated result's text block carries `_meta["_mainframe.dev"]: { truncated: true, fullBytes }`; the full output is at `GET /api/chats/{id}/tool-result/{toolUseId}`.

A subagent the daemon can identify runs in a child session of its own (see "Subagents"). Any other subagent stays flat: its items are ordinary items on the parent whose `_meta["_mainframe.dev"].parentToolCallId` names the launching tool call.

### Turn state

`state_update` has four states in the schema. The daemon emits `running` when a turn starts, `requires_action` while the turn waits for an answer to one of its own gates, `running` again once it has one, and `idle` when the turn ends. `requires_action` carries the same `_meta["_mainframe.dev"].startedAtMs` as the turn's `running`. A `session/resume` reports `requires_action` when the session's turn is waiting on one of its own gates. The daemon emits `unknown` only for a child session (see "Subagents"). `unknown` means the agent lost track of its own state: stop presenting the last state as confirmed, and read a state you do not recognise as busy. On `idle`, `stopReason` is `end_turn`, `cancelled`, or `error` (the schema also lists `max_tokens`, `max_turn_requests`, and `refusal`, which no adapter produces yet). A `state_update` without `stopReason` is the one a `session/resume` replay ends with; it reports the current state, not a transition. Treat any `idle` as the end of the turn, whatever its `stopReason`, including none or one you do not know. `state_update` is the only source of run state — while you are attached to a session, do not infer it from anything else (a `session/prompt` reply's ordering, a side-band chat summary, and so on).

### Background work

On a session whose provider reports background work (Claude Code today), every `state_update` carries `background`: the work that runs apart from the foreground turn, as `{ type: "terminal", terminalId }`, `{ type: "tool_call", toolCallId }` or `{ type: "subagent", sessionId }`. `[]` means nothing runs. A state without `background` means the daemon cannot tell, so keep the last known work as unconfirmed, not ended. Sessions of other providers never send `background`.

- Each item is announced before a list names it and finalized before a list drops it. The current state goes out again whenever its list changes. A repeated state is not a transition: a second `idle` does not end another turn.
- Work the launching call waits on, such as a foreground subagent or a long foreground shell, is part of the turn and is never listed. It becomes background work only when the CLI moves it to the background, and a foreground shell is announced only then. A foreground subagent's child offers `capabilities.cancel` as a background child does, without being listed.
- A background shell is a terminal whose `terminalId` is the id the side-band task list gives it. `terminal_update` brings its `command` and `capabilities.cancel`, `terminal_output_chunk`s follow, and its end sets `exitStatus`. The CLI reports no exit code, so `exitStatus._meta["_mainframe.dev"]` carries `status` (`completed`, `failed` or `stopped`) and the CLI's `summary`. The daemon keeps the newest 64 KiB of a shell's output and sends what it kept as an `output` replacement after a resume or when it missed bytes. The call that started the shell gets a `{ type: "terminal", terminalId }` content entry.
- A background subagent is its child session. Its parent lists it while it is not idle or still has work of its own, and the child's states carry its own list. Once a child is announced, its launching call gets a `{ type: "session", sessionId }` content entry, on a connection that was sent that call. That call's `_meta["_mainframe.dev"].sourceToolCallId` is the `toolUseId` the side-band task list gives the agent. A connection that was never sent the call, such as after a resume without history, can still match the child to its task: while the child offers `capabilities.cancel`, its `subagent_update` carries `_meta["_mainframe.dev"].backgroundTask: { taskId, kind }`.
- Other work, such as a workflow, is a tool call the daemon starts for it: id `task:{taskId}`, `kind: "other"`, `_meta["_mainframe.dev"].backgroundTask: { taskId, kind }`. It ends `completed`, `failed` or `cancelled`, and it is not part of the chat's history.
- A request from background work, such as a background subagent's permission request, leaves the root's state alone: the child that asks reports `requires_action` until the request is answered or withdrawn. It never waits behind a request of the turn's own, nor the turn's behind it: the daemon keeps the oldest request of the turn and of each piece of background work open at once, and you can answer them in any order. The request stays open through a `session/cancel` on the root and through the turn's end. A stop of everything, a close, a delete or the provider's exit withdraws it.
- When the provider exits without reporting how its work ended, the daemon sends no final status. It withdraws each item's `cancel`, a background child goes `unknown`, and states leave out `background` until the root runs again.

### Stop one item

`tool_call/cancel { sessionId, toolCallId }` and `terminal/cancel { sessionId, terminalId }` stop one item that advertises `capabilities.cancel`. A `session/cancel` naming a child that advertises `capabilities.cancel` stops that child; a child without it ignores the notification. Only work announced on a session that is active on this connection can be stopped.

`{}` means the stop was asked for. The item's end arrives on its own, as its `exitStatus`, its final status or the child's `idle`. `-32602` means the item is unknown, has ended or offers no cancel, which includes a repeat after the end. `-32603` means neither the provider nor a signal stopped it, so it may still be running; the details stay in the daemon's log. `-32002` means the session is not active here. Stopping one item leaves the turn and the rest of the work running.

Two results also come as a `notice` on the item's session, sent only to the connection that asked. A child's `session/cancel` has no reply, so a stop that fails sends an `error` notice on the child. A stop that ended the work but could not end every process it started adds a `warning` notice. A notice whose session is no longer announced on that connection, as while a resume is in flight, is dropped.

`session/cancel` on the root stops the turn and the work it waits on. Listed work keeps running, and its open requests stay answerable. `session/close` stops everything, and so do the daemon's REST `interrupt` route and its orchestration and automation stops.

### Display metadata

Every item carries `_meta["_mainframe.dev"]` with what the core grammar has no field for: `timestamp`, `containerId` (the chat message the item belongs to, so you can group items back into messages), `kind: "system" | "error"` with `errorText`, `skillLoaded`, `groupId` (tool calls the daemon groups together share the first member's id), `subagent: true` on a task launch, `messageMeta` (the raw message metadata map: attachments, command, cost, turn duration), and `streaming: true` on exactly the one item the partial-message overlay currently backs. `streaming` rides the same diff as the committing text and clears there, or the item is cleared outright on abort; drive your own per-part "is this still generating" indicator from it, never from an item's position in the transcript. All of it is optional to consume.

### Usage

`usage_update` carries `used` and `size` in tokens, `cost` when known, and `_meta["_mainframe.dev"].percentage`, the CLI's own occupancy figure. Prefer the percentage for a context gauge; the CLI reserves part of the window, so `used / size` reads low.

### Compaction

Context compaction arrives as the standard `compaction_update`. Each compaction has its own `compactionId`, never reused. Its first frame carries `_meta["_mainframe.dev"].created: true` and fixes its place in the transcript.

- While the agent compacts, the daemon sends `status: "in_progress"`. This is progress, not run state; the turn's state still comes from `state_update`.
- When the transcript boundary lands, the same compaction becomes `completed`. It stays in the transcript, and every replay sends it as one completed frame with the marker's display metadata (`kind: "system"`, `timestamp`, `containerId`; an idle compaction adds `compaction` and `actionable: false`).
- A compaction that ends without a boundary ends as `cancelled` after a stop or interrupt, and as `failed` otherwise (the provider gave up, or the turn ended first). Those ends are live only: a replay never sends them.
- No adapter supplies a summary the user may see, so the daemon sends no `summary` and no `compaction_summary_chunk`.

After a `session/resume` reply the daemon restates a compaction still running as a created `in_progress` frame, whatever `replayFrom` asked for. Clear your compaction indicator when a resume starts and set it again from that frame. The end of every compaction rotates the revision epoch.

### Notices

A standard `notice` carries transient information from the provider, such as Claude Code reporting that it found two config files, or from the daemon about a `session/cancel` (see [Send a prompt](#send-a-prompt)) or a stop of one item (see [Stop one item](#stop-one-item)). A notice on a child session belongs to its root chat. Notices are live only: never replayed, never stored, and never something the user must act on; those stay errors and gates. Show one as a toast or ignore it. `severity` is `info`, `warning` or `error`; treat a value you do not know as `info`.

### Plans

Plans arrive as standard `plan_update` and `plan_removed` updates. Each `plan_update` replaces the whole plan with its `planId`. The daemon sends two kinds:

- The provider's step list (Claude's todo and task lists, Codex's `turn/plan/updated`, Google's ACP `plan` updates) as one `items` plan with `planId: "todos"`. An emptied list arrives as `plan_removed`. Only Google ranks its steps; other entries carry `priority: "medium"`. A step may carry `_meta["_mainframe.dev"].activeForm`, the wording the provider shows while the step runs ("Running tests" for "Run tests").
- The plan a plan-mode exit asks you to approve, as a `markdown` plan with `planId: "plan-proposal-<requestId>"`, sent just before its `session/request_permission`. It is removed when the gate settles, whatever the answer. The plan only shows the proposal: approve, reject or send feedback through the permission request.

A resume sends the current plans before its reply, after the history and before `replay_complete` when you asked for history. When you keep earlier content (no history, or a cursor), it also sends `plan_removed` for a step list emptied while you were away. It cannot do that for a proposal whose gate settled meanwhile, so drop a proposal the resume does not resend.

## Permission gates

When the agent needs approval, the daemon sends you a request:

```json
{ "jsonrpc": "2.0", "id": "gate-req_001", "method": "session/request_permission",
  "params": {
    "sessionId": "chat_9f2a3b1c",
    "title": "Allow Bash to run?",
    "description": "{\"command\":\"pwd\"}\nChoosing “Always allow” also applies these changes\n[{\"type\":\"addRules\",\"rules\":[{\"toolName\":\"Bash\",\"ruleContent\":\"pwd\"}],\"behavior\":\"allow\",\"destination\":\"localSettings\"}]",
    "subject": { "type": "tool_call", "toolCall": { "toolCallId": "tool:toolu_01A" } },
    "options": [
      { "optionId": "allow-once", "name": "Allow once", "kind": "allow_once" },
      { "optionId": "allow-always", "name": "Always allow", "kind": "allow_always" },
      { "optionId": "reject-once", "name": "Deny", "kind": "reject_once" } ],
    "_meta": { "_mainframe.dev": { "controlRequest": { "requestId": "req_001", "toolUseId": "toolu_01A",
      "toolName": "Bash", "input": { "command": "pwd" },
      "suggestions": [ { "type": "addRules", "behavior": "allow", "destination": "localSettings",
        "rules": [ { "toolName": "Bash", "ruleContent": "pwd" } ] } ] } } } } }
```

Updates keep streaming while the gate is open. Answer with a JSON-RPC response under the same id. Note the nesting: the result has an `outcome` object, which has its own `outcome` tag.

```json
{ "jsonrpc": "2.0", "id": "gate-req_001",
  "result": { "outcome": { "outcome": "selected", "optionId": "allow-once" } } }
```

Rules that matter:

- The subject names the transcript tool call the gate is for, the same `toolCallId` its `tool_call_update` items carry. A gate that belongs to no tool call, such as a provider's own form, has no subject.
- Show the description and the offered options. Send the id of the option the user selects. Each provider defines what its options do.
- For Claude, the description shows the tool input and the changes that “Always allow” would save, including their destinations. Either approval sends the original input to Claude. Only “Always allow” also sends the listed changes. The daemon omits that option when there is nothing it can save.
- Only an offered option can approve. An `optionId` the daemon did not offer, an error response under the gate id, and `{ "outcome": { "outcome": "cancelled" } }` each deny the request once. The agent goes on with the denial, and the turn keeps running; send `session/cancel` to stop it.
- Unknown `kind` values may appear from a newer daemon. Render them neutrally and treat them as deny, never as approval.

A Mainframe-aware client can attach a rich answer under `_meta["_mainframe.dev"].controlResponse`: the full `ControlResponse` (behavior, `updatedInput`, `updatedPermissions`, `executionMode`, `clearContext`, `message`). It must repeat the request's `requestId` and `toolUseId` or it is ignored in favor of the plain `optionId`. It refines the option you selected and never replaces it: a behavior other than the option's denies the request, `updatedPermissions` count only with an `allow_always` option, and edited input cannot replace a provider's own choice. This is how the desktop app edits a command before allowing it, or sends a plan's execution mode or feedback with the option of the same effect. From `updatedPermissions` the daemon takes out a `setMode` wider than `acceptEdits` and any update it cannot read, whichever client sent it, and adds a line to the session saying what was not saved.

Gates are shared. Every connection observing the session receives the same gate under the same id; the first answer wins. When a gate resolves elsewhere (another client, the CLI itself, a stop, a close or a delete), everyone still holding it gets the standard `$/cancel_request` with the gate's id as `requestId`:

```json
{ "jsonrpc": "2.0", "method": "$/cancel_request", "params": { "requestId": "gate-req_001" } }
```

As the spec asks, answer a request you still hold with its cancelled result, and ignore the notification for one you already answered. The daemon drops any answer to a resolved gate without a reply. `session/resume` redelivers every open gate under its original id, oldest first, after its reply. Several can be open at once: one for the turn and one for each piece of [background work](#background-work).

Answer any request from the daemon that you do not support with `-32601`.

### Questions

When the agent asks the user something (Claude's `AskUserQuestion`, Codex's `requestUserInput`, an Antigravity form, Grok's `ask_user_question`), a connection that advertised form support gets a form:

```json
{ "jsonrpc": "2.0", "id": "gate-req_002", "method": "elicitation/create",
  "params": {
    "mode": "form", "sessionId": "chat_9f2a3b1c", "toolCallId": "tool:toolu_01B",
    "message": "Which database?",
    "requestedSchema": { "type": "object", "properties": {
      "q0": { "type": "string", "title": "Storage", "description": "Which database?",
        "oneOf": [ { "const": "SQLite", "title": "SQLite" }, { "const": "Postgres", "title": "Postgres" } ] },
      "q0_other": { "type": "string", "title": "Other answer",
        "description": "Write your own answer if no choice fits." } } },
    "_meta": { "_mainframe.dev": { "controlRequest": { "requestId": "req_002", "...": "..." },
      "questionFields": [ { "field": "q0", "other": "q0_other" } ] } } } }
```

Each question is one field: the provider's question id when it is unique, else `q` and the question's position. A multiple-choice question is an `array` field whose `items.anyOf` lists the choices. A question that takes a typed answer beside its choices has a second string field for it, `<field>_other`. A provider's own field schema, such as an Antigravity number field, is sent as given. `_meta["_mainframe.dev"]` carries the `ControlRequest` for Mainframe's question card and each question's fields, in order.

Answer under the same id:

```json
{ "jsonrpc": "2.0", "id": "gate-req_002", "result": { "action": "accept", "content": { "q0": "SQLite" } } }
```

`accept` answers the questions its `content` fills, and the agent reads the rest as skipped. Content that the schema does not allow denies the request. `decline` skips the whole request, as does an `accept` that answers nothing, and `cancel` dismisses it. Each reaches the agent as a denial.

A connection without form support gets a permission request instead. It offers each choice of a lone question as a `choice-<n>` option, and `reject-once` to skip, and its `description` lists every question in Markdown. A request with several questions, or with none that has choices, offers only the skip: answer in the chat after it.

## Queued prompts

Prompts that wait for a running turn sit in a queue the daemon owns, whichever client sent them. Queued prompts are not transcript items; a connection that opted into `queuedPrompts` learns about them from a snapshot notification, sent on every change and at the end of every resume replay, even when empty:

```json
{ "jsonrpc": "2.0", "method": "_mainframe.dev/queue_state",
  "params": { "sessionId": "chat_1", "refs": [
    { "messageId": "dmsg_0003", "chatId": "chat_1", "uuid": "a1b2c3d4",
      "content": "Continue with the fix", "timestamp": "2026-07-08T10:15:30.000Z" } ] } }
```

Replace your local queue with `refs` each time. A steered ref with a `pauseReason` is still with the daemon: the reason says what it waits for, and it can be taken back. A prompt parked after a Stop carries `pauseReason: "Stopped"` on its own ref. Later prompts can still run. The queue's Resume action (`POST /api/chats/{id}/queue/resume`) releases parked prompts. Resuming the ACP session does not release them.

A ref with `"steered": true` means the agent has yet to acknowledge a steer. When it does, the transcript item carries `messageMeta.steered` until the daemon rebuilds history from the provider's transcript. If the process exits first, the ref disappears and no item follows.

To edit or remove a queued message, use `PATCH` or `DELETE /api/chats/{id}/queue/{messageId}`. Editing keeps the message id, so the daemon answers the waiting `session/prompt` request when it inserts the edited message. The new text replaces the whole prompt, links included, and runs what it names as a new prompt of that text would: a built-in with its new input, a selected skill, or the text alone. Nothing the old text named runs. Deletion returns `-32800` and `withdrawn: "removed"` without a draft; the `DELETE` reply itself carries the removed message. `GET` on the same path tells whether a message is still queued, delivered or neither.

## Stay in sync

A connection that opted into `heartbeat` gets one every `heartbeatIntervalMs`:

```json
{ "jsonrpc": "2.0", "method": "_mainframe.dev/heartbeat", "params": { "sequence": 42 } }
```

`sequence` starts at 1 and increments by one. A jump larger than one means you missed frames. Do not guess what you missed; call `session/resume`. The protocol signal is the gap; the desktop client additionally treats two intervals of silence as a stalled connection and resumes then too, which is a sensible default for your own watchdog.

```json
{ "jsonrpc": "2.0", "id": 5, "method": "session/resume",
  "params": { "sessionId": "chat_9f2a3b1c", "cwd": "/path/to/repo",
              "replayFrom": { "type": "_mainframe.dev/item", "itemId": "msg_agent_01" } } }
```

`cwd` must be the session's working directory, the `cwd` `session/list` reports for it: the project root, the worktree, or a scratch chat's own directory. Another directory gets `-32602`, and `mcpServers` and `systemPrompt` follow the `session/new` rules. A session the daemon does not know, or one that belongs to another adapter, gets `-32002 session not found`.

`replayFrom` chooses the history:

| `replayFrom` | Replay |
|---|---|
| absent or `null` | None. The session becomes active with its current state only, and `itemCount` is 0. |
| `{ "type": "start" }` | The whole transcript. |
| `{ "type": "_mainframe.dev/item", "itemId" }` | Everything after an item you already hold. |
| `{ "type": "_mainframe.dev/revision", "epoch", "revision" }` | The changes since a revision; needs `revisionCursors`. |

Any other value gets `-32602` and replays nothing. An unknown item id (for example one compacted away) falls back to a full replay, and the reply says so:

```json
{ "jsonrpc": "2.0", "id": 5, "result": { "_meta": { "_mainframe.dev": { "itemCount": 57, "fullReplay": true } } } }
```

`itemCount` is the size of the daemon's full snapshot. If you asked for history, hold items, and get `itemCount: 0`, the daemon has no history for that chat yet; keep what you have rather than blanking.

Frames follow ACP's order. Before the reply come the item updates (each carrying the `created` marker when `itemCreationMarkers` is advertised), one standard `session/update` with `sessionUpdate: "replay_complete"`, and a `state_update` with the current state. Without history only the `state_update` comes. After the reply come the open gates, oldest first, the `compaction_update` of a compaction still running, `_mainframe.dev/queue_state` if you opted into it, and then what happened live during the replay. The daemon holds those live changes back until then, so you never see a live delta for an item before its replayed base. Stable ids make the replay idempotent on top of a partial accumulator.

`replay_complete` closes the history of exactly one resume. Build the replay off-screen, in a staging accumulator instead of your visible transcript, and publish it in one step when `replay_complete` arrives, instead of letting the visible thread redraw frame by frame. If delivery fails before the reply, the reply is a `-32603` error and no `replay_complete` comes: discard the staged replay and keep what you had visible. With the `resync` opt-in, a `_mainframe.dev/resync` for the same session usually follows, and you retry from there. A failure after the reply sends only the resync.

### Revision cursors (todo #377)

A plain item cursor resumes strictly after the named item, so a change to an item you already hold — a late metadata patch (turn duration attaching after the turn ended), or a deletion — never reaches you on reconnect. Opt into revision-versioned cursors with your own `initialize` request to get that fixed:

```json
{ "jsonrpc": "2.0", "id": 1, "method": "initialize",
  "params": { "protocolVersion": 2, "info": { "name": "my-client", "version": "1.0.0" },
              "capabilities": { "_meta": { "_mainframe.dev": { "revisionCursors": true } } } } }
```

A connection that did not opt in gets no cursor meta, and a revision cursor from it gets `-32602`. Once opted in, every `session/resume` reply carries a `cursor` boundary regardless of which `replayFrom` shape you sent — including your first resume, which sends `{ "type": "start" }`:

```json
{ "jsonrpc": "2.0", "id": 1, "result": { "_meta": { "_mainframe.dev": {
  "itemCount": 24, "cursor": { "epoch": "ep_4b7f9c21", "revision": 18 } } } } }
```

Store that `cursor` durably and resume with it next time instead of an item cursor:

```json
{ "jsonrpc": "2.0", "id": 2, "method": "session/resume",
  "params": { "sessionId": "chat_9f2a3b1c", "cwd": "/path/to/repo",
              "replayFrom": { "type": "_mainframe.dev/revision", "epoch": "ep_4b7f9c21", "revision": 18 } } }
```

Within the same epoch and a revision the daemon has retained, the reply's replay is exactly the changes since then — edits, meta-only patches, and clears for anything deleted, not just creates for anything new — plus the new `cursor`. An unknown epoch or a revision outside the retained range falls back to a full replay with `fullReplay: true`, the same signal a stale item cursor gives you. Epochs rotate (a transcript clear, a resync, the end of a compaction) and invalidate every cursor from the old one outright — do not try to reuse a stored cursor across an epoch change; resume from `start` instead and let the reply hand you a fresh one.

While attached, a `_mainframe.dev/cursor` notification advances your durable cursor:

```json
{ "jsonrpc": "2.0", "method": "_mainframe.dev/cursor", "params": { "sessionId": "chat_9f2a3b1c", "epoch": "ep_4b7f9c21", "revision": 19 } }
```

It rides the same per-session order as `session/update`, after the frames of the display revision it describes — receiving it means you have already applied everything through `revision`. Advance your stored cursor only then, and only while no resume or staged replay is in flight for that session; an interrupted replay must not advance past what you actually applied. A `transcript_cleared` or `_mainframe.dev/resync` clears your stored cursor the same way it clears your items — the next resume goes out as `{ "type": "start" }`.

### Replay result previews

A long chat's full replay is mostly tool-result text (one 1958-item chat replayed 31.6 MB, 28.9 MB of it results). If your client can fetch a result on demand, opt into previews in your `initialize` request:

```json
{ "jsonrpc": "2.0", "id": 1, "method": "initialize",
  "params": { "protocolVersion": 2, "info": { "name": "my-client", "version": "1.0.0" },
              "capabilities": { "_meta": { "_mainframe.dev": { "replayResultPreviews": true } } } } }
```

On every full replay (`start`, an unknown cursor, a revision fallback) an opted-in connection then receives each tool call older than the newest 20 containers with its text result cut to 2 KB and marked exactly like the daemon's own 32 KB truncation:

```json
{ "type": "content", "content": { "type": "text", "text": "…first 2 KB…",
  "_meta": { "_mainframe.dev": { "truncated": true, "fullBytes": 48213 } } } }
```

Render the preview, and fetch the full text with `GET /api/chats/{chatId}/tool-result/{toolCallId}` when the user asks for it. Raw input, diffs, images and message text are never trimmed by result previews (see [deferred tool images](lazy-tool-images.md) for image loading); the newest 20 containers always replay in full; a cursor replay previews nothing new. The daemon keeps trimming those ids on every later revision of this connection, so a live re-encode of a settled container never pushes you the full text you did not ask for. Without the opt-in the wire is byte-identical to before, even against a daemon that advertises `replayResultPreviews`.

### Compressed replay batches

The replay is the only large transfer on this socket, and its JSON deflates five to ten times. The daemon's WebSocket stack has no permessage-deflate, so the compression lives in the payload. Opt in with your `initialize` request:

```json
{ "jsonrpc": "2.0", "id": 1, "method": "initialize",
  "params": { "protocolVersion": 2, "info": { "name": "my-client", "version": "1.0.0" },
              "capabilities": { "_meta": { "_mainframe.dev": { "compressedReplay": true } } } } }
```

An opted-in connection then receives each resume's replayed items as a few `_mainframe.dev/replay_batch` notifications instead of one `session/update` per item:

```json
{ "jsonrpc": "2.0", "method": "_mainframe.dev/replay_batch",
  "params": { "sessionId": "chat_9f2a3b1c", "encoding": "deflate+base64", "count": 256, "data": "eJy…" } }
```

`data` is the standard base64 of a zlib-deflated JSON array of `count` `session/update` payloads in replay order; batches for one reply arrive in order, and all of them precede its `replay_complete`, which comes as an ordinary `session/update` like the `state_update` after it. Inflate, parse, and apply each update exactly as you would a single `session/update`. Inflate synchronously, or otherwise make sure a batch is fully applied before you handle the frames behind it — `replay_complete` is next on the wire. A batch you cannot decode must be dropped whole, never applied in part. Live frames are never batched. Without the opt-in the wire is byte-identical to before.

Two more notifications ask you to resync. Each needs its opt-in key: `transcriptCleared` and `resync`.

| Notification | Params | What to do |
|---|---|---|
| `_mainframe.dev/transcript_cleared` | `{ sessionId }` | The daemon wiped the transcript (plan mode's clear-context). Drop your local items and resume from start. |
| `_mainframe.dev/resync` | `{ sessionId }` | The daemon's view of this chat diverged from what you hold (it rebuilt the chat's cache from the transcript with a different result, typically after an idle reload, or a resume delivery failed on the daemon's side). This is not cache retention — the daemon keeps a loaded chat's whole transcript, with no per-chat cap. Resume from start without wiping first; that resume is itself a staged replay, so your visible transcript stays put until it publishes. |

Back off between consecutive resync-driven resumes (the desktop client starts at one second and caps at thirty). A resume that fails repeatably on the daemon triggers a resync only once per failure streak, so a naive client does not loop, but a polite one still waits.

## Several sessions on one connection

One socket can hold many active sessions; frames carry `sessionId`. If your client follows one session at a time, detach the one you leave. The daemon stops streaming it, drops its pending gates from your connection, and treats it as no longer active there, while its turn keeps running:

```json
{ "jsonrpc": "2.0", "method": "_mainframe.dev/session_detach", "params": { "sessionId": "chat_1" } }
```

Coming back is a `session/resume`.

## Subagents

A subagent the daemon can identify becomes a child session: a session with its own `sessionId` that the daemon creates and owns. Its messages, thoughts, tool calls and state arrive as ordinary `session/update` notifications under the child's `sessionId`. Treat child ids as opaque; today every depth reads `{chatId}/agent/{toolCallId}`.

A launching tool call becomes a child when its `_meta["_mainframe.dev"]` has `subagent: true`, its `rawInput` has a `prompt`, it does not run with `isolation`, and any `cwd` it names is absolute. That covers Claude Code `Task`/`Agent` launches, in the foreground or background, and Codex collab agents. A resumed round of an agent (Claude Code `SendMessage`), an isolated or relative-directory launch, and work whose launch the daemon cannot place stay flat on the parent.

**Announcement.** Before any frame or request names a child, its immediate parent sends `subagent_update` with the child's `sessionId`, `title`, `description` (the agent type), `state`, and `cwd` when the launch moved the child out of the parent's directory. A nested child is announced on the child that launched it. The child then gets its own `state_update` and a `session_message` with the prompt its parent sent:

```json
{ "sessionId": "chat_1", "update": { "sessionUpdate": "subagent_update", "sessionId": "chat_1/agent/toolu_01",
  "title": "Find the flaky test", "description": "Explore", "state": { "state": "running" } } }
{ "sessionId": "chat_1/agent/toolu_01", "update": { "sessionUpdate": "state_update", "state": "running" } }
{ "sessionId": "chat_1/agent/toolu_01", "update": { "sessionUpdate": "session_message", "messageId": "prompt:toolu_01",
  "senderSessionId": "chat_1", "recipientSessionId": "chat_1/agent/toolu_01",
  "content": [ { "type": "text", "text": "Find it" } ], "_meta": { "_mainframe.dev": { "created": true } } } }
```

A user-role item in the child's transcript is a message the child received. It arrives as `session_message` or `session_message_chunk` without `senderSessionId`, because the daemon cannot tell who sent it.

**State.** Each change goes out twice, back to back: `subagent_update.state` on the parent, then `state_update` on the child. A child is `running` from its first frame and `requires_action` while one of its gates is open. It goes `idle` when its launch ends, with `end_turn` on success, `error` on failure and `cancelled` when stopped, and `running` again if a later round reopens it. A stopped child stays `cancelled` when its launch then reports the failure the stop caused. A background launch stays `running` until its end is reported. If the parent's turn ends while a foreground child still reads as running, or the provider exits while a background child runs, the child goes `unknown`: the daemon lost track of it, which says nothing about how it ended.

**Requests.** A permission request or question for a child's tool call carries the child's `sessionId`. Answer it by its JSON-RPC id as usual; `$/cancel_request` withdraws it as for any session. Apart from the stops in [Stop one item](#stop-one-item), a child accepts nothing from the client: any other request that names a child fails with `-32602`, and any other notification naming one is ignored. A child that a running task backs, in the background or the foreground, advertises `capabilities.cancel` on its parent's `subagent_update` while its provider can stop it, with the task in `_meta["_mainframe.dev"].backgroundTask`. It withdraws both with `capabilities: null` and `_meta: { "_mainframe.dev": null }`. `session/list` never returns children. To stop a child that offers no cancel, cancel or close its root.

**Resume.** A `session/resume` with replay announces each child, without state, before its first replayed frame, then sends each announced child its own `replay_complete` before the root's. Child `state_update`s are not replayed. After the root's `replay_complete`, each child's current state follows on its parent: `idle` with its stop reason if it ended, `running` if the root is running and the child runs in the foreground, and nothing otherwise, which leaves it unconfirmed. Without replay, a child is announced again before anything names it, such as a redelivered gate.

**Extension payloads.** Turn rows, replay batches and history pages stay root-scoped, so the child items they carry keep `parentToolCallId`. Item ids are unique across a root and all its children: a client that shows children inside the root's transcript can apply both forms to one accumulator.

## Errors

| Code | Meaning |
|---|---|
| `-32700` | The frame was not JSON. |
| `-32600` | The frame was JSON but not a JSON-RPC message, a request came before `initialize`, or `initialize` came after another request. |
| `-32601` | Unknown method (this includes `session/load` and the `fs/*` and `terminal/*` client services, except the `terminal/cancel` stop in [Stop one item](#stop-one-item)). |
| `-32602` | Params failed validation; `message` says which field. Also any request other than a stop that names a child session, and a stop of an item that is unknown, has ended or offers no cancel. |
| `-32603` | The daemon failed while handling the call. With the `resync` opt-in, a `_mainframe.dev/resync` may follow. |
| `-32022` | Unsupported `protocolVersion`; `data` has `requested` and `supported`. |
| `-32002` | `session not found` with `data.sessionId`: the session is unknown, belongs to another adapter, or is not active on this connection. `session unavailable: ...`: the chat cannot run or its adapter refused the send. |

## Differences from stock ACP

If you already have an ACP client, expect these deviations:

- `session/new` needs a `cwd` that is a registered project's root, or the advertised scratch root with `noProject`. Client MCP servers and `systemPrompt` are refused.
- There is no `session/load`. `session/resume` replays history when `replayFrom` asks for it, with stable ids.
- The daemon never calls `fs/read_text_file`, `fs/write_text_file`, or `terminal/*` on the client. The agent CLIs do their own file and shell work.
- A permission request names a tool call when it has one. The adapter supplies the options for tool approvals. For a question, the daemon builds options from the available answers.
- User messages can include `resource_link` blocks alongside text and images. When history comes from a provider that stored only Markdown, those links return as text. The daemon neither fetches links nor emits `audio` or embedded `resource` blocks.
- A failed turn ends with stop reason `error` but carries no `error` object.
- `session/delete` is soft: the deleted chat's record, worktree and provider transcript stay on disk.
- Only subagents the daemon can identify become child sessions; the rest stay flat on the parent. A `session_message` carries no `senderMessageId` or `recipientMessageId`.
- Only Claude Code sessions report `background` work. A background shell's `exitStatus` has no exit code, and work whose end went unreported gets no final status.
- Everything under `_meta["_mainframe.dev"]` and every `_mainframe.dev/*` method is additive. Ignore what you do not understand.

## A minimal client

The [ACP quickstart](./acp-quickstart.md) has a runnable client that uses only Node 24 built-ins and standard ACP. It creates a session in a registered project, makes sure the agent asks before acting, prompts it, asks you about every permission request, handles Ctrl-C as `session/cancel`, then lists, renames, closes, resumes with replay and, if you ask, deletes the session it created. A real client keeps a full item accumulator (see [Read the stream](#read-the-stream)) and opts into the extensions it handles, such as `heartbeat`, `queuedPrompts` and `resync`.

## What is not on this socket

The ACP socket carries the chat surface only. Project and git state, launch configs, worktrees, automations, and everything else stays on REST and the side-band WebSocket at `/`, documented in the [API reference](../API-REFERENCE.md). Project registration, archiving, discarding a temporary chat, and queued-prompt edits are REST too. Renaming and deleting are on this socket.
