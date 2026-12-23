---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-types": patch
"@qlan-ro/mainframe-client-core": patch
---

Mainframe now tells you when your system keychain is locked instead of saying that a credential is missing. On a computer without a keychain it no longer saves a credential to a plain file until you accept that. The daemon can also keep credentials for agents, limited to the hosts, chats and bots you approve in the Mac app.
