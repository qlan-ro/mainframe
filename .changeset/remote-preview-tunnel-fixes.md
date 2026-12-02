---
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-types": patch
---

Fix seven remote preview and tunnel failures: Run previews with the same config name in different projects or worktrees keep their own tunnels; a failed tunnel-list request shows a Retry that refetches it; a port tunnel stays up until the last client or worktree showing it leaves (Stop tunnel still ends it for everyone), and a shared preview loads only once its own claim is acknowledged, and claims again before showing a tunnel that replaced it; HTTPS dev servers keep their scheme with certificate checks on, and one whose certificate isn’t trusted (or any, on an older daemon) is refused before launch with a message, leaving a plain-HTTP tunnel on the port usable; Open in browser on a remote Run preview opens the tunnel; a timed-out tunnel DNS check stays visible with a Check again action that applies only to the tunnel it checked, as does the daemon’s DNS event; and Settings tells a running named tunnel from a saved one and keeps the config when clearing it fails, saying whether the tunnel will start again with the daemon.
