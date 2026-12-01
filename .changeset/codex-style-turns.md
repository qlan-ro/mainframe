---
"@qlan-ro/mainframe-ui": minor
"@qlan-ro/mainframe-types": minor
"@qlan-ro/mainframe-app-tauri": minor
---

Running turns show their output with one progress indicator and fold into "Worked for" once the model stops, even while agents or commands they started still run. A late result adds a "Completed" row to the turn that started the work, and the turn it wakes opens with "Agent finished" or "Command finished" instead of the hidden prompt. A notification that arrives mid-turn no longer splits that turn. Sub-agent transcripts, inline and in their tab, use the same running indicator and "Worked for" records. The indicator shows only when nothing else on screen shows the turn works (Thinking after send and after a quiet second), and a run of tool calls in a finished turn's record reads as one muted line by category ("Read files, ran commands"). A running turn shows one row per step by default; with "Show steps while a turn runs" off, a run of its calls is one live line with the running call's words.
