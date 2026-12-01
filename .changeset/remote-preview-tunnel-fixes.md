---
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-types": patch
---

Fix seven remote preview and tunnel failures: Run previews with the same config name in different projects or worktrees keep their own tunnels; a failed tunnel-list request shows a Retry that refetches it; a port tunnel stays up until the last client showing it leaves (Stop tunnel still ends it for everyone); HTTPS dev servers keep their scheme, or are refused before launch on an older daemon; Open in browser on a remote Run preview opens the tunnel; a timed-out tunnel DNS check stays visible with a Check again action; and Settings tells a running named tunnel from a saved one and keeps the config when clearing it fails.
