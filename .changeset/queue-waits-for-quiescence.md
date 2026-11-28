---
"@qlan-ro/mainframe-app-tauri": patch
---

A queued message now waits until the agent is really idle, not just until its turn ends. While a background task or sub-agent is still running, or Claude is about to start or is running a follow-up turn because a background task finished, the message stays queued and then starts a turn of its own. Before, it could land inside that follow-up turn and steer it. This applies to every path that queues a message: the composer, mobile, the outbox, MCP and automations. A message sent to a chat that only looks idle waits the same way. Steer still goes straight into the running turn. Stop ends the background tasks, so it also releases the queue.
