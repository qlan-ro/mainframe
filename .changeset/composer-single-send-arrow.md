---
"@qlan-ro/mainframe-ui": patch
---

Rework the composer toolbar to follow one layout: `+` and permissions on the left, then a context ring, the model and the send controls on the right. While the agent works, one send arrow replaces the Queue/Steer split. The empty field's placeholder names which key queues and which steers. Context usage is a small ring whose details open on hover, focus or click. Send is a dark arrow that inverts in the dark theme, and Stop drops to an outline while the arrow sits beside it. The model control no longer shows a provider dot. With an agent that cannot steer, ⌥ Enter now queues instead of asking to steer.
