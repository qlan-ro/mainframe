---
"@qlan-ro/mainframe-app-tauri": patch
---

Claude quota now uses structured usage data so changes to the wording of `/usage` no longer hide subscription limits. Mainframe still reads `/usage` when Claude Code can't return structured data.
