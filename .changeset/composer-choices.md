---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-client-core": patch
"@qlan-ro/mainframe-mobile": patch
---

Open folder in the worktree menu opens the worktree's folder.

A new session sends its first message even when the chosen model does not have your default effort level. It uses the level the picker shows.

A permission mode you choose in a new session while another provider is loading is kept.

The Compact conversation button in the context card works for Claude sessions.

When a session refuses a change of permission mode, effort or feature, the app says so and shows the reason.

Antigravity chats without a chosen model keep the thinking level of the model they run on, and start even if your preferred level isn't available there.

The context meter no longer shows an old number after you switch a chat to another provider or approve a plan with Clear context. It fills in again when the new session reports its usage.

SVG, HEIC and other images an agent cannot read directly are now passed to it as files, so the message no longer fails.
