---
version: 1
slug: "src-features-sessions"
primary_target: "src/features/sessions"
related_targets: ["src/layout/AppSidebar.tsx"]
---

# Sidebar

Keep the virtualised list scannable by project and status.

- Start with 100 recent sessions plus pins, restored tabs, active tasks and their parents. Load older sessions extends the list by 100. Search and Archived sessions look beyond the loaded rows.
- Keep each session on one line. It has a title and one trailing value: the time, a spinner, an unread dot or a mark that it waits for the person. Use `sidebar-accent` for hover and `chrome-selected` for selection.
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
- Archiving with the worktree asks once more when files in it have unsaved edits, and names them.
- Remove project says what is deleted for good and what comes back. When the row stands for copies on several computers, it names the one whose copy goes.
- Find (⌘F) belongs to the active chat. From workspace-only mode, reveal chat first and preserve the selected workspace tab.

## Projects

Home, Tasks and New session come first, then Projects. Home shows how many things wait. Search is in the title row above.

- A project's name opens its page. Only its chevron folds it. A new project starts folded and then still lists pinned chats and the ones that want attention.
- The project used last comes first, below the pinned ones. When the order changes, the keyboard stays on the control it was on.
- Hovering a name, or focusing something in it, shows its bots, a new session and the pin. Hide and Remove are in its context menu.
- Chats without a project stand under No project, which shows only while there are any.
- View groups sessions by project by default. Status and Day combine projects and put a project mark on each row. Only Project offers activity in folded projects.
- Needs you, Unread and Running show counts. A session can match any selected state and must carry every selected tag. Clear the filters from the heading. The heading also counts visible projects when some are hidden.
- With no projects, offer Create your first project once. Show View as soon as there is a project or a session, including archived sessions. View opens archived sessions and imports external sessions.
- An empty list explains what happened. Offer to reveal hidden projects with matches, clear filters or retry a failed load.
- A bot's conversation has no row, except while it is working or waiting.
- New session asks for the project, with No project as one of the choices. The plus on a project's name starts there.
