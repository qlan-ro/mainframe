---
'@qlan-ro/mainframe-ui': minor
---

Archiving a session with its worktree knows when the work is in main, also after a squash merge, and deletes the branch too. A commit that isn't in main is named, and its branch stays. Finished sub-agents no longer keep a worktree: they are archived with their session.

Reports and pictures the chat links to, but git ignores, stay with the session when its worktree is deleted. The question lists them, and the links in the archived chat still open, also in a session that got the link from a sub-agent and after you go on in the project's folder.

Settings says how many worktrees there are and how much space they take. "Free up space…" sorts them into those that can go and those that stay, each with its reason, and deletes the first group. Branches always stay, and so does a worktree with ignored files that are nowhere else, such as a local database. Below 10 GB free, a line above the message box says so and leads there. A step that failed because the disk is full says that.

Settings has one choice for how long Claude keeps its chats: 30 days, 1 year or always. The notice in a chat Claude deleted says why it is gone and leads there.
