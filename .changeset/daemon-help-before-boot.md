---
"@qlan-ro/mainframe-app-tauri": patch
---

`mainframe-daemon --help` and `-h` now print usage and exit, listing the commands, the daemon flags and the `MAINFRAME_DATA_DIR` and `DAEMON_PORT` variables. An unknown argument now prints an error and exits instead of starting a daemon on the default data directory and port.
