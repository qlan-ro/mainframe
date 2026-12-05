---
'@qlan-ro/mainframe-ui': patch
---

Plain transcript list (preview): the view no longer drops off the bottom right after a queued send while the reply streams. When the reply's growth moves the view up with no input, the list waits one frame and pins again; scrolling up, touch, scroll keys, a text selection drag, Find and Activity jumps still let go at once. An opt-in scroll diagnostic (command palette, "scroll diagnostics") writes a numbers-only trace to the app log on the first unexpected release.
