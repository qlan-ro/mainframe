---
"@qlan-ro/mainframe-app-tauri": minor
---

A project worker's gateway now reaches its daemon on a private Unix socket, so another login on the server can't take over the daemon's port and receive a member's request. An agent's build that runs out of memory no longer stops the whole worker. An older app no longer starts an older release on newer data after a reboot. Pages an agent renders in a session get past the gateway. An operator-run project workspace now also needs `MAINFRAME_GATEWAY_SOCKET` on the daemon and the gateway, which replaces `MAINFRAME_WORKER_DAEMON_PORT`.
