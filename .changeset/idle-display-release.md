---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-types": patch
"@qlan-ro/mainframe-ui": patch
---

Chats nobody has open now free their display data after 10 minutes idle, instead of keeping it until the two-hour idle cleanup. The chat's messages stay in memory, so nothing is reloaded from disk or lost, and the display is rebuilt when you return. Settings › General › Chats › Free memory of idle chats chooses 5, 10 or 30 minutes, 1 hour, or never. The two-hour idle cleanup now also frees the last copy of a chat's history it used to leave behind.
