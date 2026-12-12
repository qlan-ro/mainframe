---
"@qlan-ro/mainframe-app-tauri": patch
---

Claude Code now uses each known CLIProxy model's context window for the context gauge and automatic compaction. Models with unknown limits keep the 200K fallback.

If switching between CLIProxy models with different context windows would erase a temporary chat's context, Mainframe keeps the chat running and asks you to start a new one.
