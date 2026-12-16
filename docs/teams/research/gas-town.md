# Gas Town

Gas Town is an open-source (MIT) "multi-agent workspace manager" started by Steve Yegge and now hosted by the
gastownhall organization ([repo](https://github.com/gastownhall/gastown); install docs still reference
`github.com/steveyegge/gastown`, [README](https://github.com/gastownhall/gastown/blob/main/README.md)). It is a Go CLI
(`gt`) plus the Beads issue tracker (`bd`) on a Dolt SQL server, and it runs agents as Claude Code, Codex, Copilot,
Gemini, Cursor and other CLIs inside tmux sessions on macOS, Linux and Windows/WSL, or in Docker
([README](https://github.com/gastownhall/gastown/blob/main/README.md)). Its bot concept is a fixed set of named,
persistent roles: a **Mayor** that coordinates, per-project **Witness** (supervisor) and **Refinery** (merge queue),
a town-wide **Deacon** watchdog with **Dogs**, disposable **Polecat** workers and long-lived **Crew** agents. Work
moves between them as beads placed on each agent's **hook**.

Sources: the [README](https://github.com/gastownhall/gastown/blob/main/README.md), the
[docs/ folder](https://github.com/gastownhall/gastown/tree/main/docs) (concepts and design docs linked below), the role
templates in [internal/templates/roles](https://github.com/gastownhall/gastown/tree/main/internal/templates/roles),
selected Go source, and [gascity.com](https://gascity.com/).

## What a bot is

- **Roles are fixed, not user-defined.** The roles are Mayor, Deacon, Witness, Refinery (infrastructure) and Polecat,
  Crew, Dog (workers) ([overview](https://github.com/gastownhall/gastown/blob/main/docs/overview.md)). Each role is
  a "role bead" template (`hq-mayor-role`, `hq-polecat-role`, ...), and each agent is an "agent bead" that points at
  it through a `role_bead` field ([architecture](https://github.com/gastownhall/gastown/blob/main/docs/design/architecture.md)).
  User-definable role schemas are planned for the separate Gas City project (w-gc-001), not Gas Town
  ([crew specialization design](https://github.com/gastownhall/gastown/blob/main/docs/gas-city/crew-specialization-design.md)).
- **Role jobs:**
  - **Mayor:** "Chief-of-staff agent responsible for initiating Convoys, coordinating work distribution, and
    notifying users" ([glossary](https://github.com/gastownhall/gastown/blob/main/docs/glossary.md)). Its template says
    "The Mayor is a **coordinator**, not a solo coder": by default it files a bead and slings it. It fixes something
    itself only when the change is trivial, no rig is awake and the user asked
    ([mayor.md.tmpl](https://github.com/gastownhall/gastown/blob/main/internal/templates/roles/mayor.md.tmpl)).
  - **Witness** (one per rig): watches polecats, nudges stuck ones, cleans up zombies, respawns crashed sessions and
    escalates to the Mayor. "You do NOT implement code", and it never spawns polecats
    ([witness.md.tmpl](https://github.com/gastownhall/gastown/blob/main/internal/templates/roles/witness.md.tmpl)).
  - **Refinery** (one per rig): runs the merge queue. "You NEVER write application code. You merge branches
    mechanically" ([refinery.md.tmpl](https://github.com/gastownhall/gastown/blob/main/internal/templates/roles/refinery.md.tmpl)).
  - **Deacon** (town singleton): "Daemon beacon running continuous Patrol cycles." It dispatches Dogs and runs
    plugins. **Boot** is a Dog that checks the Deacon ([glossary](https://github.com/gastownhall/gastown/blob/main/docs/glossary.md)).
  - **Polecat:** a worker with "persistent identity but ephemeral sessions", one per discrete task, in its own git
    worktree ([README](https://github.com/gastownhall/gastown/blob/main/README.md)).
  - **Crew:** a "deputy Mayor", the human's long-lived lieutenant for "fat" work (exploration, review, dispatch), with
    a full clone and no Witness supervision ([crew.md.tmpl](https://github.com/gastownhall/gastown/blob/main/internal/templates/roles/crew.md.tmpl)).
- **Instructions:** role templates are compiled into the binary and injected by `gt prime` through a SessionStart
  hook. On disk the only CLAUDE.md is `~/gt/CLAUDE.md`
  ([architecture](https://github.com/gastownhall/gastown/blob/main/docs/design/architecture.md)). Operators add
  **role directives** (`~/gt/directives/<role>.md`, `~/gt/<rig>/directives/<role>.md`, concatenated so the rig file
  wins) and **formula overlays** with `replace`/`append`/`skip` per step
  ([directives and overlays](https://github.com/gastownhall/gastown/blob/main/docs/design/directives-and-overlays.md)).
- **Identity:** `BD_ACTOR` paths such as `gastown/polecats/toast` set `GIT_AUTHOR_NAME`, the beads `created_by` field
  and the event actor. The human's email stays as `GIT_AUTHOR_EMAIL`
  ([identity](https://github.com/gastownhall/gastown/blob/main/docs/concepts/identity.md)). Polecat names come from
  a pool ("Toast, Shadow, Copper...") and each name keeps a permanent "CV chain" of completions
  ([polecat lifecycle](https://github.com/gastownhall/gastown/blob/main/docs/concepts/polecat-lifecycle.md)).
- **Creation:** `gt install` and `gt up` start the Mayor, Deacon, Witnesses and Refineries. `gt rig add` adds a
  project, and `gt crew add <name> --rig <rig>` adds a crew workspace. Polecats are created on demand by `gt sling`
  ([README](https://github.com/gastownhall/gastown/blob/main/README.md)). Avatars: not documented. Each role gets a tmux
  colour theme (`role_themes`, `role_defaults`) ([reference](https://github.com/gastownhall/gastown/blob/main/docs/reference.md)).

## Scope

- **Town:** the workspace root (`~/gt/`), home to the Mayor and Deacon. A **rig** wraps one git repo and has its own
  Witness, Refinery, Crew and Polecats ([glossary](https://github.com/gastownhall/gastown/blob/main/docs/glossary.md)).
- **Two-level beads:** town beads (`hq-*`) hold Mayor mail, convoys and agent identity. Rig beads (project prefix)
  hold issues and MRs. `routes.jsonl` maps prefixes to rigs, so any agent can `bd show` any ID
  ([architecture](https://github.com/gastownhall/gastown/blob/main/docs/design/architecture.md)).
- **Cross-rig work:** a crew member uses `gt worktree <rig>` and keeps its identity, or files a bead in the target rig
  and slings it there ([overview](https://github.com/gastownhall/gastown/blob/main/docs/overview.md)). The scheduler
  refuses a bead whose prefix does not match the target rig unless `--force` is passed
  ([scheduler](https://github.com/gastownhall/gastown/blob/main/docs/design/scheduler.md)).
- Folder globs inside a repo: not documented. Visibility is that of the local filesystem: one human, one town.

## Engine

- **Presets:** `claude`, `gemini`, `codex`, `kiro`, `cursor`, `auggie`, `amp`, `opencode`, `copilot`, `pi`, `omp`,
  plus aliases such as `gt config agent set codex-low "codex --thinking low"`. Per task:
  `gt sling <bead> <rig> --agent cursor` ([README](https://github.com/gastownhall/gastown/blob/main/README.md)).
- **Per role:** `role_agents` (for example `{"witness": "kiro", "polecat": "kiro"}`) "for cost optimization",
  resolved rig `role_agents` → town `role_agents` → rig `agent` → town `default_agent` → `"claude"`
  ([agent provider integration](https://github.com/gastownhall/gastown/blob/main/docs/agent-provider-integration.md)).
- **Per step:** routing a different model per molecule step is "In Progress"
  ([model-aware molecules](https://github.com/gastownhall/gastown/blob/main/docs/design/model-aware-molecules.md)).
- **Context:** Claude gets hooks through a managed `--settings` file. Runtimes without hooks, such as Codex, get a
  startup nudge (`gt prime`, `gt mail check --inject`) ([README](https://github.com/gastownhall/gastown/blob/main/README.md)).

## Autonomy and approval

- **GUPP:** "If there is work on your Hook, YOU MUST RUN IT." The failure it prevents is an agent that restarts,
  announces itself, waits for "ok go" while the human is away, and stalls the town
  ([propulsion principle](https://github.com/gastownhall/gastown/blob/main/docs/concepts/propulsion-principle.md)).
- **Polecats:** "There is no approval step. There is no confirmation." They must finish with `gt done`. They never
  push to main or merge their own PRs
  ([polecat.md.tmpl](https://github.com/gastownhall/gastown/blob/main/internal/templates/roles/polecat.md.tmpl)).
  In fork-backed rigs the Refinery is off and polecats open a GitHub PR instead (same file).
- **Crew:** pushes to main directly ([overview](https://github.com/gastownhall/gastown/blob/main/docs/overview.md)).
  Crew must not post `gh pr review` or `gh pr comment`; "the overseer owns the external communication"
  ([crew.md.tmpl](https://github.com/gastownhall/gastown/blob/main/internal/templates/roles/crew.md.tmpl)).
- **What waits for the human:** escalations. `gt escalate -s MEDIUM|HIGH|CRITICAL` routes Deacon → Mayor →
  Overseer (the human). Agents should escalate for ambiguous specs, design decisions, unresolvable conflicts,
  security issues and stuck loops ([escalation](https://github.com/gastownhall/gastown/blob/main/docs/design/escalation.md)).
- **Limits:**
  - Parallelism: `scheduler.max_polecats`. The default `-1` dispatches at once with no cap; `N > 0` lets the daemon
    dispatch up to N. `gt scheduler pause` stops dispatch. A scheduled bead is dropped after
    `dispatch_failures >= 3` ([scheduler](https://github.com/gastownhall/gastown/blob/main/docs/design/scheduler.md)).
  - Re-dispatch: a 5-minute cooldown per bead, and after 3 failures it escalates to the Mayor
    ([mail protocol](https://github.com/gastownhall/gastown/blob/main/docs/design/mail-protocol.md)).
  - Crash loop: 3 crashes on the same step stop respawns, file a bug bead and mail the Mayor
    ([lifecycle patrol](https://github.com/gastownhall/gastown/blob/main/docs/design/polecat-lifecycle-patrol.md)).
  - Mail budget per role: polecats "0-1 per session", Dogs "Zero"
    ([mail protocol](https://github.com/gastownhall/gastown/blob/main/docs/design/mail-protocol.md)).
  - Delegation depth and token budgets: not documented.

## Work flow

- **Bead → convoy → sling → hook.** Work items are beads (IDs like `gt-abc12`). A **convoy** (`hq-cv-*`) tracks a
  batch across rigs and "lands" when every tracked issue closes. Adding an issue reopens it. `gt sling <bead> <rig>`
  puts the bead on a polecat's hook and auto-creates a convoy ("Work: bd-xyz") if none exists
  ([convoy](https://github.com/gastownhall/gastown/blob/main/docs/concepts/convoy.md)). `gt sling` also takes a
  convoy ID or an epic ID (all children) and `--crew <name>`
  ([scheduler](https://github.com/gastownhall/gastown/blob/main/docs/design/scheduler.md),
  [crew.md.tmpl](https://github.com/gastownhall/gastown/blob/main/internal/templates/roles/crew.md.tmpl)).
- **Molecules:** formulas are TOML step DAGs (`needs = [...]`), shown to the agent as an inline checklist by
  `gt prime`. With `pour = true` each step becomes a bead so work resumes from a checkpoint
  ([molecules](https://github.com/gastownhall/gastown/blob/main/docs/concepts/molecules.md)). "Convoy formulas" fan
  out one polecat per leg plus a synthesis step, for example `gt formula run code-review --pr=123`
  ([reference](https://github.com/gastownhall/gastown/blob/main/docs/reference.md)).
- **Isolation:** polecats get git worktrees from `mayor/rig` on branch `polecat/<name>/<issue>@<suffix>`. Crew get
  full clones ([architecture](https://github.com/gastownhall/gastown/blob/main/docs/design/architecture.md)).
  Sandboxing in exitbox or daytona containers is a "Proposal"
  ([sandboxed execution](https://github.com/gastownhall/gastown/blob/main/docs/design/sandboxed-polecat-execution.md)).
- **Three lifecycle layers:** identity (permanent), sandbox (one assignment) and session (ephemeral, cycles per step,
  on compaction and on crash). "Session cycling is **normal operation**, not failure"
  ([polecat lifecycle](https://github.com/gastownhall/gastown/blob/main/docs/concepts/polecat-lifecycle.md)).
  `gt handoff` mails a `🤝 HANDOFF` note (Context / Status / Next) to the agent itself; the manager kills the session
  and the new one reads the note ([reference](https://github.com/gastownhall/gastown/blob/main/docs/reference.md)).
- **Two channels:** `gt nudge` is ephemeral, reaches the tmux session as a `<system-reminder>`, and is the default.
  `gt mail send` creates a persistent bead, used only when "the message MUST survive the recipient's session death".
  Mail also has groups, single-claimant queues and pub/sub channels
  ([mail protocol](https://github.com/gastownhall/gastown/blob/main/docs/design/mail-protocol.md)).
- **Completion hand-off:** typed mail subjects `POLECAT_DONE` → Witness → `MERGE_READY` → Refinery → `MERGED` or
  `MERGE_FAILED` or `REWORK_REQUEST` → Witness, which cleans up the polecat or sends rework. `gt done` pushes the
  branch, creates the MR bead, sets the state to `done` and kills its own session
  ([mail protocol](https://github.com/gastownhall/gastown/blob/main/docs/design/mail-protocol.md),
  [polecat lifecycle](https://github.com/gastownhall/gastown/blob/main/docs/concepts/polecat-lifecycle.md)).
  A Claude Stop hook runs `gt done` if a polecat forgets (from source:
  [tap_polecat_stop.go](https://github.com/gastownhall/gastown/blob/main/internal/cmd/tap_polecat_stop.go)).
- **Turn-boundary injection:** the Stop hook `gt signal stop` returns `{"decision":"block"}` with unread mail or newly
  slung work, so the agent continues instead of going idle. It must run in under 500ms (from source:
  [signal_stop.go](https://github.com/gastownhall/gastown/blob/main/internal/cmd/signal_stop.go)).
- **Merge queue (Refinery):** described as Bors-style batch-then-bisect. It rebases the batch as a stack, tests the
  tip, merges everything on green and bisects on red ([README](https://github.com/gastownhall/gastown/blob/main/README.md)).
  - Status is inconsistent across docs. The architecture phase table lists batch-then-bisect as "Blocked by Phase 1"
    ([architecture](https://github.com/gastownhall/gastown/blob/main/docs/design/architecture.md)), and the audit
    lists the queue as "Squash-merge" ([lifecycle patrol](https://github.com/gastownhall/gastown/blob/main/docs/design/polecat-lifecycle-patrol.md)).
  - The source has `ProcessBatch` with `MaxBatchSize: 5`, `BatchWaitTime: 30s` and `RetryBatchOnFlaky: true` (from
    source: [batch.go](https://github.com/gastownhall/gastown/blob/main/internal/refinery/batch.go)). Whether it is
    wired in by default was not verified.
  - MR priority adds +10 per hour of convoy age and 100 × (4 − priority), and subtracts a 50-point retry penalty
    capped at 300 (from source: [score.go](https://github.com/gastownhall/gastown/blob/main/internal/refinery/score.go)).
  - Gates come from `merge_queue` config: `setup_command`, `typecheck_command`, `lint_command`, `test_command`,
    `build_command`, plus `on_conflict` (`assign_back` default or `auto_rebase`), `retry_flaky_tests: 1` and
    `max_concurrent: 1` ([reference](https://github.com/gastownhall/gastown/blob/main/docs/reference.md)).
  - On a test failure caused by the branch, the Refinery reopens the source issue, sends `MERGE_FAILED`, closes the
    MR and deletes the branch. On a pre-existing failure it files a bead and "NEVER fix it yourself"
    ([refinery.md.tmpl](https://github.com/gastownhall/gastown/blob/main/internal/templates/roles/refinery.md.tmpl)).
  - **Integration branches:** epic children merge to `integration/<epic>`, which lands on main as one commit
    (`integration_branch_auto_land`, default `false`) ([reference](https://github.com/gastownhall/gastown/blob/main/docs/reference.md)).
- **Who owns the result:** the Refinery owns the merge once `gt done` runs. Convoy subscribers (`--notify mayor/`,
  `--notify --human`) get a "Convoy Landed" summary with the issue list and duration. The Mayor "summarizes results"
  ([convoy](https://github.com/gastownhall/gastown/blob/main/docs/concepts/convoy.md),
  [README](https://github.com/gastownhall/gastown/blob/main/README.md)).
- **Failure recovery:** for a dead polecat that still holds hooked work, the Witness resets the bead to `open` and
  sends `RECOVERED_BEAD`; the Deacon then runs `gt deacon redispatch`. A dirty polecat with unpushed work triggers
  `RECOVERY_NEEDED` and is not nuked
  ([mail protocol](https://github.com/gastownhall/gastown/blob/main/docs/design/mail-protocol.md)). The design
  favours liveness over safety: duplicate work is tolerated and git push serializes it
  ([lifecycle patrol](https://github.com/gastownhall/gastown/blob/main/docs/design/polecat-lifecycle-patrol.md)).

## Monitoring

- **Watchdog chain:** Daemon (Go, "heartbeat every 3 min") → Boot (AI triage) → Deacon (patrol) → Witnesses and
  Refineries ([README](https://github.com/gastownhall/gastown/blob/main/README.md)). The daemon is mechanical
  (session liveness, GUPP violations, orphaned work) and mails findings to the Witness. Witnesses alert the Mayor if
  the Deacon's bead is stale for more than 5 minutes. "If any single patrol agent fails, the others detect the
  resulting state degradation" ([lifecycle patrol](https://github.com/gastownhall/gastown/blob/main/docs/design/polecat-lifecycle-patrol.md)).
- **Three heartbeat stores:** the Deacon file (daemon pokes at 5m stale, 20m very-stale), a per-session
  `gt heartbeat --state=working|idle|exiting|stuck` that the Witness reads instead of inferring liveness from
  timers, and a `heartbeat:<EPOCH>` label on the agent bead. Rule: "never declare an agent stuck from a single
  store"; cross-check tmux `window_activity`
  ([heartbeats](https://github.com/gastownhall/gastown/blob/main/docs/concepts/heartbeats.md)).
- **Patrol loop:** patrol agents run a molecule and close each cycle with `gt patrol report`. They sleep with
  `await-signal` (30s base, exponential backoff to 15m when idle) and hand off after `patrol_count >= 15`
  ([witness.md.tmpl](https://github.com/gastownhall/gastown/blob/main/internal/templates/roles/witness.md.tmpl)).
- **Zombie detection:** a `done-intent` label older than 60s with a live session counts as a zombie
  ([lifecycle patrol](https://github.com/gastownhall/gastown/blob/main/docs/design/polecat-lifecycle-patrol.md)).
- **Plugins with gates:** Deacon plugins (`plugin.md` with TOML front matter) declare a `[gate]` of type
  `cooldown|cron|condition|event|manual`. A `condition` gate runs a shell check and fires on exit 0. The Deacon
  evaluates gates and hands execution to a Dog, so patrol never blocks
  ([plugin system](https://github.com/gastownhall/gastown/blob/main/docs/design/plugin-system.md); that doc says "not
  yet implemented", but the repo ships plugins such as
  [`stuck-agent-dog`](https://github.com/gastownhall/gastown/blob/main/plugins/stuck-agent-dog/plugin.md), 5m
  cooldown, and [`quality-review`](https://github.com/gastownhall/gastown/blob/main/plugins/quality-review/plugin.md),
  6h, per-worker merge-quality trends).
- **Stale escalations:** with `stale_threshold: "4h"` and `max_reescalations: 2`, `gt escalate stale` bumps
  MEDIUM→HIGH→CRITICAL. The Deacon runs it on patrol
  ([escalation](https://github.com/gastownhall/gastown/blob/main/docs/design/escalation.md)).
- **Telemetry:** OpenTelemetry logs and metrics such as `gastown.polecat.spawns.total`. A `costs-record` Stop hook
  is enabled for crew, polecat, witness and refinery
  ([README](https://github.com/gastownhall/gastown/blob/main/README.md),
  [HOOKS](https://github.com/gastownhall/gastown/blob/main/docs/HOOKS.md)).

## Memory and knowledge

- **Work state is the memory.** Hooks, beads, molecules and git survive session death, and a new session rebuilds
  its context with `gt prime` ([polecat lifecycle](https://github.com/gastownhall/gastown/blob/main/docs/concepts/polecat-lifecycle.md)).
- **`gt remember`:** stores town-wide memories in Dolt, "shared across all agents in the town, injected at prime
  time". Types are `feedback`, `project`, `user`, `reference` and `general`, with `gt memories` and `gt forget`.
  "What NOT to save": anything derivable from code or git. The Mayor is told not to write Claude's own MEMORY.md
  ([mayor.md.tmpl](https://github.com/gastownhall/gastown/blob/main/internal/templates/roles/mayor.md.tmpl)).
- **Seance:** `gt seance --talk <id> -p "..."` asks a predecessor session a question, using `.events.jsonl`
  ([README](https://github.com/gastownhall/gastown/blob/main/README.md)).
- **Agent CV:** every completion is attributed to the agent and counts toward its track record, enabling model
  comparison with `bd stats` ([overview](https://github.com/gastownhall/gastown/blob/main/docs/overview.md)).
- Per-bot or per-rig memory scopes and privacy controls: not documented.

## Teams and collaboration

- **One human per town:** "the Overseer — the only non-agent role in Gas Town"
  ([crew.md.tmpl](https://github.com/gastownhall/gastown/blob/main/internal/templates/roles/crew.md.tmpl)). Commits
  carry the agent name with the owner's email ([identity](https://github.com/gastownhall/gastown/blob/main/docs/concepts/identity.md)).
- **Wasteland:** a federated network of towns over DoltHub (`gt wl post|claim|done --evidence <url>`) with reputation
  "stamps". It is "Phase 1 (wild-west mode)" with "no trust-level enforcement yet"
  ([WASTELAND](https://github.com/gastownhall/gastown/blob/main/docs/WASTELAND.md)).
- **Teams:** sold separately (Beads Team Server; "multi-operator" Gasworks "Coming soon"), see Pricing.

## UI surfaces

All three below are from the [README](https://github.com/gastownhall/gastown/blob/main/README.md):
- **Terminal first:** each agent is a tmux session, entered with `gt mayor attach` or `gt crew at <name>`.
- **`gt feed`:** a TUI with an agent tree by rig and role, a convoy panel and an event stream. Its problems view
  groups agents as **GUPP Violation**, **Stalled**, **Zombie**, **Working** and **Idle** (`n` nudges, `h` hands off).
- **`gt dashboard`:** a web page (port 8080) with agents, convoys, hooks, queues, issues, escalations and a palette.
- **Notifications:** escalation routes are `bead`, `mail:<target>`, `email:human`, `sms:human`, `slack` and `log`
  ([escalation](https://github.com/gastownhall/gastown/blob/main/docs/design/escalation.md)). A Herdr desktop-app
  mod exists for Gas City ([gastownhall org](https://github.com/gastownhall)). Mobile: not documented.

## Safety

- **Authorization** is the hook. Slung work is the agent's mandate, and no per-task approval step exists
  ([propulsion principle](https://github.com/gastownhall/gastown/blob/main/docs/concepts/propulsion-principle.md)).
- **Merge gate:** polecats never push to main, and the Refinery merges only after its verification gate
  ([README](https://github.com/gastownhall/gastown/blob/main/README.md)). A `safety_stop:*` label on the Refinery
  agent bead blocks it until an operator clears it (from source:
  [safety_stop.go](https://github.com/gastownhall/gastown/blob/main/internal/refinery/safety_stop.go)).
- **PreToolUse guards:** `dangerous-command-guard` (sudo, package installs, `rm -rf`, force push,
  `git reset --hard`, `drop table`), `pr-workflow-guard` (blocks `gh pr create` and feature branches) and
  `clone-guard` (off by default) ([HOOKS](https://github.com/gastownhall/gastown/blob/main/docs/HOOKS.md); from
  source: [tap_guard_dangerous.go](https://github.com/gastownhall/gastown/blob/main/internal/cmd/tap_guard_dangerous.go)).
- **Swim lanes:** a Witness may close only wisps it created. The `stuck-agent-dog` plugin must never touch crew
  sessions ([witness.md.tmpl](https://github.com/gastownhall/gastown/blob/main/internal/templates/roles/witness.md.tmpl),
  [stuck-agent-dog](https://github.com/gastownhall/gastown/blob/main/plugins/stuck-agent-dog/plugin.md)).
- **Kill switches:**
  - `gt estop [--rig <name>] [-r reason]` sends SIGTSTP to freeze sessions with context preserved. "The Mayor and
    overseer are exempt so they can coordinate recovery." `gt thaw` resumes with SIGCONT (from source:
    [estop.go](https://github.com/gastownhall/gastown/blob/main/internal/cmd/estop.go)).
  - `gt down` is graduated (`--polecats`, `--all`, `--nuke`) (from source:
    [down.go](https://github.com/gastownhall/gastown/blob/main/internal/cmd/down.go)); `gt stop --all` and
    `gt stop --rig <name>` kill sessions ([reference](https://github.com/gastownhall/gastown/blob/main/docs/reference.md)).
  - `gt unsling` removes work from a hook. `gt polecat nuke` destroys a sandbox but keeps the identity
    ([polecat lifecycle](https://github.com/gastownhall/gastown/blob/main/docs/concepts/polecat-lifecycle.md)).
- Polecats run as the user with full host access. Containment is only proposed
  ([sandboxed execution](https://github.com/gastownhall/gastown/blob/main/docs/design/sandboxed-polecat-execution.md)).

## Pricing

Gas Town is free and MIT-licensed ([repo](https://github.com/gastownhall/gastown)). The related company, Gas City,
Inc., says "Beads and Gas City are free and open source". Its paid products are Beads Team Server (early access, no
prices listed) and Gasworks ("Coming soon") ([gascity.com](https://gascity.com/)).

## Notable ideas for Mainframe

- **Work on a hook with a must-run rule** (Autonomy, Work flow). Assignment is a durable record attached to the bot,
  and a session that starts with something on its hook runs it immediately. A Stop hook that blocks idling while
  mail or work is queued closes the "finished but sat idle" gap. Mainframe's delegated tasks could carry the same
  persistent assignment, so a crashed or compacted chat resumes on its own.
- **Separate identity, sandbox and session** (Work flow). A bot's name and history are permanent, a worktree lives
  for one assignment, and the session can be recycled at any time. A coordinator or specialist can then hand off
  context without losing ownership.
- **Ephemeral nudge versus durable mail** (Work flow). The test "does the recipient need this after a restart?"
  decides between them. Typed protocol messages (`POLECAT_DONE`, `MERGE_READY`, `MERGE_FAILED`) make bot-to-bot
  hand-offs machine-checkable.
- **Supervisors that cannot code** (What a bot is, Safety). The Witness and Refinery are forbidden to implement
  fixes, and the Mayor slings work by default to save its context. A Mainframe coordinator bot benefits from the
  same rule.
- **Cheap gates before waking a model** (Monitoring). Cooldown, cron and shell-condition gates, the daemon's
  mechanical checks, and backoff sleeps from 30s to 15m keep supervision cheap. Copy the rule that no agent is
  declared stuck from a single heartbeat.
- **Avoid** a single unlimited default (`max_polecats = -1`) and silent autonomy with no per-task approval option.
  Mainframe needs an explicit cap and an "ask before starting" mode. Gas Town's freeze-and-exempt-coordinator
  `estop` is worth copying for "stop all".
