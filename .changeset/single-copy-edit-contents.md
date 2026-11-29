---
"@qlan-ro/mainframe-app-tauri": patch
---

Use less memory for open chats with many file edits: the daemon keeps one copy of each Edit and Write result's file text and diff instead of one per internal history copy.
