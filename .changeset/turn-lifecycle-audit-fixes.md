---
"@qlan-ro/mainframe-app-tauri": patch
---

Fix three ways a chat could get stuck or lose input around a turn. Idle compaction no longer reserves a chat while a turn runs, so a turn's result is never dropped and the chat no longer stays "Working" forever. A turn Claude starts on its own, for example after a background task, now keeps its messages and result when it starts while idle compaction is preparing or running. Pressing Stop with nothing queued no longer holds the messages you queue later; the leftover pause ends at your next message. An interrupt sent to an idle Claude session no longer interrupts the next turn 10 seconds later.
