---
"@qlan-ro/mainframe-app-tauri": minor
"@qlan-ro/mainframe-ui": minor
"@qlan-ro/mainframe-types": minor
"@qlan-ro/mainframe-mobile": patch
---

Let agents choose the reasoning effort of the chats they start with `delegate_task` and `chat_launch`, and report the effort each delegated chat ran at. Codex chats with no effort chosen in Mainframe now run at the effort set in your Codex config instead of the model's default, and the desktop and mobile composers show it.
