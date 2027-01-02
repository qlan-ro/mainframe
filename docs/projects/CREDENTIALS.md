# Credentials

A user adds a named credential. An agent can then make requests with it through [two tools](#the-agent-tools), and Mainframe never shows it the value. This page is the contract between the daemon, the clients and the Mac app that signs decisions.

## What this protects, and what it does not

**Anything that can run commands as this user can act as this user.** That includes an agent with a shell. It can read and change the user's files, including the daemon's database, and call the local API as the app does. It may also read the keychain with the user's rights. The store keeps values out of an agent's way. It does not hold back a program that is set on getting them.

For **agent and voice credentials**, no API answer, log line, error or database row holds the value. The daemon puts it into a request itself: an agent credential only for the hosts, methods, chats and bots a person approved, the voice key only for OpenAI.

**Automation credentials** promise less. They have no host limit: a step sends the value to whatever address the automation names, and what the step gets back is saved with the run. The signing secret of a webhook is in the answer that arms it, because the user has to copy it into the other service.

The signature guards the API, not the files. What follows from that:

- A decision that widens access needs a signature from the Mac app. The daemon cannot tell the app and an agent apart in any other way.
- Metadata is visible to every local caller. `GET /api/credentials` lists names, hosts and purposes, including the voice key's.
- A local caller can delete a credential, remove a grant, decline a request, or, on a computer without a keychain, accept the plaintext file. None of these hands out a value, and a decision signed for the keychain never saves into the file.
- An agent can use a bot's granted credential without being that bot: it can send the bot a message through the API and ask it to make the request. Grant a bot only what any local agent may cause it to do.
- A process of the same user can change which keychain is the default one. Values then seem to be missing, new ones go to the other keychain, and a deletion looks for the entry only there. On a Mac the daemon never falls back to a file because of it.
- The first key decides from then on, so the daemon takes it only from the Mac app: it needs the [app token](#app-token). A paired device's token counts only on a worker with strict auth, where pairing needs the owner's key. A web page never can register one, not even one on `localhost`, and neither can a process that has no more than the port, whatever forwarding headers it sends.
- The app token does not stop a process that can read `config.json` in the data directory. That is any process of the same user that is not sandboxed: it can compute the token as the app does. Closing that needs a secret bound to the signed app. Until then the app notices a foreign key when it compares key ids, and a [reset](#recovery) removes what that key approved. It does not notice a key that such a process put into the app's own keychain entry before the app made one. Delete that entry before a reset.
- The name of the device that sent a value is what the device was paired as. A local process can pair itself under any name. Ask the person whether they just sent a value from that device.

## Records

| Field | Meaning |
|---|---|
| `id`, `name` | The name is unique among agent credentials. See [Names](#names). |
| `purpose` | `agent`, `automation` or `voice`. It never changes. |
| `hosts` | Exact HTTPS host names. No scheme, path or wildcard. A name alone means port 443. Another port is written out, as in `api.example.com:8443`, and does not include 443. Empty for automations, which have no host limit. |
| `access` | `read` allows GET and HEAD. `read_write` allows every method. |
| `storedIn` | `keychain` or `plaintext`. |
| `createdAt`, `updatedAt`, `lastUsedAt` | ISO 8601. |

A purpose is a wall. A voice credential does not exist for agents or automations, and there is one at most. Automations see only their own labels. Webhook signing secrets stay internal and are not listed.

Automation credentials keep `/api/automation-credentials`, without signatures. `/api/credentials` lists and deletes them and refuses every other change with `automation_managed`.

### Names

Two names count as the same if they are equal after Unicode normalization (NFKC) and lowercasing. So `Büro` cannot stand next to `BÜRO`, to a `Büro` typed with a combining mark, or to one in full-width letters. The second one is refused with `name_taken`. An agent finds the credential under any of these spellings.

A name with two spaces in a row, with any space but the ordinary one (U+0020), or with invisible or direction-changing characters is refused with `invalid_name`. Letters of different alphabets can still look alike, such as a Latin and a Cyrillic `a`, so read the hosts too before you approve.

## Storage

`GET /api/credentials/status` answers `storage`:

| Value | Meaning |
|---|---|
| `keychain` | The keychain works. |
| `locked` | The keychain is there and has to be unlocked. No new value is saved elsewhere meanwhile. |
| `unavailable` | No keychain can be used. A save is refused with `plaintext_not_accepted` when `plaintextAllowed` is true, and with `keychain_unavailable` on a Mac. |
| `plaintext` | No usable keychain, and the user accepted the file. New values go to a JSON file with mode 0600. Never on a Mac. |

A Mac always has a keychain. One that seems to be missing there was switched off, so the daemon does not take that as a reason to use the file: `plaintextAllowed` is false and nothing new is written to it.

Elsewhere, `PUT /api/credentials/plaintext` with `{"accepted": true}` records the choice. It is refused with `keychain_present` while there is a keychain, locked or not, and with `plaintext_unsupported` on a Mac. The choice ends as soon as the daemon finds a working keychain. If that one disappears again, the user has to accept again. The route needs no signature. A request that stores a value therefore names `storage` among its signed fields, and an approval signed for `keychain` is refused with `request_stale` when the value would go to the file. Values already in the file keep working without it, and `plaintextEntries` counts them. The daemon moves them into the keychain at the next start with a working one.

The rule also covers `/api/automation-credentials` and the arming of a webhook. Without a keychain they refuse a new value until the file is accepted. A token GitHub rotated is written back where the old one was. If that is the file, a locked keychain does not prevent it. On a Mac the file is never written, so without a working keychain the token is not rotated at all. A token deleted or replaced while it was being rotated stays that way.

GitHub hands a token out once. When `POST /api/automation-credentials/github/device/poll` answers with a storage code, the daemon keeps the token in memory for 15 minutes. After the user accepted the file or unlocked the keychain, poll once more with the same `deviceCode` to save it.

A keychain that does not answer within five seconds counts as locked. The prompt stays open, and later calls wait behind it instead of opening more. A deletion succeeds only when the entry is gone afterwards; otherwise it is refused with `keychain_delete_failed` and the credential stays listed. Where the file is allowed, an entry that is only in the file can be deleted while the keychain is locked. An entry that is in the file and may also be in a keychain that is locked or gone loses its copy in the file at once. The deletion is still refused with the keychain's code and the entry stays listed, because the keychain may hold an older value that becomes readable again. Delete it once more when the keychain works.

A worker added over SSH runs as a service apart from the user's desktop session, so it never reaches a keychain, even on a computer that has one. Its values can only go into the file.

## Grants

A new credential has no grants. Each grant limits access to one credential on one worker.

| Duration | Grantee | Holds for |
|---|---|---|
| `once` | project or bot, with `chatId` | one use in that chat within an hour, restricted to the approved request for agent calls |
| `chat` | project or bot, with `chatId` | that chat |
| `always` | bot | every chat of that bot in its project |
| `always` | `every_session`, with the credential id | eligible sessions across all projects on the worker, including private bots and delegated tasks |

The daemon checks the chat's current owner. A project grant cannot cover a bot's chat. A private bot can use its own grants and every-session grants. Delegated children inherit no grants from their parent. A project grant can name the child, in which case the window marks it as delegated. Shared bots cannot use credential tools.

Removing a bot, or replacing a coordinator, ends its use of credentials. Its chat, any chat it had before that one, its consults, the tasks they delegated and the sessions they start afterwards can neither use a grant, an every-session one included, nor ask for anything. Requests of theirs that wait are withdrawn, and an approval or a typed `.env.local` key that arrives after the removal is refused. A removal and an approval never overlap: each waits for the other. What the bot was granted stays stored and reaches nobody. A session it started before the removal, and a fork a person made of its chat, are ordinary chats of the project. A chat handed over from Home belongs to the coordinator of that time. The daemon keeps a bot's earlier chats since database version 125, so one that it left before that version counts as an ordinary chat. A chat that is cut off stays so when the project or the chats it came from are deleted.

The daemon checks grants again after reading the secret. Revoke a grant in Settings to stop further use. An unused `once` grant stops counting an hour after it was given, both here and in Settings. Changing sites or access removes all grants. Replacing the value preserves them.

## Requests and approvals

Adding, renaming or replacing a value, changing the hosts or the access, creating a grant and replacing the signing key each take two steps.

1. Anyone may ask: `POST /api/credentials/requests` with `{"change": …, "value"?: …}`. The daemon checks the change and answers with a pending request: `id`, `nonce`, `createdAt`, `expiresAt` (epoch milliseconds) and the checked fields.
2. The Mac app shows those fields and signs them: `POST /api/credentials/requests/{id}/approve` with `{"keyId", "signature", "value"?, "everySession"?}`.

`change.action` is one of:

| Action | Fields |
|---|---|
| `create` | `name`, `purpose`, `hosts`, `access` |
| `rename` | `credentialId`, `name` |
| `replace_value` | `credentialId` |
| `change_rules` | `credentialId`, `hosts`, `access` |
| `grant` | `credentialId`, `grantee: {kind, id}`, `access`, `duration`, `chatId?` |
| `replace_key` | `publicKey` |

The checked fields are `workerId`, `action`, `credential: {id, name, previousName, purpose, hosts, access}`, `value`, `valueFrom: {deviceId, deviceName}`, `storage`, `grant: {grantee, granteeName, projectId, projectName, access, duration, chatId, delegated, send}` and `newPublicKey`. `credential` is what the change leaves behind: the new name, hosts and access. Show all of them, with these in particular:

- `workerId` is the daemon the change is for, the same id `GET /api/credentials/status` answers. Show the name the app knows that worker by.
- `previousName` is set for `rename` only. Show both names.
- `storage` is `keychain` or `plaintext` for a change that stores a value, otherwise null. Warn about `plaintext`.
- `projectId` and `projectName` are the project a grant is for, or the one its bot belongs to. Two projects may each have a bot of the same name.
- `valueFrom` is the paired device that sent a `held` value, otherwise null. Show its name.
- `grant.delegated` is true when the chat works on a task that another chat delegated to it. Say so.
- Only the daemon can set `grant.send`. Show the method and address, masking query values. A parameter without `=` has only a name, so it stays readable. Keep the access level, delegated task warning and scope visible while the address scrolls. Tell the person that query values, headers and body are hidden.

The request API accepts only `project` and `bot` grantees. Only an agent request with a send preview can offer **Allow in every session**. Choosing it signs `everySession: true` alongside the original request. The daemon records an `always` grant with grantee kind `every_session` and the approved access level. **Allow once** leaves the scope field empty in the signature.

The names of bots, projects and devices are chosen elsewhere. The daemon removes invisible and direction-changing characters from them here and shows other spaces as ordinary ones. If nothing is left, the name is the id.

`value` says where the secret comes from:

- `none`: the change has no value.
- `with_approval`: the app's window asks for it and sends it with the approval.
- `held`: it came with the request from a paired device, for example the phone. Only a request with a device token may bring a value; any other is refused with `device_token_required`. The daemon keeps the value in memory until the request ends or expires and cannot be made to swap it. An approval that brings another one is refused, and so is one for a device that was unpaired or renamed meanwhile, with `request_stale`.

A request lasts ten minutes, lives in memory only and is approved once. Its value is wiped when it expires, or within seconds of waking if the computer slept through that. If the credential, its rules, the grantee or the chat changed in between, the approval is refused with `request_stale` or the reason the change is no longer possible. `DELETE /api/credentials/requests/{id}` declines. Declining and removing need no signature.

A value, and a public key, may arrive only from this computer or over HTTPS. Plain HTTP from the network is refused with `insecure_transport`. Behind a proxy on this computer, such as the tunnel, `X-Forwarded-Proto` has to be `https`. The daemon refuses the message after it arrived, so a client must not send a value over plain HTTP in the first place.

## Signing key

The key is Ed25519. `publicKey` is the raw 32 bytes in standard base64 with padding, not SPKI or PEM. `keyId` is the lowercase hex SHA-256 of those 32 bytes.

`POST /api/credentials/key` with `{"publicKey"}` registers the first one. It needs a token:

- `Authorization: Bearer <app token>`, from this computer. Anything else is `app_token_required`, also a device token and also through the tunnel.
- On a worker with strict auth (`MAINFRAME_STRICT_AUTH=1`), which trusts no local caller: a paired device's token instead. The Mac app starts a worker it adds over SSH this way. A server started by hand needs the variable for a Mac to control it ([running the daemon](../guides/running-the-daemon.md#3-run-it)).

This route and the approval refuse every request with an `Origin` header, the app's own web view included. Send both from native code. Sending the same key again succeeds, and another key gets `signing_key_registered`. After that, a new key needs a `replace_key` request signed by the current one. From then on an approval by the old key is refused with `signing_key_unknown`, even one already on its way. Without a registered key every request is refused with `signing_key_missing`.

The app does this at its first start, and again whenever it connects to a local daemon:

1. Read `signingKey` from `GET /api/credentials/status`.
2. If it is null, register the app's own key with the app token and read the answer's `signingKey`.
3. Compare `signingKey.keyId` with the id of the app's own key. If they differ, sign nothing. For this Mac or a server, show that another key controls it and how to reset that, and offer no credential screens. Another Mac approves its own requests: list what it has, name it as the place to approve, and offer no reset.

### App token

The app token is HMAC-SHA256 in lowercase hex. The key is the UTF-8 bytes of the daemon's auth secret and the message is `mainframe-local-credential-key-v1`. In Rust it is `local_credential_token` in `mainframe-runtime`.

Native code gets the secret where the voice token's comes from: the `authSecret` field of `config.json` in `MAINFRAME_DATA_DIR` or `~/.mainframe`, also when its `dataDir` names another folder. The desktop shell finds it in `daemon_place.rs`, by the daemon's own rule. The daemon writes it before it answers. If the daemon runs with a non-empty `AUTH_TOKEN_SECRET` in its environment, which includes what the login shell's profile exports, that is the secret instead: it wins over `config.json`, whose `authSecret` may then be missing or another one. Compute the token in native code and keep it out of the web view. There is no Tauri command for it, because the caller is native.

For the secret `example-auth-secret-of-at-least-32-chars` the token is:

```text
4d22c1a447511b0bdb6451cb255b7e93962b92a89344c5e4769f5988ba4c467f
```

### Recovery

If the private key is lost, or step 3 finds a key nobody knows, the API offers no way back. The user needs access to the daemon's data directory:

1. Quit Mainframe.
2. If another program may have made the app's key, delete the entry `ro.qlan.mainframe.credential-approval` in Keychain Access, in the login keychain. The app makes a new key when it starts. Other workers still obey the old key, so do the steps below on each of them too.
3. Create an empty file named `reset-credential-signing-key` in the data directory, `~/.mainframe` by default.
4. Start Mainframe. The daemon removes the file, forgets the key and every grant, and the app registers its own.

On a worker added over SSH there is no app to quit. Its data directory is `~/.mainframe-personal-worker/data`. Create the file there and then run `systemctl --user restart mainframe-personal-worker-daemon` on that computer, which stops every agent working on it. Without systemd, restart the computer and connect to it again. The settings page shows these steps for such a worker.

Credentials stay with their values, hosts and access. Approve the grants again. If the unknown key may have approved something, review the credentials first.

## In the Mac app

The code is in `packages/app-tauri/src-tauri/src/credential_approval`, the page of its window in `packages/ui/src/approval`.

- The private key is in the login keychain under the service `ro.qlan.mainframe.credential-approval`. Debug and QA builds use another entry, so they never touch the released app's key.
- The main window can say which request to open, by worker and request id, and ask whether this Mac's key controls a worker. While one waits in the window, asking for another brings that window to the front and answers `already_open`. Once its time is up, the next request takes its place. The main window cannot see the token or the key, sign or approve. Only the window `credential-approval` may call the commands that do, through its own capability file.
- The app fetches the request itself, and again right before it signs. A different worker, key or field ends it without a signature.
- The app remembers the worker id each paired entry gave first, in `credential-workers.json` in the data directory. It refuses with `other_worker` an id that changed or belongs to another entry, so a worker cannot show another one's request as its own. Pairing an entry again lets its id change once. The old id stays with that entry and is refused everywhere else, because that worker may still obey this Mac's key. The ids of a removed entry stay taken too, and only a new entry for the same address can use them.
- So a computer can approve only under the address it was first paired with, also after that entry was removed. The app has no way to confirm that a new address is the same computer. If the old address is gone, quit Mainframe and delete `credential-workers.json`. The app then forgets all ids and trusts the next one each entry gives, so check first that every paired worker is yours.
- A worker reached over SSH or HTTPS can be approved for. One paired over plain HTTP cannot. A worker without strict auth takes its first key only from the app on that computer. If it is a Mac, its changes are approved there. A server without strict auth has no such app, so nothing can be approved for it until it is added over SSH or started with `MAINFRAME_STRICT_AUTH=1`. The settings page tells the two apart by `plaintextAllowed`. A request from such a Mac says “Approve this on” with its name in place of **Review**, and **Needs you** opens its chat.
- A waiting request shows as a notification and stays under **Needs you** until it is decided. A project's page lists only the grants asked for that project.
- A chat whose agent waits for a grant has `displayStatus: waiting`, like at a permission prompt. It counts under **Needs you**, in the lists of other workers and as unread, and its parent shows it for a side chat or a delegated task. A new request also sends a push to the phone and a `chat.notification` of the kind `attention_request`, which the desktop shows as a system banner. Both obey the notification setting for permissions, and name neither the credential nor the host. A decision, the expiry, or a new grant that covers the request ends the wait. So does stopping, archiving, deleting or moving the chat, or removing its project, its bot or the credential. When the agent's process crashes, its requests end too. Keys a program reads are still asked for then. Approving is possible only in Mainframe on the Mac, and the texts say so.
- On Linux and Windows the app has no approval window yet. Settings lists credentials there and can remove them, decline requests and take grants away.

## Canonical bytes

The signature is Ed25519 over the bytes below, in standard base64 with padding. Build them from the fields on screen.

Update the Mac app and daemon together. A v3 and a v4 peer cannot verify each other’s approvals. There is no fallback.

Write 28 fields in this order. Each is its length in bytes as an unsigned 32-bit big-endian number, followed by its UTF-8 bytes. There is no separator and nothing after the last field. A field that does not apply is empty: length 0, no bytes. Do not normalize or trim any text.

| # | Field | Content |
|---|---|---|
| 1 | domain | `mainframe.credential.approval.v4` |
| 2 | request | `id` |
| 3 | nonce | `nonce`, as the 64 characters received |
| 4 | expiry | `expiresAt`, in decimal digits |
| 5 | worker | `workerId` |
| 6 | action | `action` |
| 7 | credential id | `credential.id` |
| 8 | name | `credential.name` |
| 9 | previous name | `credential.previousName` |
| 10 | purpose | `credential.purpose` |
| 11 | hosts | `credential.hosts` in the order received, joined with one line feed (0x0A) |
| 12 | access | `credential.access` |
| 13 | value | empty for `none`, `held` for `held`, or `sha256:` and the lowercase hex SHA-256 of the value's UTF-8 bytes for `with_approval` |
| 14 | storage | `storage` |
| 15 | sending device id | `valueFrom.deviceId` |
| 16 | sending device name | `valueFrom.deviceName` |
| 17 | grantee kind | `grant.grantee.kind` |
| 18 | grantee id | `grant.grantee.id` |
| 19 | grantee name | `grant.granteeName` |
| 20 | project id | `grant.projectId` |
| 21 | project name | `grant.projectName` |
| 22 | granted access | `grant.access` |
| 23 | duration | `grant.duration` |
| 24 | chat | `grant.chatId` |
| 25 | delegated chat | `delegated` when `grant.delegated` is true, otherwise empty |
| 26 | new key | `newPublicKey` |
| 27 | preview | `grant.send` or empty |
| 28 | scope | `every_session` when `everySession` is true, otherwise empty |

The digest in field 13 is never sent. The daemon computes it from the value it received.

### Test vector

The private key seed is the 32 bytes `00 01 02 … 1f`. It is public, so never use it.

- `publicKey`: `A6EHv/POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg=`
- `keyId`: `56475aa75463474c0285df5dbf2bcab73da651358839e9b77481b2eab107708c`

Both implementations read the [shared v4 test vectors](credential-approval-v4.json). Each has the canonical bytes in hex and an Ed25519 signature in base64. They cover creation with `example-value`, a delegated bot grant, a rename, a held replacement value and both answers to the same agent request. The last two use `GET https://api.example.com/items?key=***` as the preview. Only field 28 differs.

## The agent tools

Every chat has them on the `mainframe` MCP server, except a shared bot's: other project members talk to that one, and it cannot receive a grant yet. The CLIs run its tools without a prompt, so the approval comes from this store instead.

`credential_list` answers the name, hosts and access of every agent credential, and in `approved` what this chat may already do.

`credential_request` makes one HTTPS request:

| Argument | Meaning |
|---|---|
| `credential`, `url` | The name, and the full address. |
| `method` | `GET` (default), `HEAD`, `POST`, `PUT`, `PATCH` or `DELETE`. In plan mode only the first two. |
| `headers`, `body` | Text. The body is for the methods that write. |
| `auth` | Where the value goes. `{"type": "bearer"}` is the default. `{"type": "basic", "username"?}` sends the value as the password, or as the whole pair without `username`. `{"type": "header", "name", "prefix"?}` uses another header. |
| `timeoutMs` | How long to wait for an approval, 10 minutes by default. |

**Approval.** Without a matching grant the daemon asks for one use by the chat’s bot or project, with the access the method needs. It keeps a digest of the method, full normalized URL, headers, body and authentication options with the request. This digest stays on the worker. A different payload needs its own approval, even when both previews look alike. A call that is declined sends nothing, also when its agent repeats it after a wider approval. The agent hears that once.

The call waits up to 20 seconds. A `waiting_for_approval` reply includes `remainingMs` and means nothing was sent. Retry the same call to use a late approval. A decline returns `credential_refused`, and expiry returns `approval_expired`. Every call that waited for the request hears the end, also one that returned `waiting_for_approval` and is made again. A further attempt asks again. Each chat can have five requests waiting. The next one gets `too_many_requests` until one is answered or expires. A signed every-session approval also settles pending requests it covers in other chats.

**Where the request goes.** Only to a public address. The daemon refuses a private, local or reserved one, also when a public name points to it, and connects to the address it checked. That holds even if the user put a private address among the hosts. It uses no proxy. A redirect is not followed: the agent gets the status and the `location`, and the next hop is a new call with all checks.

**What the agent cannot set.** The header that carries the value, `Authorization`, `Host` and the other connection headers, `Range` and `Accept-Encoding`, which could split or hide an echoed value, and the headers that turn a `GET` into another method.

**What comes back.** The status, the headers without cookies, and up to about 14 KB of the body. The whole request has 30 seconds. The value is replaced by `[credential removed]` in headers and body: as it is and in percent, form, JSON, HTML, hex and Base64 encoding, also when it is broken into lines. The token of a Basic header counts as the value. A body or header that has the value under several of these encodings, or that is encoded more than eight times, is replaced as a whole by a text that says so. A body that is compressed or not plain text is left out.

A server can still return the value in a form nobody recognizes. The approved hosts are trusted not to. Known ones are:

- backwards, in pieces, or with other characters between its letters
- an encoding inside Base64 or hex, such as Base64 of a JSON text that escapes a character of the value
- compressed or encrypted text that is written as Base64 or hex, and other alphabets such as Base32 or quoted-printable
- hex with separators other than spaces and colons, such as `0x73, 0x6b`
- letters outside ASCII in the other case, by their HTML name (`&ntilde;`), as `\u{f1}`, or in a character set other than UTF-8 and Latin-1
- numeric HTML entities with more than four leading zeros, in an answer that was cut
- a value with backslashes, `%` or `&` of its own, under several encodings: most are found, not all
- pieces of a very short value: Base64 and hex of fewer than six characters are recognized only as the whole token of a Basic header

An agent can also guess. It sees whether a text was removed, so if a server repeats what the agent sends, the agent can try values until one is replaced. That finds a value of a few characters and no longer one. Use generated keys, not short passwords.

**A refused value.** An answer of 401 tells the agent to say so and end its turn. The desktop app then offers to replace the value through the normal `replace_value` approval, and afterwards calls `POST /api/credentials/{id}/retry/{chat}`. The daemon sends the idle chat one message that asks for one more attempt. Nothing retries by itself after that: a second refusal needs the person again.

The log has the chat, the credential's name, the host, the method and the status. It never has the path, the query, the headers or the body.

## Keys a program reads

`env_key_request {name}` is for a key that tests or a server read from their environment. It returns at once with `asked`, and the agent ends its turn. The person types the key into one field above the message box, on the Mac or the phone. The field also shows in the session that delegated the task or asked the bot. A delegated task stays open until the turn after the answer. An automation step is refused, because its run would not wait.

| Route | Answer |
|---|---|
| `GET /api/env-keys?chatId=` | `EnvKeyRequest[]`: `{id, chatId, name, git}` |
| `POST /api/env-keys/{id}` with `{value}` | Writes the key, then sends the agent on. Needs loopback or HTTPS. |
| `DELETE /api/env-keys/{id}` | Sends the agent on without the key. |

The daemon writes only `.env.local` in the folder the session works in, resolved as for its agent. It refuses a file that Git tracks. If no rule ignores the file, it adds one to `.git/info/exclude` and checks again. It refuses a link or anything else that isn't an ordinary file, keeps the other lines byte for byte and makes the file readable by its owner only. No answer, error, log line or message has the value or the file's content. The message to the agent says only that the key is there.

This is weaker than a stored credential: every program and agent that runs as the same user can open the file, and the card says so. The requests live in memory. After a restart the agent has to ask again. A message the person sends in the session ends its requests too, without a word to the agent about them.

Both answers take the request off the list before the agent hears of them. The session counts as waiting until it was told. If it can't be told, they fail with `agent_not_told` (409), whose text says that the key is saved and that the person has to tell the agent to go on. Clients then drop the card. After any other refusal of a key the request still waits.

## Using a value inside the daemon

`CredentialService::resolve(Lookup)` in `packages/core-rs/crates/mainframe-server/src/credentials/` is the only way to an agent value. The tools use it through `resolve_in`, which reads the bot and the project of a chat from the database, and send through `credential_http`. The caller passes the credential's id or name, the chat, its bot, its project, the full URL and the method. It gets a `SecretValue`, which prints as `[redacted]` and is wiped on drop, or a `Refusal`:

| Refusal | Meaning |
|---|---|
| `Missing` | There is no agent credential of that name, or its value is gone. |
| `WrongHost` | The URL is not HTTPS, or its host and port are not on the list. |
| `ReadOnly` | The credential does not cover the method. |
| `NoGrant` | This caller cannot be granted anything: an unknown chat, a chat that is not the claimed bot's or project's, or no registered key. |
| `NeedsApproval` | No grant covers the method. A person has to approve one. Ask with `ask`, or `ask_in` for a chat. |
| `Locked` | The keychain is locked. |
| `Unavailable` | The keychain or the database failed. |

Rules for callers:

- Take the bot and the project from what is stored about the chat, never from the agent's arguments.
- Resolve right before each request. Do not store the value.
- Pass the exact URL the request goes to, and send the value only there. Do not follow a redirect with it. Resolve again for each hop.
- A `once` grant is used up when the value is handed out, even if the request then fails.
- Remove the value from response bodies and errors before an agent sees them.

`voice_key(url)` returns the voice key under the same address rule. A Live session keeps the key it was started with in memory until it ends, because ending it needs that key. `usable_in(chat)` lists only what agents may know about.

## Voice key

The OpenAI key for voice is the one credential with the purpose `voice`. There is no way to set it without a signature. `/api/voice` only says whether there is one and deletes it, and takes the voice app token or a remote device's token as before:

| Route | Answer |
|---|---|
| `GET /api/voice/status` | `hasKey` is true while the credential exists, also while the keychain is locked. |
| `DELETE /api/voice/key` | Deletes the credential and ends the running session. Without a key it succeeds too. While the keychain is locked the session ends, the key stays and the answer is `voice_key_locked`. |

`DELETE /api/credentials/{id}` on the voice credential also ends the session.

To set it, send this change to `POST /api/credentials/requests`:

```json
{
  "action": "create",
  "name": "OpenAI voice",
  "purpose": "voice",
  "hosts": ["api.openai.com"],
  "access": "read_write"
}
```

- From the Mac, send no `value`. The request says `with_approval`, and the native window asks for the key.
- From a paired phone, send the key as `value` with the device token over HTTPS. The request says `held`, and the Mac approves it without seeing the key.
- If there already is one, `create` is refused with `voice_key_exists`. Find it in `GET /api/credentials` by its purpose and send `replace_value` with its id.

A voice key has 20 to 512 printable ASCII characters. Anything else is `invalid_value`. With another host than `api.openai.com`, voice answers `voice_key_wrong_host`. A project worker offers no voice and refuses to create the credential with `voice_not_offered`.

## Routes

These are the exact shapes for the Mac app and the credentials page. The TypeScript types are in `packages/types/src/credential.ts`, the calls in `packages/client-core/src/api/credentials.ts`. The two native-only calls, registering a key and approving, are not among them.

An answer is `{"success": true, "data": …}`, without `data` where the table says none. A refusal is `{"success": false, "code": "…", "error": "…"}`. Branch on `code`; the text may change.

Besides [the checks every route has](../API-REFERENCE.md#authentication), which answer without a `code`, `/api/credentials` has one of its own. An `Origin` header, if there is one, has to be [one of our own pages](../API-REFERENCE.md#authentication), such as `tauri://localhost`. Here the address the request was sent to doesn't count. A native client sends none. Registering a key and approving refuse any `Origin`. Otherwise: `origin_not_allowed`.

| Route | Body | `data` |
|---|---|---|
| `GET /api/credentials` | | `Credential[]` |
| `GET /api/credentials/status` | | `CredentialStatus` |
| `PUT /api/credentials/plaintext` | `{accepted: boolean}` | `CredentialStatus` |
| `POST /api/credentials/key` | `{publicKey: string}`, with the app token, or a device's on a strict worker | `CredentialStatus` |
| `GET /api/credentials/requests` | | `CredentialRequest[]`, the waiting ones |
| `POST /api/credentials/requests` | `{change: CredentialChange, value?: string}`; `value` with a device token only | `CredentialRequest` |
| `GET /api/credentials/requests/{id}` | | `CredentialRequest` |
| `DELETE /api/credentials/requests/{id}` | | none; declines |
| `POST /api/credentials/requests/{id}/approve` | `{keyId: string, signature: string, everySession?: boolean, value?: string}` | `{credential: Credential \| null, grant: CredentialGrant \| null}` |
| `DELETE /api/credentials/{id}` | | none |
| `GET /api/credentials/{id}/grants` | | `CredentialGrant[]` |
| `DELETE /api/credentials/{id}/grants/{grant}` | | none |

There is no route that renames without a signature. Use a `rename` request.

```ts
type Purpose = 'agent' | 'automation' | 'voice';
type Access = 'read' | 'read_write';
type Duration = 'once' | 'chat' | 'always';
type RequestedGrantee = { kind: 'project' | 'bot'; id: string };
type Grantee = RequestedGrantee | { kind: 'every_session'; id: string };

interface Credential {
  id: string;
  name: string;
  purpose: Purpose;
  hosts: string[];
  access: Access;
  storedIn: 'keychain' | 'plaintext';
  createdAt: string; // ISO 8601, like the other two
  updatedAt: string;
  lastUsedAt: string | null;
}

interface CredentialStatus {
  workerId: string;
  storage: 'keychain' | 'locked' | 'unavailable' | 'plaintext';
  plaintextAllowed: boolean;
  plaintextEntries: number;
  signingKey: { keyId: string; registeredAt: string } | null;
}

type CredentialChange =
  | { action: 'create'; name: string; purpose: 'agent' | 'voice'; hosts: string[]; access: Access }
  | { action: 'rename'; credentialId: string; name: string }
  | { action: 'replace_value'; credentialId: string }
  | { action: 'change_rules'; credentialId: string; hosts: string[]; access: Access }
  | { action: 'grant'; credentialId: string; grantee: RequestedGrantee; access: Access; duration: Duration; chatId?: string }
  | { action: 'replace_key'; publicKey: string };

interface CredentialRequest {
  id: string;
  nonce: string;
  createdAt: number; // epoch milliseconds, not signed
  expiresAt: number; // epoch milliseconds
  workerId: string;
  action: CredentialChange['action'];
  credential: {
    id: string;
    name: string;
    previousName: string | null; // rename only
    purpose: Purpose;
    hosts: string[];
    access: Access;
  } | null; // null for replace_key
  value: 'none' | 'held' | 'with_approval';
  valueFrom: { deviceId: string; deviceName: string } | null; // set for held
  storage: 'keychain' | 'plaintext' | null; // set for create and replace_value
  grant: {
    grantee: RequestedGrantee;
    granteeName: string;
    projectId: string;
    projectName: string;
    access: Access;
    duration: Duration;
    chatId: string | null;
    delegated: boolean;
    send: string | null;
  } | null; // set for grant
  newPublicKey: string | null; // set for replace_key
}

interface CredentialGrant {
  id: string;
  credentialId: string;
  grantee: Grantee;
  access: Access;
  duration: Duration;
  chatId: string | null;
  createdAt: string;
}
```

| Code | Status |
|---|---|
| `invalid_body`, `invalid_name`, `invalid_hosts`, `invalid_value`, `invalid_grant`, `invalid_key`, `value_missing`, `value_unexpected` | 400 |
| `app_token_required`, `device_token_required`, `voice_not_offered`, `origin_not_allowed`, `insecure_transport`, `signature_missing`, `signature_invalid`, `signing_key_unknown` | 403 |
| `credential_not_found`, `grant_not_found`, `request_not_found` | 404 |
| `signing_key_missing`, `signing_key_registered`, `plaintext_not_accepted`, `plaintext_unsupported`, `keychain_present`, `name_taken`, `voice_key_exists`, `automation_managed`, `request_used`, `request_stale` | 409 |
| `request_expired` | 410 |
| `too_many_requests` | 429 |
| `storage_failed` | 500 |
| `keychain_locked`, `keychain_unavailable`, `keychain_delete_failed`, `credentials_unavailable` | 503 |

`plaintext_not_accepted`, `keychain_locked`, `keychain_unavailable`, `keychain_delete_failed` and `storage_failed` also come from `/api/automation-credentials/{label}`, the GitHub sign-in poll and the routes that read or register a webhook. On `plaintext_not_accepted`, offer to accept the file and repeat the call. The detail behind `storage_failed` goes to the log.
