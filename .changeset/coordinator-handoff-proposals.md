---
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-types": patch
"@qlan-ro/mainframe-client-core": patch
"@qlan-ro/mainframe-app-tauri": patch
---

Home's coordinator can propose asking a private specialist a question. Home shows the specialist and the exact question, and nothing runs until you approve it once. Declining runs nothing, and a specialist set to Manual refuses proposals. An approved question runs as an ordinary consult with its own session, and Stop on its receipt ends a running answer.
