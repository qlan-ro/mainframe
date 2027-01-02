---
'@qlan-ro/mainframe-app-tauri': patch
'@qlan-ro/mainframe-ui': patch
---

A removed bot can no longer ask for your credentials or use them, and its waiting requests go away. A declined request stays declined, also when the agent asked twice at once. An expired request no longer blocks the next one, and a chat whose agent crashed stops asking. For another Mac that approves its own requests, Mainframe now says “Approve this on” that Mac.
