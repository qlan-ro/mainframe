---
"@qlan-ro/mainframe-app-tauri": patch
---

Stop offering fast mode for Opus 4.8 and Opus 4.7. Anthropic removed Opus 4.8 fast mode on 2026-11-30, and the Claude CLI no longer lists it for Opus 4.7. A chat that still has fast mode saved for either model now starts with it off instead of failing every turn.
