---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-types": patch
"@qlan-ro/mainframe-mobile": patch
---

Running a launch configuration whose port is already taken now says so instead of showing the other server's app. Docker Compose and Podman configurations still attach to containers that are already up, and a restart waits for the old server to let go of its port.

When a launch script crashes, the other servers it started are stopped too.

Stopping a remote preview while it is still connecting no longer shows a tunnel error.

A remote preview whose tunnel dies gets a new one by itself, and says so when it can't.

Closing a remote localhost tab and opening it again right away no longer fails.

If the background service stops, the app now starts it again and shows why it went down.

Reloading the window now ends the programs that were running in its terminal tabs.

The app now repeats a failed 'at the desk' report within seconds, so your phone stops getting alerts while you work at the Mac.

While you work on a paired computer from the desktop app, that computer now holds back its phone alerts. They stay held back until nobody is at any of the computers that work with it.

Launch configurations your agent adds or changes show up in the list without switching chats.

After the background service restarts or the connection drops, a dev server that no longer runs shows as stopped, on the desktop and on the phone.
