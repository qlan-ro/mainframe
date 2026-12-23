---
"@qlan-ro/mainframe-app-tauri": patch
---

Check request origin and host on local requests, WebSocket connections included. Scripts that send a body to the daemon's HTTP API must now set `Content-Type: application/json`, and a reverse proxy on the same machine must add `X-Forwarded-For`, plus `X-Forwarded-Host` if it changes `Host`. Files in Mainframe's own data and settings folders no longer open as external files, except the files of chats. HTML previews have stricter network limits, and their links and history entries stay on the page.
