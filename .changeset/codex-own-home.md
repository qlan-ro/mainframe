---
"@qlan-ro/mainframe-app-tauri": patch
---

With file-based Codex credentials, new Mainframe Codex chats stay out of the ChatGPT and Codex app history. To continue one in a terminal, point Codex at the same home and its SQLite state: `CODEX_HOME=~/.mainframe/codex-home CODEX_SQLITE_HOME=~/.mainframe/codex-home codex resume`. If your Codex config sets `sqlite_home`, also add `-c sqlite_home="\"$HOME/.mainframe/codex-home\""`, because that setting overrides the environment variable. Use the `codex-home` directory under your configured Mainframe data directory if you changed its location. Existing and imported chats keep using their original Codex home.
