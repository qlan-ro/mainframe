---
"@qlan-ro/mainframe-app-tauri": patch
---

Workers and shared projects have fixes from a review:

- A removed bot no longer starts work from a timer it set earlier.
- Moving a session and taking over a chat work with the Git that Apple's command line tools install.
- You can update a project worker you installed over SSH from its menu in the project's settings. The app asks first, because running work on it stops.
- If a paired worker is too old to create a project or take a session, the app says to update it.
- A build without a Mainframe Cloud address no longer shows sign-in, sharing and project worker buttons. Private projects and bots work as before.
- Setup of a project worker explains the HTTPS proxy its server needs.
- A personal worker you set up over SSH can hand chats to other people once it starts again, for example after an update.
- If a server's Linux is too old for Mainframe, setup says so when it installs.
