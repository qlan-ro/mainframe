---
"@qlan-ro/mainframe-app-tauri": patch
---

Codex 0.177 models show up again. An effort name Mainframe does not know, such as Codex 0.177's `persistent`, used to fail the whole model list; now Mainframe skips that name, logs a warning, and keeps the model and its other efforts. The same applies to Claude's model probe and to the effort in Codex's own configuration.
