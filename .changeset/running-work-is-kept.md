---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-types": patch
"@qlan-ro/mainframe-mobile": patch
---

Work that still runs is no longer ended without a word. A session with background agents, commands or planned wake-ups is not closed for being idle. While agents or commands run in it, it can't move to another worktree, computer or provider, and the message says why. If only scheduled work would end, switching the provider lists it and asks first. Removing a project or discarding a session leaves the commands of other sessions in the same folder alone.

Servers and links stop when their session goes. That covers a session that moves to another folder, a discarded session, a server whose first process had already ended, and the link of a server tab once no app has been connected for 30 minutes. Your own terminals stay open when a session changes folder, and emoji no longer shift the text in them.
