---
"@qlan-ro/mainframe-app-tauri": patch
---

Session tags stay on a session after its next update, and adding a second tag no longer removes the first. Renaming or deleting a tag reaches every open session.

Changing the permission mode or plan mode right after you send a message no longer leaves the message unanswered.

Archiving a session keeps the files and pasted text you sent in it, so they are there when you restore the session. Forks of an archived session keep them too.

Approving a plan with Clear context no longer ends background agents and commands that are still running. Mainframe says that they are running and asks about the plan again.

Archiving a session, changing its worktree or running a Git action finishes even if the device that started it loses its connection. Pinning or unpinning a session shows up right away on your other connected devices.

Approving a plan with Clear context removes the plan card on every device and shows the Stop button while the plan runs. Forking a chat that was compacted while idle no longer shows a /compact message you didn't send.

A side chat moves with its session when you change the session's worktree, so its edits no longer land in the old folder. While a plan or a permission request waits for your answer, Mainframe asks you to answer it before the session changes its worktree. Sending /clear first in an imported chat no longer hides its earlier messages after a restart.

A session you start on the desktop leaves the sidebar when you archive or delete it on another device. Just before midnight, a session from a worker whose clock is slightly ahead stays under Today.
