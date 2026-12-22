# Aperant (formerly Auto Claude)

Aperant is an "autonomous multi-agent coding framework that plans, builds, and validates software for you", made by
Mikalsen AI AS ([README](https://github.com/AndyMik90/Aperant/blob/develop/README.md), [aperant.com](https://aperant.com/)).
The desktop app is open source under AGPL-3.0 ([repo](https://github.com/AndyMik90/Aperant), 14,633 stars) and runs
on Windows, macOS and Linux. Two things go by the name. The **open-source 2.x desktop app** is "in maintenance mode",
and **Aperant 3.0** with cloud features is being rebuilt in a separate repository with no release date
([README](https://github.com/AndyMik90/Aperant/blob/develop/README.md)). The **aperant.com waitlist product** advertises
team features and pricing tiers that the repo does not contain ([aperant.com](https://aperant.com/)). Its agent concept
is a fixed pipeline of specialist agent types (spec writers, planner, coder, QA reviewer, QA fixer) per task, not
named bots.

Sources: [README](https://github.com/AndyMik90/Aperant/blob/develop/README.md),
[CLAUDE.md](https://github.com/AndyMik90/Aperant/blob/develop/CLAUDE.md) (the repo's architecture notes),
[Memory.md](https://github.com/AndyMik90/Aperant/blob/develop/Memory.md) (memory design document),
[orchestration source](https://github.com/AndyMik90/Aperant/tree/develop/apps/desktop/src/main/ai/orchestration),
[agent-configs.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/main/ai/config/agent-configs.ts),
[aperant.com](https://aperant.com/).

Below, "repo" means shipped 2.x code and docs. "Site" means aperant.com marketing claims, which cannot be checked
against code.

## What a bot is

- Repo: no user-created agents. Agents are built-in types in an `AGENT_CONFIGS` registry of "25+ agent types", each
  with its own system prompt in `apps/desktop/prompts/`, a tool list, MCP servers and a default thinking level
  ([CLAUDE.md](https://github.com/AndyMik90/Aperant/blob/develop/CLAUDE.md)).
- Pipeline types and prompts: `spec_gatherer`, `spec_researcher`, `spec_writer`, `spec_critic`, `complexity_assessor`,
  `planner`, `coder` / `coder_recovery`, `qa_reviewer`, `qa_fixer`, plus feature agents for ideation, roadmap,
  insights and changelog ([prompts folder](https://github.com/AndyMik90/Aperant/tree/develop/apps/desktop/prompts)).
- Two coordinator types, `spec_orchestrator` and `build_orchestrator`, get a `SpawnSubagent` tool; the others do not
  (from source, [agent-configs.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/main/ai/config/agent-configs.ts)).
- Per-type defaults (from source): `planner` thinking `high`, `coder` `low`, `qa_reviewer` `high`, `qa_fixer`
  `medium`; QA agents also get a `browser` MCP server
  ([agent-configs.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/main/ai/config/agent-configs.ts)).
- Preset "agent profiles" choose models per phase: **Auto (Optimized)**, **Complex Tasks**, **Balanced**, **Quick
  Edits** (from source, [models.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/shared/constants/models.ts)).
  These are model presets, not personas.
- Site: lists "User personas" in tiers, which seems to mean end-user personas for product planning, not agents
  ([aperant.com](https://aperant.com/)).

## Scope

- Repo: the unit is a project (a git repository folder) and, inside it, a task/spec stored in
  `.auto-claude/specs/XXX-name/` with `spec.md`, `requirements.json`, `context.json`, `implementation_plan.json`,
  `qa_report.md` and `QA_FIX_REQUEST.md` ([CLAUDE.md](https://github.com/AndyMik90/Aperant/blob/develop/CLAUDE.md)).
- Agent writes are contained: subagents inherit `allowedWritePaths` from the parent (from source,
  [subagent-executor.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/main/ai/orchestration/subagent-executor.ts)).
- Folder-level scope per agent and sharing between humans: not documented in the repo.

## Engine

- Repo: agents run in-process on the Vercel AI SDK, not by driving Claude Code. Providers include Anthropic, OpenAI,
  Google, Bedrock, Azure, Mistral, Groq, xAI and Ollama
  ([CLAUDE.md](https://github.com/AndyMik90/Aperant/blob/develop/CLAUDE.md)). The README still lists a Claude Pro/Max
  subscription and the Claude Code CLI as requirements
  ([README](https://github.com/AndyMik90/Aperant/blob/develop/README.md)).
- Model is set per phase (`spec`, `planning`, `coding`, `qa`); the default **Balanced** profile uses `sonnet` in all
  four. Feature agents have their own defaults, such as `insights: 'sonnet'` and `roadmap: 'opus'` (from source,
  [models.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/shared/constants/models.ts)).
- Multi-account swapping: "when one hits a rate limit, Auto Claude automatically switches to an available account"
  ([CLAUDE.md](https://github.com/AndyMik90/Aperant/blob/develop/CLAUDE.md)).

## Autonomy and approval

- Repo: the whole pipeline runs without stopping, and the user reviews and merges at the end
  ([CLAUDE.md](https://github.com/AndyMik90/Aperant/blob/develop/CLAUDE.md)). The Kanban columns are `backlog`,
  `queue`, `in_progress`, `ai_review`, `human_review` and `done`. Errored tasks are shown in `human_review` because
  "errors need human attention" (from source,
  [task.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/shared/constants/task.ts)).
- Human pause: the frontend writes a `PAUSE` file to the spec directory, and the build orchestrator "should not start
  the next session" while it exists. Separate `RATE_LIMIT_PAUSE` (max wait 2 hours) and `AUTH_PAUSE` (max wait 24
  hours) sentinels (from source,
  [pause-handler.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/main/ai/orchestration/pause-handler.ts)).
- Limits (from source): subagent tool steps `SUBAGENT_MAX_STEPS = 100`; main session `stepCountIs(1000)` in the
  documented pattern; parallel subtask sessions `DEFAULT_MAX_CONCURRENCY = 3` with a 1 s stagger; up to 3
  planning-validation retries and 3 subtask retries; spec phases retried up to 2 times
  ([subagent-executor.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/main/ai/orchestration/subagent-executor.ts),
  [parallel-executor.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/main/ai/orchestration/parallel-executor.ts),
  [build-orchestrator.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/main/ai/orchestration/build-orchestrator.ts),
  [spec-orchestrator.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/main/ai/orchestration/spec-orchestrator.ts)).
- QA escalation (from source, [qa-loop.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/main/ai/orchestration/qa-loop.ts)):
  `MAX_QA_ITERATIONS = 50`, `MAX_CONSECUTIVE_ERRORS = 3`, and `RECURRING_ISSUE_THRESHOLD = 3`. An issue that recurs
  three times is escalated "to human review". The build orchestrator's own QA phase caps at `maxQACycles = 3`
  ([build-orchestrator.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/main/ai/orchestration/build-orchestrator.ts)).
- Recovery: the recovery manager flags a "circular fix" when the same error hash appears 3 times within a 2-hour
  window, and stores at most 50 attempts per subtask (from source,
  [recovery-manager.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/main/ai/orchestration/recovery-manager.ts)).
- Site: "Approval gates" are configurable per stage: "Full auto or hands-on — configurable per project"
  ([aperant.com](https://aperant.com/)). Per-stage gates are not documented in the repo.

## Work flow

- Repo pipeline: "User creates a task → Spec creation pipeline assesses complexity and writes a specification →
  Planner agent breaks it into subtasks → Coder agent implements (can spawn parallel subagents) → QA reviewer validates
  → QA fixer resolves issues → User reviews and merges"
  ([CLAUDE.md](https://github.com/AndyMik90/Aperant/blob/develop/CLAUDE.md)).
- Isolation: "All changes happen in git worktrees", and an "AI-Powered Merge" resolves conflicts when integrating back
  to main ([README](https://github.com/AndyMik90/Aperant/blob/develop/README.md)). The README also names a three-layer
  model: OS sandbox for bash, filesystem limited to the project, and a "Dynamic Command Allowlist" based on the
  detected stack.
- Hand-off is through files: each phase writes into the spec directory. Phase outputs passed forward are truncated at
  `MAX_PHASE_OUTPUT_SIZE = 12_000` characters (from source,
  [spec-orchestrator.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/main/ai/orchestration/spec-orchestrator.ts)).
- Subagent results go "back to the orchestrator's context, not to the UI stream" (from source,
  [subagent-executor.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/main/ai/orchestration/subagent-executor.ts)).
- Human follow-ups to a finished task go through `QA_FIX_REQUEST.md`, which the QA loop processes first (from source,
  [qa-loop.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/main/ai/orchestration/qa-loop.ts)).
  A `followup_planner` prompt exists
  ([prompts](https://github.com/AndyMik90/Aperant/tree/develop/apps/desktop/prompts)).
- Up to 12 parallel "Agent Terminals" with one-click task context injection
  ([README](https://github.com/AndyMik90/Aperant/blob/develop/README.md)).

## Monitoring

- Repo: no schedules or watches are documented. GitHub/GitLab issue import, PR review and Linear sync exist
  ([README](https://github.com/AndyMik90/Aperant/blob/develop/README.md)). PR review keeps a
  `bot_detection_state.json` "gatekeeper" so already-seen commits are skipped
  ([CLAUDE.md](https://github.com/AndyMik90/Aperant/blob/develop/CLAUDE.md)).
- Site: issue-tracker auto-fixes, dependency updates and Sentry/PostHog integrations
  ([aperant.com](https://aperant.com/)). Not in the repo docs.

## Memory and knowledge

- Repo, shipped: a libSQL-backed memory module, whose README calls it a "Memory Layer" where "Agents retain insights
  across sessions" ([README](https://github.com/AndyMik90/Aperant/blob/develop/README.md)). Memory types include
  `gotcha`, `decision`, `preference`, `pattern`, `error_pattern`, `module_insight`, `dead_end` and `workflow_recipe`.
  Sources: `agent_explicit`, `observer_inferred`, `qa_auto`, `mcp_auto`, `commit_auto`, `user_taught`. Scopes:
  `global`, `module`, `work_unit`, `session` (from source,
  [memory/types.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/main/ai/memory/types.ts)).
  CLAUDE.md still describes a Graphiti graph sidecar, so the docs lag the code.
- Repo, design only: [Memory.md](https://github.com/AndyMik90/Aperant/blob/develop/Memory.md) is marked
  "Pre-implementation design document". It covers:
  - An observer that records behaviour signals into a session scratchpad.
  - Promotion to real memories only after a gate. A build session promotes on "QA passes", up to 20 memories; a
    terminal session promotes at session end, up to 3; a changelog session promotes none.
  - A novelty filter that drops anything with cosine similarity above 0.88 to an existing memory.
  - A "Session-End Summary" with **[Save all confirmed]** / **[Review later]**.
  - Citation chips in agent output.
  - A "Trust Progression System": all new memories need confirmation in sessions 1–3, and "Autonomous" is opt-in only.
  - Four scopes (Personal, Project, Team, Organization) with a "Dispute" flow handled by a memory steward.
- Site: "Persistent project memory" holds "architecture decisions, coding conventions, and patterns", and "Context
  compounds across sessions" ([aperant.com](https://aperant.com/)).

## Teams and collaboration

- Repo: single user. Linear sync is "for team progress tracking"
  ([README](https://github.com/AndyMik90/Aperant/blob/develop/README.md)).
- Site (Team/Enterprise tiers): "Team workspaces", "Shared project memory", "Real-time task collaboration", "Role-based
  access control", "SSO / SAML", "Audit logs" ([aperant.com](https://aperant.com/)). Not documented in the repo.

## UI surfaces

- Repo: Kanban board, Agent Terminals, Roadmap, Insights (chat about the codebase), Ideation, Changelog
  ([README](https://github.com/AndyMik90/Aperant/blob/develop/README.md)). The design doc proposes a Memory panel
  (Cmd+Shift+M) with a health dashboard and "Ask Memory"
  ([Memory.md](https://github.com/AndyMik90/Aperant/blob/develop/Memory.md)).
- Site: "Mobile access" in paid tiers ([aperant.com](https://aperant.com/)). No mobile app in the repo.

## Safety

- Repo: three-layer model (OS sandbox, project-directory filesystem limit, dynamic command allowlist); human merge at
  the end; `PAUSE` file to hold the pipeline
  ([README](https://github.com/AndyMik90/Aperant/blob/develop/README.md),
  [pause-handler.ts](https://github.com/AndyMik90/Aperant/blob/develop/apps/desktop/src/main/ai/orchestration/pause-handler.ts)).
- Memory design: a secret scanner runs "before any cloud upload and before storing `user_taught` memories"
  ([Memory.md](https://github.com/AndyMik90/Aperant/blob/develop/Memory.md)).
- Stop-all or control over other chats: not documented.

## Pricing

- Repo app is free (AGPL-3.0, commercial licence available). Site: waitlist, pricing not announced, with Pro, Team and
  Enterprise tiers listed ([aperant.com](https://aperant.com/)).

## Notable ideas for Mainframe

- Escalate on recurrence, not just on count (Autonomy): QA hands to a human when the same issue recurs 3 times or
  after 3 consecutive errors, well before the 50-iteration cap. A cheap stuck-loop detector for delegated work.
- File sentinel pause (Autonomy): a `PAUSE` file in the task directory stops the next session from starting without
  killing the current one. A simple "hold" that works across processes.
- Gated memory promotion (Memory): a session's observations become memories only after a success gate, with
  per-session caps and a novelty filter. Fits a rule like "save memory only after the result is accepted".
- Trust levels for memory review (Memory, design only): early on the user confirms every memory; later only flagged
  ones; auto mode is opt-in.
- Spawn tool only on coordinator types (What a bot is): specialists cannot delegate, which caps depth at one by
  construction.
- Avoid: marketing promises team memory and per-stage gates that the open code lacks. Keep Mainframe's docs tied to
  shipped behaviour.
