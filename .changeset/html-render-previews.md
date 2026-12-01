---
"@qlan-ro/mainframe-ui": minor
"@qlan-ro/mainframe-types": minor
"@qlan-ro/mainframe-app-tauri": minor
---

Agents can publish a self-contained HTML page to the transcript with the `mainframe` MCP server's new `html_render` tool. Each preview is tied to the chat and the tool call that published it. The transcript shows the preview row and keeps only a reference, never the page itself; running the page stays off until its renderer is verified to block network access, navigation and access to the app.
