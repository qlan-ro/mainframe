---
'@qlan-ro/mainframe-app-tauri': patch
'@qlan-ro/mainframe-ui': patch
---

The editor checks for newer text before saving and asks which version to keep. If it can’t reload a file, saving pauses until you retry. Files that aren’t UTF-8 open read-only to protect the original text.
