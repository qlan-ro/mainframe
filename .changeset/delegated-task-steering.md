---
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-app-tauri": patch
---

Deliver delegated task results into the parent's running turn when possible, and show the latest child steps in the expanded task row. A steered result counts as delivered only once the provider reports reading it, and a result whose steer was cut short by a crash or restart is checked against the provider's own transcript before it is sent again. A task stays active while its child has background work, including a Codex background terminal, or a follow-up turn.
