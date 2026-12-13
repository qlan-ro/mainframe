# #612 Open HTML files in a browser tab

## Problem

Opening a saved HTML report in Workspace shows a static editor preview. Its stylesheet and images can disappear because the preview has no document directory. Opening the file in the system browser only helps when it lives on this machine.

## Behavior

Open an HTML or HTM file from the tree, picker or a transcript file link in a Mainframe browser tab. Use the existing tab design with the filename as the title and the document location in a read-only address field. Focus the existing preview in its pane or open one in the first visible Workspace pane. Leave the Files panel as it was.

The tab shows the saved document with inline styles, relative stylesheets and local images. Scripts stay off. Reload reads the saved file and its assets again. During loading, show progress. If the document fails, show the reason in the tab and a toast naming the file. Reload or reopening retries in place.

Choose "Open source" in the tab toolbar to open or focus a separate editor for that file. Links to a line go straight to source. Project and worktree files keep their normal editing and save controls. External files show as read-only. Reopening the report or reloading it leaves unsaved edits alone.

"Open in browser" opens the saved local file in the system browser. Disable it with a reason when the file is remote, unavailable or its local location is unknown.

## Not Included

- **deferred** Interactive scripts, a trust switch, live preview of unsaved edits and browsing between documents.
- **declined** General file URL support, directory serving, publishing reports to chats and changes to transcript HTML cards.
- **platform** Mobile keeps its current file link behavior.

## Edge cases

- A main checkout and a worktree can contain different reports with the same name. An absolute selection keeps its original target even when a worktree is active.
- A missing or blocked asset leaves the rest of the report readable. A failed document reload clears the old rendering.
- A late response after closing a tab or switching daemons must never reopen the tab or show another workspace's data. Restoring a tab checks access again on first display.

## Acceptance criteria

1. Open a mixed-case HTML file by tree click, double-click, project search, transcript link and its "Open file" menu. Repeat with HTM. Relative and absolute references to the same file focus one browser tab per daemon and workspace scope, including in a split pane. A second document gets its own tab.
2. Give the main checkout, worktree and permitted external copy different headings and images. Open each through file selections and transcript links. Verify the selected heading, image and source in each case. Test absolute selections through the shared file-open action until the independent picker lands.
3. Choose "Open source" twice. Verify one editor opens directly on the markup. Follow links to line 1 and to line 4, column 3 and verify cursor placement, including in an already open editor. Edit without saving, reload the browser tab and verify the saved heading and intact draft. Save and reload to see the new heading. External source stays read-only across reopen.
4. Run the [workspace HTML fixtures](../guides/workspace-html-qa.md) for project and external reads. Verify both markers through 10 MiB, including the file one byte over 2 MiB. Check the guide's exact errors one byte over 10 MiB and for the oversized text control. Confirm SVG still opens in its viewer and HTML diffs still open as diffs.
5. Locally and on a remote daemon, load a sibling image and a nested stylesheet whose background image resolves relative to that stylesheet. Change both assets and reload. Verify the new pixels with no client-side copy of the remote files. Only the local action opens the original file in the system browser.
6. Delete the document, deny access and disconnect the daemon in separate runs. Each attempt shows the error and toast. Restore access and reopen into the same tab. Close or change daemons during a delayed load and verify no stale content appears.
7. Test a hostile document with scripts, event handlers, frames, forms, redirects, alternate bases and external requests in HTML and CSS. Verify zero script execution, navigation away, popups, native bridge calls, privileged API requests or outbound traffic from the document. Ordinary web tabs keep their existing behavior.
8. Test missing assets, absolute references, encoded traversal, symlink escapes, blocked external targets and unrelated sibling files. No denied bytes reach the preview. Allowed content still renders. No asset request can list a directory or switch to another file through an external read fallback.
9. Verify remote preview creation rejects unauthenticated requests. Missing, expired, wrong-document and reused tickets return no content even locally. Reload and restore obtain fresh access. No credentials or tickets appear in displayed addresses, persisted tabs, logs or referrers.
10. Cover routing and source navigation in UI tests and every new route, permission check and size boundary in Rust tests. Validate JSON inputs at the daemon boundary and shared client payloads with Zod. Use the existing ok/fail envelope for JSON and test document responses separately.

## Decisions

- **hard-to-reverse** Treat workspace HTML as untrusted even on loopback. Use an opaque sandbox with scripts and privileged integrations disabled because opening a file must never grant it Mainframe permissions.
- **hard-to-reverse** Use the active daemon's authenticated connection to request a short-lived, single-use preview URL. The daemon includes authorized assets in the isolated document response so remote rendering needs no bearer token in the page, extra tunnel or reusable directory access.
- **hard-to-reverse** Allow only referenced relative CSS and raster images within the document directory and its descendants. Check requested and resolved paths against the original read permissions, including external restrictions. Resolve CSS references from their own stylesheet and bound reads to avoid unbounded expansion.
- **reversible** Identify a preview by daemon, workspace scope and normalized file identity because reload changes the temporary URL. Keep the saved location in the browser toolbar and omit controls that navigate away or inject scripts.
- **reversible** Keep one source editor alongside the saved preview so line jumps and reloads preserve drafts. An explicit source request takes priority even without a position.
- **reversible** Route existing file-open requests after path resolution. #611 Open files outside the project owns picker selection and pending PR #1299 Transcript file paths owns link detection. Both can ship independently of HTML routing.
- **reversible** Retain the limits from #609 Open workspace HTML files up to 10 MiB so preview and source agree on which files open.
