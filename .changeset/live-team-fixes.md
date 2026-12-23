---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
---

Fixes for shared projects, found by two people using them side by side. When access to a project worker ends while you are in it, the app says so and where you are now. A bot without a chosen provider runs on the first installed one, so it no longer fails where Claude Code is missing. A question to a bot that fails before it writes anything says that it failed instead of waiting forever. An issue opens again from Needs attention and Activity after you closed it, and settling a conflict with the latest version also shows its new comments. An artifact's Comments tab shows what others wrote since you opened it. When Mainframe Cloud can't be reached, comments, saves and the artifact library say that instead of "Failed to fetch" or asking for project access. After you leave a shared project and join it again, only the new copy has the shared mark. Adding a project's folder on another worker keeps the project's name. The folder picker uses the path you typed even if you click Select without pressing Enter.
