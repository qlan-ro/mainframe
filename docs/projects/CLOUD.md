# Cloud contracts

Mainframe Cloud is one separate service. The loopback instance is for integration tests. Do not mount these routes on worker daemons or expose a worker token to Cloud. The daemon continues to work without a Cloud account.

## Identity

The service accepts an access token validated by the configured identity provider. The service supplies the verified identity to the router as an Axum Extension. Never read the caller from the body, query or a forwarded header. Protect every record with a live membership check. An invite grants nothing before acceptance. The client uses its own Cloud session, separate from daemon pairing and provider accounts. Signing out clears all shared state, preserving local projects and personal worker pairings.

The membership library in `packages/core-rs/crates/mainframe-cloud` exports `VerifiedMember { subject: String, email: String, name: String }` and `CloudStore::open(path: &std::path::Path)`. The entry point `router(store: CloudStore) -> axum::Router` serves paths starting with `/v1`. The service binary, login and client are separate changes. SQLite lives in the service data directory. No import from the desktop database.

## Requests

JSON uses camelCase. Success returns `{data: T}`. Errors return `{error: string, code: string}` with the corresponding HTTP status. Lists return arrays in data. Use opaque IDs. Dates are UTC ISO strings.

- GET /v1/me returns a Member profile, without membershipId or role. GET /v1/projects lists joined projects. POST /v1/projects accepts `{id,name}` and returns Project. Preserve the local ID. Repeating the operation as owner returns the existing project. No file paths or account data in this request.
- GET /v1/projects/{id} returns Project. GET /v1/projects/{id}/members returns Member[]. POST /v1/projects/{id}/invitations accepts `{email}` and returns Invitation. The owner can list pending invitations there or DELETE an invitation by appending its ID.
- GET /v1/invitations lists pending invitations for the signed-in verified email. POST /v1/invitations/{id}/accept returns Project. POST /v1/invitations/{id}/decline dismisses the invite. A repeat acceptance for the same live membership is safe. An old invitation cannot resurrect revoked access.
- DELETE /v1/projects/{id}/members/{membershipId} removes a member or allows them to leave. POST /v1/projects/{id}/transfer accepts `{membershipId}` and returns Project. Only the owner can DELETE /v1/projects/{id}. A removed or deleted project must disappear from the caller’s accessible set immediately.
- GET and POST /v1/projects/{id}/issues list or create a project issue. Creation accepts `{title, description?, assigneeId?, requestId}`. GET and PATCH /v1/projects/{id}/issues/{issueId} read or update. PATCH accepts `{revision, title?, description?, status?, assigneeId?}`. Omission preserves an assignee, null clears it. GET and POST under /comments list or append `{body,requestId}`. Only active members may use issues. Reject stale edits with 409. Removing a member clears unfinished assignments in that transaction.

## Response shapes

```ts
type Profile = {id:string, email:string, name:string}
type Member = Profile & {membershipId:string,role:'owner'|'member'}
type Project = {id:string,name:string,role:'owner'|'member',membershipId:string}
type Invitation = {id:string,projectId:string,projectName:string,email:string,expiresAt:string}
type Issue = {id:string,projectId:string,title:string,description:string,status:'open'|'in_progress'|'done',
  authorId:string,assigneeId:string|null,revision:number,createdAt:string,updatedAt:string}
type Comment = {id:string,issueId:string,authorId:string,body:string,createdAt:string}
```

Author and assignee IDs are membership IDs. Preserve historical attribution. Every admission gets a new membership ID. Bind individual grants to that ID. A reconnect grants no new access by itself. Use worker-local IDs independently for sessions. A membership grants no access to the owner's worker.

## Desktop sign-in

Use a device code in the system browser. The desktop only contacts the Cloud address configured at build time with `VITE_MAINFRAME_CLOUD_URL`. Require HTTPS except for a loopback test service. Keep the Cloud access token in memory for the session. Cancellation, sign-out and expiry invalidate that account's pending requests. Never use a worker authorization header for this client.

The separate Cloud process listens on loopback behind the managed HTTPS endpoint. It needs a registered identity client and a database path. Configure the service process with these environment variables. Keep the client secret in the hosting service's secrets store.

- `MAINFRAME_CLOUD_PORT` and `MAINFRAME_CLOUD_DATABASE`
- `MAINFRAME_CLOUD_ORIGINS`, the comma-separated desktop origins allowed by CORS
- `MAINFRAME_CLOUD_ISSUER` and `MAINFRAME_CLOUD_AUDIENCE`
- `MAINFRAME_CLOUD_CLIENT_ID` and `MAINFRAME_CLOUD_CLIENT_SECRET`
- `MAINFRAME_CLOUD_DEVICE_URL`, `MAINFRAME_CLOUD_TOKEN_URL` and `MAINFRAME_CLOUD_INTROSPECT_URL`

The identity provider must support standard device authorization and token introspection with confidential client authentication. The active token's issuer, audience and client ID must match this configuration. Require a subject, verified email and expiry on every protected request. Bind membership to the issuer and subject. A fixture issuer is only for local tests. No production service or identity registration is created by a build.

A deleted project ID is retired. Old project URLs must never open unrelated content under a different owner. Only the opaque ID survives deletion.

## Desktop refresh

GET `/v1/workspace` reads the verified member’s projects, pending invitations and shared issues in one transaction. The desktop refreshes after a change, on focus, on reconnect and every 15 seconds while visible. A failed refresh hides shared content until access can be checked again. Sign-out aborts the account’s requests. No personal todo or session is sent to this endpoint.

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
