---
version: 1
slug: 'src-layout-surfaces-workspacesurface-tsx'
primary_target: 'src/layout/surfaces/WorkspaceSurface.tsx'
related_targets: ['src/features/preview', 'src/features/workspace-chat', 'src/features/side-chat']
---

# Workspace

Keep one conversation in the chat column. Workspace hosts secondary chats, agents, previews, files, terminals and diffs. Tabs follow the active scope except chat and agent tabs, which follow the session.

- Give every tab except a chat the same two lines: buttons under the tabs, facts under the content. A button that can’t work here stays grey and says why.
- Reserve the workspace pane while its contents load so the transcript keeps its width.
- Keep the saved workspace layout when a session falls outside recent history. Restore it when the session reopens.
- Preserve drafts on close. A side chat that waits for an answer turns its header button steady amber, named “Side chat needs you”; a pulse means it works. An empty one says what it can and cannot see. Discarding a side chat closes it at once, with Undo; it is deleted ten seconds later. Hide native preview webviews during the panel slide.
- The empty card and the + menu list the launch configurations with a live one’s status. Picking a stopped one starts it, and picking a live one opens its console. The card’s rows have their own Stop. In the + menu, use the Stop on the tab that opens. Without a launch file, a small line under them names the files they come from. With none set up, both offer Set up launch configurations. Both offer the same shortcuts and end with the last tab closed in this session. Choosing a terminal or URL… moves the keyboard into the new tab. The empty pane also lists changed filenames with folders alongside.
- Comment takes a line, a block, a row, a line of output, a page element or the selection. Capture takes a dragged part as a picture, or everything on screen with Enter. On a web page and a picture Comment also takes a dragged part. The button is blue while it is on, and Escape ends it.
- Both open the same note box right beside what was picked: “Add a note…”, the place at its foot, and Add to message (⌘↩). The place is what the person can see there: the lines where line numbers show, the block in a rendered document (“Paragraph 1”), “2 lines of output”, the element’s selector or “Region 360 × 40”. The note may stay empty for a picture or output. Esc drops the pick. Each one becomes a card in the message box.
- Over a live page the box stands on a still picture of the page, because the native view covers anything drawn over it. On output the mark follows the lines and hides once they have scrolled away.
- Words typed but not added go into the message when you change tab or session, send, or restart, and the box closes. After a change of project or folder they come back with Undo. Comments and captures stay in the draft until the user sends it.
- A rendered HTML file is sealed off from the app. Comment and Find open its source, and Capture is off there. Both are off in a PDF.
- Restart, Clear output and “Clear saved data and reload” of a web page are in its … menu. Its output opens from the line under the page. The phone preview is 390 px wide when it fits.
- Terminals fill the workspace with secondary ink, 12 px mono on 19 px rows, 10 px vertical and 14 px horizontal padding and an overlay scrollbar lane. Preserve column spacing and the cursor when reattaching a terminal. Keep reverse-video, coloured and selected text readable in both themes. Recolour scrollback on theme changes. Each launch has its own interactive terminal, scroll position and Clear action. A failed preview opens its console. Output from before the tab opened is shown but answers nothing, and the last line of an ended launch says “[process exited]”.
- Quote on selected output is the same as Comment. The card names the launch or terminal and the time.
- A script without a launch file opens on its console. The page takes over the tab when the script prints its local address, with the console below it, and the next run starts on the console again. On another computer’s worker the console stays: its page would need a public tunnel.
- Removing a project stops its launches.
- Show the address the webview reports. Enter loads the address even when it matches the tab’s saved address. For a tunnel, save the localhost address with the current path, query and fragment.
- A new web tab starts in the address field. It lists the servers running in the project and the last addresses, which stay after a restart. Leave out an address that carries a sign-in.
- A tab that breaks shows its own error with a retry and leaves the other tabs working. It calls the file safe only when every edit is saved.

## Open files

With an active project, offer "Open file…" in the + menu and empty Workspace. Start in the connected daemon's home folder. Keep "Search project files…" beside it for name matches in the active checkout.

- Enable Select only for files. Leave the layout alone until confirmation.
- Cancel browsing on a daemon, project or worktree change. Ignore late folder listings, even when the new picker shows the same path.
- Clear the listing and selection when navigation starts. If the folder lookup fails, keep Select disabled and let the user enter another location.

## File tabs

When the user clicks a transcript file link or chooses "Open file", focus the existing tab or open the file in the first visible Workspace pane, even in a split chat. Leave the Files panel as it is.

- Before the first message, files, search, changes and launches use the folder or worktree picked in the composer, the one the tree names. Hide results of the previous folder at once when it changes.
- Keep separate editor buffers for the same relative path in different worktrees. Reopening a file preserves unsaved edits.
- Keep absolute paths outside the active worktree intact. Use the daemon's resolved path to decide whether a file is external. Open allowed external files read-only, including symlinks inside the project unless the HTML rules below apply.
- In a chat without a project, such as the personal assistant's, resolve a link against that chat's folder when it is clicked. From then on use the full path, for the tab, the file's contents and Copy path. The file opens read-only and stays the same whichever chat is active.
- If the file fails to load, show a toast with the path and the reason. Opening the link again retries in the same tab.

- Show "unsaved" in the line under the file and a dot on the tab’s icon while a file has unsaved edits, Markdown included. A saved file shows neither.
- Find is a button in every file’s bar. In a table it keeps only the rows that match. Fit keeps the whole image in view. A table row opens to show its full contents.

## Files

- All files unfolds to the file in front, marks it and follows the next one. Changed marks it too and stays in place. A folder the person closes stays closed until another file opens.
- What an agent adds or deletes appears by itself. Refresh is in a folder’s right-click menu for the rest.
- One field searches names from the first letter and text from the second. Names come first, then “In the text” with one row per line under its file. Enter opens the marked row. Escape clears the field.
- “Find in folder” limits the same field to that folder and says “Only in …” under it, until × or Escape.
- A right-click in code offers “Go to definition” and “Find all references” only in a language Mainframe has a server for.

## HTML files

Open HTML and HTM files in permanent browser tabs. Show the filename in the tab and the folder and word count under the page. Open interactive reports in an isolated frame. Give transparent pages a white background so default black text stays readable in dark mode. Load the saved document and its permitted local styles and images when the tab first appears.

- Run inline scripts and referenced local JavaScript automatically for reports with scripts, SVGs, canvases or controls. Keep the report separate from the app. Only allow data requests to the current daemon’s active, DNS-verified development tunnels. Reload the report when this set changes. Plain documents use the static preview.
- Copy file (on a Mac) and Save to Downloads in the … menu of an opened page or artifact make one file with the pictures, styles and scripts it found inside. It is greyed until the page has loaded, and for a picture or another binary file of an artifact.
- Check both the selected name and its destination before showing a preview or source. Both names must end in .html or .htm. Reject symlinks inside the checkout that point outside it. Reject aliases in blocked external folders.
- Reload clears the preview and reads the saved file again. Show progress until the document appears. If it fails, show the reason in the tab and name the file in a toast. Reload or reopen to retry. When a page has only a relative path and no project, say “Mainframe can’t tell where this page is.” and offer Retry.
- Preview and Source share the tab. A link with a line number opens Source. Keep unsaved changes there when the preview reloads. Outside the active project or worktree, source stays read-only.
- When another path opens the same file, keep the tab and show the selected path and filename. Use that path for Source and Reload.
- Open in browser requires a loaded local file inside your home folder. Explain why the action is unavailable. If the browser fails to open, show the error in a toast.

## Chat tabs

- Draw every chat as the main chat: the request at the right, “Worked for” with its steps, then the answer. There is no bar. Select text to comment on it.
- One line under the chat says what it is: kind, agent or parent, model, branch and read-only at the left, state, time and Stop at the right. Point at the model for its exact id. A fork has no such line.
- A second chat’s message box is quiet grey, smaller, with the branch inside. It turns white with the blue line when focused.

## Agent tabs

The phone shows the same agents on pages of its own, described in the chat brief.

Open Activity agents with their live transcript steps and status. Use the task title and Codex nickname or "Codex agent". A Claude resume opens the original agent, shows its report on completion and refreshes saved steps.

- The next agent takes the tab of the last one, in italics, as files do. Double-click the tab to keep it. Files and agents each have their own such tab.
- Offer the full history, including nested saved agents. Restore top-level tabs after reload. Reopen nested tabs from their parent. Keep live steps during permission requests.
- Stop in the footer of a Claude agent tab follows the Activity row's rules: it shows only while the daemon offers a stop for the agent on this window's connection, and it confirms only once the agent is seen to end.
- Share saved pages with the inline card. Retain up to three pages, show loading and offer Retry after errors or cleared pages. Use Earlier and Later messages to reach dropped pages.
- Use the plain scroll owner regardless of the chat preference. Open at the top, anchor during prepends and follow live work once the reader reaches the end.
- Find searches the entire saved Claude transcript. Load the matching page, starting from the newest if needed. Agent and Chat menus export Markdown including saved child text. A fork can fold its copied history. Find reveals it.

## Review

- List files without a folder first. Then show each folder once, above its files. A long folder fades at its start. Review opens on the first file in that order.
- Show the commit column only in Uncommitted. A commit takes every uncommitted file, so its button counts them all.
- Review opens with a commit message written from the session and the changes, in the style of the last commits. “Written from this session” and a button to write it again stand under the box. Typing before it arrives keeps the person's own text. When nothing could be written, the box is empty and says nothing about it.
- A message the person typed and the files they marked as viewed stay with the session until the commit succeeds, also when Review closes. Then no message is written over it. Branch and Session show only marks made since Review opened, since they can’t tell whether a file changed. Restarting the app clears them. Escape in the find bar closes only the find bar.
- “Commit and push” is the second button. Review then stays and says “Committed and pushed”, where the commit is now, and offers “Create pull request”, which opens GitHub's page for it: Mainframe creates none itself. The main branch and other hosts have no such button. When only the push failed, it says that the commit stands, why, and offers “Push again”.
- A finished commit without a push closes Review, and a notice counts the files and repeats the message. A failed one keeps Review open and says why.
- Keep files that need no reading at the end, one pinned row for moved files and one for generated ones. A file counts as moved only when its content is the same in both places, staged or not, and then once. Neither kind is counted in “viewed”.
- A commit takes only the files on screen. If they changed since the list loaded, nothing is committed, the list updates and the message stays.
- With a stopped rebase, the column has no message. A hint says where the files go, and the button is "Continue rebase". Another conflict is progress, not an error: the column names the files. Branch then says its changes show once the rebase is finished.
- A merge that changes no files says why, and its button is "Finish merge".
- Switching to another session clears the message, viewed files and scope. The shortcuts that switch sessions do nothing while a dialog is open.
- Until the changed files are known, show a loading line, or the error with Retry, and no counts.
- Fold unchanged lines between changes. Expand a fold with a click or Enter. Click or drag in the gutter to write a comment and add it to the message. Click a comment below its code to edit it. ⌘⇧M comments on the selected lines.
- Ask now sends the words to the session's side chat with the lines they are about. The answer shows under the line, also after a change of file. The side chat can only read while it answers. It says so when it is busy with other work, and takes no other message until the answer is there. The side chat's tab stays closed unless it needs the person. A comment can still be written below the answer.
- The old side makes the same room as a comment, so the lines stay side by side.
- A comment typed but not added keeps its row, marked “Not in your message”, with Add. It survives a change of tab.
- Check comments against the files again when their code may have changed, so the message says which lines are different.
- The bottom bar lists comments across files in the current draft. Jump to the code or remove a comment from there.
- Keep distant edits separate in long files so Next change can visit each one. Reuse comment positions while only the comment text changes.
- Comments belong to their session. They stay when Review closes, when sending fails and when their file leaves the list. Branch and Session show only marks made since Review opened, since they can’t tell whether a file changed. Restarting the app clears them.
- A comment follows its code when lines are added or removed around it. If the code itself has changed or is gone, or its file is not listed, the comment also shows above the bar with the reason, Edit and Remove. The message tells the agent too.
- While a comment is open in a narrow window, the old side of the diff gives it its room.

## Branch menu

- Search branches from newest to oldest. Pick a branch to switch or use its arrow for more actions. Confirm switching while an agent works. Preview merge conflicts in a temporary repository before changing the checkout. If that check fails, say so and offer “Merge anyway”.
- Switch, merge and rebase start at once with uncommitted files, because Git keeps them or refuses. After a switch the notice counts the files that came along and offers Switch back. A refusal names the files in the way.
- Each row ends with the age of its last commit. When a search is needed to reach more branches on the server, the last line says how many.
- New branch names the folder that switches and counts the other sessions in it. A refusal names the files in the way and keeps the form open.
- Mark a branch without a remote copy "not pushed". Show nothing beside one in sync.
- An action the branch cannot take says why under its label.
- When a merge or rebase is in progress, a dialog replaces the menu, titled for what it is: "Merge conflicts", "Rebase conflicts", or "in progress" when no file conflicts. It says which branch goes into which. It opens with no button focused, and "Abort merge" or "Abort rebase" asks for confirmation. With no conflicts left, it points at Review to finish the merge or continue the rebase.
- With conflicted files, the main button is "Ask agent to resolve", and Abort comes second. It puts a message naming the files in the composer of the session the menu belongs to, below anything typed there, closes the dialog and moves the focus to the message. The person sends it.
- When that session is read-only, or a new session will run in another folder, the dialog says to open a session in this folder in place of the button.

## Branch menu worktrees

A worktree branch's submenu offers New Session on Worktree and Delete Worktree. Delete names the worktree by its listed path, so two worktrees with the same directory name stay distinct.

- Confirm first with the path and "This cannot be undone". When the daemon answers with the work the delete would lose, show that text in a second destructive confirmation with "Delete anyway". That option sends back the daemon's token for exactly those losses.
- When the daemon cannot check everything the delete would remove (nested repositories or worktrees, submodules, a paused rebase or an unreadable state), it sends no token. Show its message as an error and offer no "Delete anyway".
- "Delete anyway" stops the sessions, tasks, launches and tunnels running in the worktree before removing it.
- After a delete, toast its success. If the branch stayed because it moved during the delete or another checkout has it, add a warning that names the branch. Reload the branch list without an error toast, because the session may have run in the deleted worktree.

## Project folders

Show the worker and selected folder when they determine which files the person will see. Scope recent folders to the worker. Use the session’s original folder for Git and file operations after a project’s folder links change. If a required folder disappears, name it and keep the session on its original worker.
