---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-mobile": patch
"@qlan-ro/mainframe-client-core": patch
---

Mobile push notifications keep arriving after the daemon restarts: a paired phone's push token is now saved with the device instead of only in memory, so the phone no longer has to reopen the app before it gets notified again. Removing a server on the phone now asks that daemon to stop pushing to it, and a token Expo rejects is also removed from the saved copy. A provider setting this build cannot read, such as an effort level saved by a newer version, no longer discards the other provider settings (executable path, system prompt, default model). When two quota updates arrive together, the newer one is the one saved and shown. A timer that fires just as it is replaced no longer undoes a desktop activity report or sends a file change twice.
