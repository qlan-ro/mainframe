---
"@qlan-ro/mainframe-app-tauri": minor
"@qlan-ro/mainframe-ui": minor
"@qlan-ro/mainframe-mobile": patch
---

Mainframe now stores tasks and automations in mainframe.db. The upgrade keeps the old databases for recovery. Deleting an automation stops its runs and removes their chats, including delegated chats.

Typing stays responsive in long conversations. Desktop and mobile start with recent sessions and let you load older ones.

In Settings → General, preview and delete old chat history, completed tasks or finished automation runs across projects. You can also find automation chats whose runs are missing. Cleanup runs only when you confirm.
