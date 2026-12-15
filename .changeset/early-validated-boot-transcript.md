---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
---

Desktop warm launches now paint the last conversation sooner by prewarming the validated transcript tail while WebKit starts, reading it over in-process Tauri IPC, and loading the full interactive shell right after the first transcript frame paints.
