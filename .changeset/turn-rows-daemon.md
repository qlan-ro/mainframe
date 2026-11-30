---
"@qlan-ro/mainframe-types": patch
---

The daemon can send a chat's transcript as turn rows to a client that asks for them: a reopened chat arrives as whole turns stamped running or finished and flagged when they wait for you, older pages and jumps to a search hit come back as rows, and a reconnect resends only what changed. Clients that do not ask, including the mobile app, get exactly the stream they got before.
