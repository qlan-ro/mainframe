# Connecting a project worker

A project owner adds a worker in **Add worker → Project worker**, in one of two ways:

- **Set up a server over SSH.** Mainframe installs the worker and starts the owner’s workspace. See [Install over SSH](#install-over-ssh).
- **Use a server that’s already set up.** This registers its public ID in Cloud and installs nothing. An operator starts the environments described from [Find the routes](#find-the-routes) on.

Both need HTTPS routing to each workspace’s address. A personal worker is separate: it belongs to one person, is never shared and can’t become a project worker.

## Install over SSH

The desktop app installs a release into `~/.mainframe-project-workers/<public ID>/` on the server, with its own home folder, so its provider sign-ins stay apart from a personal worker at the same login. It then registers the worker and starts a daemon and a gateway for the owner’s workspace.

- **Only the owner gets a workspace.** Cloud tells the app only the owner’s workspace ID, so the worker is registered without access for other members. Granting access later creates their Cloud records but not their environments, which an operator has to start.
- **Use a server that only the owner signs in to.** The gateway has no credential for the daemon, so the daemon trusts every program on the server’s loopback interface.
- **Route the address yourself.** If the last step can’t reach the worker, it shows the workspace’s HTTPS address and the gateway port on the server. Point one at the other, then retry.
- **After the server restarts,** choose **Check setup** in the project’s settings on the Mac that installed the worker. It starts the workspace again before checking it.
- **Queued messages don’t start.** They need the private queue service in `MAINFRAME_QUEUE_CLOUD_URL`, which this setup doesn’t configure. Messages sent while nothing is running work.

The Linux release has to include `mainframe-worker-gateway`. Releases built before it was added to the archive can’t run a project worker, and the start step says so.

## Find the routes

Run these queries in the Cloud operator environment with a read-only connection to the [Cloud database](CLOUD.md), schema 11. Bind `:project` to the Cloud project ID and `:public_id` to the public worker ID the owner entered. Use the resulting `worker_id` for the worker configuration. The public ID is only a lookup key within that project.

```sql
SELECT g.worker_id, g.workspace_id, lower(hex(g.workspace_id)) AS host_label
FROM live_worker_grants g
JOIN project_workers w ON w.id = g.worker_id
WHERE g.project_id = :project AND w.public_id = :public_id;
```

```sql
SELECT b.worker_id, b.id AS bot_id, b.sandbox_id,
       'bot-' || lower(hex(b.id)) AS host_label
FROM shared_bots b
JOIN project_workers w ON w.id = b.worker_id AND w.project_id = b.project_id
WHERE b.project_id = :project AND w.public_id = :public_id
  AND w.retired_at IS NULL;
```

Each row needs a separate environment, including a bot with `removed_at` set, whose conversations stay readable. Use the workspace ID or sandbox ID as its durable storage key. Repeat the inventory after invitations, bot creation and grant changes. An absent row never authorizes deleting a disk. Restoration of an individual grant should reconnect the same workspace. Rejoining the project creates a new membership and workspace.

Build desktop with `VITE_MAINFRAME_CLOUD_URL` and `VITE_MAINFRAME_WORKER_DOMAIN`. For Pocket shared bots use `EXPO_PUBLIC_MAINFRAME_CLOUD_URL` and `EXPO_PUBLIC_MAINFRAME_WORKER_DOMAIN`. The domain is a lowercase DNS suffix without a scheme, port or path. Each origin is `https://<host_label>.<domain>`. Serve only known names. Never redirect a request carrying a ticket or record authorization headers, query strings, request bodies or signal contents in access logs.

## Private workspace

Give each member a separate filesystem, home, process and network namespace, daemon data directory and provider configuration. Use a private loopback interface per environment. Never expose the daemon port or share a loopback interface with another member. Route the origin to the gateway. Forward WebSocket upgrades as well as HTTP requests. Disable any daemon tunnel and keep the internal queue listener inaccessible to clients.

| Process | Configuration |
| --- | --- |
| Both | `MAINFRAME_WORKER_PROJECT_ID`, `MAINFRAME_WORKER_ID` and `MAINFRAME_WORKSPACE_ID` from the Cloud row and project |
| `mainframe-daemon` | `MAINFRAME_DATA_DIR` on persistent storage, `DAEMON_PORT`, `MAINFRAME_QUEUE_CLOUD_URL` for the private queue service, `MAINFRAME_BRANCH_CLOUD_URL` for branch sharing |
| `mainframe-worker-gateway` | `MAINFRAME_WORKER_DAEMON_PORT` equal to `DAEMON_PORT`, a different `MAINFRAME_GATEWAY_PORT` and the public HTTPS `MAINFRAME_CLOUD_URL` |

The gateway validates a ticket and strips it before forwarding to the daemon over trusted loopback. Personal-worker strict pairing mode would require another credential. Use the gateway only where no other tenant can reach that loopback port. See [queued work](CLOUD.md#checking-queued-work) for the private callback listener and the consequences of an outage.

## Shared specialist

Start a dedicated daemon in the bot’s environment with its own persistent data directory, project files and provider configuration. Create the local project there first. Never use a member’s home, provider sign-in or workspace for this service.

Set `MAINFRAME_SHARED_BOT_ID` to `bot_id`, `MAINFRAME_WORKER_ID` to `worker_id` and `MAINFRAME_WORKER_PROJECT_ID` to the Cloud project ID. Set `MAINFRAME_SHARED_PROJECT_ID` to the **local** project ID on that bot daemon. Set `MAINFRAME_CLOUD_URL` to the public HTTPS service. Leave `MAINFRAME_WORKSPACE_ID` and `MAINFRAME_QUEUE_CLOUD_URL` unset. Expose only `/shared-bot/` routes at the bot origin. Reject every other route, including the daemon API, pairing, sockets and MCP.

## Check the connection

1. As a member, open **Project settings → Workers → Check setup**. This checks access and provider installation. Verify sign-in separately with a test turn.
2. With two test accounts, open the same worker. Write a different file in each workspace. Reconnect and verify that each member sees only their own files and private sessions.
3. Start a turn and queue another message. Revoke that member’s access. Verify that the client disconnects, the running turn can finish and the queued message never starts. Restore access and check the same workspace. An old share must remain closed.
4. Open a shared bot with both accounts. Verify that only the initiator can act on its tool request. Remove access between selecting the bot and sending a question. The text must remain unsent.
