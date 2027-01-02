---
version: 1
slug: 'src-features-sessions'
primary_target: 'src/features/sessions'
related_targets: ['src/layout/AppSidebar.tsx']
---

# Sidebar

Keep the virtualised list scannable by project and status.

- Start with 100 recent sessions plus pins, restored tabs, active tasks and their parents. Load older sessions extends the list by 100. Search and Archived sessions look beyond the loaded rows.
- Keep each session on one line. Show Pin and Archive on hover or focus. Keep activity visible and show Failed until read. Lead the card with the request, or with one sentence on what came out, or the start of the last answer when there is none, including for sessions on other workers.
- Tell project, session and fork apart by size: 14 px names, 13 px sessions, 12 px grey forks. A thin line runs along the sessions of an open project, and another joins a fork to its parent.
- Colour marks only what wants the person: unread, needs you and failed. The title of a working session shimmers, and nothing stands in its status place. With reduced motion a still grey ring stands there instead. A session that holds an unsent message shows a pencil in place of the time.
- Nest a fork under its parent as soon as it appears, even when both chats are new. If a filter or pin separates them, keep the parent link in the fork's hover card.
- Keep branch, PR, tags, provider, lineage and missing-checkout warnings in the hover card.
- Keep permission and activity changes that arrive while the first page loads. Refresh after a disconnect to catch missed events.
- Reserve the saved sidebar width while restoring the transcript. Respect a hidden sidebar. Load Usage after the transcript paints or after 800 ms if no transcript appears.
- A session its usage limit stopped says when it continues (“at 15:00”, or the weekday when the reset is more than a day away), read or not. It says “Limit” in the failed colour when it waits for the person or no reset is known.
- A session whose agent has answered stops spinning even when a server it started still runs. The card says what still runs and on which port, and so does the row on the phone. Agents, builds and tests keep it spinning.
- After a restart one notice lists the sessions it cut off, with one button that continues them all. Nothing continues by itself. A closed notice stays closed until that computer restarts again. A session whose limit reset while the computer was off is not in the notice: it waits as stopped by the limit.
- A session on a computer that doesn't answer is grey and keeps its time, without a sign of its own. Its hover card names the computer. One line at the bottom of the list says “Studio is offline”, or “No internet” when the trouble is on this side. The active worker counts as offline after ten seconds without an answer, not after one missed check. The session's page says the same, since when, and how many agents were working there. A bot's page there shows its face beside its name. It opens by itself once the computer answers.
- While another app is in front, a banner names a session that asks at once, and a session that finished or failed after a minute. Those that end within that minute share one banner, which names the failed ones. No banner for a session the person stopped or read elsewhere meanwhile, nor for one already said. The switches are the active worker's: nothing is said until they are read, also after a switch of worker. A press opens the session, or says that it is no longer in the list. A computer lost while agents worked there gets one banner after five minutes, none when this computer has no internet.
- If Pin or Unpin fails to save, leave the row where it is and show an error with Try again. If the change saved but the list didn't refresh, say it saved and offer Refresh. Never report a saved change as failed, and never show the raw error.
- Wait for boot restore before showing the list, its empty state or the welcome screen. Use the composer’s selected project and branch for checkout, recent sessions and open tasks.
- Selecting the same daemon keeps a refresh in flight. Discard old results after a daemon switch.
- Rename shows the title the daemon stored, trimmed and with whitespace collapsed, not the typed text.
- A chat archived, deleted or discarded from any window, phone or ACP client leaves every window's list at once, whether that window has it open or not, and its held messages and unsent drafts go with it.
- An idle session without a worktree leaves the list and the open view immediately. Undo reopens it. After six seconds, archive it on the original worker only if it stayed unchanged. A running side chat counts as work. Ask before stopping work or archiving a session with a worktree. Leave deletion unchecked and offer it only after the worker confirms it is safe. Work that a squash or rebase put into the default branch counts as saved, and the branch goes with the worktree. A commit that isn’t there is named in the warning colour, and the branch stays. Name the files the chat links to that git doesn’t keep: they stay with the session, and its links open them with “Kept from the worktree” below. Finished sub-agents are archived and restored with their session.
- Name the speaker beside each conversation match. Show up to 100 archived matches and invite a narrower search. An archived session opened from Search, a task or any other link stays archived and on screen. One archived while on screen gives way to the next session with something new: waiting, then failed, then finished. With none, the last-used session opens. Offer Restore where the composer normally sits and keep any retry there.
- Remove project says what is deleted for good and what comes back. When the row stands for copies on several computers, it names the one whose copy goes.
- Find (⌘F) belongs to the active chat. From workspace-only mode, reveal chat first and preserve the selected workspace tab.

## Projects

Home, Tasks and New session come first, then Projects. Home says “Personal assistant” in small grey letters after its name, and shows how many things wait. Search is in the title row above.

- A project's name opens its page. Only its chevron folds it. A folded project shows the chevron beside its name, an open one on hover or focus. Mainframe never folds or unfolds a project by itself. Keep the open conversation visible even for a bot or a folded project.
- A session rises when the person writes in it, on any of their devices. It keeps its place while agents work, finish or fail. The project with the highest session comes first, below the pinned ones. When the order changes, the keyboard stays on the control it was on.
- Hover or focus reveals New session and More. The arrow of a folded project and its status sign stay where they are, so a long name leaves room for the two buttons at rest. More and right-click open the same project menu, which starts with New bot. Show Reveal in Finder only for a local project.
- Every project says “Coordinator” in small grey letters after its name, written as on Home. No project doesn't. In a narrow sidebar the word gives way before the name does, and hover doesn't move or shorten it. A project without sessions or bots is only this one row, without a chevron.
- Sessions without a project stand under No project, which shows only while there are any. While a filter is on, a bot without a project that matches has a row there too.
- View groups sessions by project by default. Status and Day combine projects and put a project mark on each row. There a bot at work or waiting has a row that reads “Northwind / Finch”. Only Project offers activity in folded projects.
- Needs you, Unread and Running show counts. A session can match any selected state and must carry every selected tag. Clear the filters from the heading. The heading also counts visible projects when some are hidden.
- With no projects, offer Create your first project once. Show View as soon as there is a project or a session, including archived sessions. View opens archived sessions and imports external sessions. An imported terminal session goes on in the worktree, on the branch and with the model it had. The import list includes sessions from worktrees outside the project’s folder. In the chat, “From your terminal, 2h ago” follows the last message from the terminal.
- When Run on offers to add the first folder to a project, check that the project still has none. If someone linked a folder meanwhile, leave it in place and explain why the new choice could not be saved.
- Pinned and hidden projects are kept on their workers, so every device shows the same ones. A choice made while a worker is away reaches it when it is back.
- An empty list explains what happened. Offer to reveal hidden projects with matches, clear filters or retry a failed load.
- Bots are faces. The ones without a project stand in one row under New session, with a plus that makes another. While there is none, the plus is a row that says “New bot”, or “Create your first bot” when the projects have no bots either. A project's own stand in one row under its name, in line with its sessions and beside the same line, without its coordinator, which the name opens. A project without bots has no such row. A press opens the bot's one chat and starts it the first time.
- A face has no name under it. Pointing at it shows the name, and screen readers also hear the state, such as “Finch, unread”. An orange dot needs you, a blue one is unread, and a shimmer is working. With less motion, a still ring takes the shimmer’s place. Bots of the same name on two workers also say their worker. A bot on a worker that is away stays, faded, and says so.
- When the faces don't fit, the last place says how many more there are, such as “+3”. It lists them by name and takes the orange dot when one of them needs you, or else the blue one. It is marked as open while the open chat's bot is among them.
- A folded project shows only the bots with something going on and the open one. With activity in folded projects off, only the open one stays and the sign beside the name counts the others.
- Under its project's name a bot's conversation has no row, whatever it does. A bot that a listed session asked shows nothing for that request: that session says it needs you.
- ⌘1 to ⌘9 open the listed sessions, not the faces.
- New session asks for the project, with No project as one of the choices. The plus on a project's name starts there.
