---
"@qlan-ro/mainframe-app-tauri": patch
---

Fix several automation failures. An agent step inside a Retry block that errors or times out now starts the next attempt instead of failing the whole run. A run whose Repeat keeps going past a failed item no longer resumes that item later. A corrupt saved-credentials file is kept as a backup instead of being overwritten by the next credential you save. Deleting an automation now cancels all of its running runs, not just the 50 newest. An automation set to start when "any automation" finishes no longer restarts itself every time it finishes. GitHub, Notion and Azure DevOps steps now give up after 60 seconds instead of hanging when the service stops responding.
