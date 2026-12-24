---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-types": patch
---

Running a launch configuration whose port is already taken now says so instead of showing the other server's app.

When a launch script crashes, the other servers it started are stopped too.

Stopping a remote preview while it is still connecting no longer shows a tunnel error.
