---
"@qlan-ro/mainframe-app-tauri": minor
"@qlan-ro/mainframe-types": minor
"@qlan-ro/mainframe-client-core": minor
"@qlan-ro/mainframe-ui": minor
---

Hand off a chat to another of your workers, or to someone in a shared project. The conversation, unpushed commits and uncommitted changes go along. Before anything is sent, you review what goes and what stays behind, with a warning about files that look like secrets. The Git changes can be up to 50 MB.

A chat you hand to your own worker opens there and leaves the old place in the sidebar. A person first accepts the chat and picks one of their own workers. You can take the offer back until they have it. An agent can suggest a hand-off, and you confirm or decline it in the chat.

Chats that run in the project folder can be handed off or moved when the project also has Mainframe worktrees. The review shows commit IDs correctly when Git is set to show signatures in the log. A chat that arrives from another worker no longer shows its worktree folder as a new file in the project.

Cloning a project removes the hidden partial copy that an earlier clone left in the same folder when the app stopped halfway.
