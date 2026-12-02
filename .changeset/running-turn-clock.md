---
"@qlan-ro/mainframe-ui": patch
---

Hide the assistant timestamp while a turn is running. It returns to the message footer when the turn finishes. In the plain transcript, Thinking reuses the last command group’s row after it has been idle for five seconds. The finished record keeps expanded steps open when you collapse and reopen it. Running commands shimmer without a spinner. A failed command keeps the finished record in an error state after a successful retry.
