---
"@qlan-ro/mainframe-app-tauri": patch
---

Fix background commands in projects whose path contains a space, an underscore or another special character: their output can be opened, they come back after a daemon restart, and they end when their process does. Stopping a command now also stops child processes that outlive it. Recovering commands after a restart takes about a second instead of more than a minute when there are hundreds of them.
