---
'@qlan-ro/mainframe-ui': minor
---

Archiving a session with its worktree knows when the work is in main, also after a squash merge, and deletes the branch too. A commit that isn't in main is named, and its branch stays. Finished sub-agents no longer keep a worktree: they are archived with their session.

Reports and pictures the chat links to, but git ignores, stay with the session when its worktree is deleted. The question lists them, and the links in the archived chat still open.
