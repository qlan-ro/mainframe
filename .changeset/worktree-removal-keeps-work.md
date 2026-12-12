---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-types": patch
"@qlan-ro/mainframe-mobile": patch
---

Archiving a session with "Delete worktree" no longer removes a worktree that another open session uses or that holds work: uncommitted changes, commits no branch, tag or remote has, a nested worktree or repository, submodule content, a paused rebase or a lock. Its branch goes only when no commit on it would be lost. The app says what it kept. Deleting a worktree from the branch menu names everything the delete would lose, with file and commit counts, and asks again when that changes before you confirm. It deletes only the branch the worktree has checked out. "Delete chat" on a session whose transcript is missing, and closing a new session before it starts, no longer delete a worktree. A session launched by an agent into a worktree that has no branch now runs in that worktree instead of the project folder.
