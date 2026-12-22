---
"@qlan-ro/mainframe-app-tauri": patch
---

Keep assistant replies whole when they mention the `<mainframe-command` tag; everything after the mention used to disappear from the transcript. A prompt that quotes `<command-name>` tags now shows as typed instead of vanishing. A question a sub-agent asked stays visible once answered. Large tool output in non-Latin scripts is shortened to the preview size instead of being shown twice.
