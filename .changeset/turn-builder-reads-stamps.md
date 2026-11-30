---
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-types": patch
---

The transcript now groups turns, picks each turn's answer, and shows its time, cost, end and failed steps from what the daemon stamps on each item, instead of working them out again in the app. An auto-compact in the middle of a run now stays one turn on screen. A Codex agent given more input inside the same turn now shows each round as its own turn, with its own answer, time and end, and its result is always the latest round's answer. A Claude agent resumed with `SendMessage` numbers its rounds the same on its cards and in its Agent tab.
