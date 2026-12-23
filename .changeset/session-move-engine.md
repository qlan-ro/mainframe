---
"@qlan-ro/mainframe-app-tauri": minor
"@qlan-ro/mainframe-types": minor
---

A worker can now move a session with up to 50 MB of Git changes. The destination fetches first, so an old clone does not make the move larger, and can clone a project it does not have with its own Git sign-in. The session keeps its branch name, or gets a numbered one when the name is taken. A shared session stops being shared when it moves. Forks and finished delegated sessions can move too. A next step is sent once when the session opens. The review names new files that look like secrets.
