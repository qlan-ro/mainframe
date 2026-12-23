---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-types": patch
"@qlan-ro/mainframe-client-core": patch
---

Mainframe now tells you when your system keychain is locked instead of saying that a credential is missing. On a computer without a keychain it no longer saves a credential to a plain file until you accept that, and on a Mac it never does. A GitHub sign-in that could not be saved is kept until you accept the file or unlock the keychain. Deleting a credential reports success only once it is gone from the keychain. The daemon can also keep credentials for agents, limited to the addresses, chats and bots you approve in the Mac app. Every approval names the project and the computer it is for, and the device a value was sent from. Only the Mac app can register the key that signs approvals, and resetting that key removes every grant it approved. Automations keep renewing a token in the credential file while the keychain is locked. File previews leave out Mainframe's own data folder.
