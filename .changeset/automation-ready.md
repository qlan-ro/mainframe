---
"@qlan-ro/mainframe-ui": minor
"@qlan-ro/mainframe-types": minor
"@qlan-ro/mainframe-app-tauri": minor
---

An automation can be created only when every step and trigger is filled in. The editor lists what is missing, and each line opens the step and puts the cursor in the empty field. The daemon checks the same rules. Automations you saved with empty steps keep running, and you can still save other changes to them.

Creating an automation with a webhook now connects the webhook and shows its address and secret, each with a Copy button. If that fails, the automation stays and offers Try again.

An action's choice, such as where a command runs, is saved when you pick the action. Before, the editor showed a choice that was never saved, and the run failed.
