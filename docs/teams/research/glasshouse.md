# Glasshouse

Glasshouse is one developer's personal custom frontend for [T3 Code](https://github.com/pingdotgg/t3code) desktop, written up on [the author's blog](https://www.harssha.com/blog/glasshouse.md) (10 Dec 2026). It is not a product, it is not sold, and the post says it is "not as a drop-in yet". It adds three surfaces on top of T3: **Home** (a "Needs you" decision queue), **Spaces** (one per project, each led by a lead agent) and **Pulse** (devices, model usage, wallets, services). The agent setup behind it, a "chief of staff" orchestrator called Friday plus per-project leads, is described in a companion post, [How I code with agents](https://www.harssha.com/blog/coding-setup.md). Both are covered here because together they are a working single-user version of "coordinator plus project leads".

Sources: [glasshouse.md](https://www.harssha.com/blog/glasshouse.md), [coding-setup.md](https://www.harssha.com/blog/coding-setup.md), [T3 custom frontend guide](https://github.com/pingdotgg/t3code/blob/v0.1.16-nightly.20261208.5927/docs/user/custom-frontends.md).

## What a bot is

- There is no bot entity, no fields and no creation flow. Agents are ordinary T3 threads ([glasshouse](https://www.harssha.com/blog/glasshouse.md)).
- Roles come from convention: "leads" are inferred from pinned threads and naming. T3 thread lineage links a lead to the child threads it hands work to ([glasshouse](https://www.harssha.com/blog/glasshouse.md)).
- **Friday** is the orchestrator: "a chief of staff for my threads", one long-running thread that takes requests, routes them to the right agent and reports what needs the human ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- **Project leads** "stay with the project" and take recurring work. The named example is **Publishing** (site and blog). Friday hands the next request for that area to the same lead ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- A role is also a provider choice: Claude for UI and writing, Codex for long changes, and whichever model did not write the code reviews it ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).

## Scope

- A **Space** is the per-project unit. It holds the lead and its child threads, the decisions waiting on the user, open PRs, **Meetings** (recaps and decisions) and **Files** (the lead's docs, attachments and recent file changes) ([glasshouse](https://www.harssha.com/blog/glasshouse.md)).
- **The Space outlives its lead.** When a lead's context fills, a fresh agent replaces it. The Space keeps files, meetings, PRs and child threads. The old lead stays attached by topic but leaves the active list unless it is working or asking something ([glasshouse](https://www.harssha.com/blog/glasshouse.md)). A `context-rollover` skill hands a long conversation to a fresh thread "without losing decisions" ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- Single user. Folder scopes and shared or team scope are not documented.

## Engine

- Per-thread provider choice comes from T3: every Claude, Codex and Cursor account in one app, switchable mid-conversation ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- A `t3-provider-pools` skill keeps provider accounts and usage limits apart ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- **Failover by the orchestrator:** when a Claude account hit its rate limit at 02:20, Friday moved four running threads, including the hourly pulse, to Codex and told each to carry on ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- A small model scores decision-queue candidates. Model names are not documented ([glasshouse](https://www.harssha.com/blog/glasshouse.md)).
- A self-hosted model gateway card shows spend, tokens and "requests against the daily cap" ([glasshouse](https://www.harssha.com/blog/glasshouse.md)).

## Autonomy and approval

- Agents run unattended for hours. The human comes back to see what finished, what hit a rate limit and what waits on him ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- Approvals are T3's own. A card for a live command or file change shows **Approve**, **Always allow** and **Decline**. A question shows one-tap option chips plus **Other…**. The answer goes straight to the agent's session, so the chat need not be opened ([glasshouse](https://www.harssha.com/blog/glasshouse.md)).
- For non-live cards, the human's choice becomes a short instruction for that thread, which the human confirms before T3 starts or queues a turn ([glasshouse](https://www.harssha.com/blog/glasshouse.md)).
- Linear is the approval board in the setup post: a card assigned to the human means a decision is due, and the human replies on the card ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- Depth, fan-out and per-agent spend limits are not documented.

## Work flow

- Every task gets its own T3 thread and, when needed, its own git worktree ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- T3 exposes MCP tools, so an agent can hand a review to another model or start a worktree for a subtask ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- **Cross-machine hand-off:** a `t3-peer` skill lets an agent on either machine start, message and wait on threads on the other. The hand-off moves git state plus a `HANDOFF.md` note through a sync folder ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- **Delegation ledger with proof:** each hand-off gets a row stating what would prove it worked (a PR's state on GitHub, a live page, a file on disk). The hourly pulse runs the check and closes the row when it passes ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- Results come back as the lead's **catch-up**, a short summary with its age and a link to its chat, shown at the top of the Space ([glasshouse](https://www.harssha.com/blog/glasshouse.md)).
- After the human acts on a card, it shows "handed off" while the agent works, then clears itself ([glasshouse](https://www.harssha.com/blog/glasshouse.md)).
- Shared resources are leased: the Devices tab shows which thread holds each simulator, and a ledger tracks queued and active test slots. Each dev server gets an owner and a lease so forgotten previews get cleaned up ([glasshouse](https://www.harssha.com/blog/glasshouse.md), [coding-setup](https://www.harssha.com/blog/coding-setup.md)).

## Monitoring

- **Hourly pulse** (scheduled prompt): reads Linear cards and comments, picks follow-ups, checks open work, closes ledger rows whose proof passes and refreshes a Markdown mirror of the board ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- **Morning brief**: what needs attention today ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- **Decision-queue sweep**: reads threads for asks the agent forgot to post. Thresholds: an unsent draft at 0.65 (0.45 if the sweep already has the draft text), a user action at 0.55 and only for specific action kinds, and a thread with later replies kept only at 0.45 or above. Plain code then ranks items by action kind, deadline, urgency, project importance, security or money signal, and draft readiness ([glasshouse](https://www.harssha.com/blog/glasshouse.md)). The sweep cadence is not documented.
- A services strip in Pulse flags crashed long-running services ([glasshouse](https://www.harssha.com/blog/glasshouse.md)).
- Gates that skip the model when nothing changed are not documented.

## Memory and knowledge

- Memory runs on Honcho, self-hosted and reached over MCP by Claude, Codex and Cursor. A `honcho-memory` skill tells each agent to recall quietly at session start and to save **at most three durable facts** at session end (a decision, a preference or a gotcha), tagged with the project ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- Friday keeps standing decisions, hand-offs and check results in files, so a fresh Friday thread can resume ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- **Daily self-learning:** once a day a job reads the human's messages from the last 24 hours and turns corrections into small edits to Friday's skill ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- One shared skills folder (107 skills) is synced between machines and symlinked into each provider's skills folder ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- **Decision-queue learning:** a dismissal carries one of four reasons ("already handled", "stale suggestion", "not relevant", "wrong context") and an optional note. Dismissals nudge ranking per project and card kind within a fixed range, and the queue-writing model sees recent dismissals as examples to avoid ([glasshouse](https://www.harssha.com/blog/glasshouse.md)).
- Card identity comes from code (the threads and links it points at), not model wording, so a follow-up updates a card instead of duplicating it ([glasshouse](https://www.harssha.com/blog/glasshouse.md)).

## Teams and collaboration

Not documented. Single user.

## UI surfaces

- **Home** opens on **Needs you**: each card can be answered, jumped to its thread, or dismissed. Running work sits below it ([glasshouse](https://www.harssha.com/blog/glasshouse.md)).
- **Sidebar**: a **Needs me** section and Space rows. One click opens the lead's chat; a hover icon opens the Space overview ([glasshouse](https://www.harssha.com/blog/glasshouse.md)).
- **Space overview**: lead catch-up, waiting decisions, chats, open PRs, then tabs for **Meetings** and **Files**. Files preview PDF, HTML, CSV, SVG and audio inline, with type filters that only show types the Space has ([glasshouse](https://www.harssha.com/blog/glasshouse.md)).
- Recents are de-duplicated and hide retired leads ([glasshouse](https://www.harssha.com/blog/glasshouse.md)).
- **Mobile:** the iPhone connects to T3 on both machines; the Action button opens a Shortcut to speak or type to Friday, and replies are short ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).

## Safety

- Human approvals with **Always allow** available ([glasshouse](https://www.harssha.com/blog/glasshouse.md)).
- Secrets live in a self-hosted secrets manager and are injected into processes, never written to `.env` files an agent might read or commit ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- Incidents become rules, for example: every merge first checks how production is deployed, after a merge redeployed month-old code ([coding-setup](https://www.harssha.com/blog/coding-setup.md)).
- Gateway keys show only as 8-character SHA-256 fingerprints ([glasshouse](https://www.harssha.com/blog/glasshouse.md)).
- Kill switches and merge gates beyond the above are not documented.

## Pricing

Not applicable: Glasshouse is not sold.

## Notable ideas for Mainframe

- **A "Needs you" queue as the first screen** (UI surfaces): one list of decisions across every bot and session, each answerable in place, with stable card identity so follow-ups update rather than duplicate.
- **The project outlives the coordinator's context** (Scope): plan for coordinator rollover. Project Home should keep files, decisions and child sessions while a fresh coordinator session takes over.
- **Proof per hand-off** (Work flow): record what would prove a delegated task worked and let a scheduled check close it, rather than trusting the agent's "done".
- **Capped memory capture** (Memory): at most three durable facts per session, typed and project-tagged, is a simple rule to copy.
- **Provider failover by the coordinator** (Engine): moving running work to another provider when one hits a limit is a concrete need once bots run unattended.
- **Learn from dismissals** (Memory): typed dismiss reasons that tune what the coordinator surfaces.
