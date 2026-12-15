---
"@qlan-ro/mainframe-app-tauri": minor
"@qlan-ro/mainframe-ui": minor
"@qlan-ro/mainframe-mobile": patch
---

Mainframe now stores tasks and automations in mainframe.db. The upgrade keeps the old databases for recovery. Deleting an automation stops its runs and removes their chats, including delegated chats.
