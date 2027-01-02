---
'@qlan-ro/mainframe-app-tauri': patch
'@qlan-ro/mainframe-ui': patch
---

The editor checks for newer text before saving and asks which version to keep. If it can’t reload a file, saving pauses until you retry. If a save would make the file too large to reopen, you can shorten your edits and try again. Text files that aren’t UTF-8 open read-only. The HTML viewer rejects invalid UTF-8.
