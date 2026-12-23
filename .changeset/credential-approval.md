---
"@qlan-ro/mainframe-app-tauri": minor
"@qlan-ro/mainframe-types": minor
"@qlan-ro/mainframe-client-core": minor
"@qlan-ro/mainframe-ui": minor
---

Agents can call an API with your key, and Mainframe adds the key to the request itself. Settings has a Credentials page for passwords, tokens and keys. It shows where each one works, who uses it and when it was last used. Adding one, changing it or letting a bot or chat use it opens a separate window on your Mac that says what you are allowing. An agent lists the credentials by name and asks Mainframe to make the request. The first use in a chat waits for you, shows as a notification and stays under Needs you until you decide. Mainframe adds the key only for the hosts you approved and removes it from the answer.

Voice takes your OpenAI key through the same window, for each of your workers. Credentials stay in the system keychain, and Mainframe says when that is locked. On a computer without a keychain it asks before it saves a token, a key or the signing secret of a webhook to a file without encryption. On a Mac it never does. Deleting a credential reports success only once it is gone from the keychain. Automations keep renewing a token in the credential file while the keychain is locked. File previews and the file steps of automations leave out Mainframe's own folders.
