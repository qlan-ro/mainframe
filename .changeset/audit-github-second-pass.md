---
"@qlan-ro/mainframe-app-tauri": patch
---

Signing in to GitHub from an automation no longer waits 5 seconds longer than GitHub asks after each "slow down" answer. When GitHub refuses the sign-in for a reason such as device flow being disabled, the message now gives GitHub's explanation instead of a bare error code. A GitHub issue deleted from a repository you can read now unlinks its todo pair, as a missing issue already did. Before, the pair kept retrying with an error.
