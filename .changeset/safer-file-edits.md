---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-client-core": patch
---

Unsaved file edits no longer overwrite newer work by accident. When you come back to a file with an unsaved edit and the file has changed since, the editor says so and lets you choose. Choosing Keep mine is remembered until the file changes again. After a lost connection, open files show what changed in the meantime.

Unsaved edits survive quitting, updating and a crash. The file opens with your edit and its unsaved mark, even if you had closed its tab. If there is no room to keep a copy of an edit, Mainframe tells you to save the file.

The editor tells you when an open file was deleted on disk, and saving creates it again. Saving replaces a file in one step, also in an automation, so a failed save no longer leaves it empty or cut short.
