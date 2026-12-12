---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-types": patch
"@qlan-ro/mainframe-mobile": patch
---

Archiving a session with "Delete worktree" no longer removes a worktree that another open session uses or that holds work: uncommitted changes, commits no branch, tag or remote has, a nested worktree or repository, submodule content, a paused rebase or a lock. Its branch goes only when no commit on it would be lost. The app says what it kept. Deleting a worktree from the branch menu names everything the delete would lose and asks again if any of it changes before the delete runs, even when the counts stay the same. It deletes the exact worktree you picked, only when it belongs to this project, and only together with its checked-out branch. Every session running in it, including sessions of other projects inside it, is stopped and told. When git refuses, the app says so instead of reporting success. "Delete chat" on a session whose transcript is missing, and closing a new session before it starts, no longer delete a worktree. A session launched by an agent into a worktree that has no branch now runs in that worktree instead of the project folder.
