---
"@qlan-ro/mainframe-app-tauri": patch
---

Reopen a chat that switched providers or reset its context as fast as a single-session chat. Its newest messages now come from the saved first window, checked against every session transcript and the chat's segments, instead of a full reread of every transcript at startup. Any change to one of them makes the next open read the history again.
