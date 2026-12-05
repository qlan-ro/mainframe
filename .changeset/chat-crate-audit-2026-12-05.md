---
"@qlan-ro/mainframe-app-tauri": patch
---

Fix several chat edge cases. A message sent to a session whose worktree was deleted now fails instead of looking sent, and a refused slash command no longer stays in the transcript. A queued message that the agent picks up straight away no longer stays stuck in the queue. Approving a permission when the agent cannot restart now reports the failure, and a finished turn clears any approval prompts still showing. Archiving a session keeps shared launch processes and tunnels running when the session list cannot be read. Recreating a missing worktree reports a git failure instead of succeeding silently. Disabling a worktree no longer deletes the directory when saving the change fails. A failed fork into a new worktree no longer leaves an extra session behind, and a cancelled worktree switch no longer blocks later switches.
