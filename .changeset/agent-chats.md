---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-client-core": patch
---

Commands an agent runs in your project no longer run in production mode when you use the desktop app. Installing packages in a Node project now includes the development tools.

A resumed Claude chat keeps its full task list when Claude adds or updates a task.

Claude chats keep their history and can be resumed and imported when CLAUDE_CONFIG_DIR points to another folder. Projects added through a linked folder list their Claude sessions for import and keep the chat history when a chat moves to a worktree.

Claude replies stream live again after a slow or failed version check, without a restart.

A permission request that arrives just after you leave your Mac reaches your phone once the Mac is idle, if it still needs an answer.
