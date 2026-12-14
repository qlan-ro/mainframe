---
"@qlan-ro/mainframe-ui": patch
---

Pin and unpin now work on a chat created since the app started. The sidebar sent the chat's temporary local id, the daemon rejected it, and the chat stayed under Today.

A pin or unpin that fails to save now shows an error with Try again. If the change saves but the chat list then fails to refresh, a warning says the chat was pinned or unpinned and offers Refresh.
