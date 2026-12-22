---
"@qlan-ro/mainframe-app-tauri": patch
---

Stopping a run configuration now also ends the processes it started that ignore the stop signal, so they no longer keep the port after the run shows Stopped. Restarting a configuration no longer shows the previous run's last output in the new console. After a crash, Mainframe now cleans up leftover dev servers started through npm and other tools that rename their process.
