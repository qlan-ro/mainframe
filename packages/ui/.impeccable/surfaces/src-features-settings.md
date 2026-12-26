---
version: 1
slug: 'src-features-settings'
primary_target: 'src/features/settings'
related_targets: ['src/features/palette', 'src/features/setup-advisor', 'src/features/daemon']
---

# Settings & dialogs

Change one preference at a time. Pair each row's control with a short explanation. Label previews "(preview)", default them off and restore the original behaviour when disabled.

- **General → Clean up history.** Pick a record type and minimum age across all projects on the current server. Preview the counts before confirming deletion. Include a run’s delegated chats in its count. A change to the selection requires another preview. Keep files and worktrees.
- **Notifications.** Name each kind of request once, with two independent choices: “In Mainframe” (in the session only, or also as a toast) and “Push to phone”. “In Mainframe” belongs to this desktop profile. “Push to phone” belongs to the worker, covers every phone paired with it, and can be changed from the phone too. Other pushes sit under “Push to phone”. Notices that never leave the app sit under “Only in Mainframe”. Worktree offers and Delegated chat results start on and are saved on this desktop profile across projects.
- **Chat → Composer.** Enter while running chooses between Queue and Steer. Explain what Enter does for the selected preference and name the alternate shortcut shown in the composer, ⌥ Enter on Mac or Alt+Enter on Windows and Linux. Mentions and commands as chips is a preview.
- **Chat → Transcript.** Set history size, whether to show individual steps during a turn (off by default, so a running turn groups its calls into one row), and the scroller. Plain transcript list is the default. Switching to shadcn Message Scroller takes effect in the open chat. Show files in the chat is a preview, off by default and kept on each device.
- **Credentials.** What agents may use on the chosen worker: name, access, hosts, who uses it and when it was last used. Every change except removing goes to the approval window, and the page follows the request until it ends. The page never asks for a value. Outside the Mac app it can show, decline and remove, and says so. Say plainly when values are not encrypted. While another key controls the worker, show only that and how to reset it.
- **Account and workers.** The Mainframe Cloud account, then the person's own workers with whether each answers. This Mac can't be renamed or removed. Adding a worker checks its address before it asks for the code. Below, choose where new private bots and the assistant run. Removing a worker says when terminals of its sessions close with it. Signing out asks first when it closes terminals.
- **Setup Advisor → Skills.** Uninstall takes one click for a skill with a source. A skill without one asks first, because its files are deleted for good and it can’t be installed again.
- **Voice.** One OpenAI key per worker, how a conversation starts, the choice for shared bots, and the voice and speed for reading aloud.
- **Computer Use.** One switch per worker, off by default. The facts a person decides on stand under it once: where the pictures go, that an app can come to the front, what a browser gives an agent, what is always blocked and that automations can’t use it. While it is on, show how the helper stands and what to do about it. A missing macOS permission leads to the helper’s own setup window first, because System Settings lists the helper only once it has asked. These buttons appear only in the app on that Mac. Always allowed apps can only be removed here: the helper’s own panel adds them. A worker that can’t have it says so in place of the switch.
- **Provider settings.** Show where the default effort comes from. Codex inherits from config or the model default. Other providers inherit the model default.
- **Provider status.** The header shows the one verdict of the last check: "Found on PATH", "Using your path", "Your path does not work" or "Not installed". Sessions start exactly the path the user set, so a broken one is reported even when PATH holds a working CLI. Saving a path checks again.
- **Failed saves and loads.** A value the daemon refuses goes back to the last saved one, with the reason under its field. When loading fails, show a short error with Retry, never the empty text. Show a loading line until the first answer.
- **Remote Access.** Start with one line on what it does. Pairing always shows, with the reason when it is off. Removing a device and clearing the tunnel configuration ask first and name the item.
- **Keybindings.** Reset shows only on a changed shortcut.
- **Rows and headings.** Every row is a `SettingRow`: a name, one line of help, and the control. Every page uses the same section headings, Remote Access and Keybindings included.
- **Workers in text.** Write "this Mac" inside a sentence and "This Mac" where the name stands alone.
- **Permission modes.** Default session mode and External clients take names, help and colours from the composer’s list.

## Folder picker

The folder that is open is the selection until a row is picked, so a pasted path can be selected at once. A folder without subfolders says "No folders here".

## Command palette

At startup, wait for the first transcript paint before fetching skills, agents and commands. An empty chat starts those requests after 800 ms.

The skills catalogue can include commands that a running session does not offer. In the composer, use the session’s slash list as soon as it arrives, even when the list is empty. Drafts use the project and provider catalogue until the session opens.

With an active project, `>open file` offers "Open file…" and opens the same file picker as Workspace. Search groups recent sessions, projects and bots. A plain query also finds files, commands and snippets from conversations on connected workers. A command leads when its name starts with the query. A snippet opens Find on that match. The footer switches to Commands (>), Symbols (@) or Files (#). Files also opens from Search project files and ⌘P. Changed files come first and open their diff. Other files open normally.

View → Archived sessions opens Search filtered to the archive. A title or project name narrows the list. Opening an archived result leaves it archived. Restore replaces the message box, with progress and a retry on failure.

Before the first message, the files, symbols and changes are those of the picked folder.

## Project settings

A page over the project’s Home with General, Members, Workers and Bots. The conversation stays open underneath, and Back returns to it. Workers appears once the project is shared. The active tab puts its add button on the tab line.

- **General.** One Project instructions field for every bot, the coordinator included. Save appears with the first edit, and an edit survives leaving the page. Notes and folders follow. In a shared project only the owner edits the instructions; members read them as text.
- **Bots.** The coordinator comes first, with the person's own instructions, its memory, its worker and how it hands work to other bots. The coordinator button in the page's header leads here. Global memory stays on Home. The other bots follow, one row each: name, what it is for, who can use it and its worker. A row opens the bot’s chat. Edit and rarer actions sit in its menu, shown on hover or focus. An action that isn’t possible says why. A bot on an offline worker stays in the list.

Say who can read each setting. Before a first invitation, show which project details will be shared and which files and sessions stay private.

A personal worker can pair while signed out. Project worker access belongs to a membership. Keep provider sign-in on the worker that runs the session.
