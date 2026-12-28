---
"@qlan-ro/mainframe-app-tauri": patch
---

The background service does less than half the work for each step while an agent runs, most of all in turns with many tool calls. With slow provider CLIs, the app gets its first answers in about half the time at launch, because every provider is asked at once.
