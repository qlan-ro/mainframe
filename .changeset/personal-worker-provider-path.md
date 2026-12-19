---
"@qlan-ro/mainframe-app-tauri": patch
---

A personal SSH worker finds Claude Code or Codex as soon as Mainframe installs it, without restarting the worker. Previously, a CLI installed to `~/.local/bin` after the worker started stayed missing until the next restart.
