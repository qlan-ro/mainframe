---
'@qlan-ro/mainframe-ui': patch
'@qlan-ro/mainframe-client-core': patch
---

Fix what a two-person run of Projects found. A session on a project worker stays in the sidebar after you leave it. An offline worker covers only its own session, not the whole window. The Run on card can add or clone a project the worker doesn't have. The first-run screens stay away when another worker has your sessions. A bot's answer no longer adds an unread session next to the one that asked. The folder picker accepts a typed ~/ path. A session that moved says so in the sidebar, and a task that can't be created says why under its row.
