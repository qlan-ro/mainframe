---
"@qlan-ro/mainframe-types": patch
---

The daemon can send a chat's transcript as turn rows to a client that asks for them: a reopened chat arrives as whole turns stamped running or finished and flagged when they wait for you, older pages and jumps to a search hit come back as rows, and a reconnect resends only what changed, plus the state of any turn that moved on while the client was away. Clients that do not ask, including the mobile app, get exactly the replies and the stream they got before; the daemon advertises turn rows only to a client that asked.
