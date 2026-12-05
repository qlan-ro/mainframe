---
"@qlan-ro/mainframe-app-tauri": patch
---

Stopping a background task now checks the writer's process start time before escalating to SIGKILL, so a replacement process with the same PID is skipped.
