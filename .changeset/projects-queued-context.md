---
"@qlan-ro/mainframe-app-tauri": patch
---

A message that waits in the queue now keeps your private memory and project knowledge when it goes out. If Mainframe restarts while it waits, the message is held with a note instead of being sent without them. A file reference is refused in a shared session, and a send whose session instructions can't be read now fails rather than dropping your context.
