---
"@qlan-ro/mainframe-ui": patch
---

The private artifact library can open and edit drafts on a personal worker linked to the project through Run on. Edits save on that worker. Each request checks the link, the pairing and the worker's project again. While the worker is offline, the library shows only its name, and unsaved edits stay in memory for the same draft.
