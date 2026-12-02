---
"@qlan-ro/mainframe-ui": minor
"@qlan-ro/mainframe-types": minor
"@qlan-ro/mainframe-app-tauri": minor
---

Agents can publish a self-contained HTML page to the transcript with the `mainframe` MCP server's new `html_render` tool. Each preview is tied to the chat and the tool call that published it. The transcript shows the preview row and keeps only a reference, never the page itself. Supported web clients run the preview in a sandboxed iframe when its row is visible.
