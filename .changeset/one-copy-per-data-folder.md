---
"@qlan-ro/mainframe-app-tauri": patch
---

A second copy of Mainframe on the same data folder no longer stops the servers, sessions and tasks of the first. It refuses to start and says which copy has the folder.

Updating from 2.0.0-rc.10, rc.11 or rc.12 works again and keeps the tasks. If tasks or automations were changed in an older version after the update, Mainframe says so at the start and names the files that hold them.

An automation no longer waits forever when its agent's session is archived or the worktree deleted. A run no longer fails with "database is locked" when another save lands at the same moment. Two runs that start together on the same new branch share it, and a run that gets no worktree leaves no empty session behind.
