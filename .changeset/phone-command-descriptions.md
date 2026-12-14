---
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-mobile": patch
---

On the phone, a command without a description now shows what it does, such as "Check Git status and run tests", instead of its raw command line. Inline Python or Node.js code reads as "Run a Python script" or "Run a Node.js script". Opening the row shows the exact command while it runs, after it stops and once its full output loads. Approval and denied rows keep the command line. Desktop is unchanged.
