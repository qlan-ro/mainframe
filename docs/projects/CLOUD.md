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
4. Before access expires, POST `/v1/auth/refresh` with `{refreshToken}`. Serialize refreshes per device and replace both credentials together. Access lasts up to 15 minutes. Rotation preserves the original 90-day deadline. Replaying a spent refresh token revokes that device's session, including its newest credentials, except as described under [Lost refresh answers](#lost-refresh-answers).
5. With a valid access token, POST `/v1/auth/sign-out` for this device or `/v1/auth/sign-out-everywhere` for the whole account. Clear local credentials and abort that account's requests. Personal worker pairings stay independent.

#### Lost refresh answers

If the answer to a refresh never arrives, send the same refresh token again within 60 seconds. Cloud accepts it once more and returns a new grant with the same deadline. Cloud keeps only hashes, so it cannot repeat the lost grant. It replaces it instead.

This applies only while nobody has used the lost grant. Cloud revokes the session when:

- the spent token arrives after 60 seconds, or a third time
- it arrives after the lost grant's access or refresh token was used
- the lost grant's refresh token turns up later

So if someone else used a copied token, the next refresh by either side ends the session. Cloud schema 15 records when a refresh token was spent, what replaced it and whether the current access token was used.

Cloud stores hashes of session secrets. Each member request checks SQLite and receives its identity from service middleware. Worker and bot ticket checks also require the issuing session to remain live. Existing sessions work during GitHub outages. Revoking the GitHub grant alone does not end a Cloud session.

## Requests

JSON uses camelCase. Success returns `{data: T}`. Errors return `{error: string, code: string}` with the corresponding HTTP status. Lists return arrays in data. Use opaque IDs. Dates are UTC ISO strings.

- GET /v1/me returns a Member profile, without membershipId or role. GET /v1/projects lists joined projects. POST /v1/projects accepts `{id,name}` and returns Project. Preserve the local ID. Repeating the operation as owner returns the existing project. No file paths or account data in this request.
- GET /v1/projects/{id} returns Project. GET /v1/projects/{id}/members returns Member[].
- GET /v1/projects/{id}/coordinator returns `{name,revision}`. The owner sends PUT with `{name,revision}` using the last revision they read. A stale revision returns 409. Each replacement increments the revision, even if the name stays the same. Every member sees both fields in project and workspace reads.
- DELETE /v1/projects/{id}/members/{membershipId} removes a member or allows them to leave. POST /v1/projects/{id}/transfer accepts `{membershipId}` and returns Project. Only the owner can DELETE /v1/projects/{id}. A removed or deleted project must disappear from the caller’s accessible set immediately.
- GET and POST /v1/projects/{id}/issues list or create a project issue. Creation accepts `{title, description?, assigneeId?, requestId}`. GET and PATCH /v1/projects/{id}/issues/{issueId} read or update. PATCH accepts `{revision, title?, description?, status?, assigneeId?}`. Omission preserves an assignee, null clears it. GET and POST under /comments list or append `{body,requestId}`. Only active members may use issues. Reject stale edits with 409. Removing a member clears unfinished assignments in that transaction. Finished issues keep their former assignee until reopened.
- POST /v1/projects/{id}/artifacts/{artifactId}/versions/{version}/comments/{commentId}/resolve closes a comment on that version, and `/reopen` clears who resolved it and when. Any member can do either. Both return the comment and are safe to repeat.

Cloud retires deleted project IDs so old URLs cannot open a different project.

## Response shapes

```ts
type Profile = {id:string, name:string}
type Member = Profile & {membershipId:string,role:'owner'|'member'}
type Project = {id:string,name:string,role:'owner'|'member',membershipId:string,
  coordinatorName:string|null,coordinatorRevision:number}
type Invitation = {id:string,projectId:string,projectName:string,inviterName:string,expiresAt:string}
type Issue = {id:string,projectId:string,title:string,description:string,status:'open'|'in_progress'|'done',
  authorId:string,assigneeId:string|null,revision:number,createdAt:string,updatedAt:string}
type Comment = {id:string,issueId:string,authorId:string,body:string,createdAt:string}
```

Author and assignee IDs are membership IDs. Preserve historical attribution. Every admission gets a new membership ID. Bind individual grants to that ID. A reconnect grants no new access by itself. Use worker-local IDs independently for sessions. A membership grants no access to the owner's worker.

## Invitation links

The owner sends POST `/v1/projects/{id}/invitations` with `{}`. The response contains an Invitation plus a one-time `link` in the form `mainframe://invite#…`. Copy the whole link. Only its hash is stored. GET on the same path lists pending invitations without their links. DELETE `/v1/projects/{id}/invitations/{invitationId}` withdraws a link.

Send the complete `{link}` in the body of POST `/v1/invitations/preview`. Show the signed-in person the inviter and project before they choose. POST the same body to `/v1/invitations/accept` to join or `/v1/invitations/decline` to invalidate the link. Anyone with the link can use it once within seven days. Only the accepting membership can repeat acceptance. Leaving and rejoining never restores access through that link. When the owner removes someone, every pending link in the project is revoked. When someone leaves, only the links they created are revoked. A link created before the caller’s last membership in that project ended returns 410 `membership_ended`. The owner can create a new link to invite them back. Each account gets 20 attempts per minute across the three endpoints.

Cloud schema 12 removes email fields and discards old email invitations. Existing memberships remain. Schema 13 adds local sessions. Schema 14 adds hand-off expiry.

## Hand-offs between members

Use `createCloudHandoffsApi` with a project ID. POST `/v1/projects/{id}/handoffs` with `{sourceId,recipientId,title,requestId}`. Use a stable opaque reference that only the source worker can resolve and a recipient membership ID. Keep transcripts, credentials, paths and Git changes on the workers. Retrying the same request returns the existing offer. Each sender can have one open offer per source.

GET the same path to list offers sent or received by this membership. The recipient can POST to `/{offerId}/accept` or `/{offerId}/decline` under that path. The sender can POST to `/{offerId}/withdraw`. The first decision wins. A conflicting decision returns 409. Pending offers expire after seven days. Removing either participant withdraws pending and accepted offers in the same transaction.

An offline worker leaves the offer in place. Check both workers before accepting. An accepted offer waits for transfer, and Cloud never starts an agent. The transfer and its completion signal belong to the separate worker and relay implementation.

## Resource limits

- Each viewer can open four connections per share and 32 across projects. Each share allows 64, each project 256 and the service 4,096. Pending and answered connections count together.
- Each project can register 32 active workers. Worker tickets allow 32 per workspace. Shared bot tickets allow 32 per membership per bot. Each ticket pool separately allows 64 per account, 512 per project and 16,384 across the service. A full pool returns 429.

## Desktop refresh

GET `/v1/workspace` reads the verified member’s projects and shared issues in one transaction. The desktop refreshes after a change, on focus, on reconnect and every 15 seconds while visible. A failed refresh hides shared content until access can be checked again. When Cloud can't be reached, the last known project and member names stay readable, marked as offline, and nothing can change. That saved copy never grants access, and sign-out deletes it.

The desktop keeps its session in the system keychain, so a restart stays signed in, with or without a connection. A refresh replaces both tokens, so the desktop stores both and its windows share them. One Web Lock serializes refreshes across windows, and a window that waited uses the session the other one stored. Only a 401 from the refresh ends a session. Sign-out aborts the account’s requests. No personal todo or session is sent to this endpoint.

## Instructions and knowledge

Cloud schema 5 adds project knowledge. The owner saves team instructions at `PUT /v1/projects/{id}/knowledge/instructions` with the revision they edited. A conflict keeps their text for review. Members read the latest instructions and entries at `GET /v1/projects/{id}/knowledge` and see edit history at `GET /v1/projects/{id}/knowledge/revisions`. Private coordinator preferences stay on the worker. Promoting a project does not publish its local instructions.

A member can add a single line of up to 500 characters at `POST /v1/projects/{id}/knowledge/entries`. The author or owner may delete it. Author identity and retry IDs belong to one membership. Rejoining creates a fresh membership and does not restore author privileges. The owner can still remove older entries. Keep private prompts, memory and draft contents out of this API.

## Worker access

[Connect a project worker](WORKERS.md) covers the route inventory, isolation, daemon settings and acceptance checks.

A grant belongs to one membership on one worker. Cloud issues a short-lived access ticket for an isolated workspace. The gateway checks it at admission and every 15 seconds during a long connection. Losing access disconnects the client and invalidates affected branch shares. A running turn continues. A queued prompt needs a current grant from the same epoch. Restoring a grant never revives old tickets or shares.

A shared bot runs in a separate environment with a copy of the template revision the owner reviewed. Every read or send checks a bot ticket against the current membership and worker grant. The public ingress for the dedicated worker must expose only the shared bot routes. A bot ticket never grants access to the private daemon. Keep transcripts on the worker. Use the membership ID to distinguish who can control a turn from who can follow it.

A direct mention sends the selected question to a separate consult. Show the audience before Send. Do not send private memory, attachments, earlier messages or a private draft to a shared specialist. A member can also open their own continuing conversation with that specialist.

## Live branch sharing

Cloud stores the reviewed audience, a branch reference and the share revision. Signaling exchanges temporary connection information. The source worker sends plain transcript rows to the viewer over a WebRTC data channel. The publishing desktop can close. The worker and viewer need a direct network path because the channel uses host candidates only. A viewer can import completed turns as a private session on their own worker. Ending the share clears the live view and leaves the independent copy intact.

Only the person who started a shared bot turn can stop it or approve an ordinary tool request once. The shared session view never carries the arguments. The initiating member’s app fetches them separately for the pending request, with the same membership checks. Allow once remains disabled until the input is visible. A stale decision cannot authorize a later request. Other members, including the project owner, can only read the published transcript and see that the bot is waiting.

### Worker connection for one share

The author requests a credential with POST `/v1/projects/{id}/shares/{share_id}/source`. It belongs to one source. A new credential invalidates the old one. Cloud schema 8 stores only its digest. The worker uses POST `/v1/branch-source` to poll offers, send an answer, check access, close a connection and end its own share. Ending revokes only the share the credential was issued for. Each call checks the original membership and the current share, including worker access. The credential cannot read the project, create shares or act as a member. The member API and worker callbacks share one set of temporary connections per service instance.

### Running a shared session

Set `MAINFRAME_BRANCH_CLOUD_URL` on a worker to the same trusted Cloud service used by the desktop. The worker can also use a build-time `VITE_MAINFRAME_CLOUD_URL`. Require HTTPS outside loopback tests. When the Cloud service is on loopback the sender binds only to loopback. An unconfigured worker refuses to start sharing.

The owner reviews the worker's projection and chooses the audience. After creating the grant the desktop requests a credential from `POST /v1/projects/{id}/shares/{share}/source` and passes it to the worker with the reviewed revision. Cloud keeps only a digest. The worker verifies the grant and the revision before recording the binding. While the grant is active the worker refuses to move the session.

After a restart the worker reads its bindings and contacts `POST /v1/branch-source` to answer viewers. Each credential is limited to one share. Both parties check access during the connection. Network failure hides the transcript. A definitive revocation removes the worker binding. The worker checks the reviewed history against the current conversation and refuses to stream a different history under an old grant. Before each poll it ends the share for everyone if the session was deleted or archived, its reviewed history changed, or it passed 5,000 rows or 2 MiB. It records that decision, keeps the binding until Cloud confirms the end, and retries after network or storage errors. Worker schema 65 keeps the binding when a project removal deletes the session.

## Checking a shared bot’s audience

The shared bot directory includes `workerName` and `audienceRevision`. Each message carries the reviewed revision. Cloud returns the worker’s current revision to the bot during its ticket check, including for a ticket issued before a membership change. A different revision returns 409 before the worker creates a chat or runs a provider. The client keeps the unsent text.

A shared bot answers one message at a time in a conversation. Another message while it works returns 409 and is never queued, so nothing is left to run after a member loses access. Repeating a request that was already accepted still returns its conversation.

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
