---
"@qlan-ro/mainframe-app-tauri": patch
---

The daemon now keeps one week of `server.*.log` files while it runs. Before, it only pruned old logs at startup, so a daemon running for weeks kept every day. New data and log directories are now created readable only by you. At startup an existing `~/.mainframe` that other local users could read is restricted, because it holds the auth secret, the database and the logs. A directory chosen with `MAINFRAME_DATA_DIR` keeps its permissions; only its `config.json` is restricted, as before.
