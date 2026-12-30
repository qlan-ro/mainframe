---
"@qlan-ro/mainframe-app-tauri": patch
---

A new worktree gets the files that Git ignores, such as `.env.local`. The worktree menu of a new session names them, and Change… picks others. The choice is kept in `.worktreeinclude`, which Claude Code reads too.

A new worktree can run commands before the session starts, such as `pnpm install`. The menu suggests the install command for the project's lock file. Your message waits until the commands finish, you see their output, and Start now sends it at once.

Launch lists the scripts of a project's package.json files and the services of its compose file when the project has no launch.json. When a script prints the address of its page, the page opens in the script's tab. The phone shows the same short list, with all scripts one tap away.

Adding a second folder to a new session no longer drops the worktree you chose.

A session imported from the terminal goes on in its worktree, on its branch and with its model. The import list also has sessions from worktrees outside the project's folder. A line in the chat shows where the terminal's part ends and how old it is.

When you start a session from a task that is linked to a GitHub issue, the agent gets the issue's number and address.
