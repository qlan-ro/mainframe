---
"@qlan-ro/mainframe-app-tauri": minor
"@qlan-ro/mainframe-types": minor
"@qlan-ro/mainframe-ui": minor
---

Clicking a running launch process opens its console instead of stopping it. Stop is now a separate button. A project without launch configurations offers to set them up.

Files with unsaved edits are marked on their tab, and previews fill the pane. In the editor, hover and Go to definition come back on their own after a lost connection. Lists that can't load say so and offer Retry instead of looking empty, and search tells you when it failed. The folder picker uses the path you typed even if you did not press Enter. Its search shows each match as soon as the worker finds it.

Mainframe is faster with many sessions, because a change in one no longer reloads the whole list.

Mainframe's checks for changed files no longer lock the repository, so an agent's Git commands don't fail because of them in very large projects.

In the editor, clicking a result in Find all references goes to its line, also when the file is already open. Back and Forward stay within the current project or worktree instead of opening files from another one.

Saved copies of chat history are limited to about 1 GB in total, so very long chats no longer fill the disk.

Removing a large worktree is no longer stopped halfway. Creating a worktree for a project whose folder was moved no longer brings back an empty folder at the old place.
