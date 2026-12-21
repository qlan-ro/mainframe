# Agent Orchestrator (Orchestrator.inc, "AO")

Agent Orchestrator is a desktop app, CLI and Go background daemon for running a fleet of coding agents, made by
Orchestrator.inc. It is open source under Apache-2.0 ([repo](https://github.com/OrchestratorInc/agent-orchestrator),
15,928 stars), with paid cloud plans on top ([orchestrator.inc](https://orchestrator.inc/)). It runs on macOS,
Windows and Linux, with iPhone/iPad and Android companion apps ([orchestrator.inc](https://orchestrator.inc/)). The
agent concept is three fixed roles per project, not named bots: an **orchestrator** that "supervises a project,
monitors sessions, and delegates implementation to workers", **workers** that each own one task and its PR, and
**reviewer** agents that review a worker's PR
([per-role agents](https://docs.orchestrator.inc/guides/per-role-agents/)).

Sources: [orchestrator.inc](https://orchestrator.inc/), [docs](https://docs.orchestrator.inc/),
[configuration](https://docs.orchestrator.inc/configuration/),
[projects](https://docs.orchestrator.inc/configuration/projects/),
[per-role agents](https://docs.orchestrator.inc/guides/per-role-agents/),
[review loop](https://docs.orchestrator.inc/guides/review-loop/),
[CI and review feedback](https://docs.orchestrator.inc/guides/reactions/),
[automation reference](https://docs.orchestrator.inc/configuration/lifecycle-automation/),
[dashboard](https://docs.orchestrator.inc/dashboard/),
[parallel work](https://docs.orchestrator.inc/guides/parallel-issues/),
[quickstart](https://docs.orchestrator.inc/quickstart/),
[remote access](https://docs.orchestrator.inc/configuration/remote-access/), [FAQ](https://docs.orchestrator.inc/faq/),
[CONTEXT.md](https://github.com/OrchestratorInc/agent-orchestrator/blob/main/CONTEXT.md).

## What a bot is

- There are no user-defined personas. The landing page says "Every project gets a main agent", which plans the work
  and starts a worker per piece ([orchestrator.inc](https://orchestrator.inc/)).
- A role is a slot in project config: top-level `worker` and `orchestrator` objects, each with `agent` (the harness)
  and `agentConfig` (model, permissions, effort). Example from the docs: worker `agent: "codex"`,
  `agentConfig.model: "gpt-5.4"`, `agentConfig.permissions: "bypass-permissions"`; orchestrator
  `agent: "claude-code"`, `agentConfig.model: "claude-opus-4"`
  ([per-role agents](https://docs.orchestrator.inc/guides/per-role-agents/)).
- Each role has its own instructions: `agentRules` / `agentRulesFile` for workers, `orchestratorRules` /
  `orchestratorRulesFile` for the orchestrator, `reviewerRules` / `reviewerRulesFile` for reviewers (each capped at
  16 KB). "Reviewers never receive worker or orchestrator rules"
  ([projects](https://docs.orchestrator.inc/configuration/projects/)).
- Reviewers are a list, `reviewers: [{ "harness": "codex" }]`. With none chosen, the default worker agent is used if
  it is Claude Code, Codex, OpenCode, Muse or Kimchi, otherwise Claude Code
  ([projects](https://docs.orchestrator.inc/configuration/projects/)).
- Sessions are created with `ao spawn --project <p> --kind orchestrator|worker --name <name> --mode chat|tui`;
  `--name` is required, max 100 characters ([per-role agents](https://docs.orchestrator.inc/guides/per-role-agents/)).
- Skills: **Settings > General > Share skills between agents** (off by default) shares skills from
  `~/.agents/skills`, `~/.claude/skills` and `~/.codex/skills` with agents that do not load them natively; repository
  skills of the same name win ([configuration](https://docs.orchestrator.inc/configuration/)).
- Templates, avatars and bot-proposed agents: not documented.

## Scope

- The unit is the project. Three kinds: single repository, workspace (a root repo plus its direct child repos, added
  with `--as-workspace`) and scratch (a managed directory with no Git)
  ([projects](https://docs.orchestrator.inc/configuration/projects/)).
- Typed project fields include `defaultBranch` (default `"auto"`), `sessionPrefix`, `env`, `symlinks`, `postCreate`,
  `preRemove`, `agentConfig`, `worker`, `orchestrator`, the three rules pairs, `reviewers`, `autoReview`,
  `workersRequestReview`, `canonicalRepoURL`, `trackerIntake` and `containerReap`
  ([projects](https://docs.orchestrator.inc/configuration/projects/)).
- Standalone workers without a project: `ao spawn --standalone --agent codex --name notes`
  ([configuration](https://docs.orchestrator.inc/configuration/)).
- Folder-level scope inside a project: not documented. Rules files and `symlinks` paths must stay inside the repo
  ([projects](https://docs.orchestrator.inc/configuration/projects/)).

## Engine

- 38 coding agents are listed on the site, including Claude Code, Codex, Cursor, OpenCode, Aider, Goose, Copilot and
  Gemini CLI ([orchestrator.inc](https://orchestrator.inc/)); the FAQ says "over twenty harnesses"
  ([FAQ](https://docs.orchestrator.inc/faq/)).
- Engine is set per role (worker, orchestrator, reviewer), with `--harness` to override one spawn. Defaults at
  registration: `--worker-agent codex`, `--orchestrator-agent claude-code`
  ([configuration](https://docs.orchestrator.inc/configuration/)).
- Mid-session agent switch (local only): the new agent "receives a handoff and stays in the same worktree". In Chat
  the switch applies on the next message; in Terminal UI the agent must be idle
  ([per-role agents](https://docs.orchestrator.inc/guides/per-role-agents/)).
- Per-computer model allowlist at **Settings → Agents → harness → Models**, with **Enable all** / **Disable all**; at
  least one model stays on ([per-role agents](https://docs.orchestrator.inc/guides/per-role-agents/)).
- Each session uses one interface: **Chat** (structured, durable messages, approvals, usage) or **Terminal UI** (the
  agent's native TUI). Default in **Settings → General**; Claude Code and Codex can switch with **Switch to chat UI** /
  **Switch to terminal UI** ([configuration](https://docs.orchestrator.inc/configuration/)).
- No API proxying: providers bill you directly ([orchestrator.inc](https://orchestrator.inc/)).

## Autonomy and approval

- Permissions are per role via `agentConfig.permissions`; `bypass-permissions` lets provider tools act without
  prompts ([per-role agents](https://docs.orchestrator.inc/guides/per-role-agents/)). "Worker permissions never carry
  over to reviewers" ([projects](https://docs.orchestrator.inc/configuration/projects/)).
- A session in **Blocked** state has an approval pending, "and automation won't inject input"
  ([dashboard](https://docs.orchestrator.inc/dashboard/)).
- `workersRequestReview` (**Workers request Orchestrator review**): when on, workers request a review when the PR is
  ready and after each fix; when off, "workers ask the user or orchestrator first"
  ([review loop](https://docs.orchestrator.inc/guides/review-loop/)).
- Merging is always explicit: "No reaction rule merges automatically." CLI:
  `ao pr merge <pr-number> --url <pr-url> --expected-head-sha <sha>`
  ([review loop](https://docs.orchestrator.inc/guides/review-loop/)).
- Limits: no cap on workers, fan-out, delegation depth, review rounds or budgets is documented; the review guide says
  there is no "YAML retry budget" ([review loop](https://docs.orchestrator.inc/guides/review-loop/)). Setup steps
  time out after 30 minutes by default, settable 1 to 120 with `# ao-timeout: <N>m`
  ([projects](https://docs.orchestrator.inc/configuration/projects/)).

## Work flow

- Every worker gets its own worktree under `~/.ao/data/worktrees` and a branch `orchestrator/<session-id>/root`
  ([parallel work](https://docs.orchestrator.inc/guides/parallel-issues/)). `postCreate` commands run after creation
  and a failure blocks agent start; `.worktreeinclude` copies ignored files in
  ([projects](https://docs.orchestrator.inc/configuration/projects/)).
- Delegation: "There is no current `ao batch-spawn`"; you run `ao spawn` per task or "let an orchestrator create
  workers" ([parallel work](https://docs.orchestrator.inc/guides/parallel-issues/)). How the orchestrator decides and
  messages workers is not documented beyond that.
- From another coding agent: `ao task start "<brief>" --wait`, `ao task status <task-id>`, and follow-ups with
  `ao send --session <id> --message "..."` ([quickstart](https://docs.orchestrator.inc/quickstart/)).
- Result ownership is PR-based: a worker claims a PR with `ao session claim-pr <pr>`; after that, failing checks,
  requested changes, unresolved comments and eligible merge conflicts are sent to the claiming session
  ([CI and review feedback](https://docs.orchestrator.inc/guides/reactions/)). Per-session switches:
  **Automatically fix CI failures** (also covers merge conflicts) and **Automatically fix review comments**. A
  `--no-takeover --review` claim turns both off and "never takes the PR from another active session".
- Reviewer runs: `ao review trigger|ls|cancel <worker-session-id>`. The reviewer "is not the worker agent and does not
  own the worker's branch"; it posts one inline comment per required change, and with auto-inject on these are
  forwarded to the worker. States: `queued → launching → running`, terminal `completed`, `failed`, `cancelled`,
  `superseded` ([review loop](https://docs.orchestrator.inc/guides/review-loop/)).
- An orchestrator requests a review by passing the worker id "instead of spawning a reviewer worker"; the inspector
  labels these **Requested by agent** ([review loop](https://docs.orchestrator.inc/guides/review-loop/)).
- Recaps: no explicit worker "done" report; status is derived from activity plus PR facts
  ([quickstart](https://docs.orchestrator.inc/quickstart/)).
- Stop: **Archive** ends a session; stopping only the agent leaves it resumable; `ao session kill <id>`;
  `ao session cleanup` skips dirty worktrees ([dashboard](https://docs.orchestrator.inc/dashboard/),
  [parallel work](https://docs.orchestrator.inc/guides/parallel-issues/)). A failed reviewer shows "Last review
  failed." with **Retry review** ([review loop](https://docs.orchestrator.inc/guides/review-loop/)).

## Monitoring

- Lifecycle events are built in (the old `reactions:` config is retired): failing CI, changes requested, merge
  conflict, PR ready to merge, PR merged/closed, session needs input
  ([automation reference](https://docs.orchestrator.inc/configuration/lifecycle-automation/)).
- Gate that avoids re-waking agents: feedback is "signature-deduplicated", so a new message goes out only when the
  content changes, not on every poll ([CI and review feedback](https://docs.orchestrator.inc/guides/reactions/)).
- Auto-review gate: starts only for an eligible PR head while the worker is idle, pauses while the PR is a draft, and
  a head already reviewed is not re-reviewed unless `--rerun`
  ([review loop](https://docs.orchestrator.inc/guides/review-loop/)).
- **Automations**: fields project, prompt, agent, role, time zone, schedule (five-field cron or RRULE, no interval
  under one minute). Templates: PR review inbox (Mon–Fri 09:00, up to five PRs), Daily issue triage (09:15, up to 20
  issues), Weekly release notes (Fri 16:00, up to 100 PRs). The same automation never overlaps itself; after a restart
  only the newest due run fires and older ones fail with "Superseded by a newer scheduled occurrence"
  ([automation reference](https://docs.orchestrator.inc/configuration/lifecycle-automation/)).
- An automation can run as the orchestrator role; that run lasts until the next occurrence and succeeds only if the
  orchestrator was idle with no open PR and no "needing input" report. **Continues the last run** sends each prompt to
  the previous run's session ([automation reference](https://docs.orchestrator.inc/configuration/lifecycle-automation/)).
- **When called** webhooks: `/hooks/<key>`, HMAC-SHA256 signatures, `--filter`, `--dedupe-key` (7-day window), 429
  after 20 queued runs, 64 KiB prompt and 1 MiB body caps; payload values "are tagged as data, not instructions"
  ([automation reference](https://docs.orchestrator.inc/configuration/lifecycle-automation/)).

## Memory and knowledge

- Knowledge is the per-role rules plus repo files such as `agentRulesFile: "AGENTS.md"`
  ([projects](https://docs.orchestrator.inc/configuration/projects/)). `reviewerRulesFile` is read from the default
  branch, not from the PR.
- Chat history is "durable and session-scoped" ([parallel work](https://docs.orchestrator.inc/guides/parallel-issues/)).
- Persistent agent memory or learned notes: not documented.

## Teams and collaboration

- Local use is single-user, with no account ([orchestrator.inc](https://orchestrator.inc/)). The Free plan allows two
  logged-in devices; Enterprise adds "Collaborate on cloud agents" and "SSO and team management"
  ([orchestrator.inc](https://orchestrator.inc/)). Details of shared projects or permissions: not documented.

## UI surfaces

- Sidebar lists **Projects** with their orchestrator and worker sessions, plus **Automations** and **Artifacts**.
  Board columns: "Building", "Validating", "In review", "Ready"
  ([dashboard](https://docs.orchestrator.inc/dashboard/)).
- Activity states: "Active", "Idle", "Waiting for input", "Blocked", "Exited"; no stored label, it is derived from
  facts ([dashboard](https://docs.orchestrator.inc/dashboard/)).
- Right-sidebar tabs: Summary, Files, Browser, Side chat, Subagents, Background tasks, Reviews, Artifacts
  ([dashboard](https://docs.orchestrator.inc/dashboard/)).
- Notification center keeps alerts for needs input, ready to merge, merged, closed without merge; desktop toasts and
  phone push ([dashboard](https://docs.orchestrator.inc/dashboard/)).
- Mobile: pair at **Settings → Mobile → Generate**; a code pairs one device and expires after 10 minutes. The phone
  can chat, answer approvals, create sessions, switch models and agents, and view PR and reviewer runs
  ([remote access](https://docs.orchestrator.inc/configuration/remote-access/)).

## Safety

- The main daemon listener is loopback-only and unauthenticated; phones use a separate authenticated listener that
  never serves daemon-control routes ([CONTEXT.md](https://github.com/OrchestratorInc/agent-orchestrator/blob/main/CONTEXT.md)).
- **Revoke all devices** removes every phone and rotates the password; failed logins trigger a per-source lockout
  ([remote access](https://docs.orchestrator.inc/configuration/remote-access/)).
- Merge requires an explicit human or `ao pr merge ... --expected-head-sha <sha>`; "A reviewer result is not a human
  or repository-host approval" ([review loop](https://docs.orchestrator.inc/guides/review-loop/)).
- Issue intake is opt-in, read-only toward the tracker, and needs both `AO_TRACKER_INTAKE=on` and the project's
  `trackerIntake` ([configuration](https://docs.orchestrator.inc/configuration/)).
- Automation templates are "read-only by prompt instruction only, not a sandbox"
  ([automation reference](https://docs.orchestrator.inc/configuration/lifecycle-automation/)).
- A global stop-all: not documented.

## Pricing

- Local app free and open source with unlimited local agents. Cloud: Starter $20/mo, Pro $40/mo, Enterprise custom
  ([orchestrator.inc](https://orchestrator.inc/)).

## Notable ideas for Mainframe

- Per-role rules with strict separation (Autonomy, Memory): reviewers never see worker or orchestrator rules, and read
  their rules from the default branch, so a PR cannot rewrite its own reviewer's instructions.
- PR claim as the ownership record (Work flow): CI, review and conflict feedback routes to whichever session claimed
  the PR, with a non-takeover review claim. Good model for "the bot that asked stays responsible".
- Signature-deduplicated nudges plus idle and draft gates (Monitoring): wake an agent only when the feedback content
  changes and the agent is idle.
- Automation success criteria per role (Monitoring): an orchestrator run only counts as done if idle, last turn ok, no
  open PR and no "needs input" report; overlap is blocked and missed runs collapse to the newest.
- Merge needs `--expected-head-sha` (Safety): binds approval to the exact commit that was reviewed.
- Avoid: no documented fan-out, depth or budget limits on what an orchestrator may spawn.
