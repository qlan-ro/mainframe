---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-client-core": patch
---

Unsaved file edits no longer overwrite newer work by accident. When you come back to a file with an unsaved edit and the file has changed since, the editor says so and lets you choose. Choosing Keep mine is remembered until the file changes again. After a lost connection, open files show what changed in the meantime.

Unsaved edits survive quitting, updating and a crash. The file opens with your edit and its unsaved mark, even if you had closed its tab.
