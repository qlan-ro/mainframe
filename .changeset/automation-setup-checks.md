---
"@qlan-ro/mainframe-app-tauri": minor
"@qlan-ro/mainframe-types": minor
"@qlan-ro/mainframe-ui": minor
---

Automations are harder to set up wrong. You can create one only when every step and trigger is filled in, and the editor takes you to what is missing. Automations you already saved with empty steps keep running.

A new webhook automation connects its webhook right away and shows the address and secret to copy. Choices such as where a command runs are now saved. Before, the editor showed a choice it had not saved, and the run failed. A run that asks you something says Waiting at once. The list shows each automation's project, and a failed load offers Retry. File steps and file previews now leave out Mainframe's own folders.

Automations of a removed project no longer keep starting and failing. They start again when you add the same folder.
