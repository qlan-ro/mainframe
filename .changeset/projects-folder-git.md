---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
---

Pre-send Git reads, branch actions, worktree operations, and Run on checkout comparisons now use the selected linked working folder on multi-folder named projects, validating against currently linked folders without falling back to the primary folder or sending local paths to remote workers.
