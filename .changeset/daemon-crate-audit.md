---
"@qlan-ro/mainframe-app-tauri": patch
---

Fix the standalone `mainframe` commands. `mainframe status` reports a failed device listing instead of showing "Paired devices: none", and `status` and `pair` stop waiting after 5 seconds on a daemon that accepts connections but never answers. `mainframe update --version 2.11.1` finds the `v2.11.1` release instead of failing with a GitHub 404, a missing flag value is an error, and the update checks that the download is a complete standalone archive before unpacking it over the install.
