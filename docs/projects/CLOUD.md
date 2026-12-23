# Cloud contracts

Run Mainframe Cloud as a separate service. Do not mount these routes on worker daemons or expose a worker token to Cloud. The daemon continues to work without a Cloud account.

## Deploy Cloud

Run one `mainframe-cloud` process behind an HTTPS reverse proxy. The process binds to IPv4 loopback. Keep SQLite and its WAL files on persistent storage. Pending device sign-ins and live connections stay in memory, so a restart interrupts them. Issued sessions and project records survive.

| Service variable | What to set |
| --- | --- |
| `MAINFRAME_CLOUD_DATABASE` | Path to the writable Cloud SQLite file in the service data directory |
| `MAINFRAME_CLOUD_PORT` | Loopback port for the public proxy |
| `MAINFRAME_CLOUD_ORIGINS` | Comma-separated list of exact desktop webview origins allowed by CORS, including scheme and any port. Wildcards and `null` are rejected. |
| `MAINFRAME_CLOUD_GITHUB_CLIENT_ID` | Client ID from the OAuth app below |
| `MAINFRAME_CLOUD_QUEUE_PORT` | Optional second loopback port for private worker queue checks. Keep it off the public proxy. |

Set `VITE_MAINFRAME_CLOUD_URL` for desktop builds and `EXPO_PUBLIC_MAINFRAME_CLOUD_URL` for mobile builds to the public HTTPS origin without a path. Allow outbound HTTPS from Cloud to `github.com` and `api.github.com`. Keep authorization headers, request bodies and response bodies out of logs. Rate-limit public sign-in requests at the proxy.

### Register the GitHub OAuth app

1. In GitHub, open **Settings → Developer settings → OAuth Apps → New OAuth App**. For a first app the button says **Register a new application**. See [GitHub's registration instructions](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app).
2. Enter **Mainframe Cloud** as the application name and the public product website as the homepage URL. For **Authorization callback URL**, enter the public HTTPS Cloud origin followed by `/oauth/github/callback`. Use a domain you control. GitHub requires this field at registration. Device sign-in never redirects there, so leave that path unhandled.
3. Check **Enable Device Flow** and keep expiring access tokens enabled if offered. Click **Register application**. Copy the Client ID into the service variable above and restart Cloud. Skip client secret generation.
4. Cloud omits `scope`. [GitHub's default access](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps) covers public profile information. Cloud uses the grant once to read `GET /user`, discards the GitHub credentials and identifies the account by `github` plus the numeric user ID. The profile name or login is for display only.

### Sign in and renew a session

Use `createCloudAuthApi` from client-core. Use a transport without a bearer token for device authorization, polling and refresh. See [GitHub's device flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#device-flow).

1. POST `/v1/auth/device`. Show `userCode` and open `verificationUri` in the system browser. Keep the opaque Cloud `deviceCode` private.
2. Wait `interval` seconds, then POST `/v1/auth/token` with `{deviceCode}`. Repeat after `authorization_pending`. Add five seconds to the interval on `slow_down`. Stop on cancellation, `access_denied`, `expired_token` or after `expiresIn` seconds. Provider failures return 503 and leave existing Cloud sessions intact. After a 503 or a dropped connection, keep polling with the same `deviceCode` until it expires. A poll sent while another one is running returns `authorization_pending`. After a dropped connection this can last 25 seconds.
3. Success returns `{accessToken,refreshToken,expiresIn,refreshExpiresIn}`. Lifetimes are in seconds. Send the access token as a bearer token for member requests. Keep it in memory. Store the refresh token in the system keychain or mobile secure storage.
4. Before access expires, POST `/v1/auth/refresh` with `{refreshToken}`. Serialize refreshes per device and replace both credentials together. Access lasts up to 15 minutes. Rotation preserves the original 90-day deadline. Replaying a spent refresh token revokes that device's session, including its newest credentials. If a response was lost, sign in again.
5. With a valid access token, POST `/v1/auth/sign-out` for this device or `/v1/auth/sign-out-everywhere` for the whole account. Clear local credentials and abort that account's requests. Personal worker pairings stay independent.

Cloud stores hashes of session secrets. Each member request checks SQLite and receives its identity from service middleware. Worker and bot ticket checks also require the issuing session to remain live. Existing sessions work during GitHub outages. Revoking the GitHub grant alone does not end a Cloud session.

## Requests

JSON uses camelCase. Success returns `{data: T}`. Errors return `{error: string, code: string}` with the corresponding HTTP status. Lists return arrays in data. Use opaque IDs. Dates are UTC ISO strings.

- GET /v1/me returns a Member profile, without membershipId or role. GET /v1/projects lists joined projects. POST /v1/projects accepts `{id,name}` and returns Project. Preserve the local ID. Repeating the operation as owner returns the existing project. No file paths or account data in this request.
- GET /v1/projects/{id} returns Project. GET /v1/projects/{id}/members returns Member[].
- GET /v1/projects/{id}/coordinator returns `{name,revision}`. The owner sends PUT with `{name,revision}` using the last revision they read. A stale revision returns 409. Each replacement increments the revision, even if the name stays the same. Every member sees both fields in project and workspace reads.
- DELETE /v1/projects/{id}/members/{membershipId} removes a member or allows them to leave. POST /v1/projects/{id}/transfer accepts `{membershipId}` and returns Project. Only the owner can DELETE /v1/projects/{id}. A removed or deleted project must disappear from the caller’s accessible set immediately.
- GET and POST /v1/projects/{id}/issues list or create a project issue. Creation accepts `{title, description?, assigneeId?, requestId}`. GET and PATCH /v1/projects/{id}/issues/{issueId} read or update. PATCH accepts `{revision, title?, description?, status?, assigneeId?}`. Omission preserves an assignee, null clears it. GET and POST under /comments list or append `{body,requestId}`. Only active members may use issues. Reject stale edits with 409. Removing a member clears unfinished assignments in that transaction. Finished issues keep their former assignee until reopened.

Cloud retires deleted project IDs so old URLs cannot open a different project.

## Response shapes

```ts
type Profile = {id:string, name:string}
type Member = Profile & {membershipId:string,role:'owner'|'member'}
type Project = {id:string,name:string,role:'owner'|'member',membershipId:string,
  coordinatorName:string|null,coordinatorRevision:number}
type Invitation = {id:string,projectId:string,projectName:string,inviterName:string,expiresAt:string,inviter:Peer,proof:string}
type Peer = {userId:string,membershipId:string,publicKey:string}
type Issue = {id:string,projectId:string,title:string,description:string,status:'open'|'in_progress'|'done',
  authorId:string,assigneeId:string|null,revision:number,createdAt:string,updatedAt:string}
type Comment = {id:string,issueId:string,authorId:string,body:string,createdAt:string}
```

Author and assignee IDs are membership IDs. Preserve historical attribution. Every admission gets a new membership ID. Bind individual grants to that ID. A reconnect grants no new access by itself. Use worker-local IDs independently for sessions. A membership grants no access to the owner's worker.

## Invitation links

Create the desktop client with `createCloudApi(transport, relayDevice)`. The owner calls `invite(projectId)`. The link it returns is `mainframe://invite#<secret>.<local secret>`. Copy it directly to the intended person through a channel you trust. The first person who opens it can redeem it once within seven days, and both devices then trust each other without a prompt.

The part after the dot is 32 random bytes from the inviter's daemon. The client removes it before every Cloud request. Each device proves its own values with HMAC-SHA256 under a key derived from that secret with HKDF-SHA256. The inviter's proof covers the project ID and the inviter's user ID, membership ID and public key. The invitee's proof covers those and the invitee's own three values.

1. `invite` sends `{publicKey,proof}` to POST `/v1/projects/{id}/invitations`. Cloud stores a hash of its half of the link, the key and the proof. The inviter's daemon keeps the local secret for 30 days, until one device is proven or until `revoke` drops it.
2. POST `/v1/invitations/preview` with `{link}` returns the invitation plus `invitee: {userId,membershipId}`. That membership is reserved for this account and starts only on acceptance.
3. `accept` gives the proof to the invitee's daemon. It refuses a link whose inviter values changed. Otherwise it trusts the inviter and returns its own proof. The client sends `{link,publicKey,proof}` to POST `/v1/invitations/accept`.
4. Cloud attaches the invitee's proof to later grants between the two members as `introduction`. The inviter's daemon checks it on the first stream or transfer, trusts that device and deletes the secret.

The proof works on the daemon that created the invitation. A share served by another worker, and any later device of either person, needs the [comparison code](#confirm-a-device). POST `/v1/invitations/decline` takes `{link}`.

GET `/v1/projects/{id}/invitations` lists pending invitations without links. DELETE `/v1/projects/{id}/invitations/{invitationId}` withdraws one. The service limits preview, accept and decline to 20 attempts per account per minute.

Only the accepting membership can repeat acceptance. Leaving and rejoining never restores access through a used link. When the owner removes someone, every pending link in the project is revoked. When someone leaves, only the links they created are revoked. A link created before the caller’s last membership in that project ended returns 410 `membership_ended`. The owner can create a new link to invite them back.

Cloud schema 12 removed email invitations, 13 added sessions and 14 added hand-off expiry. Schema 15 adds device keys. Schema 16 adds the proofs and revokes pending links. Send those invitations again.

## Hand-offs between members

Use `createCloudHandoffsApi` with a project ID. POST `/v1/projects/{id}/handoffs` with `{sourceId,recipientId,title,requestId}`. Use a stable opaque reference that only the source worker can resolve and a recipient membership ID. Keep transcripts, credentials, paths and Git changes on the workers. Retrying the same request returns the existing offer. Each sender can have one open offer per source.

GET the same path to list offers sent or received by this membership. The recipient can POST to `/{offerId}/accept` or `/{offerId}/decline` under that path. The sender can POST to `/{offerId}/withdraw` before or after acceptance. Withdrawing an accepted offer closes a running transfer. After a transfer the recipient POSTs to `/{offerId}/complete`, which frees the chat for another offer. The first of two conflicting decisions wins and the other returns 409. Pending offers expire after seven days. Removing either participant withdraws pending and accepted offers in the same transaction.

An offline worker leaves the offer in place. Check both workers before accepting. An accepted offer waits for transfer, and Cloud never starts an agent. The worker flow owns the review, staging, completion and first message. The channel only transports bytes.

### Worker API for a hand-off

Both workers must be online. Each loads its own `mainframe_branch_channel::Device::load(data_dir)`. Use the signed-in member transport to make the following requests under `/v1/projects/{id}/handoffs/{offerId}`. Give the worker its one-use grant. Keep account tokens on the signed-in device.

1. After acceptance the owner polls POST `/source` with the source worker's `{publicKey}`. The first poll binds that key to the accepted offer. The response is a list of waiting grants.
2. The recipient sends POST `/relay` with the destination worker's `{publicKey}` and passes the resulting `Grant` to that worker. Retry `source_offline` when the source has registered.
3. On both ends compare the grant with the accepted offer. Check kind `handoff`, project ID, resource ID (offer ID), source ID, revision (the exact `decidedAt` string), owner and recipient memberships. Connect with `device.connect(configured_origin, &grant, Side::Viewer)` on the destination and `Side::Owner` on the source. Either side may connect first. Never take the origin from a grant.
4. An `Unverified` or `WaitingForOwner` error means a person has to [compare the code](#confirm-a-device). A source gets `Refused` when the recipient has to confirm it. The transfer never starts before both devices trust each other.
5. Call `channel.send_transfer(reader, size)` with a finite async reader and exact byte length. Call `channel.receive_transfer(&mut temporary_file)` on the destination. The maximum is 50,000,000 bytes. The sender waits for an encrypted acknowledgement every 192 KiB. Success confirms a flushed write. The worker must still verify, review and apply the bundle.
6. Call `complete` before the imported chat becomes usable. A 409 means the owner took it back, so discard the import.
7. On failure discard the partial output, request fresh grants for the same accepted offer and restart at byte zero. Keep the source until the destination commits the move. A lost acknowledgement can require another transfer. Deduplicate completion by offer ID.

## Resource limits

- A viewer can open four connections per share or offer, up to 32 across projects. An owner can serve 64. Both counts include connections in either role. Each share or offer allows 64, each project 256 and the service 4,096. Pending streams count too. Each account can register 64 public keys.
- A share stream may carry 8 MiB at once and then 2 MiB per second. Cloud slows it down above that. A hand-off stream closes after 51,000,000 bytes in both directions together.
- Each project can register 32 active workers. Worker tickets allow 32 per workspace. Shared bot tickets allow 32 per membership per bot. Each ticket pool separately allows 64 per account, 512 per project and 16,384 across the service. A full pool returns 429.

## Desktop refresh

GET `/v1/workspace` reads the verified member’s projects and shared issues in one transaction. The desktop refreshes after a change, on focus, on reconnect and every 15 seconds while visible. A failed refresh hides shared content until access can be checked again. When Cloud can't be reached, the last known project and member names stay readable, marked as offline, and nothing can change. That saved copy never grants access, and sign-out deletes it.

The desktop keeps its session in the system keychain, so a restart stays signed in, with or without a connection. A refresh replaces both tokens, so the desktop stores both and its windows share them. A Web Lock serializes refreshes across windows and a file lock across running copies of the app, and a window that waited uses the session the other one stored. If the keychain can’t be read, the desktop reports that and keeps what is saved. Only a 401 from the refresh ends a session. Sign-out aborts the account’s requests. No personal todo or session is sent to this endpoint.

### What is new for a member

The same request also answers "what did teammates share with me since X" for every joined project at once. Call `createCloudWorkspaceApi(transport).update({revision, since})` in client-core. It sends GET `/v1/workspace?revision=<revision>&since=<cursor>`. Both parameters are optional.

```ts
type Update = {revision:string, noticesCursor:number} & ({unchanged:true} | {projects:Project[], issues:Issue[], notices:Notice[]})
type Notice = {id:number, kind:'session'|'artifact'|'chat', projectId:string, itemId:string,
  from:{membershipId:string,name:string}, createdAt:string}
```

- **Polling.** Send the `revision` of the snapshot you hold. While nothing in it changed and you have read every notice, the answer is `unchanged` and Cloud reads no issues.
- **Notices.** Send the last `noticesCursor` as `since` and store the new one for that account on the device. Without `since` there are no notices, so a new device starts with the current cursor and no backlog. Up to 100 arrive at once, oldest first. The next request continues from the returned cursor.
- **When one is created.** `session`: someone shared a session with you or added you to its audience. `artifact`: someone published the first version of an artifact in your project. `chat`: someone offered you a chat. `itemId` is the share, artifact or offer.
- **What is left out.** Titles and content never appear. Neither does your own work, anything you can no longer open, and anything sent to a membership that has ended. Getting access to a project worker creates no notice for sessions shared there earlier.

Cloud schema 19 stores notices for 30 days.

## Instructions and knowledge

Cloud schema 5 adds project knowledge. The owner saves team instructions at `PUT /v1/projects/{id}/knowledge/instructions` with the revision they edited. A conflict keeps their text for review. Members read the latest instructions and entries at `GET /v1/projects/{id}/knowledge` and see edit history at `GET /v1/projects/{id}/knowledge/revisions`. Private coordinator preferences stay on the worker. Promoting a project does not publish its local instructions.

A member can add a single line of up to 500 characters at `POST /v1/projects/{id}/knowledge/entries`. The author or owner may delete it. Author identity and retry IDs belong to one membership. Rejoining creates a fresh membership and does not restore author privileges. The owner can still remove older entries. Keep private prompts, memory and draft contents out of this API.

## Worker access

[Connect a project worker](WORKERS.md) covers the route inventory, isolation, daemon settings and acceptance checks.

A grant belongs to one membership on one worker. Cloud issues a short-lived access ticket for an isolated workspace. The gateway checks it at admission and every 15 seconds during a long connection. Losing access disconnects the client and invalidates affected branch shares. A running turn continues. A queued prompt needs a current grant from the same epoch. Restoring a grant never revives old tickets or shares.

A shared bot runs in a separate environment with a copy of the template revision the owner reviewed. Every read or send checks a bot ticket against the current membership and worker grant. The public ingress for the dedicated worker must expose only the shared bot routes. A bot ticket never grants access to the private daemon. Keep transcripts on the worker. Use the membership ID to distinguish who can control a turn from who can follow it.

A direct mention sends the selected question to a separate consult. Show the audience before Send. Do not send private memory, attachments, earlier messages or a private draft to a shared specialist. A member can also open their own continuing conversation with that specialist.

## Live branch sharing

Each viewer opens a separate encrypted stream through Cloud. Configure the reverse proxy to pass WebSocket upgrades and the Authorization header on `/v1/relay` over HTTPS on port 443. Both devices connect outbound. A firewall that blocks WebSocket upgrades can still prevent sharing. No peer addresses, direct connections or inbound worker ports are required. The devices check Cloud's certificate with the operating system's trust settings, so a company root certificate installed there works. HTTP and SOCKS proxies are not supported for this connection.

The owner can close the publishing desktop while the source worker remains online. A viewer can import completed turns as a private session on their own worker. Ending the share clears the live view. A saved fork or anything already seen remains with the viewer.

### What Cloud can see and do

Cloud sees the participants, public keys, invitation proofs, project, audience, share or offer IDs, revision, offer title and timing. The HTTPS endpoint can see client addresses. The relay sees handshake packets, encrypted message lengths, traffic patterns and whether one device refused the other. It forwards ciphertext in memory and writes no stream data to SQLite. A database copy or relay recording alone provides no transcript or Git bundle. Other Cloud APIs still store the project data described above.

A stream opens only between two devices that each trust the exact user ID, membership ID and public key of the other. Cloud cannot add an entry to that set. It cannot read a stream by inventing a member, replacing a key or changing an ID, unless a person confirms the wrong device or Cloud also obtains a complete invitation link.

Cloud remains responsible for the following, and the encryption does not check it:

- **Names and membership.** Cloud supplies the name shown for each member and decides who belongs to a project. A code proves a key, not a name.
- **The audience.** A dishonest Cloud can send a request from any device the source worker already trusts, even if the owner did not select that member. The worker does not hold its own copy of the audience.
- **Availability.** Cloud can drop, delay or refuse streams, withhold a proof so that people must compare codes, and announce invented devices for confirmation. A worker keeps the newest 100 for seven days.

The two devices use `snow` with `Noise_KK_25519_ChaChaPoly_SHA256`. Each handshake binds the protocol version, connection ID, project, kind, share or offer, source, revision, both memberships, users and public keys. The local daemon keeps its identity, trusted devices and invitation secrets under its private data directory. It decrypts locally and streams validated session updates to the renderer over loopback. Browser storage never holds the private key.

GET `/v1/projects/{id}/members/{membershipId}/keys` lists a current member's registered public keys for project members. Listing a key there does not make any device trust it. Keys use unpadded base64url.

### Confirm a device

Each data directory has its own key, so a new laptop or a remote worker is a new device. A person can have several trusted ones. An unknown device never receives content. Both people get the same code and compare it over a call or in person. Never compare it through a channel Cloud controls.

The code has 60 decimal digits in 12 groups, taken from SHA-512 over both devices' user IDs, membership IDs and keys. Cloud could try to find one fake key for each side with matching codes. That is a collision search over about 199 bits, or around 2^99 attempts. A shorter code would make that search practical.

| Daemon route | Result |
| --- | --- |
| GET `/api/relay/unverified` | List of `{userId,membershipId,publicKey,role,projectId,sourceId,trusted,code,firstSeenAt}`. `role` is what that person is to this daemon, `viewer` or `owner`. `sourceId` is null for a hand-off. |
| POST `/api/relay/trust` | Trusts a listed device, given its `{userId,membershipId,publicKey}`. Any other device returns 404. |
| GET `/api/relay/trusted` | List of `{userId,membershipId,publicKey,trustedAt}`. A paired personal device may read it. A project worker answers only on its own computer. |
| POST `/api/relay/distrust` | Removes one device, given its `{userId,membershipId,publicKey}`, and returns `{removed}`. Works only on the same computer. `removed` is false if the device wasn't trusted. |
| POST `/api/relay/view` | 409 with `{error,reason,code,peer}` until both sides trust each other. `unverified` means confirm the owner here. `waiting-for-owner` means the owner has to confirm this device. |

A device that refuses closes its relay connection with code 4001 and sends nothing else. Cloud passes that on, so the other person sees the code no matter who refused first. An owner who already trusts the viewer gets an entry with `trusted: true`, which only shows the code. It disappears once the stream opens. While waiting for the owner, retry with `waitingRetryDelay`.

The keys a worker trusts live on that worker. Confirm a viewer on the daemon that serves the share. The routes for unverified devices, `trust` and `trusted` also work over a paired connection to a personal worker. A project worker lists only viewers of shares published from that workspace. All `/api/relay` routes reject an `Origin` other than the app's own and require `application/json` for POST. The rest work only from the same computer. Removing a device ends every stream to it at once, including a hand-off transfer. It then has to be confirmed again, and an invitation it hasn't used yet no longer proves it. Other devices of that person stay trusted. Removing the member ends their access in Cloud, and rejoining creates a new membership that needs new trust.

Only the person who started a shared bot turn can stop it or approve an ordinary tool request once. The shared session view never carries the arguments. The initiating member’s app fetches them separately for the pending request, with the same membership checks. Allow once remains disabled until the input is visible. A stale decision cannot authorize a later request. Other members, including the project owner, can only read the published transcript and see that the bot is waiting.

### Worker connection for one share

The author requests a credential with POST `/v1/projects/{id}/shares/{share_id}/source`. It belongs to one source. A new credential invalidates the old one. Cloud schema 8 stores only its digest. The worker uses POST `/v1/branch-source` with its ticket and source ID to poll (`action: pending` plus `publicKey`), verify a connection (`check` plus `connectionId`) or end the share (`end`). Ending revokes only the share the credential was issued for. Each call checks the original membership and the current share, including worker access. The credential cannot read the project, create shares or act as a member. The member API and worker callbacks share one set of temporary connections per service instance.

The viewer sends POST `/v1/projects/{id}/shares/{share_id}/relay` with `{publicKey}`. Each side presents its own one-use ticket as a bearer header on the WebSocket upgrade. Cloud checks both memberships, access, revision and source at admission and rechecks on database writes. Revocation cancels the forwarding task even during a blocked write. Pairing expires after 15 seconds. The relay uses 5-second pings, a 20-second peer timeout, a 30-second data timeout and a 10-second write deadline. It awaits each write before reading more, with 33 KiB messages, 8 KiB read buffers and 34 KiB write limits per socket. Kernel and proxy buffers are separate.

The viewer asks for `{revision,after}` using its last transcript revision and row count. The first request asks for all rows. The worker returns an encrypted four-byte length followed by chunks of up to 32 KiB. The viewer's daemon writes an empty line for each chunk of an unfinished update, so the app can tell a slow connection from a lost one. Zero means unchanged. Otherwise the JSON update carries `{revision,title,keep,rows}`. Keep the matching prefix and replace the rest, including any unfinished row that changed. Restart with an empty cursor on reconnect.

### Running a shared session

Set `MAINFRAME_BRANCH_CLOUD_URL` on a worker to the same trusted Cloud service used by the desktop. The worker can also use a build-time `VITE_MAINFRAME_CLOUD_URL`. Require HTTPS outside loopback tests. An unconfigured worker refuses to start sharing.

The owner reviews the worker's projection and chooses the audience. After creating the grant the desktop requests a credential from `POST /v1/projects/{id}/shares/{share}/source` and passes it to the worker with the reviewed revision. Cloud keeps only a digest. The worker verifies the grant and the revision before recording the binding. While the grant is active the worker refuses to move the session.

After a restart the worker reads its bindings and contacts `POST /v1/branch-source` to answer viewers. Each credential is limited to one share. The worker checks Cloud access and its own live source before each update. Stop sharing also sends DELETE `/api/projects/{localProject}/shared-views/{source}` to the active worker. If it holds the source it stops locally and retries the Cloud revocation even after a restart. Network failure hides the transcript. A definitive revocation removes the worker binding. The worker checks the reviewed history against the current conversation and refuses to stream a different history under an old grant. Before each poll it ends the share for everyone if the session was deleted or archived, its reviewed history changed, or it passed 5,000 rows or 2 MiB. It records that decision, keeps the binding until Cloud confirms the end, and retries after network or storage errors. Worker schema 65 keeps the binding when a project removal deletes the session.

### Forks after access ends

When a person loses access to a project, their client calls POST `/api/projects/{localProject}/private-forks/release` on that person's own worker, for the local project linked to the lost one. It returns `{releasedChatIds}`.

- Each private fork, archived or not, moves to "No project" with its side chat. History, title and provider session stay, and the fork keeps running in the folder it had.
- A running turn goes on. Repeating the call is safe and returns only what that call moved.
- The local project's other sessions stay in it, including sessions moved or handed over from another worker.
- A project worker returns 403. The worker can't tell by itself that access ended, because it holds no Cloud account.

### Whether a chat is shared

GET `/api/projects/{localProject}/branch-sources/{chat}/status` on the worker says how one chat is shared right now. It returns `{state,sourceId?,share?,checked}` with `share: {shareId,revision,audience,membershipIds?}`. A chat outside that project returns 404. The route accepts the same callers as the other sharing routes.

| `state` | Meaning |
| --- | --- |
| `none` | No share. |
| `live` | Teammates in the audience can follow it. |
| `stopped` | The share ended. It turns into `none` once Cloud has confirmed the end and the worker has dropped the binding. |

For a live share the worker asks Cloud once, with the share's own ticket and `action: describe` on `POST /v1/branch-source`. If Cloud can't answer, `checked` is false and `share` is what Cloud last said, or absent if it never answered. Worker schema 80 stores that answer.

## Checking a shared bot’s audience

The shared bot directory includes `workerName` and `audienceRevision`. Each message carries the reviewed revision. Cloud returns the worker’s current revision to the bot during its ticket check, including for a ticket issued before a membership change. A different revision returns 409 before the worker creates a chat or runs a provider. The client keeps the unsent text.

A shared bot answers one message at a time in a conversation. Another message while it works returns 409 and is never queued, so nothing is left to run after a member loses access. Repeating a request that was already accepted still returns its conversation.

## Editing and removing a shared bot

The routes are under `/v1/projects/{id}/shared-bots`. Only the current project owner can read the settings, edit or remove, with or without access to the bot's worker. Use `createCloudBotsApi`.

| Route | Result |
| --- | --- |
| GET `/{botId}` | The bot plus its `instructions`. |
| PUT `/{botId}` | Takes `{revision,name,instructions,model,audience,membershipIds?}`, replaces all of them and returns the same shape as GET. |
| DELETE `/{botId}?revision=N` | Removes the bot and returns it. Removing it again returns it unchanged. |
| GET `?removed=true` | The removed bots whose conversations the caller can still read. The plain list leaves them out. |

- **Revision.** A bot starts at `revision` 1. An edit or removal based on an older one returns 409 `stale_revision` and saves nothing. Editing a removed bot returns 409 `bot_removed`.
- **Audience.** `project` is everyone with access to the bot's worker. `selected` is the teammates in `membershipIds`, each of whom needs access to that worker, plus the project owner. Everyone in the audience sees `audience` and `membershipIds`, because they read each other's conversations. A change raises `audienceRevision`, so a message reviewed for the old audience returns 409. Someone who leaves the audience loses their tickets at once and needs a new one if they return. Transferring the project also raises it for a selected audience.
- **Next turn.** The worker reads name, instructions, model and audience from Cloud with every message, so an edit applies to the next turn of open conversations too. A running turn keeps what it started with. `model: null` means the worker's default for that provider.
- **Removal.** The ticket check returns `bot.removed: true`. The worker still lists and shows the conversations and refuses every new message with 409. A running turn can finish, and its author can stop it or answer its requests. Keep the bot's environment while people need its conversations.

The template a bot came from doesn't change with it. Provider and skills are fixed at creation. Cloud schema 20 stores these fields.

## Project settings

GET `/v1/projects/{id}/settings` returns `{sharedBotVoice,revision}` to every member. The project owner sends PUT with the same shape and the revision they read. A stale one returns 409 `stale_revision`.

`sharedBotVoice` says whether members may use live voice with the project's shared bots. It is false until the owner allows it. Cloud only stores and serves it, so whatever starts a voice session has to check it. Cloud schema 21 adds it.

## Worker drafts and publication

Worker schema 67 records the origin of each draft. Capturing local files sets `locallyCreated`. Importing a published bundle clears it. Later edits and publication leave the origin intact. For a draft that predates the migration, an existing base means the worker cannot prove local authorship.

The desktop matches the account, worker, project and original membership before opening a draft with a published base. A transient sync failure preserves the last verified membership IDs for that account in memory. Confirmed removal hides imports. A locally created original stays private and can still be edited on that worker. Publishing always requires current access.

After publication, the desktop keeps a receipt scoped to the account, worker, project, membership and draft. It contains the published version IDs and the reviewed draft revision. If saving the link fails, a retry reads the current draft and attaches the confirmed version without publishing again. A later local edit needs another review.

## Checking queued work

Set `MAINFRAME_CLOUD_QUEUE_PORT` on Cloud to start a second listener on loopback. Keep that listener private. Allow only the workspace daemons through an authenticated internal proxy. The public Cloud listener has no queue route. The internal endpoint relies on network isolation and returns no tickets, member identities or content.

`POST /v1/worker-access/queue` accepts `projectId`, `workerId` and `workspaceId`. A missing grant returns `{data:{active:false}}`. A live grant returns `{data:{active:true,epoch:N}}`. The epoch is zero before the first revocation, then identifies the last revocation for this membership on this worker. It survives a Cloud restart. Ticket renewal, signing out of a device and changes to other members do not change the epoch.

Use the same `MAINFRAME_WORKER_PROJECT_ID`, `MAINFRAME_WORKER_ID` and `MAINFRAME_WORKSPACE_ID` for a member’s daemon and gateway. Set `MAINFRAME_QUEUE_CLOUD_URL` on the daemon to the internal HTTPS base URL. Only a literal loopback IP may use HTTP in local tests. The gateway uses `MAINFRAME_CLOUD_URL` for public ticket checks. Do not configure `MAINFRAME_SHARED_BOT_ID` or `MAINFRAME_SHARED_PROJECT_ID` on either private process.

A prompt gets its epoch when queued. Cloud must confirm that epoch before the worker starts the prompt. After an outage, the worker checks again every five seconds. A missing or replaced grant removes the prompt. The check leaves the current turn, approvals and results of existing delegated work alone.

## Who gets a workspace

Cloud schema 9 records `projectWide` on each worker. The desktop selects it by default and shows who can use the worker and whose provider accounts pay for runs. Clearing it limits initial access to the owner. The server requires an explicit true value to grant team access. Existing workers keep their grants and never enroll new members automatically.

Registering with `projectWide: true` gives each current member a separate workspace in the registration transaction. Joining later creates one for that membership on each active project-wide worker. The worker revision changes on admission, so a pending shared bot mention needs a fresh audience check. Individual revocations stand for that membership. Rejoining gives the person a new workspace without the previous membership’s files, private sessions or individual shares.

In Project settings, **Workers → Check setup** requests a ticket for the current member’s workspace, reads installed providers from that worker and releases the ticket. This confirms reachability and CLI installation only. Provider sign-in and billing remain separate.
