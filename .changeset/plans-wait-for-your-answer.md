---
"@qlan-ro/mainframe-app-tauri": patch
---

The permissions shown are the ones the agent works with. Codex can't change them while it replies, so the message box keeps showing the mode the reply started in, with the one you picked next to it, until the reply ends. Choosing to always allow edits now counts as switching to Auto-Edits, so going back to Interactive works. An agent that was refused plan mode is no longer shown as planning.

A finished Codex plan keeps its card until you answer it, also when a message is queued, when Codex crashes or after a restart. Approving a plan with "Clear context" is refused, with the reason, while Codex still runs a command, when the plan has no text and when the bot was removed. It also clears what a forked session brought along, and queued messages go on by themselves afterwards.
