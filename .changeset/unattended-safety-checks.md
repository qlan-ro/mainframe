---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-client-core": patch
---

A Claude chat in Unattended no longer stops when Claude Code's own safety checks ask for permission. Mainframe answers and the agent carries on, on Claude Code 2.1.345 or later. If such a command deletes files, Mainframe allows it only when it does nothing else, and every path is written out in full and lies inside the project or a temp folder, and none is a `.git`, a git checkout or worktree, or a folder directly around one. Otherwise it refuses and tells the agent how to write the delete safely. Questions, plan approvals, and anything your own ask rules, your PreToolUse hooks or your organisation want confirmed still wait for you. This guards against accidents in the commands Claude Code stops. It runs most ordinary deletes without asking, so Mainframe can't check those.
