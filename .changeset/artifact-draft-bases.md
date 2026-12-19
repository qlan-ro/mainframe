---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-types": patch
"@qlan-ro/mainframe-client-core": patch
"@qlan-ro/mainframe-ui": patch
---

Private artifact drafts can start from a published version. Importing a version's files creates a separate draft on the worker and records which project, membership, artifact and version it came from. After a person publishes from a draft, Mainframe records the new version so the next publish from that draft updates the same artifact. Editing a draft keeps that reference, and it grants no access.
