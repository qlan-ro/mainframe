---
"@qlan-ro/mainframe-app-tauri": patch
---

Handing a chat to another worker or person now stops its agent's timers on the original, and the review names them. It no longer misses an edit made right after staging, leaves uncommitted submodule work behind without saying so, refuses a project because of its own worktrees, or fails when the destination ignores one of the new files. Shared bots can no longer start other agents, whose questions nobody could answer. Messages queued before a bot was removed stay in the queue instead of running, and an approved handoff that never started can be declined.
