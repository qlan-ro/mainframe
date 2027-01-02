---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
---

If GitHub sync stops during a retry, the next successful sync reports the issue text or status it replaced.

Replacing a coordinator now waits for background work, side chats and pending decisions before publishing the change.
