---
"@qlan-ro/mainframe-app-tauri": minor
"@qlan-ro/mainframe-client-core": minor
"@qlan-ro/mainframe-types": minor
"@qlan-ro/mainframe-ui": minor
---

Automations show what needs an answer, what failed and what runs next. Start or stop a run from the list and open a recent run under its name. The editor previews schedules and lets you choose which project's sessions start an automation. Existing session triggers still listen to every project.

A run shows upcoming steps, also inside the pass or branch it is in, readable results and questions you can answer with the keyboard. After a failure, the steps that never started stay visible. A result too long to send with the run opens with Show all. Open a failed step in the editor to fix it.

A schedule set in the hour the clock skips in spring now runs when that hour ends. An automation with a one-off trigger that already ran can be edited and saved. An automation whose project was removed no longer shows a next run. An automation opens on its latest run even while the webhook of another one still has to be connected.
