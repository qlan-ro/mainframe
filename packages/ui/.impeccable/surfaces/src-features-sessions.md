---
version: 1
slug: "src-features-sessions"
primary_target: "src/features/sessions"
related_targets: ["src/layout/AppSidebar.tsx"]
---

# Sidebar

Keep the virtualised list scannable by project and status. The Chats header is 44 px tall. Its icon buttons and New session row are 32 px tall.

- Start with 100 recent sessions plus pins, restored tabs, active tasks and their parents. Load older sessions extends the list by 100. Search and Archived sessions look beyond the loaded rows.
- Keep each session on one line. Lead with the project letter. Replace the time with a spinner or "needs you" when applicable. Retain the project tile, including on busy rows. Use `sidebar-accent` for hover and `chrome-selected` for selection.
- Nest a fork under its parent as soon as it appears, even when both chats are new. If a filter or pin separates them, keep the parent link in the fork's hover card.
- Keep branch, PR, tags, provider, lineage and missing-checkout warnings in the hover card.
- Keep permission and activity changes that arrive while the first page loads. Refresh after a disconnect to catch missed events.
- Reserve the saved sidebar width while restoring the transcript. Respect a hidden sidebar. Load Usage after the transcript paints or after 800 ms if no transcript appears.
- If Pin or Unpin fails to save, leave the row where it is and show an error with Try again. If the change saved but the list didn't refresh, say it saved and offer Refresh. Never report a saved change as failed, and never show the raw error.
- Wait for boot restore before showing the list, its empty state or the welcome screen. Use the composer’s selected project and branch for checkout, recent sessions and open tasks.
- Selecting the same daemon keeps a refresh in flight. Discard old results after a daemon switch.
- Rename shows the title the daemon stored, trimmed and with whitespace collapsed, not the typed text.
- A chat archived, deleted or discarded from any window, phone or ACP client leaves every window's list at once, whether that window has it open or not, and its held messages and unsent drafts go with it.
- Archiving a session with a worktree asks first: archive and keep the worktree, or archive and delete it. The dialog lists what is kept either way.
- Find (⌘F) belongs to the active chat. From workspace-only mode, reveal chat first and preserve the selected workspace tab.

## Projects and My Work

Place My Work just below New session. Its rail shortcut stays available with the sidebar collapsed. Keep the assistant out of the session list even before the first project exists. The global action always opens the project picker with No project as an explicit choice. The plus beside a project’s sessions starts there. Keep loose sessions visible by title. The header, filter and empty project list all open the same dialog. A name is enough.

Open a project to see its overview beside the coordinator. Keep the cards in place while the conversation grows. List the coordinator and specialists under Bots. Each opens one existing conversation when available. Mark shared bots with the people icon and Shared. Keep requests in their own sessions.

New bot starts private in this project. Align Provider, Runs on and Available in. A personal specialist reuses its settings across projects on one worker. Keep each project’s conversation separate and show the project beside the specialist’s name, even with the sidebar closed. In a shared project, its owner chooses in the same form who can use the bot: only them, or everyone with access to a project worker.
