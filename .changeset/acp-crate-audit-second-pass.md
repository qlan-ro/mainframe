---
"@qlan-ro/mainframe-app-tauri": patch
---

Fix chat sync edge cases. Text typed into a question the daemon refuses no longer reaches its log, two questions can no longer share one answer field, and a client that reconnects after messages were regrouped gets the full window instead of a wrong partial update. Deleting a chat while a prompt is being sent no longer leaves an entry behind in the daemon.
