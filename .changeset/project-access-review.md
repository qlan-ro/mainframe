---
"@qlan-ro/mainframe-app-tauri": patch
---

Close gaps in who can reach what in shared projects. A slow upload or a waiting request on a project worker now ends when the member's access does, and a message to a shared bot is checked again if it had to wait. A shared bot's worker answers nothing but the bot's own routes, so its agent can't reach other members' conversations through it. One member can have eight questions running with a shared bot. A former project owner who is outside a bot's audience needs new access to it after a transfer back. Changing a shared session's audience repeatedly leaves one notice per person, and apps connected from outside Mainframe can no longer write into or interrupt a bot's conversation.
