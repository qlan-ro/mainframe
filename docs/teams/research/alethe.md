# Alethe

Alethe is a local-first desktop workspace for running many coding-agent CLIs (Claude Code, Codex,
Cursor, Antigravity, OpenCode, Kimi and others) in real PTYs inside persistent project layouts. It is
made by an independent developer (Kc1t). It is open source (AGPL-3.0, about 1,281 GitHub stars) and
built with Tauri, Rust and React for Windows and Linux. A separate native SwiftUI app covers macOS
([README](https://github.com/Kc1t/alethe-agents#readme)). Its agent concept is a **lead agent** (the
"planner") that delegates bounded units to cheaper **worker** CLIs. Delegation runs through two
layers: an in-app **orchestration board** backed by an MCP server (`alethe_delegate`), and the
standalone MIT `alethe` orchestration skill with **playbooks** of roles and phases.

Sources:
- [alethe-agents README](https://github.com/Kc1t/alethe-agents#readme)
- [Orchestrator roadmap](https://github.com/Kc1t/alethe-agents/blob/main/docs/ORCHESTRATOR_ROADMAP.md)
- [Orchestrator shells design](https://github.com/Kc1t/alethe-agents/blob/main/docs/superpowers/specs/2026-09-15-orchestrator-shells-design.md)
- [Orchestration board nodes design](https://github.com/Kc1t/alethe-agents/blob/main/docs/superpowers/specs/2026-09-16-orchestration-board-nodes-design.md)
- [alethe-orchestrate-skill README](https://github.com/Kc1t/alethe-orchestrate-skill#readme)
- [Skill instructions, SKILL.md](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/SKILL.md)
- [Bundled playbooks.yaml](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/playbooks.yaml)
- [Playbook reference](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/references/playbooks.md)
- [Operations reference](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/references/operations.md)
- [Website](https://alethe-agents.kc1t.com/)

## What a bot is

There are no named, persistent bots. The "bot" is a role taken by whichever agent you talk to:
"The agent you talk to becomes the lead: it picks a playbook, writes bounded briefs, and hands them
to cheaper Claude Code, Codex, Antigravity or Kimi workers"
([README](https://github.com/Kc1t/alethe-agents#orchestration)).

- **Lead / planner**: the conversation agent. In the board design it is the "planner" that calls
  `alethe_delegate` ([roadmap](https://github.com/Kc1t/alethe-agents/blob/main/docs/ORCHESTRATOR_ROADMAP.md)).
- **Workers**: one process per delegated unit. Each has a provider, a model, an effort, a mode
  (read or write) and an optional worktree
  ([skill README](https://github.com/Kc1t/alethe-orchestrate-skill#agents)).
- **Playbook roles**: each phase of a playbook names a `role`, for example `planner`, `scout`,
  `checker`, `builder` or `fixer` in `scout-then-build`. A phase also sets a `tier` (`cheap`,
  `standard`, `strong`), `readOnly`, a `workers` count, a `runner`, `does`, `returns` and a `gate`
  ([skill README, Example Playbook](https://github.com/Kc1t/alethe-orchestrate-skill#example-playbook)).
- **Personas**: the roadmap lists "Worker personas (planner / brainstorm / executor)" as "Not
  started — Phase 7". It describes them as "a prompt preset, not a sandbox", and asks whether the set
  should be fixed or user-editable
  ([roadmap, Phase 7](https://github.com/Kc1t/alethe-agents/blob/main/docs/ORCHESTRATOR_ROADMAP.md)).

Eleven playbooks are bundled: `direct`, `cascade`, `scout-then-build`, `plan-big-execute-small`,
`audit-at-scale`, `parallel-worktrees`, `plan-execute`, `advisor-escalation`, `best-of-n`,
`review-gate` and `complete`. Each comes with "Use it when" and "What it saves" text
([skill README, Playbooks](https://github.com/Kc1t/alethe-orchestrate-skill#playbooks)). Users edit
them visually in **Preferences ▸ Playbooks**: "drag workers, checks and conditions from the
palette, connect their ports, and drop a condition on a worker to switch its model". Saving writes
`alethe-playbooks.yaml` ([README](https://github.com/Kc1t/alethe-agents#orchestration)).

## Scope

- **Projects and groups**: a Project is "a saved working context: terminals, layout, color, local
  state", and a Group is "a collection of projects that opens, collapses, and suspends together"
  ([README, Core Concepts](https://github.com/Kc1t/alethe-agents#core-concepts)).
- The orchestration board is "scoped per project" (shipped,
  [roadmap](https://github.com/Kc1t/alethe-agents/blob/main/docs/ORCHESTRATOR_ROADMAP.md)).
- The skill installs "for every project or inside one repository"
  ([README](https://github.com/Kc1t/alethe-agents#orchestration)).
- `mode on` keeps it on "for the current project (the repository root, or the folder) until
  `mode off`, or after 12 hours without a prompt". `mode on --everywhere` applies to every project
  "for 30 days from the last time it was set"
  ([SKILL.md, Stay on](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/SKILL.md)).
- A worker's `cwd` "must stay in the invoking checkout", unless the user allows `trust.cwdRoots`
  ([SKILL.md, Worker contract](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/SKILL.md)).
- There are no folder globs per role. "Owned paths" are a required field of each written brief, not
  an enforced scope ([SKILL.md](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/SKILL.md)).
- Personal and shared scopes: single user, not documented beyond that.

## Engine

- The engine is set **per worker**. Each playbook phase picks a tier, and the active profile maps
  tiers to models per provider. The bundled `base` profile maps `cheap` to Claude `haiku`/low and
  Codex low, `standard` to `sonnet`/medium and Codex medium, and `strong` to `opus`/high and Codex
  high. The `savings` profile is "one step cheaper on every tier", and an `aggressive` profile also
  exists ([playbooks.yaml](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/playbooks.yaml)).
- Conditions on a phase switch the model by task, quota ("a provider low or spare, a window past a
  percent") and cost ("budget low, the model's price per million tokens, the spend so far")
  ([README](https://github.com/Kc1t/alethe-agents#orchestration)).
- Quota routing: `quota.criticalThreshold: 80`, `quota.stopAt: 95`, `whenLow: switch-provider` and
  `onBothCritical: ask`. `whenSpare: spend-strong` uses subscription quota that would otherwise
  expire at reset ([playbooks.yaml](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/playbooks.yaml)).
- The product thesis is cross-vendor usage management: "managing several agents from different
  vendors so you never run out of usage"
  ([roadmap](https://github.com/Kc1t/alethe-agents/blob/main/docs/ORCHESTRATOR_ROADMAP.md)).
- Pinning rule: "Pin every worker's model and effort; a worker without them runs on its CLI's
  default model, which can be the most expensive one"
  ([playbooks.yaml](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/playbooks.yaml)).

## Autonomy and approval

- **Goals**: `--goal save`, `balanced` (default), `max` ("makes delegation the default") and
  `freestyle` (only watches cost). `--care careful` "reads before writing, isolates every writer,
  reviews every diff before integrating it, and asks before anything hard to undo"
  ([SKILL.md, Stay on](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/SKILL.md)).
- **Passive mode (default)**: delegates without asking only to "subscription-billed workers with
  fresh quota room". It asks first "before more than `passive.askAboveWorkers` (default 2) parallel
  workers, anything on a low provider, anything costing more than doing it yourself, or passing
  `quota.stopAt`" ([SKILL.md, Passive mode](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/SKILL.md)).
- **Unrequested orchestration**: before a multi-wave or multi-worker run it shows a `dry-run`
  ("playbook, workers, providers/models, estimate, quota") and waits for an ok. "Turning on a goal
  alone is not approval"
  ([SKILL.md](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/SKILL.md)).
- **Depth**: one level. Workers are told "do not delegate, spawn subagents, or launch another agent
  CLI". The runner blocks Codex and Claude subagents and "refuses nested orchestration" through
  `ALETHE_ORCHESTRATE_WORKER=1`, an advisory guard
  ([SKILL.md, Worker contract](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/SKILL.md)).
- **Budgets**: a plan `budget` per wave (`maxCalls`, `maxWallSeconds`, `maxEstimatedPromptTokens`,
  `maxReportedCostUsd`, `maxReportedTokens`; absent means unlimited). A separate orchestration-wide
  `budget.json` covers every wave. Claude workers also get `--max-budget-usd` "split across
  concurrent workers". Gates "stop new work, they do not recall in-flight work"
  ([operations.md](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/references/operations.md)).
- **Retries**: "A failed worker may be retried once only when the error has a specific correctable
  cause" ([SKILL.md, Token discipline](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/SKILL.md)).
- **In-app board**: workers are "each able to ask you before it leaves its sandbox" (Codex). Claude
  workers in stream-json have "no interactive approval channel" and run with `bypassPermissions`
  ([README](https://github.com/Kc1t/alethe-agents#what-it-does),
  [roadmap, Phase 1](https://github.com/Kc1t/alethe-agents/blob/main/docs/ORCHESTRATOR_ROADMAP.md)).

## Work flow

- **Waves**: the lead runs `new` with `--lead <cli>:<model>`, then `run <plan> --in current
  --detach`, then `wait` (at most 540 seconds per call) for each wave. It reads results, integrates
  and moves to the next wave ([SKILL.md](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/SKILL.md)).
- **Result contract**: each worker folder holds `prompt.txt`, `result.md`, `outcome.json` ("status,
  failure kind, metrics, tripwire"), `diff.patch`, an optional `mark.json` and logs
  ([skill README](https://github.com/Kc1t/alethe-orchestrate-skill#the-report)). Workers end with a
  `STATUS:` line (`DONE`, `DONE_WITH_CONCERNS`, `BLOCKED`, `NEEDS_CONTEXT`) and a `SUMMARY:` line. "A
  worker's status and summary are claims; check its diff"
  ([SKILL.md](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/SKILL.md)).
- **Lead context stays small**: "Workers hand back results, not transcripts". In one example run,
  5.0 KB of transcripts stayed on disk while the lead read 595 bytes
  ([README](https://github.com/Kc1t/alethe-agents#orchestration)).
- **Isolation**: writers can `isolate` into their own git worktree. Read-only workers on CLIs that
  cannot enforce read-only run in a "disposable worktree", and git status confirms they wrote
  nothing (`readOnlyViolation`). A `checkoutGuard` compares source checkouts before and after a wave
  ([skill README, Worker safety](https://github.com/Kc1t/alethe-orchestrate-skill#worker-safety)).
- **Changing course**: `skip`, `add`, `switch` and `freeform` alter the playbook between waves. Each
  change is recorded in `journal.jsonl` with its reason
  ([skill README, Change Course](https://github.com/Kc1t/alethe-orchestrate-skill#change-course)).
- **Join mid-task**: "the spec and the diff so far become the plan". The other workflow's checks
  become gates ([skill README](https://github.com/Kc1t/alethe-orchestrate-skill#join-mid-task)).
- **Follow-ups to running work**: `alethe_send` sends the next turn, and `alethe_steer` pushes a
  correction to a running Claude worker by queue-then-interrupt, because "There is no mid-turn
  steer" on that transport. `alethe_cancel` cancels
  ([roadmap](https://github.com/Kc1t/alethe-agents/blob/main/docs/ORCHESTRATOR_ROADMAP.md)).
- **Ownership and recap**: the lead owns integration. It marks each worker `used`, `partial` or
  `discarded`, then closes with `report`: "work, reasons, changes, reported spend and what remains"
  ([SKILL.md](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/SKILL.md)).
- **Failure kinds**: `rate_limited`, `auth_required`, `not_installed`, `timed_out`, `stalled`,
  `budget`, `quota_low`, `stopped` and others. `timed_out` and `stalled` "resume the session with
  runner strategy `rescue`"
  ([operations.md](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/references/operations.md)).
- **Long-running shells**: the planner can call `alethe_open_shell` and `alethe_shell_output` to
  start an app-owned shell (dev server, `docker compose up`) that outlives the planner. The person
  can stop, restart and open it from the board. The planner "does not type into a shell"
  ([shells design](https://github.com/Kc1t/alethe-agents/blob/main/docs/superpowers/specs/2026-09-15-orchestrator-shells-design.md)).
- **Bot-to-bot hand-off**: a Claude Code conversation "can be handed off to Codex (and back) through
  a locally redacted context packet" ([README](https://github.com/Kc1t/alethe-agents#what-it-does)).

## Monitoring

- **Passive checks**: a Claude Code plugin hook runs on `UserPromptSubmit` and `PostToolUse`
  ([hooks.json](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/hooks/hooks.json)). It
  "stays quiet until a time, spend or quota check is due": `checkEveryMinutes: 15`,
  `spendStepUsd: 5`, or when quota becomes low, blocked or resets
  ([SKILL.md](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/SKILL.md),
  [playbooks.yaml](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/playbooks.yaml)).
  The hook is local Python and "sends nothing over the network"
  ([skill README](https://github.com/Kc1t/alethe-orchestrate-skill#passive-mode-default)).
- **Quota before every wave**: `usage` reads Codex session files, Claude `rate_limit_event`, and
  `agy -p /usage`. Readings older than 30 minutes are stale. `quotaForecast` in `dry-run` is
  "learned from past waves"
  ([SKILL.md, Watch the quota](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/SKILL.md)).
- **Standing reminder**: in explicit modes, "every prompt reminds the lead of your goal and rules"
  ([skill README](https://github.com/Kc1t/alethe-orchestrate-skill#keep-it-on)).
- Schedules, watches and event triggers for agents: not documented.

## Memory and knowledge

- **Standing rules**: `--rule "<the user's words>"` keeps a standing instruction, "up to 8";
  `--clear-rules` drops them ([SKILL.md](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/SKILL.md)).
- **Saved preferences**: the policy and playbooks live in `~/.config/alethe/` (`%APPDATA%\Alethe\`
  on Windows). Ongoing preferences are written only after the user confirms. Run-only limits go in
  the plan and "never touch the policy"
  ([SKILL.md](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/SKILL.md)).
- **Run history**: one folder per orchestration, with the journal and reports. `clean` previews
  completed folders older than 14 days
  ([skill README](https://github.com/Kc1t/alethe-orchestrate-skill#worker-safety)).
- **Shared agent config**: the MCP and Skills tabs manage MCP servers and skills across Claude Code,
  Codex, Cursor, OpenCode and Antigravity. "Graphify" serves a code graph of the project to agents
  as an MCP server ([README](https://github.com/Kc1t/alethe-agents#what-it-does)).
- Per-bot or per-project memory capture: not documented.

## Teams and collaboration

Not documented. The product is single-user. Optional "Cloud sync of your preferences through a
GitHub sign-in" syncs one person's settings
([README](https://github.com/Kc1t/alethe-agents#what-it-does)).

## UI surfaces

- **Orchestration board**: a canvas where "a lead agent delegates units of work to Claude and Codex
  workers ... each reporting status, cost, tokens and diff on its card". It is "Off by default"
  ([README](https://github.com/Kc1t/alethe-agents#what-it-does)). Native subagents and background
  shells appear on the board as well
  ([roadmap](https://github.com/Kc1t/alethe-agents/blob/main/docs/ORCHESTRATOR_ROADMAP.md)).
- **Detail overlay and message shortcuts**: clicking a worker opens a panel over the board. Worker
  actions are "shortcuts that write an instruction to the planner, which the person edits before
  sending". The shipped shortcuts are **Apply** (`finishedIsolated`), **Review** (`finished`) and
  **Continue** (`any`). They are text, not buttons that act directly, and users can edit them in
  Preferences → Multiagent ([board design §6](https://github.com/Kc1t/alethe-agents/blob/main/docs/superpowers/specs/2026-09-16-orchestration-board-nodes-design.md)).
- **Report page**: `/alethe report html` shows "a routing map from each wave through the lead to the
  providers it used" ([skill README](https://github.com/Kc1t/alethe-orchestrate-skill#the-report)).
- **Playbook editor**: an offline flow page that simulates quota and budget to "light the path that
  would run" ([README](https://github.com/Kc1t/alethe-agents#orchestration)).
- **Status and mobile**: a live "1/4 prontos" readout and a RAM readout per group
  ([website](https://alethe-agents.kc1t.com/)). Remote Control is an authenticated LAN web view
  paired by QR code. It is off by default and uses unencrypted HTTP on the LAN. Answering agents
  needs a separate input opt-in ([README](https://github.com/Kc1t/alethe-agents#what-it-does)).

## Safety

- **Denied commands**: every worker is denied `sudo`, `rm`, `dd` and `git push/commit/reset/checkout/clean`.
  Workers run with provider-specific authentication and "unrelated secret variables removed"
  ([skill README, Worker safety](https://github.com/Kc1t/alethe-orchestrate-skill#worker-safety)).
- **Worker contract**: "do not commit, push, tag, release, or open a pull request"
  ([SKILL.md](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/SKILL.md)).
- **What counts as authorization**: "a plan cannot authorize" trust exceptions. "The lead never
  writes `trust` itself; only the user does"
  ([SKILL.md](https://github.com/Kc1t/alethe-orchestrate-skill/blob/main/skills/alethe/SKILL.md)).
  If the checkout guard finds a change, the lead must "ask before keeping, moving or discarding it;
  never revert on your own".
- **Merge gate**: PR review runs "read-only, with no commits, pushes, merges, or GitHub comments".
  "Squash-merging stays an explicit human action, blocked when the head SHA moved, the PR is a
  draft, or GitHub reports conflicts" ([README](https://github.com/Kc1t/alethe-agents#what-it-does)).
- **Kill switch**: `/alethe stop` "Stops the workers", and `stop` "also kills leftover workers".
  `/alethe off everywhere` and `ALETHE_PASSIVE=0` disable it
  ([skill README](https://github.com/Kc1t/alethe-orchestrate-skill#commands)).
- **Plugins** arrive switched off and go through a trust dialog
  ([README](https://github.com/Kc1t/alethe-agents#what-it-does)).

## Pricing

Free. The app is AGPL-3.0 and the skill is MIT. Workers use your own CLI subscriptions or API keys
([alethe-agents](https://github.com/Kc1t/alethe-agents),
[skill README](https://github.com/Kc1t/alethe-orchestrate-skill#license)).

## Notable ideas for Mainframe

- **Results, not transcripts** (Work flow): a fixed worker output contract (`result.md`,
  `outcome.json` with `failureKind`, `diff.patch`, `STATUS:` line). The lead reads only that, and a
  status counts as a claim to check against the diff. This is a clean recap rule for coordinator
  bots.
- **Quota-aware routing with an ask ladder** (Engine, Autonomy): `criticalThreshold`/`stopAt`, a
  silent switch when an equal tier has room, and a 2–4 option question when routing would lower the
  tier. A good model for a coordinator that spends the user's subscriptions.
- **"A plan cannot authorize"** (Safety): trust exceptions live only in a user-written policy block,
  so a bot can never grant itself more scope. This maps to Mainframe's rule that agent messages are
  never consent.
- **Message shortcuts instead of hidden actions** (UI surfaces): Apply/Review/Continue write an
  editable instruction into the lead's input rather than acting behind its back. This keeps the
  coordinator as the owner of the result.
- **Silent ask threshold** (Autonomy): delegate without asking up to `askAboveWorkers: 2` and say
  it in one line ("Handing the test sweep to Codex (5h at 4%) to save Opus."). A concrete default
  for fan-out approval.
- **Avoid**: board Claude workers run with `bypassPermissions` because stream-json has no approval
  channel. Mainframe should keep approvals routed for delegated Claude work
  ([roadmap](https://github.com/Kc1t/alethe-agents/blob/main/docs/ORCHESTRATOR_ROADMAP.md)).
