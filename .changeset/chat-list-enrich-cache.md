---
"@qlan-ro/mainframe-app-tauri": patch
---

The session list loads about twice as fast with thousands of chats. The daemon now looks up each project's path and the chats with queued input once per listing, instead of asking the database twice for every chat.
