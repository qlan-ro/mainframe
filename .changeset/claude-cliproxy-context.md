---
"@qlan-ro/mainframe-app-tauri": patch
---

Claude Code now uses a 200K context window for unrecognized CLIProxy models so long chats can compact before reaching the model's limit. Native Claude chats keep their existing window.
