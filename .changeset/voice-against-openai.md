---
"@qlan-ro/mainframe-client-core": patch
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-mobile": patch
---

Fix voice where it didn't match the real OpenAI service. In Live, **Stop talking** now lasts to the end of the answer. The voice answers “How is it going?” itself instead of sending it to the agent. It keeps to your language after a reconnect, and passes on a question that the agent asks in its answer. Starting again right after a session no longer takes up to ten seconds. A session that OpenAI closes shows as a lost connection. In Exact, a press too short to hold a word asks you to say it again.
