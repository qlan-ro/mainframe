---
"@qlan-ro/mainframe-app-tauri": patch
---

A queued message now waits until the agent is really idle, not just until its turn ends. While a background agent or sub-agent is still running, or Claude is running a follow-up turn because a background agent finished, the message stays queued and then starts a turn of its own. Before, it could land inside that follow-up turn and steer it. Background shell commands, such as a dev server or a watcher, do not hold the queue. This applies to every path that queues a message: the composer, mobile, the outbox, MCP and automations. A message sent to a chat that only looks idle waits the same way. If the wait lasts more than 30 seconds, the queue shows "Paused · Waiting for background agents", and Resume sends the message right away. Steer still goes straight into the running turn.
