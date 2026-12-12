---
"@qlan-ro/mainframe-app-tauri": patch
---

Removing a project now also removes the delegated tasks of its chats. Before, those tasks stayed in the database: a running one still counted toward the delegation limit, and an owed result was queued for a deleted chat at every startup. Tasks left behind by earlier removals are cleaned up on the first start after this update. Deleting a chat and loading compaction history no longer scan whole tables. A corrupt JSON column on a chat no longer writes its contents into the daemon log.
