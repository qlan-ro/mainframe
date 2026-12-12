---
"@qlan-ro/mainframe-app-tauri": patch
---

Never reissue a todo number after the todo is deleted. A todo that depended on the deleted one no longer points at the next todo created, and `sqlite3` scripts that still compute `MAX(number) + 1` now fail with an error instead of reusing the number. Numbers stop at 2^53 − 1, so the board never shows two todos with the same number.
