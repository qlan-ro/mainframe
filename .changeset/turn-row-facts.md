---
"@qlan-ro/mainframe-types": patch
---

The daemon now works out each turn's facts itself and sends them with the transcript: which steps failed and which a later retry fixed, which calls started a sub-agent, delegated task or workflow, which messages a skill call or a task card already shows, and the turn's duration, cost and how it ended. The facts cover the whole turn, so they read the same live, after a reopen and in older pages, and they update as the turn runs. On a chat's first open, a task result whose card is older than the first window shows on its own until the full history loads a moment later. Nothing on screen changes yet; the desktop switches to these facts in a follow-up.
