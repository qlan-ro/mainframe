---
"@qlan-ro/mainframe-app-tauri": patch
---

Claude Code now uses each known CLIProxy model's context window for the context gauge and automatic compaction. Models with unknown limits keep the 200K fallback.
