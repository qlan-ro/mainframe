---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-types": patch
---

Code intelligence in the editor recovers better when it reconnects. A worktree chat gets a language server rooted at its own checkout instead of sharing the main checkout's. Reloading while a slow server such as jdtls is still starting no longer sends it a second `initialize`, and the server still receives `initialized` when the first editor left before sending it. Requests a server sends while no editor is connected, or that a departing editor never answered, get a reply, so the server no longer waits for one forever. Documents a departing editor had open are closed, so reopening them after a reconnect works. The unused `LspServerConfig` type is removed.
