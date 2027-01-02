# Connecting a project worker

A project owner adds a worker in **Add worker** by choosing the project under **Who can use it**, in one of two ways:

- **Set up a server over SSH.** Mainframe installs the worker and starts the owner’s workspace. See [Install over SSH](#install-over-ssh).
- **Use a server that’s already set up.** This registers its public ID in Cloud and installs nothing. An operator starts the environments described from [Find the routes](#find-the-routes) on.

Both need HTTPS routing to each workspace’s address. A personal worker is separate: it belongs to one person, is never shared and can’t become a project worker. It takes no request without a pairing token, also not through the local end of an SSH tunnel, and the app refuses a worker that would.

## Install over SSH

The desktop app installs a release into `~/.mainframe-project-workers/<public ID>/` on the server, with its own home folder, so its provider sign-ins stay apart from a personal worker at the same login. It then registers the worker and starts a daemon and a gateway for the owner’s workspace.

- **Only the owner gets a workspace.** Cloud tells the app only the owner’s workspace ID, so the worker is registered without access for other members. Allowing a member later creates their Cloud records but not their environments, which an operator has to start. The access dialog says so, and so does the message a member gets when the worker doesn’t answer.
- **It runs no shared bots.** The setup starts nothing for them, so **New bot** leaves the worker out on the Mac that installed it. Cloud doesn’t record how a worker was installed, so another Mac still offers it. A bot created there waits until an operator starts [its environment](#find-the-routes).
- **Other logins on the server can’t use the daemon.** The gateway reaches the daemon on a Unix socket in the worker’s `run` folder, which only the worker’s login can open. It sends nothing unless a process of its own login answers there. The daemon also refuses every request without the gateway key, which the first start creates for that login alone. Anyone who can act as that login, or as root, can still read the key and the workspace’s files.
- **An HTTPS proxy on that server forwards the address.** The gateway listens only on the server’s loopback, so nothing outside can reach its port. The setup says so before it starts. If the last step can’t reach the worker, it shows the workspace’s address and the port. See [Forward the address](#forward-the-address), then retry.
- **After the server restarts,** the worker starts again by itself where systemd runs services for this login. See [Restart after a reboot](#restart-after-a-reboot). Otherwise choose **Check connection** in the worker’s menu, on the Workers tab of the project’s settings, on the Mac that installed the worker. It starts the workspace again before checking it.
- **Queued messages check access with Cloud directly.** The gateway fetches a credential for this one workspace when a member first connects. Cloud has to run a version with schema 18. With an older Cloud, messages sent while nothing is running work and queued ones wait.

The server needs glibc 2.31 or newer, as in Ubuntu 20.04 or Debian 11. The install step checks that the release runs there and says so when it can’t.

The Linux release has to include `mainframe-worker-gateway`. Releases built before it was added to the archive can’t run a project worker, and the start step says so.

A worker keeps its release when you update the app. While its release is older than the app, its menu in the project’s settings has **Update worker** on the Mac that installed it. Work running on the worker stops, for teammates too, so nothing updates it without asking. Its sessions, files and sign-ins stay. **Check connection** starts the release that is already there.

### Forward the address

Run an HTTPS proxy on the worker’s own server. It forwards the workspace’s address to `127.0.0.1:<port>`, WebSocket connections included. Setup shows both. Whoever manages the worker domain adds a DNS record that leads the address to the server:

```
<host_label>.workers.example.com.  A  203.0.113.10
```

With [Caddy](https://caddyserver.com), these lines in the `Caddyfile` are enough. Caddy gets the certificate itself and forwards WebSocket connections:

```
<host_label>.workers.example.com {
	reverse_proxy 127.0.0.1:41234
}
```

Open ports 80 and 443 on the server, never the gateway’s port. The port stays the same across restarts and updates, unless another program took it. Then **Check connection** can’t reach the worker, and `run/gateway.port` in the worker’s folder holds the new one.

### Restart after a reboot

Each process is a systemd user service in the login’s own `~/.config/systemd/user`: `mainframe-personal-worker-daemon` for a personal worker, `mainframe-project-worker-<public ID>-daemon` and `-gateway` for a project worker. Setup never uses root or changes system files. Services outlive an SSH session only while the login lingers, so setup turns lingering on when the server lets the login do that itself. The start step replies with one of these:

| Reply | Meaning |
| --- | --- |
| `automatic` | The worker starts again after a reboot. |
| `needs-linger` | An administrator has to run `loginctl enable-linger <login>`. Then start the worker again from the app. |
| `unsupported` | This login has no systemd user services. Start the worker from the app after a reboot. |

In the last two cases the worker still runs, as before. The service runs the same start file as the app, so a reboot brings back the release and ports that ran last. An older app that starts the worker later gets that release too. If its files are gone, the start stops with a request to update the app.

If the server runs out of memory and the kernel kills one process, such as an agent’s build, the daemon and its other sessions keep running.

`personal_worker_stop` ends a worker of either kind. It removes the processes, services, start files, gateway key and queue credential. Data, releases and provider sign-ins stay, and so does lingering, because other services at that login may rely on it. No screen calls it yet. To stop a project worker by hand, log in as its login and set `id` to its public ID:

```sh
id=<public ID>
root=~/.mainframe-project-workers/$id
run=$root/run
units=~/.config/systemd/user
for part in gateway daemon; do
  systemctl --user disable --now mainframe-project-worker-$id-$part.service
  pid=$(cat "$run/$part.pid")
  case "$(readlink "/proc/$pid/exe")" in "$root"/*) kill "$pid" ;; esac
  rm -f "$units/mainframe-project-worker-$id-$part.service"
done
systemctl --user daemon-reload
rm -f "$run"/*.launch "$run"/*.pid "$run/gateway.key" "$run"/queue.credential* "$run/daemon.sock"
```

**Delete those files too.** Stopping the services leaves them behind, and the gateway key and queue credential are secrets. For a personal worker the folder is `~/.mainframe-personal-worker/run` and the only service is `mainframe-personal-worker-daemon.service`. The start files also record which release ran last, so start the worker again only with that release or a newer one.

## Folders and Run on

A named project links to any number of folders, and two projects can link to the same one without sharing bots or memory. Detaching a folder leaves its files alone. A project added from a folder keeps that one folder.

A session keeps the folders it started with. Later changes to the project's links affect only new sessions. If one of its folders is missing, a send is refused until it is back.

**Run on** starts a session on another worker and copies no files there. The person confirms the matching project, accepts the checkout and picks each additional folder. Names never match any of these. A project worker without a project gets a new, empty one for the shared project, already linked.

## Leaving a project worker

The app goes back to the previous worker when access ends, on sign-out and shortly before a ticket runs out that it couldn't renew. A failed check alone doesn't end the visit while the ticket is valid. Running jobs go on. Text that wasn't sent is never carried to another worker by a forced return, and once access has ended it is deleted. An ended ticket is never used again, so there is no way back except opening the worker anew.

## Roll back an upgrade

Stop the worker and restore a copy of its data directory from before the upgrade, together with the older release. Never lower the schema number of an upgraded database. An older daemon opens a newer database with only a warning, and its writes can fail. Keep the upgraded copy if it holds new sessions.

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
| Both | `MAINFRAME_WORKER_PROJECT_ID`, `MAINFRAME_WORKER_ID` and `MAINFRAME_WORKSPACE_ID` from the Cloud row and project. `MAINFRAME_GATEWAY_KEY_FILE`, one file that both can read. `MAINFRAME_GATEWAY_SOCKET`, the path of the Unix socket the daemon creates and the gateway connects to |
| `mainframe-daemon` | `MAINFRAME_DATA_DIR` on persistent storage, `DAEMON_PORT`, `MAINFRAME_QUEUE_CLOUD_URL` for the private queue service, `MAINFRAME_BRANCH_CLOUD_URL` for branch sharing |
| `mainframe-worker-gateway` | `MAINFRAME_GATEWAY_PORT`, different from `DAEMON_PORT`, and the public HTTPS `MAINFRAME_CLOUD_URL` |

Create the key file before either process starts: 64 lowercase hex characters from a random source, owned by the login that runs both, with mode `0600`. **Neither process starts in a workspace without it**, so add it before you update an existing environment. For example, `(umask 077; openssl rand -hex 32 > gateway.key)`. Put the socket in a folder that the same login owns with mode `0700`, or the daemon doesn’t start. Its path may have at most 107 bytes on Linux. A relative path starts at the process’s working directory.

The gateway validates a ticket, strips it and forwards the request to the socket with the key in `X-Mainframe-Gateway-Key`. Open sockets and downloads stay connected while the app [renews its ticket](CLOUD.md#open-connections). The daemon answers 401 to any HTTP, streaming or WebSocket request without the key, on the socket and on its port. The port stays open for the daemon’s own agents. There are two exceptions. `GET /health` returns only `{"status":"ok"}`, and `POST /mcp` takes the token each of the daemon’s own agents gets. Personal-worker strict pairing mode would require another credential.

One route takes no member ticket: `GET /api/html-preview-document/<preview>`, a page an agent rendered in a session. A frame loads it and can’t send headers, so its URL carries a ticket of its own. The daemon gives one only to a member the gateway has just checked. It opens that one page once, within 60 seconds, even if the member’s access ends in that time.

See [queued work](CLOUD.md#checking-queued-work) for the private callback listener and the consequences of an outage.

## Shared specialist

Start a dedicated daemon in the bot’s environment with its own persistent data directory, project files and provider configuration. Create the local project there first. Never use a member’s home, provider sign-in or workspace for this service.

Set `MAINFRAME_SHARED_BOT_ID` to `bot_id`, `MAINFRAME_WORKER_ID` to `worker_id` and `MAINFRAME_WORKER_PROJECT_ID` to the Cloud project ID. Set `MAINFRAME_SHARED_PROJECT_ID` to the **local** project ID on that bot daemon. Set `MAINFRAME_CLOUD_URL` to the public HTTPS service. Leave `MAINFRAME_WORKSPACE_ID` and `MAINFRAME_QUEUE_CLOUD_URL` unset. Expose only `/shared-bot/` routes at the bot origin. Reject every other route, including the daemon API, pairing, sockets and MCP.

With these variables set, the daemon itself answers only `/shared-bot/`, `/health` and `/mcp`, also on loopback. The bot's agent runs next to it and could otherwise read or steer other members' conversations through its port. `/mcp` takes the token each agent gets. Create the project and choose the provider's default model before you set the variables. To change either later, start the daemon once without them. The agent's commands still run as the daemon's login, so they can read its files.

## Check the connection

1. As a member, open **Project settings → Workers** and choose **Check connection** in the worker’s menu. This checks access and provider installation. Verify sign-in separately with a test turn.
2. With two test accounts, open the same worker. Write a different file in each workspace. Reconnect and verify that each member sees only their own files and private sessions.
3. Start a turn and queue another message. Revoke that member’s access. Verify that the client disconnects, the running turn can finish and the queued message never starts. Restore access and check the same workspace. An old share must remain closed.
4. Open a shared bot with both accounts. Verify that only the initiator can answer its tool request, and that the project owner can stop the run. Remove access between selecting the bot and sending a question. The text must remain unsent. Remove access while a run is going. It must stop within a minute and stay readable for the other account.
