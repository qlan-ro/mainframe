---
"@qlan-ro/mainframe-app-tauri": patch
---

Fix three ways a chat could get stuck or lose input around a turn. Idle compaction no longer reserves a chat while a turn runs, so a turn's result is never dropped and the chat no longer stays "Working" forever. A turn Claude starts on its own, for example after a background task, now keeps its messages and result when it starts while idle compaction is preparing or running. Pressing Stop with nothing queued no longer holds the messages you queue later; the leftover pause ends at your next message. Idle compaction now runs only on Claude CLIs that report command lifecycles, and a compaction waiting behind a turn no longer blocks input after Stop or a timeout. An interrupt's SIGINT fallback no longer reaches the next turn, including when the stopped message is cancelled before it starts and Claude confirms that late.
