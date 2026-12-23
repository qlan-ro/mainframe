---
"@qlan-ro/mainframe-app-tauri": patch
---

A chat you keep open at its newest message no longer grows for as long as it stays open. When a turn ends, the oldest turns leave the window, and scrolling up loads them again.

A chat that loses its connection to a slow daemon loads again by itself. It used to stay frozen, and memory grew with everything that arrived meanwhile.
