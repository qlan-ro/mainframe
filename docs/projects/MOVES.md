# Continue on another worker

J43 is an explicit, one-time move of an idle private coding session. The source stays readable, including links to files and artifact drafts on that worker. The destination gets the reviewed conversation text and a new detached Git worktree. There is no background file sync. This flow never pushes, changes an existing checkout or starts a model.

## Protocol

The desktop connects to both workers with the caller’s existing access. The destination project is chosen explicitly. The active source worker serves the session and the destination worker serves the chosen project. All routes below use the usual worker authentication and data envelope. A request to a project workspace must go through its access gateway.

1. Fetch the destination Git advertisement. On the source, review the active session against that advertisement. Show what will move, including staged and unstaged files, new files, unpushed commits and the actual transcript text. List exclusions and the provider that will use the destination account. Reject incomplete or changed input. Nothing from the source reaches the destination until confirmation.
2. On confirmation, read the reviewed Git bundle from the source, check the selected conversation again and stage on the destination. The destination imports into a fresh worktree, preserving the existing checkout. It holds reviewed text privately for activation. No destination chat can accept messages yet. If preparation fails the original is still writable.
3. Recheck access, branch sharing and the reviewed source. Commit one permanent link from the source under the same lock as turn admission. A conflicting link fails. This commit is the only switch of ownership. A lost reply requires reading source status before trying activation or cleanup. Never infer failure from a timeout.
4. Activate the move using the committed link. The destination creates a chat once with the imported text as completed history. Repeating activation returns that chat. A destination that goes offline after commit can be opened later from the original session. Losing access never makes the original writable again.

## Ownership

The Git library owns review, bundle validation, import and status. Worker schema 61 records the source link. Schema 62 stores the destination import. The desktop orchestrates the two private connections. Neither the conversation nor the Git bundle passes through Mainframe Cloud.

A user mention or a model suggestion cannot authorize a move. Omit automation sessions, scratch sessions, bot conversations, child sessions, live shares and busy sessions. Provider credentials and private context never enter the imported history. Treat tool output as inert text. Surface any material already quoted in a reviewed message to the person making the decision.
