---
"@qlan-ro/mainframe-app-tauri": patch
---

Fix task sync with GitHub Issues. Syncing a label change no longer deletes labels such as `wontfix` from the issue. An edit made to a task while a sync is running is kept and sent on the next sync, and a task unpaired during a sync is left alone. Publishing a done task whose issue fails to close keeps the pairing, and the next sync closes the issue, so a retry no longer creates a second issue. A double-click on publish creates one issue. Clearing a task's milestone now saves, and deleting a task also deletes its attachment files.
