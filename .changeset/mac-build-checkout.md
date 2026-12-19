---
'@qlan-ro/mainframe-ui': patch
---

A Home on a personal server can ask a private bot on This Mac to build, once you link a project on This Mac in the project's Bots settings. Before sending, Home compares both checkouts. It sends at once when they match and both are clean. Otherwise you choose This Mac's checkout or cancel. If This Mac is asleep, Home waits and checks again when it wakes. After a lost reply, Home finds the build that already started instead of starting a second one. The reply shows the revision the build used.
