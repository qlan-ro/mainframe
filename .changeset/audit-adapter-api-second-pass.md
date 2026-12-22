---
"@qlan-ro/mainframe-app-tauri": patch
---

Reopening a chat no longer adds pull requests that only appeared in unrelated tool output, such as a changelog or a file the agent read. On reload, a PR is now read only from the tool output the live session trusts: `gh pr`, `glab mr` and `az repos pr` commands and sub-agent results. After a CLI update, the provider's models and capabilities are read from the new version even when an earlier check was still running.
