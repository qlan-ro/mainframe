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
- **Provider status.** The header shows the one verdict of the last check: "Found on PATH", "Using your path", "Your path does not work" or "Not installed". Sessions start exactly the path the user set, so a broken one is reported even when PATH holds a working CLI. Saving a path checks again.
- **Failed saves and loads.** A value the daemon refuses goes back to the last saved one, with the reason under its field. When loading fails, show a short error with Retry, never the empty text. Show a loading line until the first answer.
- **Remote Access.** Start with one line on what it does. Pairing always shows, with the reason when it is off. Removing a device and clearing the tunnel configuration ask first and name the item.
- **Keybindings.** Reset shows only on a changed shortcut.
- **General rows.** Every row is a `SettingRow`: a name, one line of help, and the control.

## Folder picker

The folder that is open is the selection until a row is picked, so a pasted path can be selected at once. A folder without subfolders says "No folders here".

## Command palette

At startup, wait for the first transcript paint before fetching skills, agents and commands. An empty chat starts those requests after 800 ms.

The skills catalogue can include commands that a running session does not offer. In the composer, use the session’s slash list as soon as it arrives, even when the list is empty. Drafts use the project and provider catalogue until the session opens.

With an active project, `>open file` offers "Open file…" and opens the same file picker as Workspace. A plain query still searches sessions and project files.
