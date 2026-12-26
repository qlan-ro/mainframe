---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-types": patch
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-client-core": patch
---

A commit from Review now takes only the files Review lists. If the files changed after the list was loaded, nothing is committed: Review shows the updated list and keeps your message. The list also follows the work of other sessions in the same folder. A repository cloned inside your project is no longer added to the commit, and a renamed file no longer hides another change from the list. A file you marked as viewed counts as not viewed again once it changes.

The shortcuts that switch sessions no longer work behind an open dialog, and ⌘W works again while the session panel floats over the chat. When the session changes behind Review, your message no longer carries over to the other session's files.

Review can now continue a stopped rebase, and finish a merge where you kept your own version of every file. While a rebase is stopped, the Branch view says so instead of showing no changes.

A new branch or worktree now starts at the commit you are on when no branch is checked out, so it includes the commits you just made.
