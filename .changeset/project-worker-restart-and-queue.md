---
"@qlan-ro/mainframe-app-tauri": minor
"@qlan-ro/mainframe-ui": minor
"@qlan-ro/mainframe-types": minor
---

Workers set up over SSH start again after the server restarts, where systemd runs services for that login. Setup doesn't need root. On a project worker, other logins on the server can no longer use its daemon directly, and queued messages start when the current turn ends. Setting up an existing worker again applies all of this. An operator-run project workspace now needs a gateway key file before it starts.
