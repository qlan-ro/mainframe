---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-client-core": patch
---

A Claude chat in Unattended no longer stops when Claude Code's own safety checks ask for permission. Mainframe allows the call once and carries on, on Claude Code 2.1.345 or later. Questions, plan approvals, and anything your own ask rules or hooks, or your organisation, want confirmed still wait for you.
