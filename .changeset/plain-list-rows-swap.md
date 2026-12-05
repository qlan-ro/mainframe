---
"@qlan-ro/mainframe-ui": patch
---

Keep the plain transcript list following through changes that take rows out and put others in (a sent message being confirmed, steps folding, a turn ending), and group a turn's work: consecutive tool calls fold into one row titled by what they do, failed calls included, a described command is named by its description, the turn's work row reads Working, Thinking or Writing, a sent message shows Thinking at once, and a delegated task's result continues the open turn instead of starting a new one.
