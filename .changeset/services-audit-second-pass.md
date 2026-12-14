---
"@qlan-ro/mainframe-app-tauri": patch
---

Mobile push notifications keep arriving after the daemon restarts: a paired phone's push token is now saved with the device instead of only in memory, so the phone no longer has to reopen the app before it gets notified again. A provider setting this build cannot read, such as an effort level saved by a newer version, no longer discards the other provider settings (executable path, system prompt, default model). The quota shown and saved after two updates arrive together is now the newer one. A desktop activity report and a file change are no longer undone or doubled by a timer that fired just as they were replaced.
