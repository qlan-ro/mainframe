---
"@qlan-ro/mainframe-app-tauri": minor
"@qlan-ro/mainframe-ui": minor
"@qlan-ro/mainframe-mobile": minor
"@qlan-ro/mainframe-types": minor
---

Computer Use lets an agent see and control one Mac app you approve, such as the one your project builds. It is off until you switch it on in Settings, and it needs a Mac of your own. Mainframe then starts a small helper app that comes with it, and the page leads you through the two macOS permissions the helper needs.

An agent asks for one app at a time, in a panel on the Mac's screen. You choose whether it may only look or also click and type, and whether to always allow that app. Pressing a button that may send, delete, publish or buy something needs its own approval. Terminals, editors with a built-in terminal, password managers, System Settings and Mainframe itself are always blocked.

Each chat uses the app with its own model. In Settings you can choose one model for all of them, for example a quick one. The chat then hands it a goal, and the panel names the provider that gets the pictures and the one that gets the report. Temporary and side chats always use their own model.

The strip above the message field says what waits for your approval or which app is in use, and has a Stop button. Each look and action is one line in the chat, without pictures or typed text. The phone shows the same state and can stop it, but not approve it.
