---
"@qlan-ro/mainframe-app-tauri": minor
---

A personal worker set up over SSH now requires a paired device token from every caller, local ones included. The first pairing code is issued on the server through the verified SSH session, and setup and reconnect refuse a worker that does not require authentication. The desktop daemon is unchanged.
