---
"@qlan-ro/mainframe-app-tauri": patch
---

Fix several git issues. While a rebase is stopped on a conflict, the branch picker shows the branch being rebased instead of a branch named "(no". Committing on a detached HEAD returns the commit's sha. The branch-diff and diff-since-main views list files with accented or other non-ASCII names correctly. Staging or unstaging a file whose name contains `*` or `[` no longer also stages similarly named files. Push without a remote goes to the branch's upstream remote, pushing to another remote keeps the local branch name, and pushing while HEAD is on no branch (during a rebase or bisect) is refused. Staging and committing no longer race other git actions on the same project. Git messages stay in English so conflict and "not merged" detection works with a translated git, and git never waits on a credential prompt.
