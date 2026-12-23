# Continue on another worker

J43 is an explicit, one-time move of an idle private coding session. The source stays readable, including links to files and artifact drafts on that worker. The destination gets the reviewed conversation text and a new detached Git worktree. There is no background file sync. This flow never pushes, changes an existing checkout or starts a model.

## Protocol

The desktop connects to both workers with the caller’s existing access. The destination project is chosen explicitly. The active source worker serves the session and the destination worker serves the chosen project. All routes below use the usual worker authentication and data envelope. A request to a project workspace must go through its access gateway.

1. Fetch the destination Git advertisement. On the source, review the active session against that advertisement. Show what will move, including staged and unstaged files, new files, unpushed commits and the actual transcript text. List exclusions and the provider that will use the destination account. Include edits to files marked skip-worktree or assume-unchanged. Reject incomplete or changed input. Nothing from the source reaches the destination until confirmation.
2. On confirmation, read the reviewed Git bundle from the source, check the selected conversation again and stage on the destination. The destination imports into a fresh worktree, preserving the existing checkout. It holds reviewed text privately for activation. No destination chat can accept messages yet. If preparation fails the original is still writable.
3. Recheck access, branch sharing and the reviewed source. Commit one permanent link from the source under the same lock as turn admission. A conflicting link fails. This commit is the only switch of ownership. A lost reply requires reading source status before trying activation or cleanup. Never infer failure from a timeout.
4. Activate the move using the committed link. The destination creates a chat once with the imported text as completed history. Repeating activation returns that chat. A destination that goes offline after commit can be opened later from the original session. Losing access never makes the original writable again.

## Ownership

The Git library owns review, bundle validation, import and status. Worker schema 62 records the source link. Schema 63 stores the destination import. The desktop orchestrates the two private connections. Neither the conversation nor the Git bundle passes through Mainframe Cloud.

A user mention or a model suggestion cannot authorize a move. Omit automation sessions, scratch sessions, bot conversations, child sessions, live shares and busy sessions. Provider credentials and private context never enter the imported history. Treat tool output as inert text. Surface any material already quoted in a reviewed message to the person making the decision.

## Recovery

A personal link stores `worker:<database id>`. Query `GET /api/projects/continuation-worker-id` on the local worker and paired workers to find it. Check the ID again on the connection used for activation or cleanup. A project worker link uses `workspace:<workspace id>` and requires fresh access. Never guess where a legacy link pointed.

If the commit reply is lost, the desktop keeps the attempt IDs and checks the original session while it is open. If the read shows no link, `POST /api/chats/{chat}/move/resolve` with the move ID and fingerprint returns a link that already committed or records the attempt as cancelled and returns null. Schema 68 makes this decision durable. Commit and cancellation each check the opposite table in their write. A timeout leaves the decision unknown. Retry with the same ID. Only discard a staged copy once its commit has been ruled out. A change to that copy still blocks cleanup. An import the worker never finished holds no work: staging again replaces it, and discarding removes it.

If the destination files change after commit, open the continuation from the original session. `POST /api/projects/{project}/continuations/review` returns the path, current commit and staged and unstaged files for the exact prepared worktree. The member can cancel or accept those files. Activation checks the original receipt and the newly reviewed fingerprint again. Changing even one file invalidates the choice. A changed commit or missing worktree requires restoring it on the destination. Nothing overwrites the edited files.

Only transfer creates a bundle. Reviewing later edits on the destination still checks the commit and the 64 MiB capture limit. It does not impose the 16 MiB transfer limit. If files return to their original state while a review is open, ask the member to confirm the refreshed list.
