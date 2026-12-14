---
"@qlan-ro/mainframe-ui": patch
---

The composer's model control now names the model and effort the next prompt uses. After a Codex model switch that no turn has run yet, the control no longer shows the previous model. Its tooltip names the next turn's model and effort, idle or during a turn, and with the menu adds what the provider last reported when that differs. A live chat that started on a provider default keeps that model selected, and "Use CLI setting" can switch it.
