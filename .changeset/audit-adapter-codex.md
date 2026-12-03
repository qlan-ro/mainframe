---
"@qlan-ro/mainframe-app-tauri": patch
---

Fix several Codex session issues. Retrying an approval after its reply could not be sent now answers Codex instead of dismissing the request. A Codex app-server that rejects the handshake no longer stays registered as running. A sub-agent's plan text or context compaction no longer replaces the parent's. Commands that fail before they exit show as errors. Tool results from a finished, compressed Codex session expand again.
