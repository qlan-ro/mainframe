---
"@qlan-ro/mainframe-app-tauri": patch
---

Show when Codex has gone 10 minutes without reporting activity. Stop waits for Claude or Codex to finish, then closes the provider process if the turn is still running. If stopping Codex closes a temporary thread, the chat shows the context loss immediately.
