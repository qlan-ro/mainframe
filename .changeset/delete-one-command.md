---
"@qlan-ro/mainframe-app-tauri": patch
---

Deleting a Claude command removes only that command. Before, it also removed every other command in the same folder. Deleting a skill that links to a shared folder now removes the link and keeps the shared files.
