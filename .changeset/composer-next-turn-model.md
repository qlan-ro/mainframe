---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
---

The composer's model control now names the model and effort the next prompt uses. After a Codex model switch that no turn has run yet, the control no longer shows the previous model. Its tooltip names the provider and the next turn's model and effort, idle or during a turn. The tooltip and the menu add what the provider last reported when that differs. A live chat that started on a provider default keeps that model selected, and "Use CLI setting" switches it to the CLI's configured model for the next prompt and after the chat reopens. If Mainframe cannot read which model that chat holds, the control says "Model unknown" and no model is checked.
