---
"@qlan-ro/mainframe-app-tauri": patch
---

A session that writes its report while one of its helpers still runs, and then adds a short note, now sends the report with the note. Before, the session that started it received only the note. The same goes for delegated tasks.
