---
'@qlan-ro/mainframe-app-tauri': minor
'@qlan-ro/mainframe-types': minor
'@qlan-ro/mainframe-client-core': minor
'@qlan-ro/mainframe-ui': minor
---

Hand off a chat to another of your workers, or to someone in a shared project. The conversation, unpushed commits and uncommitted changes go along. The dialog opens on the worker you used last and shows what goes and what stays behind before anything is sent. A new file that looks like a secret can stay behind with one click. The Git changes can be up to 50 MB.

A chat moves to your own worker in the background while you work on something else, and you can cancel until it is handed over. It then leaves its old place in the sidebar. If a worker goes offline, the chat goes on in one place only. Keep Mainframe open until the move is done. A person first accepts the chat and picks one of their own workers. You can take the offer back until they have it. An agent can suggest a hand-off, and you confirm or decline it in the chat.

Chats that run in the project folder can be handed off or moved when the project also has Mainframe worktrees. The review shows commit IDs correctly when Git is set to show signatures in the log. A chat that arrives from another worker no longer shows its worktree folder as a new file in the project.

Cloning a project removes the hidden partial copy that an earlier clone left in the same folder when the app stopped halfway.
