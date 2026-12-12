# Open external files in Workspace (#611)

## Problem

"Open file…" searches only the active project. To inspect a file elsewhere on the connected machine, the user needs another way to get its path into Workspace.

## Behavior

With a project active, choose "Open file…" from the Workspace tab strip's + menu, the empty Workspace or the command palette. "Search project files…" keeps the existing search available beside it in Workspace. Typing in the palette still searches files and sessions.

"Select File" starts in the connected daemon's home folder. Browse folders or paste a folder location. Only a file enables Select. Until confirmation, the workspace stays as it was.

Select shows the exact file in the active workspace's usual editor or viewer. Focus an existing tab anywhere in that workspace and keep unsaved edits. Otherwise open a preview in the first visible pane, creating a pane if needed. Leave the Files panel as it was.

Files inside the active worktree, or the project root when no worktree is active, keep their normal permissions. Files outside that root open read-only when the daemon allows access. Picking a file never switches projects or worktrees.

## Not Included

- **declined** External writes, uploads, new filesystem permissions or a client-side file chooser.
- **declined** Transcript recognition, link previews and changes to project directory selection.
- **platform** Mobile keeps its current file actions.

## Edge cases

- Hide "Open file…" without an active project, including in a "No project" chat.
- Dismiss the picker if the daemon, project or worktree changes. Ignore late results, including after a new picker opens.
- Show a failed folder lookup in the picker and allow another location. A failed file read names the path and reason. Selecting it again retries in the same tab.

## Acceptance criteria

1. Each entry opens one file picker. In the palette, `>open file` finds the command. Without a project, none can start a browse. "Search project files…" and unprefixed palette search still open a project match.
2. Give local and remote daemons distinct home listings and different contents at the same absolute path. On each, verify its own listing and bytes, including an external PNG in the image viewer. An external text file accepts no edit or save. Saving a writable project file changes only that daemon's copy.
3. Put `MAIN` in `/repo/src/a.ts` and `TREE` in `/repo/.worktrees/topic/src/a.ts`. In a split workspace, pin the active root's `src/a.ts` from search. Pick both files from the + menu, then repeat from the palette. Verify the full paths and exact text below. Each selection focuses its own tab ID. The two tabs stay distinct.

   | Active root | Pick by absolute path | Expected selection | Pick the pinned file by absolute path |
   | --- | --- | --- | --- |
   | Worktree | `/repo/src/a.ts` | `MAIN`, read-only | `/repo/.worktrees/topic/src/a.ts` shows `TREE` |
   | Main checkout | `/repo/.worktrees/topic/src/a.ts` | `TREE`, normal project permissions | `/repo/src/a.ts` shows `MAIN` |

4. Open an in-root file through the picker first, edit it, then use project search and the picker again. Both focus the same tab with the unsaved text. A new preview opens in the first visible pane and leaves pinned tabs and the Files panel unchanged.
5. Open the picker from the palette with Workspace hidden, from the empty card and from the + menu in a split workspace. In each case select a file and dismiss with Cancel, then repeat with Escape. Verify unchanged visibility, panes, tabs, active selection and buffers, with no file read. Switch daemon, project or worktree while a folder loads. The picker closes. Reopen it on the new daemon, expand the same folder and let its listing arrive before the old child listing. Only the new entries appear. The old response cannot open a tab or replace the new entries with an error.
6. Deny a folder lookup, deny a file read and remove a selected file before confirmation. Verify the corresponding errors and no substitute content. Restore access and reselect the file. The same tab shows its contents and the error clears.

## Decisions

- **reversible** Start at the daemon's home and require a project. The existing picker reaches other folders and the project determines where the tab belongs.
- **reversible** Give browsing the existing "Open file…" label everywhere and name project search separately so users can predict which dialog opens.
- **reversible** Reuse the [workspace opening rules shipped for #603, Open transcript file links reliably in the workspace](https://github.com/qlan-ro/mainframe/pull/1287). Within each daemon and project, match tabs by active root, viewer kind and path. Use relative paths inside the root and absolute paths outside it. A nested worktree stays inside its parent checkout when that checkout is active. A sibling worktree is external.
- **reversible** Keep [PR #1299, Link file paths in assistant replies and inline code](https://github.com/qlan-ro/mainframe/pull/1299) independent. The picker supplies a complete path and needs no transcript parsing.
