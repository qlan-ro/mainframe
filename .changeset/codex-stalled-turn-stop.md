---
"@qlan-ro/mainframe-app-tauri": patch
---

Show when a running Codex turn has gone 10 minutes without provider activity. Stop waits for the turn to end and closes the Codex process if that same turn stays active. Saved threads resume on the next send, and temporary threads show a context-loss notice as soon as the process stops.
