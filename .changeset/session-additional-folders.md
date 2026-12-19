---
"@qlan-ro/mainframe-types": minor
"@qlan-ro/mainframe-client-core": minor
"@qlan-ro/mainframe-ui": minor
"@qlan-ro/mainframe-app-tauri": minor
---

A new session in a named project can use additional linked folders beside its working folder. None are selected unless you pick them in the folder menu. The worker checks that each one is linked and present before it creates the session, and again before every message. If one is missing, the message is refused instead of running without it. The agent learns where the folders are, and its usual permission prompts still apply. The terminal and Git stay in the working folder. When you continue a draft on another worker with Run on, you choose that worker's folder for each additional folder before you can send. Sessions with additional folders cannot move to another worker yet.
