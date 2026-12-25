---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-client-core": patch
---

A Claude chat in Unattended no longer stops when Claude Code's own safety checks ask for permission. Mainframe allows the call once and carries on, on Claude Code 2.1.345 or later. Questions, plan approvals, and anything your own ask rules, your PreToolUse hooks or your organisation want confirmed still wait for you. So does a delete that Claude Code flags because it could reach your home folder, a top-level folder or the folder it is working in, or because it can't tell what would be removed.
