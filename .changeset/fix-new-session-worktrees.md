---
"@qlan-ro/mainframe-ui": patch
---

Fix four UI bugs in starting or attaching sessions to git worktrees: show the first linked worktree in the new-session branch picker, avoid colliding with existing worktree folders and stop sending the first prompt when worktree creation fails, wait for in-flight worktree creation before archiving an abandoned draft, and disable detached-HEAD worktree rows in both pickers.
