---
"@qlan-ro/mainframe-app-tauri": patch
---

A chat you keep open at its newest message no longer grows for as long as it stays open. When a turn ends, the oldest turns leave the window, but never the ones on screen, and scrolling up loads them again.

A chat that loses its connection to a slow daemon loads again by itself. It used to stay frozen, and memory grew with everything that arrived meanwhile.

Typing and animations stutter less while an agent answers in a turn with many steps. Only the text that grows is drawn again, not every step above it.

A chat with many sub-agents uses less memory. Their rows are removed when the turn folds and come back when you open it.
