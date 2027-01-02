---
version: 1
slug: 'src-features-settings'
primary_target: 'src/features/settings'
related_targets: ['src/features/palette', 'src/features/setup-advisor', 'src/features/daemon']
---

# Settings & dialogs

Use the sidebar to choose a page and worker. Search by name, help text, menu choice or list topic, change a value in the results or open the page by its heading. Keep preview switches together at the end of Chat.

- **Worktrees and history.** Say how many worktrees there are and what they take. “Free up space…” lists what can go and what stays with its reason, and deletes only the first group. Branches always stay. A worktree with uncommitted work, commits on no branch, a changed `.env`, a working session or use in the last seven days stays. “Keep Claude’s sessions” changes Claude’s own rule, so it holds in the terminal too. Show all cleanup counts for the selected worker before confirming deletion. Include delegated sessions in the count. Keep files, worktrees, pinned and busy sessions and unsent drafts in this app. For an archived session, count from the later of its last change and its archive date. Retention starts at Forever. Confirm the first limit before running daily cleanup while the desktop is connected.
- **Notifications.** Name each kind of request once, with two independent choices: “In Mainframe” (in the session only, or also as a toast) and “Banner or push”: a banner on this computer while another app is in front, a push to the phone while the person is away. “In Mainframe” belongs to this desktop profile. “Banner or push” belongs to the worker, covers every phone paired with it, and can be changed from the phone too. Session finished and Session error sit under “Banner or push”. Notices that never leave the app sit under “Only in Mainframe”. Worktree offers and Sub-agent results start on and are saved on this desktop profile across projects.
- **Chat → Composer.** Enter while running chooses between When the agent finishes and Send now. Explain what Enter does for the selected preference and name the alternate shortcut shown in the composer, ⌥ Enter on Mac or Alt+Enter on Windows and Linux. Mentions and commands as chips is a preview.
- **Chat → Transcript.** Show steps on click, while running or always. Keep the plain list as the default. File previews and the new scroller apply on this device.
- **Credentials.** Show sites, access, use and automation keys for the chosen worker. Link requests to their session. Another Mac with a key of its own approves its requests itself: name that Mac where Review would be, and offer no reset. The approval window shows the request without revealing the secret. Allow once is primary and covers the exact request. Keep long addresses in a scrollable field, mask query values and say which details are hidden. A signed grant for every session lasts until revoked or until sites or access change. Show when values are unencrypted. Notes on this page are plain text with a grey sign. Only the heading of what waits for approval is amber.
- **Account and workers.** The Mainframe Cloud account, then the person's own workers with each worker’s status and last answer. Show setup steps, Retry and Sign in in the list. This Mac can't be renamed or removed. Adding a worker checks its address before asking for the code in the same form. Below, choose where new private bots and the assistant run. Removing a worker says when terminals of its sessions close with it. Signing out asks first when it closes terminals. In a provider’s sign-in on a worker nobody confirms anything: when the terminal’s program ends, the app checks, and the row says Ready or the terminal stays with its text. Adding a worker goes on by itself once every provider is ready. Check again shows only after a failed check.
- **Setup Advisor.** Group recommendations, mark detected settings with their location and open a draft with an installed provider for selected steps that need no credentials. Offer installable skills on Skills. Confirm removal of skills without a source.
- **Voice.** Keep the OpenAI key per worker, shared bot settings and reading voice and speed.
- **Computer Use.** One switch per worker, off by default. The facts a person decides on stand under it once: where the pictures go, that an app can come to the front, what a browser gives an agent, what is always blocked and that automations can’t use it. While it is on, show how the helper stands and what to do about it. A missing macOS permission leads to the helper’s own setup window first, because System Settings lists the helper only once it has asked. These buttons appear only in the app on that Mac. Always allowed apps can only be removed here: the helper’s own panel adds them. A worker that can’t have it says so in place of the switch.
- **Provider settings.** Set permissions and plan mode for new sessions across providers. Use Interactive when a provider lacks Auto. Show “Varies by provider” for mixed settings. Only Claude offers Ask with choices. Offer a default provider only when there is more than one to choose from. Show the part about CLIProxyAPI from its first run on this worker on, also after it stopped. Expand a provider to choose a model and effort using the composer menu.
- **Provider status.** The header shows the one verdict of the last check: "Found on PATH", "Using your path", "Your path does not work" or "Not installed". Sessions start exactly the path the user set, so a broken one is reported even when PATH holds a working CLI. Saving a path checks again. Show Update in the closed row. Share local install and sign-in with the new session page. Keep SSH setup on the worker.
- **Failed saves and loads.** A value the daemon refuses goes back to the last saved one, with the reason under its field. When loading fails, show a short error with Retry, never the empty text. Show a loading line until the first answer.
- **Connections.** Pair… opens a temporary address by itself and shows it with a QR code and a code that renews itself. Cancel, or leaving the page, closes the address this pairing opened and never a tunnel that already ran. Pair… is busy until that address is closed. If Mainframe is gone, the worker closes it six minutes after the last code. The address stays once a device paired. Before the first device only Pair… and the way to an own address show; from then on the switch row does too. Show Paired only when the shown code is used, and announce it. Say why an address or a code could not be made. Ask before removing a device or clearing the tunnel. While the worker keeps trying to open the tunnel, say so and leave the switch on, so that turning it off ends the tries. Say why a stop failed, and that a stop which wasn’t saved ends with the next restart.
- **Keybindings.** Reset shows only on a changed shortcut.
- **Rows and headings.** Only space parts one group from the next, without lines or areas. Icons stand without a tile. Every row is a `SettingRow`: a name, one line of help, and the control. Every page uses the same section headings, Remote Access and Keybindings included.
- **Workers in text.** Write "this Mac" inside a sentence and "This Mac" where the name stands alone.
- **Permission modes.** Default session mode and External clients take names, help and colours from the composer’s list.

## Folder picker

The folder that is open is the selection until a row is picked, so a pasted path can be selected at once. A folder without subfolders says "No folders here".

## Command palette

At startup, wait for the first transcript paint before fetching skills, agents and commands. An empty chat starts those requests after 800 ms.

The skills catalogue can include commands that a running session does not offer. In the composer, use the session’s slash list as soon as it arrives, even when the list is empty. Drafts use the project and provider catalogue until the session opens.

With an active project, `>open file` offers "Open file…" and opens the same file picker as Workspace. Search groups recent sessions, projects and bots. A plain query also finds files, commands and snippets from conversations on connected workers. A command leads when its name starts with the query. A snippet opens Find on that match. The footer switches to Commands (>), Symbols (@) or Files (#). Files also opens from Search project files and ⌘P. Changed files come first and open their diff. Other files open normally, pictures and PDFs included: they are found like text files and come after those that match as well.

A search also finds artifacts by title, under their own heading after the sessions, with “Shared” or “Private” and their age. Picking one opens its library over whatever is on screen. They are listed once something is typed.

View → Archived sessions opens Search filtered to the archive. A title or project name narrows the list. Opening an archived result leaves it archived. Restore replaces the message box, with progress and a retry on failure.

Before the first message, the files, symbols and changes are those of the picked folder.

## Project settings

A page over the project’s Home with General, Members, Workers and Bots. The conversation stays open underneath, and Back returns to it. Members appears with the first invitation link and then stays, also after signing out or losing access. Workers appears once the project is shared. The active tab puts its add button on the tab line. Keep bot drafts when the person switches sessions. If a note changes elsewhere, show the latest text alongside the draft before retrying.

- **General.** Show the name and folder first. Edit notes in place. Show who reads each text and let the owner review project instructions and AGENTS.md before editing.
- **Bots.** Group by audience, with the coordinator first. Show each bot’s face, purpose and worker. Open its settings from the list or its chat. Only the coordinator shows Memory. Another own bot keeps and uses the memory it has, a save leaves it as it was, and no page shows it. Keep offline bots visible. A bot without a project isn't listed here. Its settings are one page over its own chat, and Back returns to the chat.

Say who can read each setting. Before a first invitation, show which project details will be shared and which files and sessions stay private.

A personal worker can pair while signed out. Project worker access belongs to a membership. Keep provider sign-in on the worker that runs the session.
