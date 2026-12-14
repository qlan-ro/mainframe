---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-types": patch
---

Deliver delegated task results to an idle parent that was stopped earlier, also after a restart, and record a result as delivered only once the parent's provider takes it. A stalled result waiting in the parent's queue can now be retried from its notice, which also restarts a released parent.
