---
"@qlan-ro/mainframe-app-tauri": patch
---

An automation run that was waiting on an agent step when the daemon restarted now fails that step with a clear error instead of waiting forever. A schedule no longer fires right after you create, edit or re-enable it for a slot that had already passed, even one only a minute old.
