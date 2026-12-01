---
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-types": patch
"@qlan-ro/mainframe-app-tauri": patch
---

Show context usage in a composer card with a progress bar and a compact action near the limit. For Claude sessions the card breaks the window down the way Claude Code's `/context` does: system prompt, system tools, MCP tools, custom agents, memory files, skills, messages, the autocompact buffer and free space, each with its tokens and share of the window. Codex sessions keep the used / limit view.
