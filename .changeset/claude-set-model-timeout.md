---
"@qlan-ro/mainframe-app-tauri": patch
---

Switching a Claude chat's model no longer reports a failure when the CLI takes longer than 5 seconds to confirm. Mainframe now waits up to 20 seconds for the switch.
