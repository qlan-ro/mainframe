# Projects implementation

Start at 1bf6756bc. The local Projects prototype reviewed on December 19 is the visual reference. Its standalone SHA-256 starts with 247e3d79189a and the source board hash starts with 0a9967b1153f. The working Teams docs through D58 supply the journeys and failure cases. Both precede their PR copies in authority.

Use the real app and persisted data. James and Olivia represent two independent accounts and workers. The demo controls, simulated replies, test fixtures and prototype feedback bridge stay outside the product. The coordinator owns product choices, integration, budget and acceptance. Each implementation task owns a separate branch.

## Delivery order

| Stage | What a user can do | Dependencies and evidence |
| --- | --- | --- |
| Local foundation | Create a named project with optional folders. Choose a project explicitly or work without one. Capture a private draft independent of its source. Address a specialist inline. | Four parallel tasks. Verify migration from schema 50, same directory in two projects, no automatic provider call, restart, duplicate sends and draft isolation. |
| Desktop integration | Navigate Projects, Bots and Sessions. Reopen Home, ordinary sessions and one direct thread per bot. Fork a topic. Save instructions, private memory and knowledge at the right scope. Use My Work and the artifact library. | Wire real data and provider sessions. Test an empty profile and an upgrade. Compare narrow and full desktop renders with the prototype. |
| Personal workers | Pair a personal worker while signed out. Choose Run on per session. Resume across desktop and Pocket. Edit remote files and run jobs against a verified checkout. | Local identity and session routing. Test two isolated daemons, reconnect, unchanged source, denied access, job approval and no duplicate execution. |
| Membership | Sign in without uploading a project. Review promotion, invite, accept, collaborate on issues and templates, transfer ownership and remove a member. | Stable local project IDs. Verify two accounts, duplicate acceptance, offline removal and fresh rejoin against a real test service. |
| Published work | Publish a version into folders, preview a bundle, compare, comment, review, restore and resolve competing edits. | Drafts and membership. Test immutable version links, stale writes and explicit publication. |
| Live sharing | Share one reviewed branch, follow read-only, fork privately and revoke. | Membership, worker routing and visibility checks. Test both clients during a streaming turn and after disconnect. |
| Project workers | Provision isolated member environments and project bots. Keep personal sessions separate. Revoke and restore access. | Repeat remote and sharing checks with project workers, including simultaneous writes, worker loss and removal during a run. |
| Later scenarios | Multi-bot discussion, automatic allowances, tracker imports and daily planner. | Keep J34–37 separately tracked as marked after first release in the prototype. Exercise separately before enabling. |

## Decisions

1. Preserve existing project IDs and session links. A named project gets a managed working directory on its worker. Attachments are independent references. Multiple projects can use one folder without sharing bot memory. Detaching a folder never deletes files.
2. Global New session always starts unscoped. The project shortcut scopes explicitly. Keep the existing composer and the simpler transcript for bot conversations. Keep Home cards visible while chatting.
3. Sending a selected private bot mention immediately starts one consult. Distinguish shared bots in both picker and chip with a people icon and text for the audience. Show who can read the message inline before sending. With an unchanged audience, Send suffices. Reject private references to shared bots. Invalidate stale selections when the audience changes. Coordinator proposals and ordinary tool permissions remain independent.
4. Save instruction edits for the next turn. Keep the existing Home chat on edits. Replacing the coordinator archives the old Home. Never grant permissions through instructions.
5. Keep sessions, files and drafts on the originating worker. No silent fallback or file syncing. A personal worker needs no Cloud sign-in. Revocation disconnects access and does not kill a running job. Only a person publishes a revision.
6. Keep shared records and routing in Mainframe Cloud. No private transcripts, private drafts or provider credentials there. Use isolated test accounts and local services for validation. No live deployment, production migration, installation or edits to the prototype PR.
7. Monitor provider usage before and between tasks. Ceilings are Claude 40%, OpenAI 80%, Gemini weekly 90%. Withhold new assignments near a ceiling. Limit simultaneous builds to two.

## Acceptance

Track each journey in TRACKER.md. A code commit alone cannot pass a journey. Record a commit, observable result, independent review, test evidence and remaining gaps. Repeat affected journeys after integration. Check the real two-client flow, mobile reconnect, migrations and rollback before calling the implementation ready. Keep tickets open through review and until confirmed delivery on main.

## Integration notes

- Reserve migration 51 for private artifact snapshots, 52 for named projects and folder links, and 53 for bot directories and consults. Exercise that sequence from the last released schema, 50. Branch-local migration numbers are provisional.
- Use the existing worker pairing and token storage from the bottom rail avatar. Opening an existing conversation in Pocket must never create a new chat. Require the exact worker and project, including when a different worker has the same chat ID.
- [Cloud contract](CLOUD.md) covers the separate service and the verified identity boundary. Project access and worker access are separate grants.
- Keep the first-run welcome if there are no projects. It supports creating a named project, opening an existing folder, and starting without a project.
- Existing folder projects keep a single fixed folder. Show its path in Settings. Named projects allow editing the list. Keep a session in the same folder after its first turn even if the project changes later. Reserve migration 54 for this binding.
- My Work uses a single private personal assistant on the selected personal worker. Its chat uses a scratch directory with no project attached. Show it through My Work and exclude it from the ordinary session list. A different worker must never receive the thread implicitly.
- Keep bot identity separate from the display name. The picker sends the stable bot ID. Archiving a direct conversation keeps its transcript in history and opens a new thread on the next visit. An archived one-off consult stays closed, even after a retry.
- Require a verified Cloud account for collaboration. [Cloud configuration](CLOUD.md) describes the separate service, device sign-in and membership checks. Retire a deleted project ID permanently. Bind grants to membership IDs, so a later invitation never silently restores old permissions.
- On acceptance, create a private named workspace on the member’s active worker. Link it to the Cloud project by worker, account, project and membership IDs. Never match by name. When access ends, hide shared issues and keep the member’s own workspace available. Rejoining starts with a new link. The desktop currently keeps the link on that device.
- Store only published bundles and version references in Cloud. A worker import creates a new private draft. Keep its publishing history separate from its private revision. A human must confirm publication again after a conflict. Migration 55 stores the draft’s original version and membership.
- Sharing a bot template copies its definition. A shared bot is a separate, live conversation on a project worker. Only specialists can become templates. Shared instructions have their own revision history.
- Import and restore create separate private drafts. Publication updates the link to the published version without changing the content revision. A stale review must be reopened. An uncertain publication retries the same reviewed request. Use the same offline HTML preview for imported and published files, with scripts and network requests disabled.
- A session link to an artifact opens the current version unless it names a specific version. Require current membership and a linked workspace on this worker. Never use a URL to create a workspace or start a provider.
- Cloud schema 3 holds bot templates, 4 holds sharing grants and 5 holds project knowledge. Worker schema 56 associates consults with the originating Home.
- Review any changed checkout before sending, including uncommitted changes. Changing the selected destination project requires a new confirmation. Keep personal pairing available without signing in.
- A project owner publishes team instructions separately from the original local rules. The owner and members get one change notice with the current and previous revisions. A member can change personal coordinator preferences under Bots. Private memory stays scoped to the account, device, worker and project.
- Treat “Save to project knowledge” followed by a colon and one line as an explicit composer command. Show the audience before Send. Save only that line. Leave commands containing quotes, files or references unsent and explain how to retry. Local knowledge never uploads on promotion.
- Keep new Home conversations on the selected default worker. Starting one elsewhere requires an explicit project match. Once a conversation starts, reopen it there. A specialist mention may use a paired worker. Never move a private draft between workers on the strength of a mention.
- For local desktop turns, read current project instructions and knowledge from Cloud immediately before sending. Drop a late response if the account, membership or worker changes. Keep personal notes on this computer. Exclude temporary chats, automated runs, delegated children and shared bots. The provider may retain the prompt in its own session files.
- Keep shared reading separate from daemon pairing. James reviews text before sharing. Only reviewed text and subsequent messages go over the live channel. Filter out hidden instructions, tool inputs and reasoning. A viewer can take a private copy of completed turns only.
- Provision a separate worker environment for each granted workspace. Losing access disconnects the client and leaves jobs alone. A later grant needs fresh authorization. Establishing membership in Cloud alone never grants access to the host.

### Worker and sharing decisions during integration

- A project worker has a separate environment for each membership. Run on opens that environment with a short-lived access ticket. When the environment is empty, create a managed folder for the selected project. An existing folder still needs an explicit match. Check the checkout before sending. Never copy a Mac folder on switch.
- Sign-out, expiry or revocation returns to the previous personal worker. Never move an unsent worker prompt on forced disconnect. Keep running jobs alive. Only an explicit return can carry a prompt. Recheck access after every reconnect and keep tickets out of saved pairings.
- The private worker gateway admits authenticated health checks and ACP sockets for ordinary conversations. Keep provider settings, pairings, tunnels and automations private to the server. Use the worker's adapter catalogue and normal session defaults.
- A shared specialist has its own environment and access ticket. Its definition comes from one published template revision. Recheck worker grants on each read and send. Use membership and bot IDs for attribution and routing even when names match. Keep the existing private coordinator thread and each member's direct shared-bot thread separate.
- A private fork on the viewer's worker keeps complete turns as text. Drop incomplete turns. Imported tool output never executes. An independent fork remains readable after the publisher revokes the share.
- A direct mention never spends an automatic allowance or requires an extra approval. A proposed handoff from the coordinator waits for the member. Manual mode permits only explicit requests.
- Confirming a project worker folder also links it back to the original project for Home. Relinking clears the old return link. Personal workers keep their existing independent choices.
- Personal server setup starts with an existing trusted SSH login and uses that person's own environment. Keep URL pairing available for servers already running Mainframe. Neither path requires Cloud.
- My Work hands off only the typed question. Ask and Delegate show the reply in My Work, while Continue also opens the project session. A background handoff stays in its own project and does not inject a second message into the personal assistant.
- A personal SSH worker requires authentication even through a local forward. Refuse an older listener that lacks this protection. Keep the existing confirmation rate limit. Leave the host and running jobs alone on disconnect.
- Once a move commits, reject new messages on the original even if the worker cannot read its move record. Keep the original readable. Never discard destination files on an ambiguous commit response. If staged files changed, leave them intact.
- Keep People open through sign-in, invitation, promotion and membership changes. Refresh the roster when Cloud refreshes. After someone leaves, show that shared access ended and keep their local work. Never offer to publish the same project ID again.
- Show a private draft from another personal worker only with one confirmed project match. Keep unsaved edits in memory for the open library. Hide drafts based on a Cloud version until the worker can verify that membership. The Home picker never guesses between ambiguous bindings.
- Keep Pocket sign-in optional and in memory. An unavailable shared conversation clears its local draft. Group visible team bots by project and show an empty state for a project with no shared bots.
- Compare exact commits before an explicit Mac build. The same clean commit on two branches is acceptable. A difference requires choosing the Mac checkout. If there is no commit, explain that the build needs a checkout. A normal mention still sends directly.
- A live share must continue when the person closes their desktop. Move the sender to the worker hosting the conversation. Give the worker access only to connection setup for this share. Keep transcripts out of Cloud and recheck both members and the audience before streaming.

- Settings apply per specialist. Switching to Manual blocks unapproved coordinator proposals, including older ones. A member can still decline them or send a direct mention. A retry of an already approved request keeps that original decision.
- When the first project on a worker opens, let the member choose the matching project for a remote coordinator before showing the introductory tour. Never cover that choice with a tutorial.
- Additional inputs belong to the session. A later change to project folder links only affects new sessions. Show any missing directory and refuse to run until it is available. Require a separate match for each additional input when starting elsewhere. Keep existing sessions with multiple inputs on their original worker until the move can preserve every input.
- A personal worker checks its own provider installation folder before the login shell’s other locations. This keeps setup and later turns on the same CLI even when it was installed after startup.
- A file reference gives the next private turn one named text file. Never send a parent path or attach another file by inference. Refuse shared conversations, another worker, stale access and held sends. A provider can retain the input and quote it in replies. Omit the private block from Mainframe history, forks and live shares.
- Show each worker’s own recent folders. Discard older lists because they did not identify a worker. Allow a pasted directory once that worker has opened it, including an empty folder.
- Ask for checkout review only on a build request. Questions about build scripts remain ordinary consults. Changing the draft cancels an outstanding review or reconnect wait.
- A saved bot mention must retain its destination when reopened. If that cannot be verified, keep the draft unsent until the person removes or replaces the chip. Never send it to the coordinator by default.
- End a share if the reviewed history no longer matches, the source is permanently gone, or the transcript grows beyond the supported size. Network failures hide the transcript until access is verified again.
- Restore a selected mention only when the worker, project, bot and audience still match. A temporary blank editor during a session switch does not mean the user deleted the chip. Clear the selection after delivery.
- A shared request is readable by everyone with access to that bot’s worker. Name the worker in the picker and above Send. If a grant changes, retain the question and require a new selection. Check the revision again when the worker accepts a message.
- Desktop and Pocket stop reading a shared session when the view closes. A delayed response must never start another poll or acquire another ticket. Keep shared drafts separate across memberships and clear them on sign-out.
