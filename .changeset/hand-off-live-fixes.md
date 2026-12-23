---
'@qlan-ro/mainframe-app-tauri': patch
---

Fix what a live run of chat hand-offs found. Taking over a chat from a shared project you have no folder for now clones it into that project, not into a second project of the same name. The hand-off dialogs can connect again to a worker that was offline, and going back to the worker a chat came from starts on the right project. A worker that is asleep is called offline instead of unpaired, keeps its name after a restart, and isn't called offline while it is only about to send. A chat that moved shows "Moved" also when it was started in the same window, no longer lists the timers that ended with it, and isn't offered under Continue. The moved conversation leaves out the agent's own suggestion to move. An open take-over ends when you are removed from the project, and its copied files are removed.
