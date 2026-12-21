# Happier

Happier is an MIT-licensed client and orchestrator for coding agents, maintained in the happier-dev/happier repo. It drives Claude Code, Codex, OpenCode, Cursor, Gemini and nine more on the user's own machines. Users watch and steer those agents from iPhone, Android, desktop and web, and sessions sync end-to-end encrypted ([Docs home](https://docs.happier.dev/), [repo](https://github.com/happier-dev/happier), 2,804 stars). The relay is hosted as Happier Cloud or can be self-hosted ([Enterprise](https://happier.dev/enterprise)). Agent concept: Happier has no named persistent bots. Its unit is the **session**, and an agent inside a session can create other sessions, message them and read their transcripts ("Your sessions work as a team", [happier.dev](https://happier.dev/)). It also runs Happier-managed **Review / Plan / Delegate** subagents on any backend ([Delegated work](https://docs.happier.dev/extending/subagents)).

Sources: [happier.dev](https://happier.dev/), [Plans](https://happier.dev/plans), [Enterprise](https://happier.dev/enterprise), [Agent autonomy](https://docs.happier.dev/extending/agent-autonomy), [Delegated work](https://docs.happier.dev/extending/subagents), [Happier tools & actions](https://docs.happier.dev/extending/happier-tools), [Inbox and approvals](https://docs.happier.dev/sessions/inbox-and-approvals), [Session sharing](https://docs.happier.dev/accounts/session-sharing), [Friends](https://docs.happier.dev/accounts/friends), [Participant routing](https://docs.happier.dev/accounts/participant-routing), [Local memory search](https://docs.happier.dev/organize/local-memory-search), [Review comments](https://docs.happier.dev/code/review-comments), [Prompts, skills, templates](https://docs.happier.dev/extending/prompts-and-skills), [MCP servers](https://docs.happier.dev/extending/mcp-servers), [Profiles](https://docs.happier.dev/agents/profiles), [Continue with another Agent](https://docs.happier.dev/sessions/continue-with-another-agent), [Automations](https://docs.happier.dev/extras/automations), [Permissions](https://docs.happier.dev/sessions/permissions), [Notification routing](https://docs.happier.dev/extras/notifications-routing), [Plans and limits (self-host)](https://docs.happier.dev/self-hosting/plans-and-limits), source [actionSpecs.ts](https://github.com/happier-dev/happier/blob/dev/packages/protocol/src/actions/actionSpecs.ts).

## What a bot is

- **No persistent persona:** no named persistent bot, persona or role with an avatar is documented. The agent identities are the backends: Claude, Codex, OpenCode, Pi and so on ([Docs home](https://docs.happier.dev/)).
- **Agent types within a session** ([Delegated work](https://docs.happier.dev/extending/subagents)):
  - Happier-managed subagents with presets **Review** ("parallel review of the current worktree or change set"), **Plan** ("separate planner-style reasoning without changing the current session mode") and **Delegate** ("a helper run that you can steer").
  - **Claude team agents**: create team, launch teammate, message, broadcast, terminate.
  - **Provider-backed task sidechains**, which are monitor-only.
- **Profiles:** the nearest thing to a reusable agent definition. A profile is a named backend configuration: environment variables, required variables, saved secret bindings, compatible backends, a default backend and default startup preferences. Profiles are "fixed per session after launch" ([Profiles](https://docs.happier.dev/agents/profiles)).
- **Instructions:** reusable prompts, skills, templates (slash shortcuts) and "system prompt additions" sit in a library and attach to agents and profiles ([Prompts, skills, templates](https://docs.happier.dev/extending/prompts-and-skills)).
- **Creation:** sessions and runs are created by the user or by an agent through `session.spawn_new`, `subagents.delegate.start`, `subagents.plan.start` and `review.start` (from source: [actionSpecs.ts](https://github.com/happier-dev/happier/blob/dev/packages/protocol/src/actions/actionSpecs.ts)).

## Scope

- **Sessions:** each runs on one machine in one folder. **Session handoff** moves a live session to another machine and keeps its id ([Session handoff](https://docs.happier.dev/sessions/session-handoff)).
- **MCP servers:** configured once. Each has default **Applies to** scopes: **All machines**, **One machine**, or **One workspace on one machine**. These are "default apply rules, not hard limits", and the new-session MCP chip can override them ([MCP servers](https://docs.happier.dev/extending/mcp-servers)).
- **Review comments:** "scoped to the current server, machine, and workspace folder", not to one session ([Review comments](https://docs.happier.dev/code/review-comments)).
- **Memory index:** "machine-local, not account-global" ([Local memory search](https://docs.happier.dev/organize/local-memory-search)).
- **Prompt library:** library first. Items are exported or installed to "which machine and scope it targets" as copies or symlinks. Drift detection makes a changed external copy fail with a conflict instead of being overwritten ([Prompts, skills, templates](https://docs.happier.dev/extending/prompts-and-skills)).
- **Visibility:** "Nothing is shared because a session exists" ([happier.dev](https://happier.dev/)). Sessions an agent creates appear in the user's own session list ([Agent autonomy](https://docs.happier.dev/extending/agent-autonomy)).

## Engine

- **Backend per session:** each session runs one backend (agent) and model. "Continue with another Agent" swaps the agent in place, mid-conversation. It hands over "a bounded summary of the recent conversation ... as text", and images and files do not carry over ([Continue with another Agent](https://docs.happier.dev/sessions/continue-with-another-agent)).
- **Delegate runs on another backend:** "A Codex session can hand the UI work to a delegate run on Claude." "Selecting several different backends starts one run per backend" ([happier.dev](https://happier.dev/)).
- **Picking options at launch:** the launcher takes backend, permission mode and instructions. Agents should resolve current targets, models and accounts through the action spec and options resolver rather than "a fixed provider/model recipe" ([Delegated work](https://docs.happier.dev/extending/subagents)).
- **When Happier-managed runs are used:** only when the user asks for one, or needs a backend, model, account or service that the native subagent facility cannot provide. Otherwise the provider's native subagents are the default ([Happier tools & actions](https://docs.happier.dev/extending/happier-tools)).
- Cost tiers: not documented.

## Autonomy and approval

- **Allowed by default:** an in-session agent may coordinate and inspect without being asked: create sessions, message them, list permitted sessions, read status and history, and discover agents, models, modes, profiles and services ([Agent autonomy](https://docs.happier.dev/extending/agent-autonomy)).
- **Off until the user enables it:** stopping or archiving other sessions, answering a permission request or question meant for the user, deciding approval requests, "spending a usage-limit reset credit", changing the primary or tracked target, and interrupting a turn. The rule: "anything which spends your money, answers on your behalf, or destroys work requires you to say yes first" ([Agent autonomy](https://docs.happier.dev/extending/agent-autonomy)).
- **No escalation:** "A child session can never have more authority than the session that created it." A request for a higher mode is rejected, not downgraded, and "This is not a setting" ([Agent autonomy](https://docs.happier.dev/extending/agent-autonomy)).
- **AI session spawn policy** (**Settings → Actions**): twelve switches, all on by default:
  - Custom directory, Cross-machine targets, Backend target, Model, Permission mode, Agent mode.
  - Config options, Profile, Environment variables, Connected services, MCP selection, Transcript storage.
  - A switched-off item is still inherited by the child; an explicit override of it is rejected with an error. A separate **Permission ceiling** (none by default; **Plan** or **Read-only** is "the strongest practical control") applies below the caller's own mode.
  - Source: [Agent autonomy](https://docs.happier.dev/extending/agent-autonomy).
- **Per-surface approval gates:** each action can be allowed, set to **Ask first**, or turned off on each surface: session agents, CLI, external MCP (`happier mcp serve`) and voice ([Happier tools & actions](https://docs.happier.dev/extending/happier-tools), [Inbox and approvals](https://docs.happier.dev/sessions/inbox-and-approvals)).
- Depth, fan-out, parallelism or step limits for spawned sessions: not documented.

## Work flow

- **Three ways to start more work:** provider-native subagents (the default), Happier-managed execution runs (Review, Plan, Delegate) and "Independent Happier sessions", which are "not routine delegation" ([Delegated work](https://docs.happier.dev/extending/subagents)).
- **Session-to-session actions:** `session.spawn_new`, `session.message.send`, `session.transcript.get`, `session.history.get`, `session.wait.idle` and `session.status.get`. Runs use `execution.run.start`, `.send`, `.wait`, `.stop` and `.list` (from source: [actionSpecs.ts](https://github.com/happier-dev/happier/blob/dev/packages/protocol/src/actions/actionSpecs.ts)). The site says a Claude session on one machine "can message a Codex session on another and wait for it to finish" ([happier.dev](https://happier.dev/)).
- **Hosting and waiting:** omit `sessionId` to host a run in the invoking session. "A wait timeout is nonterminal": it does not stop or fail the run. Retry "only when the returned provider evidence marks the cause as retryable" ([Delegated work](https://docs.happier.dev/extending/subagents)).
- **Follow-ups to running work:** the composer's **Send to** chip targets **Lead**, a Claude teammate, **Broadcast**, or a running execution run, with a **Delivery** chip for runs. Opening a run's transcript auto-selects it as recipient unless the user already chose another ([Participant routing](https://docs.happier.dev/accounts/participant-routing)).
- **Hand-off between people and agents:** review comments carry each file path, line anchor, line hash (`lh1:...`), snippet and comment text. They can be sent to the same session or picked up by "a different provider/profile" in a new session in the same workspace ([Review comments](https://docs.happier.dev/code/review-comments)).
- **Results:** a run's transcript is reachable from the **Agents** tab and from its original tool card. Finished runs move to **RECENT** ([Delegated work](https://docs.happier.dev/extending/subagents)).
- **Isolation of spawned sessions** (worktrees, containers): not documented in the pages read. Spawn policy lets a child pick a different directory or machine ([Agent autonomy](https://docs.happier.dev/extending/agent-autonomy)).
- **Stop:** stop or cancel from the Agents list. An approved `session.stop` "terminates the session runtime even during an active turn" ([Happier tools & actions](https://docs.happier.dev/extending/happier-tools)).

## Monitoring

- **Automations** ([Automations](https://docs.happier.dev/extras/automations)):
  - A **scheduled session** starts a new session on a chosen machine.
  - A **session automation** queues a recurring message into an existing session.
  - Schedules are every *n* minutes or cron, run in a set timezone, with presets **Every hour** and **Daily midnight**. Each automation is **Active** or **Paused**.
  - **Run now** queues a run, and an asleep machine "waits rather than failing". `happier automation run <id> --idempotency-key <key>` prevents double runs.
- **Waiting on sessions:** `session.wait.idle` waits for another session to go idle (from source: [actionSpecs.ts](https://github.com/happier-dev/happier/blob/dev/packages/protocol/src/actions/actionSpecs.ts)).
- Watches, heartbeats or gates that skip the model: not documented.

## Memory and knowledge

- **Local memory search** ([Local memory search](https://docs.happier.dev/organize/local-memory-search)):
  - Enabled per machine in **Settings → Memory search**, behind the `memory.search` feature flag. Off by default; "It is off until you turn it on" ([happier.dev](https://happier.dev/)).
  - Modes: **Light** stores summary shards ("memory hints"); **Deep** stores message chunks, optionally reranked with embeddings. Presets: **Balanced** (default), **Long context**, **Quality**, **Custom** (an OpenAI-compatible endpoint).
  - Backfill: **New only**, **Last 30 days** or **All history**. **Delete on disable** removes indexes.
  - Summaries run "on a credential you have already connected, on idle, up to twelve times an hour" ([happier.dev](https://happier.dev/)). The summarizer's backend, model and permissions (`no tools` or `read only`) are configurable.
  - Agents are prompted to search memory first for recall questions, and to say so when nothing is found. Tools: `memory.search`, `memory.get_window` (from source: [actionSpecs.ts](https://github.com/happier-dev/happier/blob/dev/packages/protocol/src/actions/actionSpecs.ts)).
- **Index scope and privacy:** each machine keeps its own index, "not a server-wide shared search index". There is no team or shared memory ([Local memory search](https://docs.happier.dev/organize/local-memory-search)).
- **Shared knowledge:** prompts, skills, templates and registries (`skills.sh`, git sources such as "private team skill repos") are defined "once and use them everywhere" ([Prompts, skills, templates](https://docs.happier.dev/extending/prompts-and-skills), [happier.dev](https://happier.dev/)).
- **Agent edits to prompts:** an agent's proposed prompt update becomes an approval request in Inbox ([Inbox and approvals](https://docs.happier.dev/sessions/inbox-and-approvals)).

## Teams and collaboration

- **Direct share levels** (needs **Friends**, experimental and off by default) ([Session sharing](https://docs.happier.dev/accounts/session-sharing)):
  - **View only**: read the session.
  - **Can edit**: send messages and use the pending queue.
  - **Can manage**: also manage sharing.
  - A separate per-person approval-delegation toggle "Allows this user to approve permission prompts and run tools on your machine."
- **Public links:** read-only. Options: **Expires in** (7 days, 30 days, Never), **Maximum uses** (Unlimited, 10, 50) and **Require consent** for IP and user-agent logging. The token is shown once and stored hashed ([Session sharing](https://docs.happier.dev/accounts/session-sharing)).
- **Shared sessions in the list:** they appear in a **Shared sessions** subgroup and behave like the user's own, within the access level ([Session sharing](https://docs.happier.dev/accounts/session-sharing)).
- **Friends:** discovery by `@username`, through GitHub OAuth or a claimed username ([Friends](https://docs.happier.dev/accounts/friends)).
- **Teams:** "Arriving with Happier 0.3". The first three people are free, then "$10 a person a month" ([Plans](https://happier.dev/plans)). `HAPPIER_TEAMS__MAX_MEMBERS` is planned ([Plans and limits](https://docs.happier.dev/self-hosting/plans-and-limits)). Team roles and permissions: not documented.
- **Enterprise self-hosting:**
  - Sign-in: GitHub org rules, OIDC (Okta, Entra ID, Auth0, Keycloak) with group rules, and mTLS.
  - Offboarding re-check "daily by default, down to a minute", with permissive or strict failure.
  - Admins can disable features server-wide. "Every control above is free on a self-hosted server."
  - Source: [Enterprise](https://happier.dev/enterprise).

## UI surfaces

- **Agents tab** (right sidebar, plus a badge in the session header): sections **LAUNCH**, **ACTIVE** and **RECENT**. Each row shows name, status, type, provider, intent and latest activity; clicking opens a details pane ([Delegated work](https://docs.happier.dev/extending/subagents)).
- **Global Inbox:** approval requests, permission requests, friend items, shared-session activity and updates ([Inbox and approvals](https://docs.happier.dev/sessions/inbox-and-approvals)).
- **Push notifications:** **Allow**/**Deny** for permission requests and **Answer** for questions. Notifications open the right session on the right server ([Inbox and approvals](https://docs.happier.dev/sessions/inbox-and-approvals), [Notification routing](https://docs.happier.dev/extras/notifications-routing)).
- **Same actions everywhere:** app, voice, CLI (`happier session actions execute <id> session.spawn_new`) and external MCP all use one action catalog ([happier.dev](https://happier.dev/), [Happier tools & actions](https://docs.happier.dev/extending/happier-tools)).

## Safety

- **Approval requests:** durable records with the action, its arguments, a summary, an optional preview, and a status (`open`, `approved`, `rejected`, `executed`, `failed`). They are generic, "ActionSpec-driven", not per-feature code ([Inbox and approvals](https://docs.happier.dev/sessions/inbox-and-approvals)).
- **Authorization boundaries:** an agent cannot answer the user's permission prompts or decide approvals unless that is explicitly enabled ([Agent autonomy](https://docs.happier.dev/extending/agent-autonomy)). A human collaborator can approve only with **Can edit** or **Can manage** and approval delegation turned on ([Session sharing](https://docs.happier.dev/accounts/session-sharing)).
- **Permission modes:** Read-only, Default, Auto and YOLO. Auto "does not universally mean that writes are confined to the workspace" ([Permissions](https://docs.happier.dev/sessions/permissions)).
- **Control over other chats:** off by default for stop and archive. **Stop session** can be set to **Ask first** per CLI or MCP surface ([Happier tools & actions](https://docs.happier.dev/extending/happier-tools)).
- PR or merge gates, and a global stop-all: not documented.

## Pricing

- "Every feature is free" ([happier.dev](https://happier.dev/)).
- Happier Cloud plans differ only in history retention ([Plans](https://happier.dev/plans)):
  - **Free**: 60 days, 50 pins, subagent transcripts 7 days.
  - **Lite** ($2.99/month): 90 days, 100 pins, 14 days.
  - **Plus** ($6.99/month): one year, 500 pins, 30 days.
- Self-hosted is free. Teams (0.3) cost $10 per person per month after the first three ([Plans](https://happier.dev/plans)).

## Notable ideas for Mainframe

- **Coordinate by default, destroy or spend or answer only by opt-in** (Autonomy): a clear default split for what a coordinator bot may do to other chats without asking.
- **Non-escalation as a hard rule plus a lower ceiling** (Autonomy): a child never exceeds its creator, and the user can cap all spawned work at Plan or Read-only while delegation stays free.
- **Spawn policy as per-field override switches** (Autonomy): directory, machine, backend, model, environment, MCP and so on. A switched-off field still inherits; only an explicit override fails, with an error that names it.
- **One action catalog with per-surface approval gates** (Safety): the same action can be direct in the app and **Ask first** from CLI or MCP. Approvals are durable records with statuses, which fits Mainframe's MCP surface.
- **Steer running delegated work from the main composer** (Work flow): the **Send to** recipient chip and auto-selection when a run's transcript is open; finished runs leave the sendable list but stay in **RECENT**.
- **Workspace-scoped review comments with line hashes** (Work flow): a reusable hand-off object between humans and agents across sessions and providers.
