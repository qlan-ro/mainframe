---
"@qlan-ro/mainframe-app-tauri": minor
"@qlan-ro/mainframe-types": minor
"@qlan-ro/mainframe-client-core": minor
"@qlan-ro/mainframe-ui": minor
---

Let agents call an API with your key without showing them the key. Add passwords, tokens and keys on the new Credentials page in Settings and choose which hosts each one works for. When an agent wants to use one, Mainframe asks you in a separate window on your Mac, unless you allowed it in every session before. Mainframe then makes the request itself and removes the key from the answer.

Credentials stay in the system keychain, and Mainframe tells you when it is locked. On a computer without a keychain, Mainframe asks before it saves a credential to a file without encryption. This also covers automation tokens and webhook secrets.
