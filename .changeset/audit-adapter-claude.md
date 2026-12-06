---
"@qlan-ro/mainframe-app-tauri": patch
---

Fix several Claude session issues. Pressing Stop twice no longer sends a late interrupt into the next turn. Answering a permission prompt after the session's input closed now reports an error instead of clearing the prompt unanswered, and a permission-mode change that could not be sent no longer looks applied. A Claude transcript with one corrupted line now shows every row after it. A sub-agent's token count no longer replaces the session's context size. Editing a skill or agent no longer risks leaving a half-written file, a failed delete now reports the error, and a new agent shows the same description before and after a reload. The import picker shows a session's latest custom title.
