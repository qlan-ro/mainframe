---
"@qlan-ro/mainframe-app-tauri": patch
---

Background task cleanup skips tasks recovered after a daemon restart, reports descendants it could not verify, and uses higher-precision process start times before signalling.
