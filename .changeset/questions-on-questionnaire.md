---
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-types": patch
"@qlan-ro/mainframe-app-tauri": patch
---

Agent questions use shadcn Questionnaire. The question gate has native radios and checkboxes, number shortcuts, arrow keys, an always-shown "Other" field, an optional note for the agent, and a per-question Skip beside Skip all. Once answered, the same Questionnaire stays in the transcript, frozen, as a full-width card. It shows every question and option, the chosen answers, your own words, the note, and "Not answered" for a question left open. After a reload it is rebuilt from the saved answers, the CLI's answer map or the reply text, and notes now survive that rebuild; a result none of those can read says "Answer not recorded". Codex questions get the frozen card too, kept across reloads. When Codex asks several questions, each one now receives the answer given to it, with its note, and a skipped question receives none, even when two questions share the same text. Consecutive Codex questions come back after a reload in the order they were asked.
