---
"@qlan-ro/mainframe-app-tauri": minor
"@qlan-ro/mainframe-mobile": minor
"@qlan-ro/mainframe-types": minor
"@qlan-ro/mainframe-ui": minor
---

Desktop, mobile and the daemon now talk ACP v2, and any standard ACP client can drive a Mainframe session. Stop gives unsent queued messages back to their composer, leaves background shells running, and says when it failed or had to force the turn to end. Approvals and questions arrive as standard permission requests and forms. Each one is answered once, and stale cards close when a chat disconnects. Session settings, slash commands, plans, sub-agents, renames and deletions stay in sync on every connected client. Update the desktop app, the mobile app and the daemon together: older clients cannot connect to this daemon.
