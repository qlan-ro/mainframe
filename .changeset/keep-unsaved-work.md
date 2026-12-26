---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
---

Typing in a line that has a comment no longer joins the lines below it.

Starting a shared task leaves an unfinished new session as it was.

Undo after removing the comments on a file no longer puts them into another message.

A message no longer goes to another session when you open that session right after you press Send.

The app keeps working when its local storage is full. Saved tabs of archived and deleted sessions are cleaned up.

Opening a session on another worker no longer ends the commands running in your terminals.

Removing a worker or signing out says when it closes terminals.

Moving a chat to a worktree or deleting a worktree asks first when files there have unsaved edits, and names them.

Uninstalling a skill you wrote yourself asks first, because its files are deleted for good.

The Remove project question says that artifact drafts, the project's own bots and its instructions are deleted for good. If the project is on several computers, it names the one whose copy goes.

Switching to another worker no longer shows the previous worker's automations. An automation you were editing keeps its unsaved changes until you are back on its worker.

In the automation editor, removing a block that holds steps or disconnecting a shared login asks first. A double click on a bin no longer removes the next step too.
