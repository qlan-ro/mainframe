---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-client-core": patch
---

Switching a long chat to Claude and back to Codex no longer makes Codex forget the conversation.

A slash command or skill sent together with a file or a long paste now runs in Claude Code and Antigravity chats.

In a shared project, a bot no longer follows your old private project instructions when a delegated task's result comes back.

A message waiting for background agents now offers Send now even when an older task result is stuck ahead of it.

After you switch a chat to another provider, the new agent is told when an earlier file edit was refused or failed, instead of being told it was made.

When you switch a chat to another provider, the agent's current task list is now passed on, including Claude tasks and Codex or Antigravity plans.

Archiving the last chat in a folder no longer closes the terminals, tabs and dev servers of a new session you have open there.

The "Back to" line shown when a chat returns to an earlier provider now names the model you picked.

Project settings on a server now show the shared project's members and workers when you matched that server's project to it through Run on, and invitations go to that shared project.

A question to a bot, or a proposal you approve, on one device now also appears in the same chat open on your other devices.

Files and local server addresses in a reply from a shared bot, or from a bot on another worker, now show as plain text instead of opening something on your own computer.

After a restart, a waiting permission shows its tool and details again, and a waiting plan shows its text, Keep planning and the permission choices.

On the phone, "Fork from here" appears under the newest reply as soon as the turn finishes.

On the phone, Send works again as soon as an archived session you have open is restored.

Command output, file contents and other tool results in a chat now appear and copy exactly as they were printed, including leading spaces and tags.

Pressing Enter in the tag menu now applies the highlighted tag instead of creating a new one from what you typed.

Pressing Escape while renaming or recoloring a tag cancels only that change and keeps the tag menu open.

A fork or side chat now opens beside the session you started it from, even if you switch to another one before it is ready.

Text and files from a new session you discarded no longer reappear in the next one.

An imported session keeps the name shown in the import dialog.

A new session waits for the branch you just picked before it starts, and tells you if the switch didn't happen.

A brief connection problem no longer resets the folder and worktree you chose for a new session.

Adding another folder to a new session keeps the screenshots, notes and session mentions in your message.

The @ file list now shows files created, renamed or deleted since you last searched.

A chat you continued in a terminal shows the new messages when you reopen it in Mainframe.

A permission request from a workflow agent stays open after the main reply ends, so the workflow can continue once you answer.

Helper agents, full tool output and workflow details from before a provider switch or a cleared context open again.

Switching provider in a fork whose first reply was cut off keeps that first message and its work.

Switching a new fork to another provider and back keeps the effort you picked and removes the outdated switch notice.

Archiving a session and deleting its worktree no longer deletes the branch it started on when the session had switched to another branch; both branches stay and you are told.

Queued messages in a chat that switched provider are shown again after a restart, paused until you resume them.

A message sent while a chat's worktree is being created now waits for the worktree instead of being cut off partway.

The context meter now uses the new model's limit after you switch models in a Claude chat, instead of keeping the old one until the next turn ends.

Attaching a chat to a worktree while its agent is still starting no longer leaves a second agent running in the old folder.

Export as Markdown now saves the file to your Downloads folder in the desktop app, and says why if it could not.

A setting you change on a coordinator just before opening its chat no longer shows the old value afterwards.

Find in a chat now highlights the word it found in your own messages and scrolls to it, also when it was hidden behind Read more.
