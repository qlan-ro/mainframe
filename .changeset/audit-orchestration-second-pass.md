---
"@qlan-ro/mainframe-app-tauri": patch
---

Agent orchestration fixes. After you stop a chat that had a queued message, its next turn can use the Mainframe tools again. A lead agent no longer finishes its task with "waiting for…" text while a sub-agent's result is still on its way. Agents in chats without a project can delegate tasks. A message an agent sends to a chat that holds results from before a restart is now delivered. A chat whose first prompt fails, or whose caller was stopped while it was being created, is archived instead of left behind. Cancelling a delegated task reports an error when the cancel could not be saved. Waits no longer hand back a remaining time the next call rejects, and long chat reads with non-Latin text stay within the tool's size limit.
