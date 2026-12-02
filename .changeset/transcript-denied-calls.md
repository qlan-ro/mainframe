---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-types": patch
"@qlan-ro/mainframe-ui": patch
---

A tool call you reject, or one a permission rule refuses, now reads "Denied …" instead of failed, for Claude and Codex, live and in history. Opening one shows why it never ran, not the edit or output it proposed. A group counts it apart from failures ("Ran 2 commands, 1 denied"), and the turn no longer counts it as a failure. While a call waits for your approval, its row simply runs, and the question stays in the request card above the composer, now built on shadcn's Item.
