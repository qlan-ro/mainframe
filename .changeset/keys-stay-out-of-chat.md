---
'@qlan-ro/mainframe-ui': minor
'@qlan-ro/mainframe-mobile': minor
'@qlan-ro/mainframe-types': minor
'@qlan-ro/mainframe-client-core': minor
'@qlan-ro/mainframe-app-tauri': minor
---

Keep keys out of your chats. A key you paste into a message is held back, and you can save it as a credential whose name takes its place. When a service refuses a saved key, the step says so, and you can replace the key on the spot. The agent then tries again once. When a program needs a key, the agent asks with one field, and Mainframe writes it to `.env.local`, which Git ignores.
