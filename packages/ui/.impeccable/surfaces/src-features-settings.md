---
version: 1
slug: "src-features-settings"
primary_target: "src/features/settings"
related_targets: ["src/features/palette","src/features/setup-advisor","src/features/daemon"]
---

# Settings & dialogs

Change one preference at a time. Pair each row's control with a short explanation. Label previews "(preview)", default them off and restore the original behaviour when disabled.

- **General → Clean up history.** Pick a record type and minimum age across all projects on the current server. Preview the counts before confirming deletion. Include a run’s delegated chats in its count. A change to the selection requires another preview. Keep files and worktrees.
- **Notifications.** Worktree offers and Delegated chat results start on. Save both switches on this desktop profile across projects. Task Complete and permission choices stay independent.
- **Chat → Composer.** Enter while running chooses between Queue and Steer. Explain what Enter does for the selected preference and name the alternate shortcut shown in the composer, ⌥ Enter on Mac or Alt+Enter on Windows and Linux. Mentions and commands as chips is a preview.
- **Chat → Transcript.** Set history size, whether to show individual steps during a turn (off by default, so a running turn groups its calls into one row), and the scroller. Plain transcript list is the default. Switching to shadcn Message Scroller takes effect in the open chat. Show files in the chat is a preview, off by default and kept on each device.
- **Provider settings.** Show where Default Effort comes from. Codex inherits from config or the model default. Other providers inherit the model default.

## Command palette

At startup, wait for the first transcript paint before fetching skills, agents and commands. An empty chat starts those requests after 800 ms.

The skills catalogue can include commands that a running session does not offer. In the composer, use the session’s slash list as soon as it arrives, even when the list is empty. Drafts use the project and provider catalogue until the session opens.

With an active project, `>open file` offers "Open file…" and opens the same file picker as Workspace. A plain query still searches sessions and project files.

## Project settings

A page over the project’s Home with General, Members, Workers and Bots. The conversation stays open underneath, and Back returns to it. Workers appears once the project is shared. The active tab puts its add button on the tab line.

- **General.** One Project instructions field for every bot, the coordinator included. Save appears with the first edit, and an edit survives leaving the page. Notes and folders follow. In a shared project only the owner edits the instructions; members read them as text.
- **Bots.** One table: bot, model, worker and who can use it, with the coordinator first. A row opens the bot’s chat. The pencil edits it, and rare actions sit in a menu shown on hover or focus. A shared bot has details instead of a pencil. An action that isn’t possible says why. A bot on an offline worker stays in the table.
- **How the coordinator works with you.** The person’s own instructions, its memory, its worker and how it hands out work, below the table. The coordinator’s pencil and the chat header lead here. Global memory stays in My Work.

Say who can read each setting. Before a first invitation, show which project details will be shared and which files and sessions stay private.

A personal worker can pair while signed out. Project worker access belongs to a membership. Keep provider sign-in on the worker that runs the session.
