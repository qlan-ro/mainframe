# Connecting a project worker

A project owner adds a worker in **Add worker → Project worker**, in one of two ways:

- **Set up a server over SSH.** Mainframe installs the worker and starts the owner’s workspace. See [Install over SSH](#install-over-ssh).
- **Use a server that’s already set up.** This registers its public ID in Cloud and installs nothing. An operator starts the environments described from [Find the routes](#find-the-routes) on.

Both need HTTPS routing to each workspace’s address. A personal worker is separate: it belongs to one person, is never shared and can’t become a project worker.

## Install over SSH

The desktop app installs a release into `~/.mainframe-project-workers/<public ID>/` on the server, with its own home folder, so its provider sign-ins stay apart from a personal worker at the same login. It then registers the worker and starts a daemon and a gateway for the owner’s workspace.

- **Only the owner gets a workspace.** Cloud tells the app only the owner’s workspace ID, so the worker is registered without access for other members. Granting access later creates their Cloud records but not their environments, which an operator has to start. The grant dialog says so, and so does the message a member gets when the worker doesn’t answer.
- **It runs no shared bots.** The setup starts nothing for them, so **Create shared bot** leaves the worker out on the Mac that installed it. Cloud doesn’t record how a worker was installed, so another Mac still offers it. A bot created there waits until an operator starts [its environment](#find-the-routes).
- **Other logins on the server can’t use the daemon.** The first start creates a gateway key that only the worker’s login can read. The daemon refuses every request without it. Anyone who can act as that login, or as root, can still read the key and the workspace’s files.
- **The Cloud operator routes the address.** The setup says so before it starts. If the last step can’t reach the worker, it shows the workspace’s address, the server and the gateway port. Route one to the other with HTTPS and WebSocket forwarding, then retry.
- **After the server restarts,** the worker starts again by itself where systemd runs services for this login. See [Restart after a reboot](#restart-after-a-reboot). Otherwise choose **Check setup** in the project’s settings on the Mac that installed the worker. It starts the workspace again before checking it.
- **Queued messages check access with Cloud directly.** The gateway fetches a credential for this one workspace when a member first connects. Cloud has to run a version with schema 18. With an older Cloud, messages sent while nothing is running work and queued ones wait.

The Linux release has to include `mainframe-worker-gateway`. Releases built before it was added to the archive can’t run a project worker, and the start step says so.

A worker installed by an earlier release keeps its earlier behavior until you set it up again with this one.

### Restart after a reboot

Each process is a systemd user service in the login’s own `~/.config/systemd/user`: `mainframe-personal-worker-daemon` for a personal worker, `mainframe-project-worker-<public ID>-daemon` and `-gateway` for a project worker. Setup never uses root or changes system files. Services outlive an SSH session only while the login lingers, so setup turns lingering on when the server lets the login do that itself. The start step replies with one of these:

| Reply | Meaning |
| --- | --- |
| `automatic` | The worker starts again after a reboot. |
| `needs-linger` | An administrator has to run `loginctl enable-linger <login>`. Then start the worker again from the app. |
| `unsupported` | This login has no systemd user services. Start the worker from the app after a reboot. |

In the last two cases the worker still runs, as before. The service runs the same start file as the app, so a reboot brings back the release and ports that ran last. It never returns to an older release.

`personal_worker_stop` ends a worker of either kind. It removes the processes, services, start files, gateway key and queue credential. Data, releases and provider sign-ins stay, and so does lingering, because other services at that login may rely on it. No screen calls it yet. To stop one by hand, run `systemctl --user disable --now` on its services.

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
| Both | `MAINFRAME_WORKER_PROJECT_ID`, `MAINFRAME_WORKER_ID` and `MAINFRAME_WORKSPACE_ID` from the Cloud row and project. `MAINFRAME_GATEWAY_KEY_FILE`, one file that both can read |
| `mainframe-daemon` | `MAINFRAME_DATA_DIR` on persistent storage, `DAEMON_PORT`, `MAINFRAME_QUEUE_CLOUD_URL` for the private queue service, `MAINFRAME_BRANCH_CLOUD_URL` for branch sharing |
| `mainframe-worker-gateway` | `MAINFRAME_WORKER_DAEMON_PORT` equal to `DAEMON_PORT`, a different `MAINFRAME_GATEWAY_PORT` and the public HTTPS `MAINFRAME_CLOUD_URL` |

Create the key file before either process starts: 64 lowercase hex characters from a random source, owned by the login that runs both, with mode `0600`. **Neither process starts in a workspace without it**, so add it before you update an existing environment. For example, `(umask 077; openssl rand -hex 32 > gateway.key)`.

The gateway validates a ticket, strips it and forwards the request over loopback with the key in `X-Mainframe-Gateway-Key`. The daemon answers 401 to any HTTP, streaming or WebSocket request without the key. There are two exceptions. `GET /health` returns only `{"status":"ok"}`, and `POST /mcp` takes the token each of the daemon’s own agents gets. Personal-worker strict pairing mode would require another credential. See [queued work](CLOUD.md#checking-queued-work) for the private callback listener and the consequences of an outage.

## Shared specialist

Start a dedicated daemon in the bot’s environment with its own persistent data directory, project files and provider configuration. Create the local project there first. Never use a member’s home, provider sign-in or workspace for this service.

Set `MAINFRAME_SHARED_BOT_ID` to `bot_id`, `MAINFRAME_WORKER_ID` to `worker_id` and `MAINFRAME_WORKER_PROJECT_ID` to the Cloud project ID. Set `MAINFRAME_SHARED_PROJECT_ID` to the **local** project ID on that bot daemon. Set `MAINFRAME_CLOUD_URL` to the public HTTPS service. Leave `MAINFRAME_WORKSPACE_ID` and `MAINFRAME_QUEUE_CLOUD_URL` unset. Expose only `/shared-bot/` routes at the bot origin. Reject every other route, including the daemon API, pairing, sockets and MCP.

## Check the connection

1. As a member, open **Project settings → Workers → Check setup**. This checks access and provider installation. Verify sign-in separately with a test turn.
2. With two test accounts, open the same worker. Write a different file in each workspace. Reconnect and verify that each member sees only their own files and private sessions.
3. Start a turn and queue another message. Revoke that member’s access. Verify that the client disconnects, the running turn can finish and the queued message never starts. Restore access and check the same workspace. An old share must remain closed.
4. Open a shared bot with both accounts. Verify that only the initiator can act on its tool request. Remove access between selecting the bot and sending a question. The text must remain unsent.
