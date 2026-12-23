# Computer Use protocol

Computer Use lets an agent see, or see and control, one Mac app a person approved, above all the app their project builds. This page is the contract between the Mainframe daemon and the signed macOS helper, for whoever writes the helper. The daemon's side is `packages/core-rs/crates/mainframe-computer`; its messages are in `src/protocol.rs` and a scripted helper for tests in `src/fake.rs`.

## Who decides what

An agent with a shell can call any daemon route on loopback, and Mainframe's own MCP tools run without a permission prompt. So the daemon is not trusted with approval:

| | Daemon | Helper |
|---|---|---|
| macOS permissions (Screen Recording, Accessibility) | Shows what is missing | Owns them |
| Approval | Asks, and learns the answer | Shows the panel and keeps the grant |
| Reading the window, posting input | Never | Always, after checking the grant itself |
| Limits below | Checks | Checks again |

The helper must refuse whatever its own grant doesn't cover, whatever the daemon says. Nothing the daemon sends may count as approval, preselect an answer or make the panel skip. After a no, the helper shows no panel for the same chat for at least 30 seconds, so an agent can't wear a person down.

## Connection

- **The helper listens** on `<data folder>/computer/helper.sock`, normally `~/.mainframe/computer/helper.sock`. The daemon connects, and tries again every 3 seconds while Computer Use is switched on. macOS limits the path to 103 bytes.
- **The folder** belongs to the login and has mode `0700`. Whoever comes first creates it. Both refuse a symlink, another owner or any group or other access.
- **Peer checks.** Each side checks that the other runs as the same login, then its code signature, before it sends anything. The daemon's hook is `peer::PeerCheck`; the helper needs the same for the daemon. Both have to identify the peer by its audit token (`LOCAL_PEERTOKEN`), not its process ID, which can be reused. **Until that check is written the daemon uses `RefuseUnverified`, which accepts nobody**, so no build can use Computer Use yet.
- **One connection.** The helper serves one daemon at a time and closes any further connection.

### Frames

A frame is a 4-byte big-endian length and that many bytes of UTF-8 JSON, one message each. From the daemon at most 64 KiB, from the helper at most 4 MiB. A longer or unreadable frame ends the connection. Every message has a `type`. The daemon ignores a `type` it doesn't know, and so must the helper.

### Greeting

Both send `hello` first and within 5 seconds. A different `protocol` number ends the connection.

```json
{ "type": "hello", "protocol": 1, "daemonVersion": "1.2.0", "heartbeatMs": 2000 }
{ "type": "hello", "protocol": 1, "helperVersion": "1.0.0", "missingPermissions": ["screenRecording"] }
```

`missingPermissions` holds `screenRecording`, `accessibility`, both or none.

**A new connection has no grants.** Neither side carries one over.

### Heartbeat

Each side sends `ping` every 2 seconds. A side that hears nothing at all for 6 seconds closes the connection. The daemon's `ping` names the one chat whose process is alive and may hold a grant or an open question:

```json
{ "type": "ping", "chatId": "chat_1" }
{ "type": "ping", "chatId": null }
{ "type": "ping" }
```

The helper ends the grant, the panel and any running action of a chat the ping doesn't name. It does the same for everything when the connection ends. That way it sees the loss of the chat's process, the daemon or the socket within one heartbeat, even if `release` never arrives.

## Requests

A request has an `id`; the reply repeats it. `chatId` is opaque. **Only one chat at a time** may have a question or a grant. The daemon refuses a second chat, and the helper answers it with `denied`.

### status

```json
{ "type": "status", "id": 1 }
{ "type": "status", "id": 1, "missingPermissions": [] }
```

### requestApp

```json
{ "type": "requestApp", "id": 2, "chatId": "chat_1", "chatTitle": "Fix the login window",
  "app": { "bundleId": "com.example.Shop" }, "mode": "seeAndControl" }
{ "type": "answer", "id": 2, "answer": { "answer": "granted", "grantId": "g_81f0",
  "app": { "name": "Shop", "bundleId": "com.example.Shop" }, "mode": "seeOnly" } }
```

- `app` is `{ "bundleId": … }` or `{ "path": "/…/Shop.app" }`. `mode` is `seeOnly` or `seeAndControl`.
- `chatTitle` can be written by an agent. Show it as plain text, clearly as a quote, never as Mainframe's own words.
- `answer` is `granted`, `denied`, `expired` or `permissionMissing` (with `missingPermissions`). The panel expires after 5 minutes.
- The person may allow less than was asked. The daemon treats a wider `mode` as the one it asked for.
- `grantId` matches `^[A-Za-z0-9_-]{1,64}$` and is good for this chat, this app process and this connection only. Bind the grant to the running process and its signature, so a replaced app needs a new answer. Take `name` from the app itself.

### observe

```json
{ "type": "observe", "id": 3, "chatId": "chat_1", "grantId": "g_81f0" }
{ "type": "observed", "id": 3, "observation": {
  "observationId": "o_5", "truncated": false,
  "image": { "mimeType": "image/png", "width": 1280, "height": 800, "data": "<base64>" },
  "elements": [
    { "id": "e1", "role": "button", "label": "Save", "frame": [1180, 740, 80, 28], "enabled": true },
    { "id": "e2", "role": "textField", "label": "Title", "value": "Draft", "frame": [20, 60, 400, 24], "enabled": true }
  ] } }
```

- One window of the approved app and nothing else: no other app in front of it, no menu bar, no notifications.
- The image is PNG or JPEG, at most 1568 pixels on its longer edge and 2 MiB as base64.
- At most 300 elements, `truncated: true` when there are more. Label and value are cut to 200 characters. IDs and roles match the pattern above and are unique within one observation.
- Never send the value of a secure text field.
- Roles are camelCase: `button`, `checkBox`, `link`, `menuButton`, `menuItem`, `popUpButton`, `radioButton`, `tab`, `textField`, `row` and so on. For the first eight the transcript shows the label ("Pressed Save"), so use them only where the label is the app's own wording and not something a person typed.
- All coordinates are pixels of this image, from its top left corner.
- A window that can't be read is answered with `{ "type": "failed", "id": 3, "reason": "noWindow" }`.

An observation that breaks a limit is thrown away.

### act

```json
{ "type": "act", "id": 4, "chatId": "chat_1", "grantId": "g_81f0", "observationId": "o_5", "actions": [
  { "kind": "setText", "element": "e2", "text": "Hello" },
  { "kind": "press", "target": { "element": "e1" } },
  { "kind": "press", "target": { "point": { "x": 40, "y": 60 } } },
  { "kind": "key", "key": "s", "modifiers": ["command"] },
  { "kind": "scroll", "target": { "element": "e2" }, "dx": 0, "dy": 240 } ] }
{ "type": "acted", "id": 4, "outcomes": [ { "status": "done" }, { "status": "refused", "reason": "elementGone" },
  { "status": "cancelled" }, { "status": "cancelled" }, { "status": "cancelled" } ] }
```

- 1 to 5 actions, in order, each at most 2 seconds. The first that doesn't end as `done` stops the rest, which end as `cancelled`.
- Actions refer to the latest observation. Refuse any other, and an element that is gone or changed.
- A point must be inside the approved window when the input is posted. Check it there and then, also that nothing covers the spot.
- `text` is at most 2000 characters. `scroll` moves at most 2000 pixels per axis.
- `key` is one printable ASCII character or `return`, `tab`, `space`, `escape`, `delete`, `forwardDelete`, `up`, `down`, `left`, `right`, `home`, `end`, `pageUp`, `pageDown` or `help`. Post keys to the app's process, never to the system, and refuse combinations macOS acts on itself, such as Command-Tab, Command-Space and Command-Q.
- Refuse secure text fields.

| Status | Meaning |
|---|---|
| `done` | It happened. |
| `refused` | It didn't happen, and nothing was posted. |
| `cancelled` | It was stopped before it finished. |
| `unknown` | It may or may not have happened. |

`reason` is one of `elementGone`, `outsideWindow`, `secureField`, `notAllowed`, `noGrant`, `noWindow`, `personTookOver`, `timedOut`, `disconnected` or `other`. It is a code so that no text from the screen can travel as an error.

**An `unknown` action is never retried by either side.** If no reply comes within 2 seconds per action plus 2, or the connection ends or the app goes away meanwhile, the daemon reports every action of the batch as `unknown` and sends nothing again. Only the agent decides what to do, after it has looked again.

### cancel and release

```json
{ "type": "cancel", "chatId": "chat_1" }
{ "type": "release", "chatId": "chat_1" }
```

Neither has a reply. `cancel` stops the chat's running action or takes down its panel, and keeps a grant it already has. The request it ends may still be answered; the daemon no longer waits. `release` ends the grant.

The daemon sends `cancel` alone when one tool call is cancelled or times out. It sends both when the chat is stopped, interrupted, archived, deleted or moved to another worker, when its turn is cancelled, and when its process ends for any reason. The running tool call returns `cancelled` at once, without waiting for the helper.

## Events

| Event | Meaning | The daemon |
|---|---|---|
| `{ "type": "stopped", "chatId" }` | The person pressed Stop in the helper. | Ends the grant |
| `{ "type": "targetChanged", "chatId", "change": "quit" }` or `"replaced"` | The app ended, or another binary took its place. | Ends the grant; a running action is `unknown` |
| `{ "type": "screenLocked" }` | The screen was locked or the login switched away. | Ends the grant |
| `{ "type": "personTookOver", "chatId" }` | The person used the mouse or keyboard in the app. | Cancels the running action; the agent has to look again |
| `{ "type": "permissionsChanged", "missingPermissions" }` | A macOS permission was given or taken away. | Updates the status |

The helper has already ended the grant itself before it sends one of the first three.

## Privacy

Images and element text go to the model as the tool's result and nowhere else. The daemon keeps neither, and of an observation only element IDs, roles and labels in memory, to check actions. Typed text only passes through. Transcripts keep one line: "Looked at Shop", "Pressed Save in Shop". The helper must not log or store any of it either.

Claude Code and Codex keep their own transcripts on this Mac, with the image and the typed text, as they do for every tool. Claude Code also saves each image as a file beside its transcript, under `tool-results/`. Mainframe strips images and typed text when it reads the transcripts, but it doesn't delete what the CLIs keep.
