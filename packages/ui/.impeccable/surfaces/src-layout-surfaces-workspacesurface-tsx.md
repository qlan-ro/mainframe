---
version: 1
slug: "src-layout-surfaces-workspacesurface-tsx"
primary_target: "src/layout/surfaces/WorkspaceSurface.tsx"
related_targets: ["src/features/preview","src/features/workspace-chat","src/features/side-chat"]
---

# Workspace

Keep one conversation in the chat column. Workspace hosts secondary chats, agents, previews, files, terminals and diffs. Tabs follow the active scope except chat and agent tabs, which follow the session.

- Preserve drafts on close. Discarding a side chat requires a separate confirmation. Hide native preview webviews during the panel slide.
- Preview captures and selected code become draft tiles. Only the user sends them.
- Terminals fill the workspace with secondary ink, 12 px mono on 19 px rows, 10 px vertical and 14 px horizontal padding and an overlay scrollbar lane. Recolour scrollback on theme changes.

## Agent tabs

Open Activity agents with their live transcript steps and status. Use the task title and Codex nickname or "Codex agent". A Claude resume opens the original agent, shows its report on completion and refreshes saved steps.

- Offer the full history, including nested saved agents. Restore top-level tabs after reload. Reopen nested tabs from their parent. Keep live steps during permission requests.
- Share saved pages with the inline card. Retain up to three pages, show loading and offer Retry after errors or cleared pages. Use Earlier and Later messages to reach dropped pages.
- Use the plain scroll owner regardless of the chat preference. Open at the top, anchor during prepends and follow live work once the reader reaches the end.
- Find searches the entire saved Claude transcript. Load the matching page, starting from the newest if needed. Agent and Chat headers export Markdown including saved child text.
