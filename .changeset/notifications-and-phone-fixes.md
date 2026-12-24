---
"@qlan-ro/mainframe-mobile": minor
"@qlan-ro/mainframe-ui": minor
---

Settings → Notifications lists each kind of request once, with separate choices for In Mainframe and Push to phone. The notification switches on the phone now work. Before, they changed nothing. The phone's Show Live Activity switch is gone, because nothing used it.

The phone keeps unsent text when you leave a chat or close the app, and unsent photos until you close it. A message that failed to send goes back to the composer when the conversation has to reload or the app restarts. The phone tells you when something failed to load, save or send, instead of showing an empty list or nothing at all. The sandbox screen no longer loads forever when a project has no launch configurations. More buttons and menus work with VoiceOver and TalkBack.

A new session on the phone starts on the provider set on its worker, or on the first one installed there. If a worker can't be reached while pairing, the phone says why in plain words. VoiceOver can reach the pairing code, sessions with the same name show their project, and the tab bar fits with larger text.

Every worker paired with the phone can now send it notifications, from the moment you pair it. Before, only the worker in use when the app started could. The phone asks for permission once, after your first worker connects.

The phone app now follows the phone's light or dark setting, unless you chose a look in Settings.
