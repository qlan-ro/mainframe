---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-client-core": patch
---

Claude now asks for approval while it plans in an Interactive or Auto-Edits chat, and so does a helper it starts in plan mode. Before, commands could run without asking.

On Claude Code older than 2.1.300, a running chat can no longer switch to Unattended. A chat started in Unattended and then changed to Interactive or Auto-Edits can't turn on plan mode there. Mainframe tells you to update Claude Code or start the session again.

When a running chat can't change its model, permission mode or plan mode, Mainframe now says why.

An automation's agent step shows the permission mode and model its run will use, including the defaults you saved in Settings.

An automation's agent step moved from Auto to a provider without Auto now runs as Interactive.

A chat you continue on another of your workers keeps its model, permission mode, plan mode, pin, tags, pull requests and bookmarks. It never gets a freer permission mode than it had.
