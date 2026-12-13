# Driving Mainframe over ACP

The Mainframe daemon speaks the [Agent Client Protocol](https://agentclientprotocol.com) (ACP, protocol version 2) to chat clients. If you want to drive Mainframe-managed agents from your own UI, a bot, an editor plugin, or a script, this is the socket to use. Everything the desktop app does in a chat (send, stream, approve tool calls, reconnect) goes through it.

This guide is for integrators. It covers the wire contract and the behaviors a client has to get right. For the route-by-route reference, see the [API reference](../API-REFERENCE.md#acp-chat-facade-acpprofile); for the design rationale, the [protocol spec](../specs/2026-08-28-todo-350-wire-protocol-payload-grammar.md).

Mainframe follows ACP wherever ACP has a construct. Where it does not (queued prompts, heartbeats, rich permission answers, display fidelity), the extra data rides a `_mainframe.dev` namespace inside ACP's `_meta` fields or arrives as `_mainframe.dev/*` notifications. A stock ACP client that ignores that namespace still gets a coherent chat. A Mainframe-aware client gets the full experience.

## Before you start

You need a running daemon (see [Running the daemon](./running-the-daemon.md)) with at least one agent CLI installed, and a chat to drive. ACP sessions in Mainframe are chats, so create one over REST first:

```bash
# register a project, then create a chat on it
curl -s -X POST http://127.0.0.1:31415/api/projects -H 'content-type: application/json' \
  -d '{"path":"/path/to/repo"}'
curl -s -X POST http://127.0.0.1:31415/api/chats -H 'content-type: application/json' \
  -d '{"projectId":"<project id>","adapterId":"claude"}'
```

The chat's `id` is your ACP `sessionId`. `GET /api/adapters` lists the adapter ids you can pass and whether each CLI is installed.

Authentication follows the daemon's usual rule. A loopback caller never needs a token. A remote caller (through a tunnel) needs a paired device token, passed as `?token=` on the upgrade URL because browser WebSocket clients cannot set headers. Pairing is described under [Authentication](../API-REFERENCE.md#authentication).

## Connect

```
GET ws://127.0.0.1:31415/acp/{profile}[?token=<device token>]
```

`profile` is an adapter id (`claude`, `codex`). Connect to the profile of the chats you intend to drive. An unauthenticated remote upgrade gets `401`; an unknown profile gets `404`, checked after auth so the adapter list cannot be probed anonymously.

Every frame is one JSON-RPC 2.0 message in a WebSocket text frame. Requests carry an `id`, notifications do not, and the daemon sends requests of its own (permission gates) that you answer with a response frame. Binary frames are ignored.

## Handshake

Send `initialize` first. Anything else sent before it is refused with error `-32002 initialize required` (requests) or dropped silently (notifications).

```json
{ "jsonrpc": "2.0", "id": 1, "method": "initialize",
  "params": { "protocolVersion": 2, "info": { "name": "my-client", "version": "0.1.0" } } }
```

```json
{ "jsonrpc": "2.0", "id": 1, "result": {
    "protocolVersion": 2,
    "info": { "name": "mainframe-daemon", "version": "2.2.0" },
    "capabilities": { "session": { "prompt": { "_meta": { "_mainframe.dev": {
      "delivery": ["hold", "steer", "steer_only"], "attachmentIds": true, "command": true } } } } },
    "_meta": { "_mainframe.dev": {
      "richPermissionAnswers": true, "retryMarkers": true, "heartbeatIntervalMs": 15000 } } } }
```

Only protocol version 2 is accepted. Another version gets `-32001 unsupported protocol version` with `data.supported: [2]`, and the connection stays open so you can retry. `info.name` and `info.version` are required.

The `_mainframe.dev` capabilities tell you which extensions this daemon has. Read `heartbeatIntervalMs`; you will need it below.

## Sessions are chats

There is no `session/new` on this socket (it returns `-32601`). A session id is a chat id from `POST /api/chats`. A connection starts observing a session the moment it sends `session/prompt` or `session/resume` for it, and from then on receives that session's `session/update` stream and permission gates. One connection can observe any number of sessions. The desktop first waits for [transcript readiness](transcript-readiness.md), allowing metadata scans and provider warmup to continue while ACP replay loads.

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

While a turn runs, a new prompt waits in the chat's queue and its reply waits with it. Prompts are inserted in the order they arrived, however long that takes, so give `session/prompt` a long timeout or none. A waiting prompt is listed in `_mainframe.dev/queue_state` (see [Queued prompts](#queued-prompts)), not in the transcript. A Stop pauses the queue, and waiting prompts stay pending until it resumes.

`idempotencyKey` (optional, 1 to 255 characters) makes a retry safe:

```json
"params": { "sessionId": "chat_9f2a3b1c", "idempotencyKey": "draft-7f3a-send-1",
  "prompt": [ { "type": "text", "text": "Run the tests" } ] }
```

Send the same key after a lost reply or a reconnect. If the message was inserted, the reply names it at once. If it is still waiting, the retry waits with it and gets the same reply. An error leaves the key unused, so a retry after one runs again. Use a new key when the prompt changes. After a daemon restart, the daemon finds an inserted message by its key once it has loaded the chat's history. Keys are never sent back.

The blocks become one text, in order. Adjacent `text` blocks join without a separator. A `resource_link` becomes a Markdown link, `[title](uri)` or `[name](uri)`, and is never fetched. `image`, `audio` and `resource` blocks get `-32602`, and nothing is stored. To attach files, upload them to `POST /api/chats/{id}/attachments` first and name the returned ids in the request's `_meta`:

```json
"_meta": { "_mainframe.dev": {
  "attachmentIds": ["att_01HZY3A"],
  "command": { "name": "review", "source": "project", "args": "HEAD~1" },
  "delivery": "hold" } }
```

`command` records a slash-command invocation. `name` must match `^[a-zA-Z0-9_-]+$` and `source` must be non-empty; `GET /api/commands` lists the built-ins.

`delivery` says what happens while a turn runs:

- `hold`, the default, waits for the running turn to end and starts the next one.
- `steer` folds the prompt into the running turn. With no turn running, or when the agent certainly did not take it, the prompt is held instead.
- `steer_only` folds the prompt into the running turn or refuses it.

A prompt with `command` is always held. `initialize` lists the modes in `capabilities.session.prompt._meta["_mainframe.dev"]`. When the daemon cannot tell whether the agent received a steer, it refuses the prompt instead of sending it twice. `AdapterInfo.capabilities.steer` (REST) says whether an adapter can be steered.

| Error | Meaning |
|---|---|
| `-32602` | Malformed params, a key outside 1 to 255 characters, a prompt with no text, unsupported content, or a malformed `_meta["_mainframe.dev"]`. |
| `-32002` | The session does not exist; `data.sessionId` names it. |
| `-32800` | The prompt was withdrawn before it was inserted. `data["_mainframe.dev"].withdrawn` says how: `session_cancel`, `request_cancel`, `removed` (taken out of the queue, from any device) or `closed` (the session or chat closed first). |
| `-31001` | The agent refused the prompt. `data["_mainframe.dev"]` holds `reason`, an optional `remedy`, and `neverDelivered: true` when the agent certainly did not get it. Without that flag, check the conversation before sending again. |
| `-32603` | The daemon failed. |

No error leaves the message in the conversation, so on any of them restore the text as a draft.

To stop a running turn, send the `session/cancel` notification. It has no reply. The turn ends with a `cancelled` stop reason and every open gate on the session is cancelled. Each prompt this connection sent before the cancel that is still waiting gets `-32800`. Inserted prompts keep their reply, and prompts sent after the cancel or from other connections stay queued.

```json
{ "jsonrpc": "2.0", "method": "session/cancel", "params": { "sessionId": "chat_9f2a3b1c" } }
```

To withdraw one waiting prompt, send `$/cancel_request` with its request id. Every attempt waiting on that prompt's key gets `-32800`. An inserted prompt or an unknown id is left alone. Closing the connection withdraws nothing: waiting prompts stay queued, and a retry with the same key picks up the wait.

```json
{ "jsonrpc": "2.0", "method": "$/cancel_request", "params": { "requestId": 2 } }
```

## Read the stream

Turn output arrives as `session/update` notifications:

```json
{ "jsonrpc": "2.0", "method": "session/update",
  "params": { "sessionId": "chat_9f2a3b1c", "update": { "sessionUpdate": "agent_message_chunk",
    "messageId": "msg_agent_01", "content": { "type": "text", "text": "Looking into it" } } } }
```

The daemon coalesces updates per connection every 100 ms, so several chunks for the same item can arrive as one, and it never re-sends an item's accumulated content after that item's first frame. Your job is to keep an accumulator keyed by item id and apply each update to it.

| `sessionUpdate` | Payload | Effect on your accumulator |
|---|---|---|
| `user_message_chunk`, `agent_message_chunk`, `agent_thought_chunk` | `messageId`, one `content` block | Append. A text chunk extends the trailing text block; anything else starts a new block. |
| `user_message`, `agent_message`, `agent_thought` | `messageId`, `content?`, `_meta?` | Upsert. `content` omitted leaves it, an array replaces it wholesale. |
| `tool_call_update` | `toolCallId` plus patch fields | Create or patch (see below). |
| `tool_call_content_chunk` | `toolCallId`, one `content` entry | Append one entry to the tool call's content. |
| `state_update` | `state`, `stopReason?` | The session's run state. |
| `usage_update` | `used`, `size`, `cost?` | Context-window occupancy. |

### Items and ids

Every message, thought, and tool call has a stable id. The same id identifies the item in the live stream, in a `session/resume` replay, and in `GET /api/chats/{id}/messages`. Treat ids as opaque strings; their shape depends on the adapter. Because ids are stable, you can apply a replay on top of what you already hold without duplicating anything.

### Chunks, upserts, and the clear frame

An item's first frame is always an upsert carrying its full content and `_meta`, and — when the daemon advertises `itemCreationMarkers` — `_meta["_mainframe.dev"].created: true`. Nothing else carries that marker: not a chunk, not a metadata-only patch, not a full-revision upsert, not the clear frame. If you hold `itemCreationMarkers`, create an item only from a frame carrying it; any other frame naming an id you do not hold is a sign your accumulator missed a creation, and you should fall back to the bounded resync `session/resume` gives you (see "Stay in sync") rather than fabricate an item from the patch. After the create, text that extends the last block arrives as chunks when the adapter streams tokens (Claude Code 1.0.109 or newer); an adapter without token streaming sends one frame per completed block instead. A frame with no `content` key is a metadata-only patch, which is how turn cost and duration land on a message after it ends. A revision that rewrites earlier content (a provider retry, for example) arrives as a full upsert, and the retry is marked:

```json
{ "sessionUpdate": "agent_message", "messageId": "msg_agent_01",
  "content": [ { "type": "text", "text": "Looking into it" } ],
  "_meta": { "_mainframe.dev": { "attempt": 2, "reason": "overloaded_error" } } }
```

When a partial message is abandoned (retry, interrupt, adapter death), the daemon sends one clear frame so you do not keep text the transcript never got. The clear frame is exactly `content: []` together with `_meta: null`; delete the item on that pair and only that pair. An empty `content` alone is a legitimate empty item.

Only `text` and `image` content blocks are used. Images carry base64 `data` and a `mimeType`.

### Tool calls

A tool call starts with a `tool_call_update` carrying `title`, `kind`, `status: "pending"`, `locations`, and `rawInput`, then patches follow. Patch fields use three states: a field omitted from the frame is unchanged, `null` clears it, a value replaces it. `content` on a `tool_call_update` replaces the whole list; `tool_call_content_chunk` appends one entry.

Results arrive as `content` entries. A plain result is `{ type: "content", content: { type: "text", ... } }`. An edit result adds a `diff` entry with the affected path in `changes` and a git patch in `patch`; its own `_meta["_mainframe.dev"]` carries the structured hunks and the full before/after file text if you want to render a richer diff than the patch. A truncated result's text block carries `_meta["_mainframe.dev"]: { truncated: true, fullBytes }`; the full output is at `GET /api/chats/{id}/tool-result/{toolUseId}`.

Subagents are flat: a subagent's tool calls are ordinary tool-call items whose `_meta["_mainframe.dev"].parentToolCallId` names the launching tool call.

### Turn state

`state_update` has three states in the schema. The daemon emits `running` when a turn starts and `idle` when it ends; `requires_action` is not emitted today. On `idle`, `stopReason` is `end_turn`, `cancelled`, or `_mainframe.dev/error` (the schema also lists `max_tokens`, `max_turn_requests`, and `refusal`, which no adapter produces yet). A `state_update` without `stopReason` is the one a `session/resume` replay ends with; it reports the current state, not a transition. `state_update` is the only source of run state — while you are attached to a session, do not infer it from anything else (a `session/prompt` reply's ordering, a side-band chat summary, and so on).

### Display metadata

Every item carries `_meta["_mainframe.dev"]` with what the core grammar has no field for: `timestamp`, `containerId` (the chat message the item belongs to, so you can group items back into messages), `kind: "system" | "error"` with `errorText`, `isCompacted`, `skillLoaded`, `groupId` (tool calls the daemon groups together share the first member's id), `subagent: true` on a task launch, `messageMeta` (the raw message metadata map: attachments, command, cost, turn duration), and `streaming: true` on exactly the one item the partial-message overlay currently backs. `streaming` rides the same diff as the committing text and clears there, or the item is cleared outright on abort; drive your own per-part "is this still generating" indicator from it, never from an item's position in the transcript. All of it is optional to consume.

### Usage

`usage_update` carries `used` and `size` in tokens, `cost` when known, and `_meta["_mainframe.dev"].percentage`, the CLI's own occupancy figure. Prefer the percentage for a context gauge; the CLI reserves part of the window, so `used / size` reads low.

## Permission gates

When the agent needs approval, the daemon sends you a request:

```json
{ "jsonrpc": "2.0", "id": "gate-req_001", "method": "session/request_permission",
  "params": {
    "sessionId": "chat_9f2a3b1c",
    "title": "Allow Bash to run?",
    "subject": { "type": "tool_call", "toolCall": { "toolCallId": "toolu_01A", "title": "Bash" } },
    "options": [
      { "optionId": "allow-once", "name": "Allow once", "kind": "allow_once" },
      { "optionId": "allow-always", "name": "Always allow", "kind": "allow_always" },
      { "optionId": "reject-once", "name": "Reject", "kind": "reject_once" } ],
    "_meta": { "_mainframe.dev": { "controlRequest": { "requestId": "req_001", "toolUseId": "toolu_01A",
      "toolName": "Bash", "input": { "command": "rm -rf /tmp/scratch" },
      "suggestions": [ { "type": "addRules", "behavior": "allow", "destination": "localSettings",
        "rules": [ { "toolName": "Bash", "ruleContent": "rm -rf /tmp/scratch" } ] } ] } } } } }
```

Updates keep streaming while the gate is open. Answer with a JSON-RPC response under the same id. Note the nesting: the result has an `outcome` object, which has its own `outcome` tag.

```json
{ "jsonrpc": "2.0", "id": "gate-req_001",
  "result": { "outcome": { "outcome": "selected", "optionId": "allow-once" } } }
```

Rules that matter:

- Render the options the daemon offers and send back one of their ids. Do not infer what an option does from its `kind` or `name`; the adapter owns the effect. `allow-always` is only offered when the adapter has something durable to save, which for Claude means at least one entry of `suggestions` that an answer may save (see below), as in the example above. The list can hold shapes you do not know; skip them.
- A plain answer with an `optionId` the daemon did not offer is logged and ignored. The gate stays open and you receive nothing back, so validate against the offered list before sending.
- An error response (`"error": {...}`) under the gate id denies the request.
- `{ "outcome": { "outcome": "cancelled" } }` only withdraws the gate from your connection. It does not resolve it for the agent; send `session/cancel` for that.
- Unknown `kind` values may appear from a newer daemon. Render them neutrally and treat them as deny, never as approval.

A Mainframe-aware client can attach a rich answer under `_meta["_mainframe.dev"].controlResponse`: the full `ControlResponse` (behavior, `updatedInput`, `updatedPermissions`, `executionMode`, `clearContext`). It must repeat the request's `requestId` and `toolUseId` or it is ignored in favor of the plain `optionId`. This is how the desktop app edits a command before allowing it, or answers plan-approval and question gates that have no clickable option. From `updatedPermissions` the daemon takes out a `setMode` wider than `acceptEdits` and any update it cannot read, whichever client sent it, and adds a line to the session saying what was not saved.

Gates are shared. Every connection observing the session receives the same request under the same id; the first answer wins. When a gate resolves elsewhere (another client, or the CLI itself), everyone still holding it gets:

```json
{ "jsonrpc": "2.0", "method": "_mainframe.dev/gate_resolved",
  "params": { "sessionId": "chat_9f2a3b1c", "requestId": "gate-req_001" } }
```

A late answer to a resolved gate is dropped without a reply. An open gate is redelivered by `session/resume` under its original id.

## Queued prompts

Prompts that wait for a running turn sit in a queue the daemon owns, whichever client sent them. Queued prompts are not transcript items; the daemon tells you about them with a snapshot notification, sent on every change and at the end of every resume replay, even when empty:

```json
{ "jsonrpc": "2.0", "method": "_mainframe.dev/queue_state",
  "params": { "sessionId": "chat_1", "refs": [
    { "messageId": "dmsg_0003", "chatId": "chat_1", "uuid": "a1b2c3d4",
      "content": "Continue with the fix", "timestamp": "2026-07-08T10:15:30.000Z" } ] } }
```

Replace your local queue with `refs` each time. A ref with `"steered": true` is a steered prompt the agent has not picked up yet: it belongs to the conversation, not to the queue, and its item carries `messageMeta.steered` once it does. That mark is live only; history rebuilt from the provider's transcript does not have it. Editing or cancelling a queued prompt is REST: `PATCH` or `DELETE /api/chats/{id}/queue/{messageId}`. An edit keeps the message id, so a `session/prompt` waiting on it is answered when the edited message is inserted. A delete answers the waiting request with `-32800` and `withdrawn: "removed"`; its client restores the text as a draft.

## Stay in sync

The daemon sends a heartbeat every `heartbeatIntervalMs`:

```json
{ "jsonrpc": "2.0", "method": "_mainframe.dev/heartbeat", "params": { "sequence": 42 } }
```

`sequence` starts at 1 and increments by one. A jump larger than one means you missed frames. Do not guess what you missed; call `session/resume`. The protocol signal is the gap; the desktop client additionally treats two intervals of silence as a stalled connection and resumes then too, which is a sensible default for your own watchdog.

```json
{ "jsonrpc": "2.0", "id": 3, "method": "session/resume",
  "params": { "sessionId": "chat_9f2a3b1c", "cwd": "/path/to/repo",
              "replayFrom": { "type": "item", "itemId": "msg_agent_01" } } }
```

`cwd` is required by the ACP schema and ignored by the daemon. `replayFrom` is `{ "type": "start" }` for the whole transcript or `{ "type": "item", "itemId" }` to replay from after an item you already hold. An unknown item id (for example one compacted away) falls back to a full replay, and the reply says so:

```json
{ "jsonrpc": "2.0", "id": 3, "result": { "_meta": { "_mainframe.dev": { "itemCount": 57, "fullReplay": true } } } }
```

`itemCount` is the size of the daemon's full snapshot. If you hold items and get `itemCount: 0`, the daemon has no history for that chat yet; keep what you have rather than blanking. Resuming a chat id the daemon does not know is not an error; it replies with `itemCount: 0` and an `idle` state, and the mistake surfaces on the first prompt.

The replay arrives in a fixed order after the reply: the item updates (each carrying the `created` marker when `itemCreationMarkers` is advertised), then one `state_update` with the current state, then the open gate if there is one, then `queue_state`. The daemon buffers anything that happens live during the replay and delivers it afterwards, so you never see a live delta for an item before its replayed base. Stable ids make the replay idempotent on top of a partial accumulator.

When the daemon advertises `replayComplete`, one more notification follows `queue_state`, before any of that buffered live catch-up:

```json
{ "jsonrpc": "2.0", "method": "_mainframe.dev/replay_complete", "params": { "sessionId": "chat_9f2a3b1c" } }
```

Every successful `session/resume` reply is followed by exactly one `replay_complete` for that session, and replies/markers for one session arrive in FIFO order, so you can pair each reply with its marker without tagging them yourself. That pairing is what lets you build the replay off-screen — apply the replayed item updates to a staging accumulator instead of your visible transcript — and publish it in one step on the marker, instead of letting the visible thread redraw frame by frame. If a resume delivery fails partway, the marker still arrives, but carries `aborted: true`:

```json
{ "jsonrpc": "2.0", "method": "_mainframe.dev/replay_complete", "params": { "sessionId": "chat_9f2a3b1c", "aborted": true } }
```

Discard the staged replay on `aborted: true` and keep what you had visible; a `_mainframe.dev/resync` for the same session typically follows, and you retry from there. A normal close never carries the `aborted` key at all — check for its presence, not for a `false` value that never ships.

### Revision cursors (todo #377)

A plain item cursor resumes strictly after the named item, so a change to an item you already hold — a late metadata patch (turn duration attaching after the turn ended), or a deletion — never reaches you on reconnect. Opt into revision-versioned cursors with your own `initialize` request to get that fixed:

```json
{ "jsonrpc": "2.0", "id": 1, "method": "initialize",
  "params": { "protocolVersion": 2, "info": { "name": "my-client", "version": "1.0.0" },
              "_meta": { "_mainframe.dev": { "revisionCursors": true } } } }
```

Only an opted-in connection gets anything new; otherwise the wire is byte-identical to the plain item-cursor behavior above, even if the daemon advertises `revisionCursors: true`. Once opted in, every `session/resume` reply carries a `cursor` boundary regardless of which `replayFrom` shape you sent — including your first-ever resume, which still sends `{ "type": "start" }`:

```json
{ "jsonrpc": "2.0", "id": 1, "result": { "_meta": { "_mainframe.dev": {
  "itemCount": 24, "cursor": { "epoch": "ep_4b7f9c21", "revision": 18 } } } } }
```

Store that `cursor` durably and resume with it next time instead of an item cursor:

```json
{ "jsonrpc": "2.0", "id": 2, "method": "session/resume",
  "params": { "sessionId": "chat_9f2a3b1c", "cwd": "/path/to/repo",
              "replayFrom": { "type": "revision", "epoch": "ep_4b7f9c21", "revision": 18 } } }
```

Within the same epoch and a revision the daemon has retained, the reply's replay is exactly the changes since then — edits, meta-only patches, and clears for anything deleted, not just creates for anything new — plus the new `cursor`. An unknown epoch or a revision outside the retained range falls back to a full replay with `fullReplay: true`, the same signal a stale item cursor gives you. Epochs rotate (a transcript clear, a resync, a finished compaction) and invalidate every cursor from the old one outright — do not try to reuse a stored cursor across an epoch change; resume from `start` instead and let the reply hand you a fresh one.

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
              "_meta": { "_mainframe.dev": { "replayResultPreviews": true } } } }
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
              "_meta": { "_mainframe.dev": { "compressedReplay": true } } } }
```

An opted-in connection then receives each resume's replay updates (the item frames and the trailing `state_update`) as a few `_mainframe.dev/replay_batch` notifications instead of one `session/update` per item:

```json
{ "jsonrpc": "2.0", "method": "_mainframe.dev/replay_batch",
  "params": { "sessionId": "chat_9f2a3b1c", "encoding": "deflate+base64", "count": 256, "data": "eJy…" } }
```

`data` is the standard base64 of a zlib-deflated JSON array of `count` `session/update` payloads in replay order; batches for one reply arrive in order, and all of them precede that reply's gate, `queue_state` and `replay_complete`. Inflate, parse, and apply each update exactly as you would a single `session/update`. Inflate synchronously, or otherwise make sure a batch is fully applied before you handle the frames behind it — `replay_complete` is next on the wire. A batch you cannot decode must be dropped whole, never applied in part. Live frames are never batched. Without the opt-in the wire is byte-identical to before.

Three more notifications ask you to resync:

| Notification | Params | What to do |
|---|---|---|
| `_mainframe.dev/transcript_cleared` | `{ sessionId }` | The daemon wiped the transcript (plan mode's clear-context). Drop your local items and resume from start. |
| `_mainframe.dev/resync` | `{ sessionId }` | The daemon's view of this chat diverged from what you hold (it rebuilt the chat's cache from the transcript with a different result, typically after an idle reload, or a resume delivery failed on the daemon's side). This is not cache retention — the daemon keeps a loaded chat's whole transcript, with no per-chat cap. Resume from start without wiping first; with `replayComplete` advertised, that resume is itself a staged replay, so your visible transcript stays put until it publishes. |
| `_mainframe.dev/compaction` | `{ sessionId, phase: "started" \| "done" }` | Show a compaction indicator. The durable marker is `isCompacted` on the item. |

Back off between consecutive resync-driven resumes (the desktop client starts at one second and caps at thirty). A resume that fails repeatably on the daemon triggers a resync only once per failure streak, so a naive client does not loop, but a polite one still waits.

## Several sessions on one connection

Nothing stops you from prompting or resuming many sessions on one socket; frames carry `sessionId`. If your client follows one active session at a time, tell the daemon when you leave one so it stops streaming it and drops that session's pending gates from your connection:

```json
{ "jsonrpc": "2.0", "method": "_mainframe.dev/session_detach", "params": { "sessionId": "chat_1" } }
```

Coming back is a `session/resume`.

## Errors

| Code | Meaning |
|---|---|
| `-32700` | The frame was not JSON. |
| `-32600` | The frame was JSON but not a JSON-RPC message. |
| `-32601` | Unknown method (this includes `session/new`, `session/load`, and the `fs/*` and `terminal/*` client services). |
| `-32602` | Params failed validation; `message` says which field. |
| `-32603` | The daemon failed while handling the call. A `_mainframe.dev/resync` may follow. |
| `-32001` | Unsupported `protocolVersion`; `data.supported` lists what works. |
| `-32002` | `initialize required`, or `session unavailable: Chat <id> not running` (unknown chat, or the adapter refused the send). |

## Differences from stock ACP

If you already have an ACP client, expect these deviations:

- Sessions come from REST, not `session/new`. There is no `session/load`.
- Resume takes a `replayFrom` cursor and replays with stable ids.
- The daemon never calls `fs/read_text_file`, `fs/write_text_file`, or `terminal/*` on the client. The agent CLIs do their own file and shell work.
- `session/request_permission` subjects are always `tool_call`. The option list is adapter-supplied.
- Only `text` and `image` content blocks are used. `audio`, `resource`, and `resource_link` never appear.
- `_mainframe.dev/error` is an added stop reason.
- Everything under `_meta["_mainframe.dev"]` and every `_mainframe.dev/*` method is additive. Ignore what you do not understand.

## A minimal client

Node 22 or newer has a global `WebSocket`, so this needs no dependencies. It initializes, replays a chat, sends one prompt, prints agent text as it arrives (the first upsert, then any streamed chunks), approves every gate, and exits when the turn ends.

```js
// node client.mjs <chatId> "<prompt>"
const [chatId, text] = process.argv.slice(2);
const ws = new WebSocket(`ws://127.0.0.1:31415/acp/claude`);
let nextId = 1;
const pending = new Map();

const call = (method, params) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
  });
const notify = (method, params) => ws.send(JSON.stringify({ jsonrpc: '2.0', method, params }));

ws.onmessage = ({ data }) => {
  const frame = JSON.parse(data);
  if ('id' in frame && !('method' in frame)) {
    const waiter = pending.get(frame.id);
    pending.delete(frame.id);
    frame.error ? waiter.reject(frame.error) : waiter.resolve(frame.result);
    return;
  }
  if (frame.method === 'session/request_permission') {
    const first = frame.params.options[0];
    console.log(`\n[gate] ${frame.params.title} -> ${first.name}`);
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: frame.id,
      result: { outcome: { outcome: 'selected', optionId: first.optionId } } }));
    return;
  }
  if (frame.method !== 'session/update') return;
  const { update } = frame.params;
  if (update.sessionUpdate === 'agent_message' && update.content) {
    process.stdout.write('\n' + update.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
  } else if (update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text') {
    process.stdout.write(update.content.text);
  } else if (update.sessionUpdate === 'tool_call_update' && update.title) {
    console.log(`\n[tool] ${update.title}`);
  } else if (update.sessionUpdate === 'state_update' && update.state === 'idle' && update.stopReason) {
    console.log(`\n[done] ${update.stopReason}`);
    ws.close();
  }
};

ws.onopen = async () => {
  await call('initialize', { protocolVersion: 2, info: { name: 'example', version: '0.0.1' } });
  await call('session/resume', { sessionId: chatId, cwd: '/', replayFrom: { type: 'start' } });
  await call('session/prompt', { sessionId: chatId, prompt: [{ type: 'text', text }] });
};
```

A real client also watches heartbeats and resumes on a gap, keeps an accumulator instead of printing, and handles `queue_state`, `gate_resolved`, and the resync notifications above.

## What is not on this socket

The ACP socket carries the chat surface only. The list of chats, project and git state, launch configs, worktrees, automations, and everything else stays on REST and the side-band WebSocket at `/`, documented in the [API reference](../API-REFERENCE.md). Chat creation, archiving, renaming, and queued-prompt edits are REST too.
