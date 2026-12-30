---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
---

A finished commit closes Review, and a notice says how many files it took. The page that only had "Done" and the five prefix buttons are gone. If the commit fails, Review stays open and says why.

A file that only moved is one row in Review instead of a deleted and a new one. Moved and generated files, such as pnpm-lock.yaml, stand folded at the end of the list, and you don't have to mark them.
