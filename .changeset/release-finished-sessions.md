---
'@qlan-ro/mainframe-app-tauri': patch
---

A Claude or Codex session that an agent started now frees its memory within about a minute of delivering its result, instead of after two hours. Send it a message and it starts again with its history. Until then its context card has no breakdown. Sessions you started or wrote in, and sessions whose last turn failed, still stay ready for two hours. Antigravity sessions are not released early.
