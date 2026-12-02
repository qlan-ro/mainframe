---
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-types": patch
"@qlan-ro/mainframe-app-tauri": patch
---

Agent questions use shadcn Questionnaire. The question gate has native radios and checkboxes, number shortcuts, arrow keys, an always-shown "Other" field (where a note for the agent goes), and a per-question Skip beside Skip all. A question may use all the room above the composer, so three options and "Other" show whole in a 500 px window; a taller question scrolls with a fade at the cut edge and never sits behind the composer. Once answered, the same Questionnaire stays in the transcript, frozen, as a full-width card. It shows the options, the chosen answers, your own words and "Not answered" for a question left open; with several questions it pages through them with the same "N of M" counter, Back and Next. A note saved with an older answer still shows. After a reload it is rebuilt from the saved answers, the CLI's answer map or the reply text; a result none of those can read says "Answer not recorded". Codex questions get the frozen card too, kept across reloads. When Codex asks several questions, each one now receives the answer given to it, and a skipped question receives none, even when two questions share the same text. Consecutive Codex questions come back after a reload in the order they were asked.
