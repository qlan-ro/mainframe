---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-client-core": patch
"@qlan-ro/mainframe-types": patch
---

Multi-line values exported from your shell profile now reach agents and terminals whole.

The desktop app's log now records why something failed, including the error, code and path.

Changing the update channel now checks for updates right away, so the update button no longer offers a version from the old channel.

The window keeps its size and position when you quit with it slightly past the left edge of the screen.

Diff tabs are now read-only, so you can no longer type changes there that could never be saved.

In a chat without a project, files now open from the computer the chat runs on and are marked read-only, instead of accepting edits that could not be saved.

In a Markdown file's preview, links to other files and to headings now work, and images stored next to the file are shown.

If a GitHub sync is interrupted, the sync report now keeps the task text that the sync had already replaced.

Unlinking a GitHub repository while an import or publish is running no longer leaves tasks paired with issues from the old repository.

The Result value of an automation's event trigger now says what it holds: how the chat session ended, what the other automation's last step returned, or the error it stopped with.

Automations that start when another automation finishes or fails no longer offer a Chat value, which was always blank.

Automations that start when a chat session finishes no longer start for the chats of automation steps or for tasks an agent delegates, so they can't restart themselves through those chats.

Adding a result or form field to an earlier automation step no longer changes which value a later step sends.

Review opened from a new session now shows and commits the changes in the folder or worktree chosen for that session, not the project's main folder.

Importing GitHub issues now tells you how many were imported and why each of the others was not.

The GitHub button on the Tasks board no longer stays on "syncing…" after a sync started on another device has ended, and the tasks that sync changed now load.

A full disk or a crash while saving no longer erases your list of paired computers, and the app tells you when pairing, renaming or removing one could not be saved.

Review now updates the open diff when the file changes again, and keeps your comments on their lines.

You can now comment on a line in Review from the keyboard: put the cursor on it, or select lines, and press Enter.

The changes button now updates after a commit in Review and when the agent finishes a turn.

The changes button stays visible while the agent edits, and Mainframe scans the repository less often.

If you close Review or switch sessions during a commit, a message now tells you whether the commit succeeded.

You can now save a token for an HTTP request step in an automation, and each HTTP step keeps its own token. The token is deleted when you save the automation without that step, or delete the automation. A run whose token is missing says to connect it again.

The command preview in an automation now shows where values are filled in and warns when quotes would stop that.

Adding a question to an Ask me step after removing another no longer makes two questions share one answer.

Removing a question from an Ask me step no longer hides the questions that depended on it.

A Run command step set to run in the worktree now runs where the nearest earlier agent step worked, instead of always failing.
