---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
---

Show the open chat sooner when the desktop app starts. Code blocks now highlight with Shiki's WebAssembly engine, which WebKit runs about nine times faster than the JavaScript one, so the newest messages paint about 0.8 s earlier on a warm start. The newest rows paint before older ones fill in above them. The terminal code loads when the first terminal opens, and views that load tags at the same moment share one request.
