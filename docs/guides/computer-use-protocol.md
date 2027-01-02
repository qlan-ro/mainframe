# Computer Use protocol

Computer Use lets an agent see, or see and control, one Mac app a person approved, above all the app their project builds. This page is the contract between the Mainframe daemon and the signed macOS helper, for whoever writes the helper. The daemon's side is `packages/core-rs/crates/mainframe-computer`; its messages are in `src/protocol/` and a scripted helper for tests in `src/fake/`.

## Who decides what

An agent with a shell can call any daemon route on loopback, and Mainframe's own MCP tools run without a permission prompt. So the daemon is not trusted with approval:

| | Daemon | Helper |
|---|---|---|
| Whether Computer Use is on | Asks for it when the setting goes on | Shows the panel and keeps the answer |
| macOS permissions (Screen Recording, Accessibility) | Shows what is missing | Owns them |
| Approval | Asks, and learns the answer | Shows the panel and keeps the grant |
| Always allowed apps | Lists them, and can take one back | Adds one, by the person's answer in the panel only |
| Reading the window, posting input | Never | Always, after checking the grant itself |
| Limits and blocked apps below | Checks early | Checks again, and decides |

The helper must refuse whatever its own grant doesn't cover, whatever the daemon says. Nothing the daemon sends may count as approval, preselect an answer or skip the panel.

### Blocked apps

Some apps would give an agent the whole Mac, its secrets or Mainframe's own approvals. Nobody is ever asked for these:

- Mainframe itself, the helper, and other coding agents.
- Apps that run commands: terminals, code editors, Automator, Shortcuts, Script Editor, Docker, and launchers with commands, Spotlight included.
- Apps that control another machine: remote desktops and screen sharing.
- System Settings, password managers and Keychain Access.
- What acts for macOS itself, such as its dialogs for permissions and passwords. The helper refuses everything in `/System/Library/CoreServices` except Finder.

The iOS Simulator stays allowed, although it comes inside Xcode, and so does Device Hub, which shows it since Xcode 27.

No setting and no earlier approval changes that. The list is `src/blocked.rs`: starts of bundle IDs, compared without case. The helper carries the same list and checks it against the bundle ID in the running app's own signature. The daemon refuses early, by bundle ID, and gives back a grant for a blocked app that was named by its path.

A list misses new apps, so the helper also refuses an app that declares itself as one of these:

- **A terminal:** it opens shell scripts or executables as a shell, or handles `ssh`, `telnet` or `x-man-page`.
- **A password manager:** it handles `otpauth`, or brings an extension that fills in passwords. A browser that does so stays allowed.

Any other app may be asked for, Finder and browsers included. For a browser, which is an app that handles `http` or `https`, the panel also says that the agent can act on sites where the person is signed in.

### What this doesn't stop

- **A program on this Mac that can already talk to the daemon** can write to a chat as if it were the person. The chat then uses an [always allowed](#always-allowed-apps) app without a panel, because that is what "Always allow" means. Any other app, and switching Computer Use on, still needs the person.
- **Such a program can switch the setting off and on again**, and each time the panel asks once more.
- **Risk is judged by words and by what has the focus.** A button without a label, in another language or with harmless words isn't caught, and neither is a single letter that a page or an app takes as a shortcut.
- **An approved app can do what it can do.** Finder opens files with other apps, and a web address a browser opens may change something on that site.

## Lifecycle of the helper

- **The desktop app starts the helper** when Computer Use is switched on, with `--data-dir <data folder>`, the same folder its daemon uses, and `--app-pid <process ID>`, its own. It has to open the helper through Launch Services: as a child of the desktop app the helper would share that app's macOS permissions. Launch Services doesn't say who asked, so the helper needs the process ID to notice the app's end. It stops the helper when the setting goes off.
- **One helper per data folder.** The helper takes an exclusive `flock` on `<data folder>/computer/helper.lock` before anything else and keeps it until it exits. A second one that can't get it exits.
- **Stale sockets.** Whoever holds the lock deletes a `helper.sock` left behind by a crash, then binds its own.
- **It exits** when the desktop app that started it exits, when it is told to, and when a verified daemon greets it with another `protocol` number. It deletes the socket, takes down its panel and ends its grant first.
- **Another version.** After such an exit the desktop app starts the helper it ships with again, at most three times a minute. Until one fits, the daemon shows `helperIncompatible`.

## Connection

- **The helper listens** on `<data folder>/computer/helper.sock`, normally `~/.mainframe/computer/helper.sock`. The daemon connects, and tries again every 3 seconds while Computer Use is switched on. macOS limits the path to 103 bytes.
- **The folder** belongs to the login and has mode `0700`. Whoever comes first creates it. Both refuse a symlink, another owner or any group or other access.
- **Peer checks.** Each side checks that the other runs as the same login, then its code signature, before it sends anything. The daemon accepts the bundle ID `ro.qlan.mainframe.computer-helper` signed with our Developer ID (`src/signature.rs`). The helper accepts `mainframe-daemon` with the hardened runtime and library validation, signed with the Developer ID of the team that signed the helper itself (`PeerCheck.swift`). Both identify the peer by its audit token (`LOCAL_PEERTOKEN`), not its process ID, which can be reused. Only a build can switch the check off, for tests with unsigned parts: the Cargo feature `development-accepts-any-helper` and `build-app.sh --development`. No setting, argument or environment variable does at run time.
- **One connection.** The helper serves one daemon at a time and closes any further one. A peer takes that place only once its signature is checked. One that isn't verified within 5 seconds is closed, and never keeps the daemon out.

### Frames

A frame is a 4-byte big-endian length and that many bytes of UTF-8 JSON, one message each. From the daemon at most 256 KiB, from the helper at most 4 MiB. A longer or unreadable frame ends the connection. Every message has a `type`.

New types, fields and enum values may appear without a new `protocol` number, so neither side may end the connection over one:

- A `type` it doesn't know is ignored.
- An unknown answer to `requestApp`, or an approval with an unknown mode, is no approval and not the person's no.
- An unknown outcome status counts as `unknown`, an unknown reason as `other`, an unknown `change` as `quit`.

All numbers are integers.

### Greeting

Both send `hello` first and within 5 seconds.

```json
{ "type": "hello", "protocol": 1, "daemonVersion": "1.2.0", "switchId": "V1StGXR8_Z5jdHi6B-myT" }
{ "type": "hello", "protocol": 1, "helperVersion": "1.0.0", "missingPermissions": ["screenRecording"] }
```

`switchId` names the time Computer Use was switched on. The daemon makes a new one each time and forgets it when the setting goes off.

`missingPermissions` holds `screenRecording`, `accessibility`, both or none. `type` and `protocol` stay as they are in every version. Each side sends its `hello` even when the other's number differs, so both know why the connection ends.

**A new connection has no grants.** Neither side carries one over.

### Switching it on and off

A setting is something any program on this Mac can write through the daemon, so it only asks. The person confirms it in the helper's panel:

```json
{ "type": "switch", "state": "waiting" }
{ "type": "switchedOff" }
```

- After the greeting the helper says where it stands. `on`: the person has confirmed this `switchId`. `waiting`: the panel is open, or opens once the screen is unlocked. `refused`: the person said no, and the daemon switches the setting off.
- Until it is `on`, the helper answers every `requestApp` with `failed`, and the daemon shows `unconfirmed`.
- The helper keeps the confirmed `switchId` beside the list of always allowed apps, so it asks once and not at every start. A build that can't keep it asks once for each start.
- The daemon sends `switchedOff` when the setting goes off, and the connection ends. The helper then forgets the ID. Nobody has to confirm that.

### Heartbeat

Each side sends `ping` every 2 seconds. A side that hears nothing at all for 6 seconds closes the connection. The daemon's `ping` names the one chat whose process is alive and may hold a grant or an open question:

```json
{ "type": "ping", "chatId": "chat_1" }
{ "type": "ping", "chatId": null }
{ "type": "ping" }
```

The helper sends its pings from a thread of their own. Capturing a window, reading its elements or posting input must never delay one.

The helper ends the grant, the panel and any running action of a chat the ping doesn't name. It does the same for everything when the connection ends. That way it sees the loss of the chat's process, the daemon or the socket within one heartbeat, even if `release` never arrives.

## Requests

A request has an `id`, unique within the connection; the reply repeats it. `chatId` is opaque. **Only one chat at a time** may have a question or a grant. The daemon refuses a second chat, and the helper answers it with `busy`.

Any request may be answered with `failed` instead of its own reply. It means the helper did nothing for it:

```json
{ "type": "failed", "id": 3, "reason": "noWindow" }
```

The daemon waits 3 seconds for `status`, 10 for `observe`, 5 per action but no more than 30 altogether, plus 5 for the view and the way back, for `act`, and 5 minutes and 10 seconds for `requestApp`.

### status

```json
{ "type": "status", "id": 1 }
{ "type": "status", "id": 1, "missingPermissions": [] }
```

### requestApp

```json
{ "type": "requestApp", "id": 2, "chatId": "chat_1", "chatTitle": "Fix the login window", "provider": "Codex", "reportsTo": "Claude",
  "app": { "bundleId": "com.example.Shop" }, "mode": "seeAndControl" }
{ "type": "answer", "id": 2, "answer": { "answer": "approved", "grantId": "g_81f0",
  "app": { "name": "Shop", "bundleId": "com.example.Shop" }, "mode": "seeOnly" } }
```

`app` is `{ "bundleId": … }` or `{ "path": "/…/Shop.app" }`. `mode` is `seeOnly` or `seeAndControl`. `provider` is the name of whoever gets what the agent sees, for the panel to show. An older daemon leaves it out, and the panel then says "the chat's AI provider". `reportsTo` is there only when a [goal](#a-model-for-computer-use) runs on another provider than its chat: that chat's provider, which reads the task's report. The panel then names both.

| `answer` | Meaning |
|---|---|
| `approved` | The person said yes. Carries `grantId`, `app` and `mode`. |
| `denied` | The person said no. Nothing else may be sent as `denied`. |
| `expired` | Nobody answered within 5 minutes. |
| `notFound` | No such app on this Mac. |
| `notRunning` | The app didn't start within 10 seconds, quit again, or runs other code than the one in its file and isn't just another version (see "The process" below). An app that already runs is refused for that without a panel. |
| `blocked` | A [blocked app](#blocked-apps). |
| `busy` | Another chat has a question or a grant. |
| `coolingDown` | Somebody said no less than 30 seconds ago. |
| `permissionMissing` | macOS permissions are missing. Carries `missingPermissions`. Since macOS 27.3 the person adds the helper to System & App Protection Override. The setup window suggests the full override. Whoever picks “Choose Apps” lists there each app the helper may reach, and until the first app is listed, `accessibility` counts as missing. |

Only `approved`, `denied`, `expired` and `notRunning` come after a panel or an [always allowed](#always-allowed-apps) app, and `permissionMissing` when the person said yes but macOS, which asks about each app itself, still didn't let the helper in.

**The panel**

- Its answers are "Allow for this session", "Always allow this app" and "Don't allow".
- It names the app, its bundle ID, its path and who signed it, and says whether the app will be opened.
- `chatTitle` can be written by an agent. Show it as plain text, clearly as a quote, never as Mainframe's own words.
- It ignores synthetic input: an answer counts only from a real mouse or keyboard event, never from one another process posted or from an accessibility action.
- It takes only a no while another program's window lies over any part of it, because such a window can hide or repaint the question and let the click through. It names that program, and it takes an answer again after 0.6 seconds without one. What macOS draws itself, such as the pointer and notifications, doesn't count. All of the helper's panels do this.
- After a no, no panel appears for 30 seconds, whichever chat asks and for whatever app. So an agent can't wear a person down, not even through several chats.
- The person may allow less than was asked. The daemon treats a wider `mode` as the one it asked for.

**The process**

- With a `path`, only a process started from exactly that bundle matches. With a `bundleId`, every process with that ID does.
- When several match, the one that was last in front wins, then the one started last.
- When none runs, the helper opens the app, but only after the person approved. A `bundleId` opens the app macOS would open for it.
- `grantId` matches `^[A-Za-z0-9_-]{1,64}$`, is never used twice, and is good for this chat, this process and this connection only. Bind the grant to the running process and its signature, so a replaced app needs a new answer. Take `name` from the app itself.
- An app's file can hold code for several processors, each signed on its own, and macOS picks the one that runs. Read the code hash of every one. An app the helper opened gets the grant only when these hashes are still the ones from the question and the running process's hash is among them. An app without any signature has no hash to compare.
- **An app that already ran** may also be another version than its file, as Chrome is until it restarts after an update. Then the running code's own signature has to be valid, with the same IDs as the file and the same signer: Apple, or the same team by its Developer ID or App Store certificate. The panel and an always allowed entry name that shared signer. Don't use the app's designated requirement for this, because its author writes it. Without such a signer only the hash counts, so an app built anew while it runs has to be restarted.
- Check the running code's own IDs and Info.plist against the [blocked apps](#blocked-apps) too, not only the file's.
- Read the Info.plist anew for every request: `Bundle` keeps the first one it read at a path. Apple or a team counts as the signer only when the signature covers the bundle ID in it. Otherwise only the hash counts.

The daemon keeps an answer that comes while no tool call waits for it: an approval as the chat's grant, any other for its next call.

### Always allowed apps

With "Always allow this app" the person lets every chat use the app without a panel. The helper keeps the list, and the daemon gets the same `approved` either way.

```json
{ "type": "listAlwaysAllowed", "id": 7 }
{ "type": "revokeAlwaysAllowed", "id": 8, "entryId": "a_1F6C" }
{ "type": "alwaysAllowed", "id": 8, "apps": [
  { "entryId": "a_77B0", "name": "Shop", "bundleId": "com.example.Shop", "signer": "Example Ltd (ABCDE12345)",
    "mode": "seeAndControl", "allowedAt": 1766448000000 } ] }
```

Both requests are answered with `alwaysAllowed` and the list as it is then. Revoking an entry that isn't there changes nothing. `signer` is missing for an app no known developer signed. `allowedAt` is in milliseconds since 1970. The daemon waits 3 seconds.

- **Only the panel adds an entry.** No message does, and none may be added to this protocol. The list lives in the keychain, in a group that only the helper's own signature and provisioning profile open, so neither the daemon nor an agent with a shell can write it. A build without that profile doesn't offer the answer.
- **An entry is bound** to the bundle ID and to who signed the app: Apple, or the developer's team, which must have signed the code for every processor. An app signed by somebody else asks again. One that no known developer signed is bound to that exact build, for every processor, so the next build asks again.
- **It covers the `mode` the person allowed.** Asking for more shows the panel.
- **Blocked apps stay blocked**, and macOS's permissions, one app at a time, Stop and the questions about risky actions stay as they are.
- **After Stop in the helper** the next request for that app shows the panel once more, whichever chat asks, also when the helper was started again in between.
- **Revoking** also ends a grant that came from the entry. The helper sends `stopped` for it before the answer.

`alwaysAllowedChanged` tells the daemon that the person added an entry.

### observe

```json
{ "type": "observe", "id": 3, "chatId": "chat_1", "grantId": "g_81f0", "image": true, "offset": 300 }
{ "type": "observed", "id": 3, "observation": {
  "observationId": "o_5", "truncated": false,
  "image": { "mimeType": "image/png", "width": 1280, "height": 800, "data": "<base64>" },
  "elements": [
    { "id": "e1", "role": "button", "label": "Save", "frame": [1180, 740, 80, 28], "enabled": true },
    { "id": "e2", "role": "textField", "label": "Title", "value": "Draft", "frame": [20, 60, 400, 24], "enabled": true,
      "focused": true }
  ] } }
```

**Which window**

- The app's front window, together with its own sheets, open menus and popovers. The image is the smallest rectangle around them, and empty space in it is plain grey.
- Nothing else: no other app in front of it, no other window of the app, no menu bar, no notifications.
- An open or save panel belongs to macOS, not to the app. It is neither shown nor operated.
- A window on another display counts like any other. The helper never moves one, brings it back from the Dock or switches the Space. When the app is hidden or all its windows are minimised, the answer is `failed` with `appHidden`: some apps stop drawing then, so the picture would be an old one, and they take no keys. When every window is on another Space it is `noWindow`.

**The answer**

- The list of elements comes first, because it is quick to take and to read. An image comes when the request says `"image": true`, and by itself when the list can't carry the window: nothing to operate in it, or a large part that doesn't say what it shows, such as a canvas.
- The image is PNG or JPEG, one pixel per point, at most 1280 pixels on its longer edge and 2 MiB as base64.
- At most 300 elements. The helper sets `truncated` when more elements remain or the scan stopped early. The optional `offset` skips that many elements in a fresh reading of the window. It defaults to zero. Use the offset that `computer_observe` suggests because long labels can fill the tool result before the last element. Only IDs in the latest observation can be used. Label and value are cut to 200 characters. IDs and roles match the pattern of `grantId` and IDs are unique within one observation.
- **An element keeps its ID** from look to look for as long as it is there, and no other element gets it during the grant.
- `focused` and `selected` are there only when true. Texts that repeat the name of the control beside or around them are left out.
- Never send the value of a secure text field.
- Roles are camelCase: `button`, `checkBox`, `link`, `menuButton`, `menuItem`, `popUpButton`, `radioButton`, `tab`, `textField`, `row` and so on. For the first eight the transcript shows the label ("Pressed Save"), so use them only where the label is the app's own wording and not something a person typed.
- All coordinates are pixels of the image, or of the one that would have come, from its top left corner. `frame` is x, y, width and height, **rounded to integers**. A fraction makes the frame unreadable and ends the connection.

An observation that breaks a limit is thrown away.

### act

```json
{ "type": "act", "id": 4, "chatId": "chat_1", "grantId": "g_81f0", "observationId": "o_5", "actions": [
  { "kind": "setText", "element": "e2", "text": "Hello" },
  { "kind": "press", "target": { "element": "e1" } },
  { "kind": "key", "key": "b", "modifiers": ["command"] },
  { "kind": "scroll", "target": { "element": "e2" }, "dx": 0, "dy": 240 } ], "image": false }
{ "type": "acted", "id": 4, "outcomes": [ { "status": "done" }, { "status": "refused", "reason": "elementGone" },
  { "status": "cancelled" }, { "status": "cancelled" } ],
  "observation": { "observationId": "o_6", "truncated": false, "since": "o_5", "removed": ["e7"], "elements": [
    { "id": "e2", "role": "textField", "label": "Title", "value": "Hello", "frame": [20, 60, 400, 24], "enabled": true },
    { "id": "e9", "role": "staticText", "label": "", "value": "Edited", "frame": [20, 90, 60, 16], "enabled": true,
      "after": "e2" } ] } }
```

- 1 to 20 actions, in order, each at most 5 seconds and all together at most 30. The first that doesn't end as `done` stops the rest, which end as `cancelled`.
- Actions refer to the latest observation, which is the view of the last `act` once there was one. Refuse any other with `windowChanged`, and an element that is gone or changed with `elementGone`.
- **When the window moved, was resized or was replaced since the look, refuse with `windowChanged`.** Check right before each action. What an action of the same batch did to the window counts too.
- **Only elements can be a target.** The helper uses the controls an app describes to macOS. It doesn't click at a position, turn the mouse wheel or drag, because an app in the background ignores all three.
- **`done` means the helper saw the effect.** It asks the app first, whose own notifications and controls mostly tell within milliseconds, and compares pictures when they don't. macOS reports success for actions that did nothing. An action that was posted without a visible effect ends as `unknown` with `nothingChanged`. The focus moving to a pressed button is no effect, and neither is a change in another window of the app that was open before. A window that opens is one. A save counts once the document's file is a new one.

**The view afterwards**

- `acted` carries the window as it is after the last action, also when one was refused or ended as `unknown`. The helper reads from the same `offset` so it compares the same page across actions. `image` in the request asks for a picture with it.
- The helper takes it once the app has come to rest: nothing heard from it for a moment, and something new to see after a press or a key. It waits at most 3 seconds.
- **With `since`** the list holds only what is new or different since that observation, always the one the actions referred to, and `removed` what is gone. `after` says which element a new one comes right after, with an empty string for the first of all. It is missing right after another new one. A frame that moved counts as different only next to an image. Without `since` the list is whole, which it is when that is shorter.
- `noView` with a `reason` stands in its place when the window couldn't be read. After a stop, a takeover or the end of the grant nobody looks, and both are missing. Then the next `act` needs an `observe` first.

**Input**

- `setText` replaces the element's text, at most 2000 characters. The field gets the app's focus first: WebKit puts a set text into whichever field has it. Fields that ignore a set text are typed into, which fits about 200 characters into the time limit.
- `press` on a page in Chrome moves the focus there and sends Space or Return, because Chrome doesn't offer to press. Safari comes to the front when one of its fields gets the focus, and the helper brings back the app that was there.
- `scroll` moves by about that many pixels of the image, at most 2000 per axis: by the scroll bars, or else by bringing the item into view that is nearest to that distance. A positive `dy` shows what is further down, a positive `dx` what is further right, whatever the person's own scroll direction is.
- `key` is one printable ASCII character or `return`, `tab`, `space`, `escape`, `delete`, `forwardDelete`, `up`, `down`, `left`, `right`, `home`, `end`, `pageUp`, `pageDown` or `help`. `modifiers` are `command`, `shift`, `option` and `control`.
- In a shortcut with Command, Control or Option, the daemon lowercases a single letter unless the agent asks for Shift. A character on its own means itself, not a place on the keyboard. The helper finds its key in the current layout and adds the Shift or Option the layout needs: `A` is Shift and the A key, and so is `a` with `shift`. A character the layout doesn't have is refused with `notAllowed`.
- Post keys to the app's process, never to the system. Before a key the focus has to have rested for 0.2 seconds, which it mostly has already when the agent took its time. A field that gets a text has to keep the focus for 0.2 seconds in WebKit and shortly after a press, and for 0.04 elsewhere. Before every typed character the focus has to be where it was.
- **A shortcut that belongs to a menu item** is tried as a key first. If that has no visible effect and the item was switched off, or it is Select All, Undo or Redo, the helper tries the menu item only if the app is already in front. Bringing it forward would redirect the person's typing. Any other command may have worked unseen, so it is not repeated. A risky one is tried once.
- **Risky actions need their own yes.** When the label of what an action presses says that it may send, delete, publish, install, approve or buy something, the helper refuses it with `needsApproval`, answers the request, and shows a panel that names the button and the app. Only whole words count: "Confirm" asks and "Confirmed orders" doesn't. The person's yes allows one press of that one element, within a minute and in one request; a second press, or another button with the same words, asks again. Until they answer, every `act` is refused with `needsApproval`. After a no that button stays `notAllowed` for as long as the grant lasts, and the 30 seconds without a panel apply. The agent has to look and act again; nothing is pressed by itself. It works by the label, so a button without one isn't caught.
- **What is pressed is read again right before the press.** When its label, kind or state isn't the approved one any more, the action is refused with `elementGone`.
- **A key counts as what it does.** Return is judged by the focused button and by the default button of the window or its sheet, and Space by the focused control, whatever modifiers they have. Return also asks where it may send something: in a field on a web page, in a single-line field of a window without a default button, and in a low text field such as one for messages. It doesn't ask in a search field, in a browser's address field with a web address or words, or in a native text view that takes at least a third of its window's height, where it adds a line. Delete asks when no text has the focus. Command with Return or Delete always asks. Control-M, -J, -O, -H and -D count as the keys they stand for. In an open menu the selected item is judged, and a key asks when that can't be told.
- **Nothing goes into a secure text field**: neither `setText`, nor a `key` while one has the focus, except Tab and Escape. Refuse with `secureField`.
- **No shortcuts out of the app.** Command with C, X, V, O, S, P, Q, Tab or Space is refused with `notAllowed`, whatever other modifiers it has: the clipboard, file and print dialogs, the app's end and the other apps. The same goes for a menu item that has one of these shortcuts. Pressing a button named Save is fine.
- **Plain Command-S is allowed**, because it saves a document that already has a name, and nobody can tell beforehand whether it has one. When a save panel comes up instead, the action ends as `unknown` with `savePanel`, and the panel stays for the person.

| Status | Meaning |
|---|---|
| `done` | It happened. |
| `refused` | It didn't happen, and nothing was posted. |
| `cancelled` | It didn't happen, because something before it ended the batch. |
| `unknown` | It may or may not have happened. |

`reason` is one of `elementGone`, `windowChanged`, `secureField`, `notAllowed`, `needsApproval`, `savePanel`, `nothingChanged`, `noGrant`, `noWindow`, `appHidden`, `personTookOver`, `interrupted`, `timedOut`, `disconnected` or `other`. It is a code so that no text from the screen can travel as an error. An action stopped halfway is `unknown`, never `cancelled`.

**An `unknown` action is never retried by either side.** Once the daemon has sent `act`, it reports every action it gets no outcome for as `unknown`: when no reply comes in time, when the connection ends, when the app goes away, and when the call is cancelled or stopped meanwhile. It sends nothing again. Only the agent decides what to do, after it has looked again.

### cancel and release

```json
{ "type": "cancel", "chatId": "chat_1", "requestId": 4 }
{ "type": "release", "chatId": "chat_1", "grantId": "g_81f0" }
```

Neither has a reply. Each names what it is about, and one about a request or a grant that is over is ignored. So a late one can't hit a newer request.

- `cancel` stops that running request or takes down its panel. A grant the chat had before stays. If the request asked for an app and was approved in the meantime, the grant it gave ends. The helper may still answer the request; the daemon no longer waits.
- `release` ends that grant.

The daemon sends `cancel` alone when one tool call is cancelled or times out, and when a question ends without a grant. It ends the grant as well when the agent gives the app back or asks for another one, when the chat is stopped, interrupted, archived, deleted or moved to another worker, when its turn is cancelled, and when its process ends for any reason. The running tool call returns at once, without waiting for the helper.

**The daemon sends both before it gives the place to anyone else.** Messages arrive in order, so the helper has always heard the end of one grant before the next `requestApp`.

After a person's Stop the daemon refuses new requests from that chat until the person writes to it again. A message from another agent or an automation doesn't count. An agent with a shell could still send one over loopback as if it were the person, which leads to a panel, or to an app the person always allows. The helper doesn't keep that Stop itself.

### When a grant ends

A grant has no time limit. It ends when the agent gives the app back or asks for another one, when the chat or its process ends, with a Stop, when the screen is locked, when the app quits or is replaced, when Computer Use is switched off, and when Mainframe, its daemon or the helper quits, crashes or loses the connection.

## Events

| Event | Meaning | The daemon |
|---|---|---|
| `{ "type": "stopped", "chatId", "grantId" }` | The person pressed Stop in the helper. | Ends the grant, and refuses new requests as above |
| `{ "type": "targetChanged", "chatId", "grantId", "change": "quit" }` or `"replaced"` | The app ended, or another binary took its place. | Ends the grant; a running action is `unknown` |
| `{ "type": "screenLocked" }` | The screen was locked or the login switched away. | Ends the grant or the open question |
| `{ "type": "personTookOver", "chatId", "grantId" }` | The person used the mouse or keyboard in the app. | Forgets the observation; the agent has to look again |
| `{ "type": "switch", "state" }` | [Whether the person confirmed](#switching-it-on-and-off) that Computer Use is on. | Shows `unconfirmed` while it is `waiting`, and switches the setting off when it is `refused` |
| `{ "type": "permissionsChanged", "missingPermissions" }` | A macOS permission was given or taken away. | Updates the status |
| `{ "type": "alwaysAllowedChanged" }` | The person allowed an app for good. | Tells the clients to read the list again |
| `{ "type": "waitingForPerson", "chatId", "waiting": true }` or `false` | A panel for this chat opened, or was answered or taken down: the question for an app, macOS's own question about it, or a risky action. | Marks the chat as waiting for the person, for one press if it holds a grant and for the app if not, until `false` or the end of the grant or question |

The helper has already ended the grant itself before it sends one of the first three. The daemon ignores a `grantId` that isn't the current one.

### When the person takes over

- Only real mouse and keyboard events in the approved app count. The helper marks every event it posts itself and leaves those out.
- The helper stops the batch at once. It answers the running `act` with `acted` first, with what is certain about each action and `personTookOver` as the reason for the rest, and sends `personTookOver` after it. If the event overtakes the answer, the daemon reports the whole batch as `unknown`.
- The takeover lasts until the person has done nothing in the app for 2 seconds. Until then the helper answers `observe` with `failed` and refuses `act`, both with `personTookOver`. It sends the event once per takeover.
- The old observation is invalid from the first of these events on, also one whose `observed` is on its way. The grant stays.
- A [goal](#a-model-for-computer-use) ends with the first event. The chat hears that the person took over and can give another goal.

## A model for Computer Use

The person can choose one model that uses the apps for every chat. The helper only sees the `provider` and `reportsTo`. The chat's agent then has `computer_run` in place of the tools that look and act: it names an app and a goal, and the daemon starts a delegated task for it on the chosen model (`mainframe-orchestration/src/computer_goal.rs`). A chat gets its tools when its session starts, so a running one follows a changed choice only after its next start.

Temporary and side chats keep the tools of their own model whatever is chosen. The task's chat is an ordinary one, so its pictures would outlive them.

- **The chat asks and holds the grant.** The panel and the pings name the chat, never the task. The daemon lends the grant to the task for one goal, in at most the mode of that goal (`mainframe-computer/src/loan.rs`). The next goal in the same app doesn't ask again. If the chat was given another app in the meantime, the goal gets nothing and ends.
- **The task can only look and act.** The daemon lists `computer_observe` and `computer_act` for it and refuses every other tool. Its CLI starts without tools of its own that act and without the person's MCP servers. Codex has no one switch for that ([below](#what-a-codex-task-has)). A chat whose task can't be read starts locked down too. If it needs another app it says so in its result, and the chat has to ask.
- **A grant is for the providers the panel named.** If another one would get the pictures or the report, the person is asked again. Always allowed apps are the exception, as for every new chat.
- **Whatever ends the grant ends the task.** The daemon takes the loan back first, so nothing the task still sends reaches the helper, and then stops the task's chat. Plan mode of the chat holds for the task as well.
- **A model that can't run** leaves the chats with their own, and the chat says so once.

### What a Codex task has

`mainframe-adapter-codex/src/only_these_tools.rs` takes everything else away when it starts the app-server:

- Each of the person's MCP servers is switched off by name, the ones of the project's own config included. The names come from `config/read` in a short-lived app-server. Mainframe reads only the names, because the answer also holds environments and tokens. If it can't read them, the task doesn't start and says why.
- The shell, sub-agents, apps, plugins, web search, images, goals, settings and questions to the person are switched off one by one.
- There are no approvals (`never`) and no environments, on the thread and on every turn. `apply_patch` stays listed, but fails and asks nobody. Mainframe's own tools are approved ahead, or `never` would refuse `computer_act`.

What is left beside the two tools: `apply_patch`, which fails, the script runner and its `wait`, a clock, the readers of MCP resources, which only reach Mainframe, and with some models a way to write to the chat. An update of Codex can add tools, so run the check against the installed CLI after each one. It uses an invented model and invented servers, in a `CODEX_HOME` of its own:

```sh
CODEX_TEST_EXECUTABLE=$(which codex) cargo test -p mainframe-adapter-codex --test integration -- --ignored the_real_codex
```

## Privacy

Screen Recording, which macOS asks the person for, covers the whole screen, and no text of ours may say otherwise. The helper itself takes pictures of the approved app's window only.

Images and element text go to the model as the tool's result and nowhere else. The daemon keeps neither, and of an observation only element IDs, roles and labels in memory, to check actions. Typed text only passes through. Transcripts keep one line: "Looked at Shop", "Pressed Save in Shop". With a [model for Computer Use](#a-model-for-computer-use), that model's provider gets them, and the chat and its provider get only the task's report. The helper must not log or store any of it either.

If the person's own rules make a CLI ask before `computer_act`, that prompt shows them the text to be typed. Other agents and external MCP clients that wait for the chat see only how many actions it has.

Claude Code and Codex keep their own transcripts on this Mac, with the image and the typed text, as they do for every tool. Claude Code also saves each image as a file beside its transcript, under `tool-results/`. Mainframe strips images and typed text when it reads the transcripts, but it doesn't delete what the CLIs keep.

In Codex's code mode a script can call these tools, and the script's own row then shows what it typed or printed. Codex can keep tools out of code mode only for a whole MCP server (`mcp_servers.<name>.omit_tools_from`), and all of Mainframe's tools share one, so Mainframe doesn't use it.
