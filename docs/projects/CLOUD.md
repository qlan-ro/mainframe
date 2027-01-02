# Cloud contracts

Run Mainframe Cloud as a separate service. Do not mount these routes on worker daemons or expose a worker token to Cloud. The daemon continues to work without a Cloud account.

## Deploy Cloud

Run one `mainframe-cloud` container behind Traefik. Traefik ends TLS. The files are in [`deploy/cloud`](../../deploy/cloud). The container runs as user 10001 with a read-only root filesystem and keeps everything in the volume `/data`. It publishes no host ports.

Everything Cloud stores is in one SQLite file. Published artifact files are rows in it, so a copy of the database is a complete backup. Pending device sign-ins, worker and bot tickets and live connections stay in memory, so a restart interrupts them. Issued sessions and project records survive.

### Variables

Copy the Cloud entries from [`.env.example`](../../.env.example) to `.env` next to `compose.yml` on the server. In [Coolify](#deploy-in-coolify), enter them in the resource instead. Compose refuses to start while a required one is missing.

| Compose variable | What to set |
| --- | --- |
| `CLOUD_IMAGE` | Image with a release tag. Avoid moving tags, so that a restart never upgrades. |
| `CLOUD_DOMAIN` | Public host name. The public URL is `https://` plus this name. |
| `MAINFRAME_CLOUD_ORIGINS` | Exact desktop webview origins allowed by CORS, separated by commas. Released builds use `tauri://localhost` on macOS and Linux and `http://tauri.localhost` on Windows. |
| `MAINFRAME_CLOUD_GITHUB_CLIENT_ID` | Client ID from the OAuth app below |
| `MAINFRAME_CLOUD_TRUSTED_PROXIES` | Addresses or networks of Traefik, separated by commas |
| `MAINFRAME_CLOUD_STORAGE_GIB` | Optional: how large the database may grow, in whole GiB. The default is 20. Keep it [well below the size of the volume](#storage-limits). |
| `MAINFRAME_CLOUD_LOG_LEVEL` | Optional: `error`, `warn` or `info`. Debug output is refused because the HTTP libraries could write tokens. |
| `CLOUD_PROXY_NETWORK` | Plain Compose only: Docker network that Traefik uses. The default is `coolify`. |
| `CLOUD_PROXY_ENTRYPOINT`, `CLOUD_CERT_RESOLVER` | Plain Compose only: names from the Traefik configuration. The defaults are `https` and `letsencrypt`, as in Coolify. |

The image sets these three. Set them yourself when you run the binary without the image. It then also needs `MAINFRAME_CLOUD_PUBLIC_URL`.

| Service variable | Image value | Meaning |
| --- | --- | --- |
| `MAINFRAME_CLOUD_DATABASE` | `/data/cloud.db` | Absolute path in an existing directory |
| `MAINFRAME_CLOUD_BIND` | `0.0.0.0` | Listening address. Without the variable the service listens on `127.0.0.1` only. |
| `MAINFRAME_CLOUD_PORT` | `8080` | Port for the proxy |

`MAINFRAME_CLOUD_QUEUE_PORT` opens a second port for private worker queue checks. It always listens on loopback, so other containers cannot reach it and the Compose file leaves it out. [Queued work](#checking-queued-work) on project workers needs a service outside this setup.

At startup the service checks every value and names each variable that is missing or unsafe. The public URL must use https unless its host is loopback. An https public URL needs a trusted proxy, also when the service listens on loopback. So does a listener on other addresses. Only one process can use a database file at a time.

Set `VITE_MAINFRAME_CLOUD_URL` for desktop builds and `EXPO_PUBLIC_MAINFRAME_CLOUD_URL` for mobile builds to the public HTTPS origin without a path. Set `VITE_MAINFRAME_WORKER_DOMAIN` in the environment of the whole desktop build. The Tauri shell also reads it, to allow page previews from project workspaces, and it does not read Vite’s `.env` files. Allow outbound HTTPS from the container to `github.com` and `api.github.com`.

### Addresses in public releases

The workflows **Release** and **Mobile release** build the repository variables `VITE_MAINFRAME_CLOUD_URL`, `VITE_MAINFRAME_WORKER_DOMAIN`, `EXPO_PUBLIC_MAINFRAME_CLOUD_URL` and `EXPO_PUBLIC_MAINFRAME_WORKER_DOMAIN` into the apps. If any of the four is set, both workflows stop before they build anything, unless the repository variable `MAINFRAME_CLOUD_RELEASE_READY` is exactly `true`. This keeps the address of a test server out of public releases. Without the four variables, releases have no Cloud features and need nothing else.

Set `MAINFRAME_CLOUD_RELEASE_READY` once the addresses name the production server. Remove it before you point one of them at a test server. For a test build, set the addresses in the environment of a local build instead.

### Trusted proxy and request limits

With plain Compose, find the network of Traefik with this command. A Docker Compose resource in Coolify has [its own network](#deploy-in-coolify).

```sh
docker network inspect coolify --format '{{range $i, $net := .IPAM.Config}}{{if $i}},{{end}}{{$net.Subnet}}{{end}}'
```

It prints the value for `MAINFRAME_CLOUD_TRUSTED_PROXIES`, with commas between several networks.

Cloud reads `X-Forwarded-For` only when the connection comes from a trusted address. It starts at the last entry and stops at the first untrusted one, so entries a client invents have no effect. Every container in a trusted network can claim any client address. If you do not trust the other applications there, give Traefik a fixed address and list only that one.

If a CDN stands in front of Traefik, two places need its published address ranges: the forwarded header settings of Traefik and `MAINFRAME_CLOUD_TRUSTED_PROXIES`, after the Docker network. Without both, everyone behind one CDN address shares one limit. A range can be as wide as /8 for IPv4 and /29 for IPv6.

This includes Cloudflare. Set the DNS record of the Cloud host to **DNS only**. If you want it **Proxied**, add [Cloudflare's ranges](https://www.cloudflare.com/ips/) in both places.

One client address may start 60 sign-ins and send 1,200 sign-in polls and refreshes per minute. Above that Cloud answers 429 `rate_limited`. It may also have 60 unfinished sign-ins at a time. They end when the person signs in or the code expires. An IPv6 /56 counts as one client.

The request log has the method, the route pattern, the status and the duration. Paths, query strings, headers, bodies and client addresses are left out.

When a call to GitHub fails, sign-in answers 503 `identity_unavailable` and the log has a warning `GitHub call failed`. Its `call` is `device_code`, `access_token` or `profile`. Its `reason` is one of these:

| `reason` | Meaning |
| --- | --- |
| `timeout` | No complete answer within 10 seconds, including the name lookup |
| `dns`, `connect`, `tls` | The name lookup, the connection or the TLS handshake failed |
| `status` | GitHub answered with the HTTP code in `status`. For `device_code`, first check the client ID and that Device Flow is on. |
| `unreadable_answer`, `unexpected_answer` | The answer was not the expected JSON, or its content was not usable |
| `interrupted` | The connection broke during the call |

A 503 without this warning can come from Traefik, or from Cloud when too many sign-ins are pending.

Traefik's own access log can hold full paths. Keep it off or drop those fields.

### Register the GitHub OAuth app

1. In GitHub, open **Settings → Developer settings → OAuth Apps → New OAuth App**. For a first app the button says **Register a new application**. See [GitHub's registration instructions](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app).
2. Enter **Mainframe Cloud** as the application name and the public product website as the homepage URL. For **Authorization callback URL**, enter the public HTTPS Cloud origin followed by `/oauth/github/callback`. Use a domain you control. GitHub requires this field at registration. Device sign-in never redirects there, so leave that path unhandled.
3. Check **Enable Device Flow** and keep expiring access tokens enabled if offered. Click **Register application**. Copy the Client ID into the service variable above and restart Cloud. Skip client secret generation.
4. Cloud omits `scope`. [GitHub's default access](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps) covers public profile information. Cloud uses the grant once to read `GET /user`, discards the GitHub credentials and identifies the account by `github` plus the numeric user ID. The profile name or login is for display only.

### DNS and first deploy

1. Create an `A` record from the Cloud host name to the server. In Cloudflare, set it to [**DNS only**](#trusted-proxy-and-request-limits). Wait until it resolves, because the certificate request needs it. Keep ports 80 and 443 open for Traefik.

   Add an `AAAA` record only if the server has IPv6 and this prints `true` for the network of Traefik:

   ```sh
   docker network inspect coolify --format '{{.EnableIPv6}}'
   ```

   Without IPv6 in that network, Docker passes IPv6 connections on from its own address. All IPv6 users then look like one client and share one limit.

2. Publish an image. In GitHub, open **Actions → Cloud image → Run workflow** and enter a version such as `1.4.0`. The workflow never starts by itself. It pushes `ghcr.io/<owner>/mainframe-cloud` for amd64 and arm64 with the commit SHA and the version as tags. A new package is private. Make it public or run `docker login ghcr.io` on the server with a token that has only `read:packages`.
3. For Coolify, follow [its own steps](#deploy-in-coolify). For plain Compose, copy `compose.yml`, `compose.override.yml`, `litestream.yml` and `.env` to one directory on the server. Compose reads `compose.override.yml` by itself. It holds the Traefik labels and network. Start the service and wait for the health check.

   ```sh
   docker compose up -d --wait
   curl https://cloud.example.com/healthz
   ```

4. The answer is `{"data":"ok"}`. Sign in from a desktop build that points at this origin and create a project. Then make a backup and try a restore on another machine before other people join.

The file limits the container to 1 CPU, 1 GB of memory and 256 threads. On `docker stop`, Cloud stops accepting requests, closes relay streams with WebSocket code 1001, finishes running requests for up to 20 seconds and moves the write-ahead log into the database file. The Compose file allows 30 seconds.

### Deploy in Coolify

Coolify writes the Traefik labels and connects its proxy to a network it creates for the resource. Do not paste `compose.override.yml`. By default Coolify escapes `$` in labels, so the host rule in that file would never get the host name. The file would also join the shared `coolify` network.

1. Create a **Docker Compose** resource and paste `compose.yml`. Without Litestream, delete the whole `litestream` service from the pasted text.
2. Enter the [variables](#variables). Add any that Coolify does not list, such as `CLOUD_IMAGE` and `CLOUD_DOMAIN`. Leave out the ones for plain Compose.
3. Set `MAINFRAME_CLOUD_TRUSTED_PROXIES` to `10.0.0.0/8,172.16.0.0/12,192.168.0.0/16`. The network does not exist before the first deployment, and these ranges cover what Docker assigns by itself.
4. Enter `https://cloud.example.com:8080` as the domain of the `cloud` service. The port tells the proxy where Cloud listens. It does not become part of the public address. The host has to match `CLOUD_DOMAIN`.
5. Leave the option that connects the resource to the predefined network off and deploy. Then open `https://cloud.example.com/healthz`.

The wide ranges are safe while only the proxy and this resource are in the network. People who reach Traefik from a private address, for example through a VPN, could invent a client address. To rule that out, replace the value with the subnet of the network and deploy again. The network has the UUID of the resource as its name, which is also in the URL of its page:

```sh
docker network inspect <uuid> --format '{{range $i, $net := .IPAM.Config}}{{if $i}},{{end}}{{$net.Subnet}}{{end}}'
```

Check the subnet again if the network is ever created anew. With a wrong value, everyone shares one limit.

**Litestream.** Coolify does not have `litestream.yml` and creates a directory in its place. Its page can't edit the file, because the mount is read-only. After the first deployment, create the file on the server and add the variable `COMPOSE_PROFILES` with the value `litestream` next to the `LITESTREAM_` ones. Then deploy again.

```sh
cd /data/coolify/services/<uuid>
sudo rmdir litestream.yml
sudo nano litestream.yml   # paste deploy/cloud/litestream.yml unchanged
sudo chmod 644 litestream.yml
```

If `rmdir` says that there is no such file, go on with the next line. Litestream fills in the `${LITESTREAM_…}` values itself.

**Other commands.** Coolify names the project and its volumes after the UUID. Run the `docker compose` commands of the next sections in `/data/coolify/services/<uuid>`, with `-p <uuid>` after `docker compose`. Leave `litestream` out of them if you deleted that service. For the daily backup, a scheduled task on the `cloud` container needs only `mainframe-cloud backup --keep 14`. To upgrade, change `CLOUD_IMAGE` and deploy again.

### Upgrade

1. Make a backup and copy it off the server.
2. Change `CLOUD_IMAGE` to the new version. Run `docker compose pull`, then `docker compose up -d --wait`.

Cloud updates the schema at startup in one transaction. If that fails, the old schema stays and the service does not start. Expect a few seconds of downtime. Clients reconnect by themselves.

**Rollback limits.** An older version refuses a newer schema and says so in the log. If the upgrade did not change the schema, set the old tag again. If it did, stop the service, restore the backup from before the upgrade and start the old version. Everything written after that backup is lost, so decide soon after an upgrade.

### Back up

```sh
docker compose exec -T cloud mainframe-cloud backup --keep 14
mkdir -p cloud-backups && docker compose cp cloud:/data/backups/. ./cloud-backups
```

The first command writes a consistent copy to `/data/backups` while the service keeps working, checks it and deletes all but the newest 14. It also deletes partial files that an interrupted backup left more than an hour ago. Run it daily, from cron on the host or as a scheduled task in Coolify. The copy is on the same disk as the database, so the second command or your own tool has to move it to another machine. A backup needs free space for a second copy of the database. Protect the files: they hold all shared project content and hashes of session secrets. Never copy `cloud.db` alone from a running service, because recent writes can still be in `cloud.db-wal`.

**Continuous replication.** Litestream is optional and sends changes to S3-compatible storage every second. Fill in the `LITESTREAM_` variables with a key for one private bucket and start it with `docker compose --profile litestream up -d`. Keep the daily backups as well.

### Restore

Everyone has to sign in again after a restore. The command ends all sessions, because the copy can hold some that were signed out later. Memberships and invitation links that ended after the copy was made do come back. Remove those people and links again.

Stop the service first. The command refuses to run while the database is in use.

```sh
docker compose stop cloud litestream
```

**From a copy on the server.** List the copies in the volume and restore one:

```sh
docker compose run --rm --entrypoint ls cloud /data/backups
docker compose run --rm cloud restore /data/backups/cloud-20260101T030000000Z.db
```

**From a copy you moved elsewhere.** Put it in `./cloud-backups` next to `compose.yml`. The files are private to their owner and the container runs as user 10001, so give them to that user first:

```sh
sudo chown -R 10001:10001 cloud-backups
docker compose run --rm -v "$PWD/cloud-backups:/restore:ro" cloud restore /restore/cloud-20260101T030000000Z.db
sudo chown -R "$(id -u):$(id -g)" cloud-backups
```

The last line lets your own user copy backups there again.

**From Litestream.** Write its copy to `/data/litestream.db`, restore that file and delete it. Litestream refuses to write over an existing file. On a new server the first command creates the volume with the right owner:

```sh
docker compose create cloud
docker compose --profile litestream run --rm --no-deps litestream restore -o /data/litestream.db /data/cloud.db
docker compose run --rm cloud restore /data/litestream.db
docker compose run --rm --entrypoint rm cloud /data/litestream.db
```

Then start the service. If you use Litestream, start it again too, because the first command leaves it stopped:

```sh
docker compose up -d --wait
docker compose --profile litestream up -d
```

The restore command checks the copy before it changes anything and keeps the previous database as `/data/cloud.db.replaced-<time>`. Delete that file once the restored service works. `mainframe-cloud check FILE` checks a copy without restoring it.

**On another machine.** Copy `compose.yml`, `compose.override.yml`, `litestream.yml`, `.env` and the backup there. Compose expects the network of the proxy to exist, so create it once with the name from `CLOUD_PROXY_NETWORK`. Then follow the steps above. For a rehearsal, leave the `litestream` profile off. A second server must never write to the same bucket path.

```sh
docker network create coolify
```

### Check the load

`deploy/cloud/load-check.sh IMAGE` starts a local container with 1 CPU and 1 GB and runs for about a minute after its build. By default it keeps 200 shared conversations open without activity and streams 1 MiB per second through 5 more. 100 people each have an app open that polls its 20 shared projects, and every 30 seconds one of each team's projects changes. It fails if any request or stream fails. `LOAD_LOOPS=intervals` polls like an app that ignores the project revisions.

Two runs of 60 seconds in December 2026 compare the two ways of polling. The service ran as a plain process bound to one x86-64 core of a cloud VM, not in the container, with 410 relay sockets. Neither run had failures.

| Polling requests per second | Every loop on its interval | By project revision |
| --- | --- | --- |
| Per person, all 20 projects | 11.40 | 0.31 |
| of which the workspace | 0.07 | 0.10 |
| of which the projects | 11.33 | 0.21 |
| 100 people | 1,140 | 31 |
| CPU time of the service, setup included | 47 s | 32 s |
| Peak memory | 43 MiB | 36 MiB |

An app also reads every project once when it starts, with 7 requests each. The run leaves that out. With project revisions the latencies were:

| Latency in ms | p50 | p95 | p99 |
| --- | --- | --- | --- |
| Relay message, busy stream (32 KiB) | 1.6 | 28.3 | 50.7 |
| Relay message, quiet stream | 4.8 | 36.3 | 70.6 |
| Access check of an open share | 21.9 | 126.7 | 176.7 |
| Workspace refresh | 4.7 | 107.4 | 137.4 |
| Project read | 0.9 | 21.3 | 77.1 |
| New issue | 91.9 | 139.2 | 165.4 |

CPU is the limit, not memory. An open share costs about one access check per second even when nobody writes, and every write checks all live streams again. The numbers leave out TLS, sign-in through GitHub and artifact uploads. An upload can briefly need several times its 10 MiB.

### Sign in and renew a session

Use `createCloudAuthApi` from client-core. Use a transport without a bearer token for device authorization, polling and refresh. See [GitHub's device flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#device-flow).

1. POST `/v1/auth/device`. Show `userCode` and open `verificationUri` in the system browser. Keep the opaque Cloud `deviceCode` private.
2. Wait `interval` seconds, then POST `/v1/auth/token` with `{deviceCode}`. Repeat after `authorization_pending`. Add five seconds to the interval on `slow_down`. Stop on cancellation, `access_denied`, `expired_token` or after `expiresIn` seconds. Provider failures return 503 and leave existing Cloud sessions intact. After a 503 or a dropped connection, keep polling with the same `deviceCode` until it expires. A poll sent while another one is running returns `authorization_pending`. After a dropped connection this can last 25 seconds. If the final answer got lost, the same `deviceCode` returns new tokens for the same session for 60 seconds, as long as nobody used the first ones. After that it returns `expired_token`.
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
- An artifact snapshot has the comments on its own version. `earlierComments` lists `{version,count}` for each older version that has comments, newest first. Read that version to get their text.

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

Only the accepting membership can repeat acceptance. While that membership is live, preview also answers that person again, so a retry after a lost answer finishes the join. Leaving and rejoining never restores access through a used link. When the owner removes someone, every pending link in the project is revoked. When someone leaves, only the links they created are revoked. A link created before the caller’s last membership in that project ended returns 410 `membership_ended`. The owner can create a new link to invite them back.

Cloud schema 12 removed email invitations, 13 added sessions and 14 added hand-off expiry. Schema 15 adds device keys. Schema 16 adds the proofs and revokes pending links. Send those invitations again.

## Hand-offs between members

Use `createCloudHandoffsApi` with a project ID. POST `/v1/projects/{id}/handoffs` with `{sourceId,recipientId,title,requestId}`. Use a stable opaque reference that only the source worker can resolve and a recipient membership ID. Keep transcripts, credentials, paths and Git changes on the workers. Retrying the same request returns the existing offer. Each sender can have one open offer per source.

GET the same path to list offers sent or received by this membership. The recipient can POST to `/{offerId}/accept` or `/{offerId}/decline` under that path, and can still decline after accepting. The sender can POST to `/{offerId}/withdraw` before or after acceptance. Withdrawing an accepted offer closes a running transfer. The sender POSTs to `/{offerId}/supersede` to give the chat to someone or something else. It withdraws a pending offer only, and answers 409 `handoff_accepted` once the recipient accepted. After a transfer the recipient POSTs `{publicKey}` of the worker that has the copy to `/{offerId}/complete`, which frees the chat for another offer. Cloud keeps that key as `completedKey`. The same worker can repeat the call, and another worker gets 409 `handoff_taken`. The first of two conflicting decisions wins and the other returns 409. Pending offers expire after seven days. Removing either participant withdraws pending and accepted offers in the same transaction.

GET `/{offerId}` under the same path returns one offer to its sender and recipient, also after they left the project. When the project is deleted, Cloud keeps the outcome of its accepted and completed offers without their titles: `completed`, or `withdrawn` for one that was only accepted. For any other offer of a deleted project it answers 410 `project_deleted`. Workers keep files for an offer until its outcome is known, so clients ask here when an offer is missing from the list. A 404 only means that this account has no part in the offer: keep the files, because another account may own them. Cloud schema 24 adds `completedKey` and schema 27 the outcomes that outlive a project.

An offline worker leaves the offer in place. Check both workers before accepting. An accepted offer waits for transfer, and Cloud never starts an agent. The worker flow owns the review, staging, completion and first message. The channel only transports bytes.

### Worker API for a hand-off

Both workers must be online. The signed-in devices talk to Cloud and pass each one-use grant to their own worker. Account tokens stay on the device. The Cloud paths below are under `/v1/projects/{id}/handoffs/{offerId}`. [Handing a chat to a member](MOVES.md#handing-a-chat-to-a-member) lists the worker routes.

1. The owner's device polls POST `/source` with the source worker's `{publicKey,state}` every few seconds, but only while that worker answers. The response is `{accepted,grants}`. After acceptance the device has its worker [prepare the chat](MOVES.md#what-an-accepted-offer-carries). `state` is `waiting` until the worker answered, `ready` when the chat can be sent, or the kind of thing that holds it up: `busy`, `review`, `files`, `size`, `git` or `other`. The first `ready` poll after acceptance binds the key to the offer. There are no grants before that.
2. GET `/source` returns `{online,state}` to both members. `online` is true while the owner polled in the last 20 seconds, and `state` is what they last sent. Cloud refuses any other value for `state`, so it can't carry a file name. Cloud keeps both in memory, so a restart reads as offline until the next poll.
3. The recipient sends POST `/relay` with the destination worker's `{publicKey}` and passes the resulting `Grant` to that worker. Retry `source_offline` until the source is ready.
4. Each worker compares the grant with the accepted offer: kind, project, offer, source, revision (the exact `decidedAt` string) and both memberships. The source compares it with the recipient its owner picked. A worker never takes the relay address from a grant.
5. Until both devices trust each other either worker answers 409 with `{reason,code,peer}` and sends nothing. A person has to [compare the code](#confirm-a-device).
6. The maximum is 50,000,000 bytes, including the conversation. The sender waits for an encrypted acknowledgement every 192 KiB. A broken stream starts again from the beginning with fresh grants for the same offer.
7. The recipient's device calls `complete` with the destination worker's key before it opens the chat. A 409 means the owner took it back or another of the recipient's workers has the chat, so discard the copy. The owner's device then makes the original read-only.

## Resource limits

- A viewer can open four connections per share or offer, up to 32 across projects. An owner can serve 64. Both counts include connections in either role. Each share or offer allows 64, each project 256 and the service 4,096. Pending streams count too. Each account can register 64 public keys.
- A share stream may carry 8 MiB at once and then 2 MiB per second. Cloud slows it down above that. A hand-off stream closes after 51,000,000 bytes in both directions together.
- Each project can register 32 active workers. Worker tickets allow 32 per workspace. Shared bot tickets allow 32 per membership per bot. An account may hold 64 worker tickets and 256 shared bot tickets, because an app holds one for each bot it lists. Each ticket pool separately allows 512 per project and 16,384 across the service. When a shared bot ticket would pass a limit, Cloud first ends the older tickets of the same sign-in session for the same bot, such as those a restart left behind. If that frees nothing, a full pool returns 429.

### Storage limits

These keep one account from filling the disk that everyone shares. Cloud schema 22 keeps the totals.

| What | Limit | Code |
| --- | --- | --- |
| Projects one account owns | 50 | 409 `project_limit` |
| Artifact versions in one project | 2 GiB | 413 `project_storage_full` |
| Artifact versions in all projects one account owns | 5 GiB | 413 `owner_storage_full` |
| Tasks, comments, instructions, templates, bots, shares, hand-offs, invitations and similar records in one project | 100 MiB | 413 `project_records_full` |
| The whole database | `MAINFRAME_CLOUD_STORAGE_GIB`, 20 GiB by default | 413 `service_storage_full` |

- **What counts.** The size as stored, so an artifact takes about a third more than its files, plus 512 bytes per row. Archived artifacts and ended shares count too. Artifacts count for the project’s owner, whoever published them.
- **Making room.** Deleting a project frees everything in it at once. Single artifacts and tasks can’t be deleted. A transfer is refused when it would take the next owner over a limit.
- **When something is full.** Reading, signing in, finishing tasks, ending shares and removing members still work. A retry of a request that already succeeded does too.
- **The volume.** It also holds the write-ahead log and, by default, the backups. Each backup can be as large as the database, so `--keep 14` needs room for 15 more copies. Move backups elsewhere and keep fewer if the volume is small. The database file doesn’t shrink after a deletion, but Cloud reuses the space.

An account keeps its 100 newest sessions. A further sign-in ends the oldest one.

## Desktop refresh

GET `/v1/workspace` reads the verified member’s projects and shared issues in one transaction. The desktop refreshes after a change, on focus, on reconnect and every 15 seconds while visible. When Cloud answers that access ended (signed out, removed or project deleted), or refuses the refresh, shared content disappears at once. When Cloud can't be reached (no connection, a 5xx or a timeout), an open task or published artifact stays on screen with its unsent text and says so. Anything that needs Cloud fails with that reason until it answers. Lists show a notice instead, and the last known project and member names stay readable, marked as offline. That saved copy never grants access, and sign-out deletes it.

The desktop keeps its session in the system keychain, so a restart stays signed in, with or without a connection. A refresh replaces both tokens, so the desktop stores both and its windows share them. A Web Lock serializes refreshes across windows and a file lock across running copies of the app, and a window that waited uses the session the other one stored. If the keychain can’t be read, the desktop reports that and keeps what is saved. Only a 401 from the refresh ends a session. Sign-out aborts the account’s requests. No personal todo or session is sent to this endpoint.

### What is new for a member

The same request also answers "what did teammates share with me since X" for every joined project at once. Call `createCloudWorkspaceApi(transport).update({revision, since})` in client-core. It sends GET `/v1/workspace?revision=<revision>&since=<cursor>`. Both parameters are optional.

```ts
type Update = {revision:string, noticesCursor:number, projectRevisions:Record<string,string>} & ({unchanged:true} | {projects:Project[], issues:Issue[], notices:Notice[]})
type Notice = {id:number, kind:'session'|'artifact'|'chat'|'done'|'comment'|'review', projectId:string, itemId:string,
  from:{membershipId:string,name:string}, createdAt:string}
```

- **Polling.** Send the `revision` of the snapshot you hold. While nothing in it changed and you have read every notice, the answer is `unchanged` and Cloud reads no issues.
- **Notices.** Send the last `noticesCursor` as `since` and store the new one for that account on the device. Without `since` there are no notices, so a new device starts with the current cursor and no backlog. Up to 100 arrive at once, oldest first. The next request continues from the returned cursor. Numbers count only this person's notices, so they say nothing about projects the person can't see.
- **When one is created.** `session`: someone shared a session with you or added you to its audience. `artifact`: someone published the first version of an artifact in your project. `chat`: someone offered you a chat. `done`: someone finished a task you made. `comment`: someone commented on a task you made or have. `review`: someone finished a review you asked for. `itemId` is the share, artifact, offer, task or review.
- **What is left out.** Titles and content never appear. The desktop reads a shared session's title from the project's shares, so it follows renames and disappears with the person's access. Neither does your own work, a finished task that is open again, anything you can no longer open, and anything sent to a membership that has ended. An item has one notice per person, so adding someone to an audience again replaces the earlier one. Getting access to a project worker creates no notice for sessions shared there earlier.

- **Project revisions.** `projectRevisions` has one entry per joined project, also when the workspace is unchanged. It changes with the project's members, shares, artifacts, reviews, shared bots, workers or hand-offs, and never says which. Read those lists again only when it does. Issues have their own revision inside `revision`. The desktop asks for the workspace every 10 seconds while a shared project is on screen and every 15 seconds otherwise. A changed project that nobody is looking at may wait a minute, except for its hand-offs.

Cloud schema 19 stores notices for 30 days. Schema 23 adds the project revisions. Schema 29 adds tasks and reviews to the notices.

## Instructions and knowledge

Cloud schema 5 adds project knowledge. The owner saves team instructions at `PUT /v1/projects/{id}/knowledge/instructions` with the revision they edited. A conflict keeps their text for review. Members read the latest instructions and entries at `GET /v1/projects/{id}/knowledge` and see edit history at `GET /v1/projects/{id}/knowledge/revisions`. The instructions hold up to 8,000 bytes and the knowledge entries 16,000 bytes together, in UTF-8. With 4,000 each for project memory and Home memory that fits in the 32,768 bytes one prompt may carry. Longer texts from before still load. The desktop then sends what fits and says once which text is cut short. Private coordinator preferences stay on the worker. Promoting a project does not publish its local instructions by itself. The desktop shows them when the owner first shares the project and saves them as revision 1 unless the owner leaves them out. Notes and memory from before stay on the device and still go to that person's own bots.

**Which instructions a bot follows.** In a shared project the team instructions win, also while they are empty. The instructions stored on a worker apply only to a project that isn't shared. This covers every turn of a person's own bots: Home, a specialist's conversation, a consult, an approved proposal and a message to a coordinator from Home. The worker holds no Cloud account and can't tell whether a project is shared, so the client says so. For a shared project it sends `projectInstructions` with every turn and consult, as an empty string when the team has saved none. A project matched to a shared one through Run on counts as shared, and its settings say so instead of showing the instructions stored there. Without that field the worker uses its stored instructions. They stay stored, unread, and apply again once access to the shared project has ended. No client sends the result of a delegated task. In a project linked to a shared one, the turn it starts goes without the stored instructions, and the bot still has the team instructions from the last message.

My instructions, memory and private notes are separate. They reach only the person's own bots, never a shared bot. A consult reads the private notes, but not My instructions or memory. A shared bot gets the team instructions from Cloud.

**From the phone.** The phone follows the same rules for a turn, a voice message and an approved proposal. Memory and private notes stay on the device where they were written, so a message from the phone carries none of them. My instructions stay on the worker, which adds them to the coordinator's turns whichever device sends them.

Which local project is a copy of which shared one is known only to the desktop that linked them. The desktop tells its worker at PUT `/api/projects/{localProject}/cloud-link` with `{cloudProjectId}`, and the phone reads it with GET. The ID gives no access. The phone uses it only while its own account is a member of that project. Until a current desktop has connected to a worker, the phone recognizes only the project that was shared first, which has the same ID in Cloud.

A member can add a single line of up to 500 characters at `POST /v1/projects/{id}/knowledge/entries`. In the message box, “Save to project knowledge:” followed by one line does the same, and saves on this Mac when the project isn't shared. The author or owner may delete it. Author identity and retry IDs belong to one membership. Rejoining creates a fresh membership and does not restore author privileges. The owner can still remove older entries. Keep private prompts, memory and draft contents out of this API.

## Worker access

[Connect a project worker](WORKERS.md) covers the route inventory, isolation, daemon settings and acceptance checks.

A grant belongs to one membership on one worker. Cloud issues a short-lived access ticket for an isolated workspace. The gateway checks it at admission. It then asks every 15 seconds whether the [open connection](#open-connections) may stay. Losing access disconnects the client and invalidates affected branch shares. A running turn continues. A queued prompt needs a current grant from the same epoch. Restoring a grant never revives old tickets or shares.

A shared bot runs in a separate environment with the instructions, skills, provider and model the owner gave it. Every read or send checks a bot ticket against the current membership and worker grant. The public ingress for the dedicated worker must expose only the shared bot routes. A bot ticket never grants access to the private daemon. Keep transcripts on the worker. Use the membership ID to distinguish who can control a turn from who can follow it.

A direct mention sends the selected question to a separate consult. Show the audience before Send. Do not send private memory, attachments, earlier messages or a private draft to a shared specialist. A member can also open their own continuing conversation with that specialist.

### Open connections

A connection outlives the ticket that opened it for as long as the access behind it lasts. New requests always need a live ticket.

1. `POST /v1/worker-access/check` with a live ticket returns `{active:true, stream}`. The gateway keeps `stream` and never shows it to the client.
2. While the connection is open, the gateway sends `POST /v1/worker-access/stream` with `{stream, projectId, workerId, workspaceId}` every 15 seconds. The answer is `{active}`. A stream name never admits a new request. This also covers a slow upload and a request whose answer takes long: both end with the access.
3. A client renews with `POST …/workers/{id}/access` and `{renews: <old ticket>}`, then releases the old ticket with `{ticket, renewed: true}`. The new ticket continues the same stream. Only the sign-in that opened a stream can continue it.
4. Releasing a ticket without `renewed` means the person left the worker, signed out or switched accounts. It ends the stream and every ticket that continues it.

A stream also ends when the grant is revoked, the worker is retired, the member leaves or is removed, the project is deleted or the account session ends. Restoring the grant doesn’t bring it back. If Cloud doesn’t answer a check, the gateway closes the connection.

Streams stay in memory with the tickets, so a Cloud restart ends them. Cloud forgets a stream nobody asked about for 60 seconds. An open stream without a ticket counts as one in the [ticket limits](#resource-limits).

**Update Cloud before the desktop app.** An older Cloud refuses `renews`, and the app then leaves the worker when its ticket is due for renewal. A newer gateway with an older Cloud keeps checking the ticket, as before. Shared bots hold no connections open. Each of their requests checks its own ticket.

## Live branch sharing

Each viewer opens a separate encrypted stream through Cloud. Configure the reverse proxy to pass WebSocket upgrades and the Authorization header on `/v1/relay` over HTTPS on port 443. Both devices connect outbound. A firewall that blocks WebSocket upgrades can still prevent sharing. No peer addresses, direct connections or inbound worker ports are required. The devices check Cloud's certificate with the operating system's trust settings, so a company root certificate installed there works. HTTP and SOCKS proxies are not supported for this connection.

The owner can close the publishing desktop while the source worker remains online. A viewer can import completed turns as a private session on their own worker. They arrive as text, so nothing in an imported tool output runs. A reply that was still streaming stays out, with everything after it. Ending the share clears the live view. A saved fork or anything already seen remains with the viewer.

### What Cloud can see and do

Cloud sees the participants, public keys, invitation proofs, project, audience, share or offer IDs, revision, timing and the titles of offers and shared sessions. The HTTPS endpoint can see client addresses. The relay sees handshake packets, encrypted message lengths, traffic patterns and whether one device refused the other. It forwards ciphertext in memory and writes no stream data to SQLite. A database copy or relay recording alone provides no transcript or Git bundle, but a database copy does hold those titles. Other Cloud APIs still store the project data described above.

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
| GET `/api/relay/unverified` | List of `{userId,membershipId,publicKey,role,projectId,sourceId,trusted,code,firstSeenAt}`. `role` is what that person is to this daemon, `viewer` or `owner`. `sourceId` is null for a hand-off, which has the offer as `handoffId`. |
| POST `/api/relay/trust` | Trusts a listed device, given its `{userId,membershipId,publicKey}`. Any other device returns 404. |
| GET `/api/relay/trusted` | List of `{userId,membershipId,publicKey,trustedAt}`. A paired personal device may read it. A project worker answers only on its own computer. |
| POST `/api/relay/distrust` | Removes one device, given its `{userId,membershipId,publicKey}`, and returns `{removed}`. Works only on the same computer. `removed` is false if the device wasn't trusted. |
| POST `/api/relay/view` | 409 with `{error,reason,code,peer}` until both sides trust each other. `unverified` means confirm the owner here. `waiting-for-owner` means the owner has to confirm this device. |

A device that refuses closes its relay connection with code 4001 and sends nothing else. Cloud passes that on, so the other person sees the code no matter who refused first. An owner who already trusts the viewer gets an entry with `trusted: true`, which only shows the code. It disappears once the stream opens. While waiting for the owner, retry with `waitingRetryDelay`.

The desktop takes trust back on its own computer when the membership behind it ends: the member left or was removed, or the whole project is gone. A person who joins again compares codes again. The keys a worker trusts live on that worker. Confirm a viewer on the daemon that serves the share. The routes for unverified devices, `trust` and `trusted` also work over a paired connection to a personal worker. A project worker lists only viewers of shares published from that workspace and recipients of chats offered from it. All `/api/relay` routes reject an `Origin` other than the app's own and require `application/json` for POST. The rest work only from the same computer. Removing a device ends every stream to it at once, including a hand-off transfer. It then has to be confirmed again, and an invitation it hasn't used yet no longer proves it. Other devices of that person stay trusted. Removing the member ends their access in Cloud, and rejoining creates a new membership that needs new trust.

Only the person who started a shared bot turn can approve an ordinary tool request once. The shared session view never carries the arguments. The initiating member’s app fetches them separately for the pending request, with the same membership checks. Allow once remains disabled until the input is visible. A stale decision cannot authorize a later request. Other members can only read the published transcript and see that the bot is waiting, and the project owner can also stop the run.

### The title of a shared session

A share carries the session's title, so its audience can tell sessions apart in lists before opening one. Besides that, Cloud stores who shares the session, from which project worker, with whom and since when, but nothing from inside it. Messages, file names, paths, the last activity and whether an agent is working stay on the worker. A title is sent as the person or the title generator wrote it, so one that names a file or a customer shows that name.

- **Who sends it.** The desktop creates the share without a title. Once publication succeeds, the worker sends `{action:"title",title}` to `POST /v1/branch-source` with the share's own ticket. It sends the current title if there is one and updates it when the session gets a title or someone renames it. After an outage it tries again. The author's PATCH takes no title and viewers have no route for it.
- **Placeholders stay on the worker.** Until a real title exists, a chat is named after the start of its first message. That is part of the conversation, so the worker sends nothing and lists say "Shared session". With title generation turned off, that lasts until the owner renames the session. GET `/api/projects/{localProject}/branch-sources/{chat}/title` returns `{title}` as it would be listed, or null for a placeholder. The Share dialog shows the matching text.
- **What Cloud does with it.** It turns control characters into spaces, drops invisible characters that change the text direction, joins the lines and keeps the first 200 characters. An empty result counts as no title.
- **Who gets it.** `title` is part of the share in GET `/shares` and `/shares/{share_id}`, which answer only the author and the current audience. The project owner gets it only as one of them. It is in no notice, workspace answer or project revision. A rename changes the project's revision, as any change to a share does, but not the share's own `revision`.
- **When it goes.** Cloud deletes the title in the same transaction that ends the share, whether the author, the worker, a retired project worker or a revoked grant ended it, and when the author leaves the project. A backup made earlier still holds it until the backup is deleted.

Cloud schema 25 stores the title. It counts towards the project's records.

### Worker connection for one share

The author requests a credential with POST `/v1/projects/{id}/shares/{share_id}/source`. It belongs to one source. A new credential invalidates the old one. Cloud schema 8 stores only its digest. The worker uses POST `/v1/branch-source` with its ticket and source ID to poll (`action: pending` plus `publicKey`), verify a connection (`check` plus `connectionId`), read the share (`describe`), [name the session](#the-title-of-a-shared-session) (`title`) or end the share (`end`). Ending revokes only the share the credential was issued for. Each call checks the original membership and the current share, including worker access. The credential cannot read the project, create shares or act as a member. The member API and worker callbacks share one set of temporary connections per service instance.

The viewer sends POST `/v1/projects/{id}/shares/{share_id}/relay` with `{publicKey}`. Each side presents its own one-use ticket as a bearer header on the WebSocket upgrade. Cloud checks both memberships, access, revision and source at admission and rechecks on database writes. Revocation cancels the forwarding task even during a blocked write. Pairing expires after 15 seconds. The relay uses 5-second pings, a 20-second peer timeout, a 30-second data timeout and a 10-second write deadline. It awaits each write before reading more, with 33 KiB messages, 8 KiB read buffers and 34 KiB write limits per socket. Kernel and proxy buffers are separate.

The viewer asks for `{revision,after}` using its last transcript revision and row count. The first request asks for all rows. The worker returns an encrypted four-byte length followed by chunks of up to 32 KiB. The viewer's daemon writes an empty line for each chunk of an unfinished update, so the app can tell a slow connection from a lost one. Zero means unchanged. Otherwise the JSON update carries `{revision,title,keep,rows}`. Keep the matching prefix and replace the rest, including any unfinished row that changed. Restart with an empty cursor on reconnect. A reply still being written is sent as it stands, in a row marked unfinished. The snapshot an owner reviews before sharing leaves it out, because it changes with every word.

### Running a shared session

Set `MAINFRAME_BRANCH_CLOUD_URL` on a worker to the same trusted Cloud service used by the desktop. The worker can also use a build-time `VITE_MAINFRAME_CLOUD_URL`. Require HTTPS outside loopback tests. An unconfigured worker refuses to start sharing.

The owner reviews the worker's projection and chooses the audience. After creating the grant the desktop requests a credential from `POST /v1/projects/{id}/shares/{share}/source` and passes it to the worker with the reviewed revision. Cloud keeps only a digest. The worker verifies the grant and the revision before recording the binding. While the grant is active the worker refuses to move the session.

After a restart the worker reads its bindings and contacts `POST /v1/branch-source` to answer viewers. Each credential is limited to one share. The worker checks Cloud access and its own live source before each update. Stop sharing also sends DELETE `/api/projects/{localProject}/shared-views/{source}` to the active worker. If it holds the source it stops locally and retries the Cloud revocation even after a restart. Network failure hides the transcript. A definitive revocation removes the worker binding. The worker checks the reviewed history against the current conversation and refuses to stream [a different one](#when-the-history-reads-differently) under an old grant. Before each poll it ends the share for everyone if the session was deleted or archived, its reviewed history changed, or it passed 5,000 rows or 2 MiB. It records that decision, keeps the binding until Cloud confirms the end, and retries after network or storage errors. Worker schema 65 keeps the binding when a project removal deletes the session.

### When the history reads differently

After a restart the worker reads a session from the provider's own records. They can hold the same conversation in another form. These differences keep the share:

- Other message IDs, spacing, or one text where there were two.
- A steered prompt at another place in its turn.
- A tool call, or a reply that was stopped or failed, that the provider didn't keep.
- An attached file or command as tags, or an image whose file is gone. Viewers never see the tags. A prompt that was only an attachment reads `[Attachment unavailable]`.
- A missing slash command that the provider ran itself.

The worker stores hashes of the reviewed prompts and finished replies. The session must still open with the same prompts in the same order, and every finished reply must still be there in order. A rewind, an edited prompt or a reply from another branch ends the share.

When the share ends for this reason the worker sends `{action:"end",reason:"history_changed"}`. People in its audience then get 410 `share_history_changed` from GET `/v1/projects/{id}/shares/{share_id}`, and the app says that the conversation changed. Everyone else gets 404. Worker schema 79 keeps the reason through a restart.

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

For a live share the worker asks Cloud once, with the share's own ticket and `action: describe` on `POST /v1/branch-source`. If Cloud can't answer, `checked` is false and `share` is what Cloud last said, or absent if it never answered. Worker schema 77 stores that answer.

## Checking a shared bot’s audience

The shared bot directory includes `workerName` and `audienceRevision`. Each message carries the reviewed revision. Cloud returns the worker’s current revision to the bot during its ticket check, including for a ticket issued before a membership change. A different revision returns 409 before the worker creates a chat or runs a provider. The client keeps the unsent text.

A shared bot answers one message at a time in a conversation. Another message while it works returns 409 and is never queued, so nothing is left to run after a member loses access. Repeating a request that was already accepted still returns its conversation. A member can have eight questions running with one bot. A ninth returns 409, because all of them run on the server the audience shares.

The bot’s worker holds no credential of its own, and a ticket lasts five minutes, so the ticket check also returns two things that outlast it:

- `projectOwner` says whether the caller owns the project now. The worker lets the owner stop any run. Only the person who started a conversation can answer its requests or review their input.
- `receipt` stands for the member’s access to this bot. It opens nothing and stays the same for that membership and bot. `POST /v1/bot-access/standing` takes `{projectId,workerId,botId,receipt}` and returns `{data:{active,removed}}`. `removed` says that the [bot was removed](#creating-editing-and-removing-a-shared-bot) while the member can still read it. An unknown receipt reads like an ended access, `{active:false,removed:false}`. Cloud schema 30 stores the receipts.

About every 30 seconds the worker asks for each member with a provider session open there, up to eight members at the same time. When `active` is false it stops their turns and tasks and closes those sessions, which ends the schedules their agent set. The conversations stay readable. It changes nothing when Cloud can’t be reached, answers with an error or predates receipts, and logs once that a receipt is missing. Deploy Cloud before the workers.

The bot reads the whole request before it checks the ticket. A message that waited for the member's earlier one is checked again when its turn comes.

## Creating, editing and removing a shared bot

The routes are under `/v1/projects/{id}/shared-bots`. Only the current project owner can create a bot, which needs access to its worker, and read its settings, edit or remove it, which doesn't. Use `createCloudBotsApi`.

| Route | Result |
| --- | --- |
| POST | Takes `{workerId,name,instructions,skills,adapterId,model,requestId}` and returns the new bot. |
| GET `/{botId}` | The bot plus its `instructions`. |
| PUT `/{botId}` | Takes `{revision,name,instructions,model,audience,membershipIds?}`, replaces all of them and returns the same shape as GET. |
| DELETE `/{botId}?revision=N` | Removes the bot and returns it. Removing it again returns it unchanged. |
| GET `?removed=true` | The removed bots whose conversations the caller can still read. The plain list leaves them out. |

- **Creation.** The bot is created whole or not at all, and no template is created. The same `requestId` with the same bot returns the one it created. With a different bot it returns 409 `request_id_reused`.
- **Revision.** A bot starts at `revision` 1. An edit or removal based on an older one returns 409 `stale_revision` and saves nothing. Editing a removed bot returns 409 `bot_removed`.
- **Audience.** `project` is everyone with access to the bot's worker. `selected` is the teammates in `membershipIds`, each of whom needs access to that worker, plus the project owner. Everyone in the audience sees `audience` and `membershipIds`, because they read each other's conversations. A change raises `audienceRevision`, so a message reviewed for the old audience returns 409. Someone who leaves the audience loses their tickets at once and needs a new one if they return. Transferring the project also raises it for a selected audience, and ends the former owner's tickets unless they are in it.
- **Earlier conversations.** Whoever joins the audience can read every conversation with the bot, including those from before they joined, so the client says so before the owner saves and in the bot's message box.
- **Next turn.** The worker reads name, instructions, model and audience from Cloud with every message, so an edit applies to the next turn of open conversations too. A running turn keeps what it started with. `model: null` means the worker's default for that provider.
- **Removal.** The ticket check returns `bot.removed: true`. The worker still lists and shows the conversations and refuses every new message with 409. A turn that is running when the worker learns of the removal, within about 30 seconds, can finish. Its author can stop it or answer its requests, and the project owner can stop it. The worker closes every other provider session of the bot, and this one at the next check after the turn, which ends their tasks and schedules. Keep the bot's environment while people need its conversations.

Provider and skills are fixed at creation. Cloud schema 20 stores these fields. Schema 25 drops the template a bot came from.

## Project settings

GET `/v1/projects/{id}/settings` returns `{sharedBotVoice,revision}` to every member. The project owner sends PUT with the same shape and the revision they read. A stale one returns 409 `stale_revision`.

`sharedBotVoice` says whether members may use live voice with the project's shared bots. It is false until the owner allows it. Cloud only stores and serves it, so whatever starts a voice session has to check it. The desktop and phone apps ask at the start of a session and before each message, so turning it off takes effect at the next message. Cloud schema 21 adds it.

## Worker drafts and publication

Worker schema 67 records the origin of each draft. Capturing local files sets `locallyCreated`. Importing a published bundle clears it. Later edits and publication leave the origin intact. For a draft that predates the migration, an existing base means the worker cannot prove local authorship.

The desktop matches the account, worker, project and original membership before opening a draft with a published base. A transient sync failure preserves the last verified membership IDs for that account in memory. Confirmed removal hides imports. A locally created original stays private and can still be edited on that worker. Publishing always requires current access.

A shared project is linked to a local one by account, worker, project and membership ID, never by name. The desktop keeps the link on that device. Rejoining starts with a new link.

An artifact link opens the latest version unless it names one. It needs current membership and a linked project on the active worker. A link never creates a project or starts a provider.

After publication, the desktop keeps a receipt scoped to the account, worker, project, membership and draft. It contains the published version IDs and the reviewed draft revision. If saving the link fails, a retry reads the current draft and attaches the confirmed version without publishing again. A later local edit needs another review.

## Checking queued work

Set `MAINFRAME_CLOUD_QUEUE_PORT` on Cloud to start a second listener on loopback. Keep that listener private. Allow only the workspace daemons through an authenticated internal proxy. The public Cloud listener serves only the authenticated route below. The internal endpoint relies on network isolation and returns no tickets, member identities or content.

`POST /v1/worker-access/queue` accepts `projectId`, `workerId` and `workspaceId`. A missing grant returns `{data:{active:false}}`. A live grant returns `{data:{active:true,epoch:N}}`. The epoch is zero before the first revocation, then identifies the last revocation for this membership on this worker. It survives a Cloud restart. Ticket renewal, signing out of a device and changes to other members do not change the epoch.

Use the same `MAINFRAME_WORKER_PROJECT_ID`, `MAINFRAME_WORKER_ID` and `MAINFRAME_WORKSPACE_ID` for a member’s daemon and gateway. Set `MAINFRAME_QUEUE_CLOUD_URL` on the daemon to the internal HTTPS base URL. Only a literal loopback IP may use HTTP in local tests. The gateway uses `MAINFRAME_CLOUD_URL` for public ticket checks. Do not configure `MAINFRAME_SHARED_BOT_ID` or `MAINFRAME_SHARED_PROJECT_ID` on either private process.

A worker outside that network, such as one installed over SSH, asks the public Cloud with a credential of its own. A ticket can’t do this, because queued work outlives the member’s connection.

1. When a member’s ticket is confirmed and no credential is saved, the gateway sends `POST /v1/workspace-queue/credential` with `{ticket, projectId, workerId, workspaceId}`. Cloud checks the ticket and returns `{data:{credential}}`. A new credential replaces the workspace’s previous one. Cloud schema 18 stores only its digest.
2. The gateway writes it to `MAINFRAME_QUEUE_CREDENTIAL_FILE` with mode `0600`. Set the same path on the daemon, and set `MAINFRAME_QUEUE_CLOUD_URL` to the public HTTPS base URL.
3. The daemon sends `POST /v1/workspace-queue` with `Authorization: Bearer <credential>` and `{projectId, workerId, workspaceId}`. The answer is the same as from the private listener. After a 401 it deletes the file, and the gateway fetches another when a member next connects.

The credential only reads whether that workspace’s grant is live, and its epoch. It keeps working after a revocation, so the worker learns that the grant ended and removes the queued prompts.

A prompt gets its epoch when queued. Cloud must confirm that epoch before the worker starts the prompt. After an outage, the worker checks again every five seconds. A missing or replaced grant removes the prompt. The check leaves the current turn, approvals and results of existing delegated work alone.

## Who gets a workspace

Cloud schema 9 records `projectWide` on each worker. The desktop selects it by default and shows who can use the worker and whose provider accounts pay for runs. Clearing it limits initial access to the owner. The server requires an explicit true value to grant team access. Existing workers keep their grants and never enroll new members automatically.

Registering with `projectWide: true` gives each current member a separate workspace in the registration transaction. Joining later creates one for that membership on each active project-wide worker. The worker revision changes on admission, so a pending shared bot mention needs a fresh audience check. Individual revocations stand for that membership. Rejoining gives the person a new workspace without the previous membership’s files, private sessions or individual shares.

The Workers tab of the project’s settings requests a ticket for the current member’s workspace when it opens, reads installed providers from that worker and releases the ticket. **Check connection** in the worker’s menu asks again and names the providers. This confirms reachability and CLI installation only. Provider sign-in and billing remain separate.
