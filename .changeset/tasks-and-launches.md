---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-ui": patch
"@qlan-ro/mainframe-client-core": patch
"@qlan-ro/mainframe-types": patch
"@qlan-ro/mainframe-mobile": patch
---

A dev server that is still running after its worktree was deleted now stays in the Launch section and in the phone's Sandbox, where you can stop it.

The desktop launch console now keeps the line breaks a process prints, so error traces and startup banners are readable.

Starting a session from a task now uses your default provider and its plan mode setting instead of always using Claude.

Mainframe now warns you when you close a task whose dependencies are still open.

Starting a session from a task now attaches the task's images to the message.

Deleting a task, or clearing completed tasks, now also removes its attached files from disk.

GitHub sync no longer removes a task's labels when your account cannot set labels on the repository.

A Run command or Read file step set to treat its output as Lines can now be used in Repeat for each, and an If on it offers the list comparisons.

An automation that waits past midnight inside an If or loop on today's date now continues in the branch it started, instead of switching to the other one.

Mainframe now opens right away when an automation was interrupted partway, and finishes that automation's remaining steps in the background.

Pressing Escape in an automation text field now closes the suggestion list and keeps it closed, so the next Enter starts a new line.

The Automations sidebar now shows "Needs you" only when an automation has a question for you or its agent waits for your permission, not while its agent works or a Wait step runs.

When Codex asks to change files, the permission card now names each file and shows the changes in its details.

Codex chats now ask you before running a tool from your own MCP server that needs approval, instead of declining it. In Unattended mode the tool runs without asking.

When Codex asks for network access, the permission card now names the site.

Quitting or updating the app now gives agents time to shut down, so a dev server they started no longer keeps running.

You can switch provider, or to a model that restarts the session, while a command from before an app restart is still running.

A dev server or other background command that survived a restart is no longer shown as stopped when the agent's process closes, and it no longer blocks approving a plan with Clear context.

A session opened in an existing worktree now remembers which project folder it belongs to, so archiving, moving or recreating that worktree works in the right repository.

A skill sent as the first message of a new Codex chat now runs, even when the skill list is still loading.

A message sent right after stopping an unresponsive Claude turn now starts a new turn instead of staying paused in the queue.

A chat saved without a permission mode now shows Interactive, the mode its agent really runs in, instead of your current default.

After you change provider defaults in Settings, an open chat keeps showing the effort and Fast settings its agent is really using.

Reopening and saving an automation no longer breaks a variable that is followed directly by text, such as `.log`.

Inside a Repeat within a Repeat, automation steps can now use the outer item as well as the inner one. In text there, `$item` now means the item of the outermost Repeat, and `$item_2` that of the next one in.

A Claude workflow that ends while you are disconnected or in another chat now shows as finished when you return.

A chat you opened while offline now loads by itself when the connection returns.

Find in chat now scrolls to the matching words in long replies instead of the middle of the reply.

The first Enter in Find now shows the match the bar counts as current instead of jumping to the oldest one.

Closing Find in chat now returns the keyboard to where you were, or to the message field.

Temporary chats no longer offer to move to a new worktree, which used to restart the agent with no memory of the conversation.

When an agent shows an image again at the same path, the new message shows the current picture, and an image that failed once is tried again.

File links with a line number such as src/a.ts#L42 in a reply open the file at that line.

Links to files in the project root with a line number, such as package.json:12, open the file at that line.

You now get the Session Error alert, also on your phone, when an agent's process dies in the middle of a turn.

A turn that has to be forced to quit after you press Stop now shows as stopped instead of as an error.

Reopening a chat whose agent crashed no longer leaves a process running after the chat goes idle.

The context meter now updates after Claude compacts an idle chat.

Automation steps that use Codex now run the skill you pick with / at the start of the prompt.

Long automation notifications now reach your phone, shortened to fit.

Tapping an automation notification on your phone now opens the agent's session.

If the network is not ready when Mainframe starts, remote access now keeps trying until it connects.

Removing a credential now also ends the requests that were waiting for it.

Removing a paired device now also closes the connections it has open. Its old access stays ended when you pair it again.

A session that starts with only an image or file can now be shared, and one sent after a stopped reply no longer keeps the session from being moved.

Tasks delegated from a chat without a project now run in that chat's folder, so the helper agent sees its files and saves its work there.

Codex chats show pictures from connected tools as pictures and their text as plain text.

Files that Codex creates or deletes show their content in the chat.

Reopening, forking and restoring Codex chats, listing Codex skills and generating titles use the Executable Path from Settings.

Edits by Codex helper agents show their changes after a reload.

Earlier steps of a Codex sub-agent can be opened, searched and exported.

The phone no longer shows an alert or plays a sound for the chat you are already reading.

Sessions that finished or began to wait for you while the app was disconnected are now marked unread when it reconnects.

The phone's Sandbox now shows and controls the servers of the folder its session works in, so a worktree's server is no longer mixed up with the main project's.

Pairing an SSH worker again while you are using it now reconnects the app to it, without switching away and back.

Adding a worker by an address you already paired on the desktop now renews that worker instead of listing it twice.

Agents and terminal programs can now ask to control other Mac apps, such as Finder; macOS asks you before it allows each app.

Accented letters now show and copy correctly in the built-in terminal on Macs whose shell files set no language.

The built-in terminal now follows your own oh-my-zsh dotenv plugin settings.

If another Mainframe background service already runs on this computer, the app now says the port is taken and connects once its own service has started.
