---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-types": patch
---

Fix Claude task lists and a few protocol edge cases. Deleting the last task now clears the task list, a task created after an update to a later task no longer shows twice, and a task first seen through an update keeps its active wording. Sessions whose folder is under a project saved with a trailing slash appear in that project's import list. HTML previews whose title holds emoji or other wide characters open again. A Codex retry banner no longer reads its attempt count from a date or path in the error text. ACP frames with a JSON-RPC version other than 2.0, or a response carrying both a result and an error, are rejected instead of being half read.
