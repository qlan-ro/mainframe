# Xum (Coder)

Xum, formerly called Mux, is Coder's app for running parallel coding agents, each in its own isolated workspace, from a
desktop app or a browser ([intro](https://xum.cdr.dev/index.md)). It is open source under AGPL-3.0, copyright Coder
Technologies, Inc. ([intro](https://xum.cdr.dev/index.md), [repo](https://github.com/coder/xum)), and runs on macOS,
Linux and Windows ([docs index](https://xum.cdr.dev/llms.txt)). Unlike most apps in this survey it is its own agent
harness that calls model providers directly, not a wrapper around Claude Code or Codex. Its agent concept is the
**agent definition**: a Markdown file with a prompt and a tool policy. You can pick one as a chat's mode or spawn one as
a sub-agent in a child workspace, up to 5 levels deep.

Sources: [Agents](https://xum.cdr.dev/agents/index.md), [Instruction files](https://xum.cdr.dev/agents/instruction-files.md), [Agent skills](https://xum.cdr.dev/agents/agent-skills.md), [Plan mode](https://xum.cdr.dev/agents/plan-mode.md), [Best of N](https://xum.cdr.dev/agents/best-of-n.md), [Workspaces](https://xum.cdr.dev/workspaces/index.md), [Fork](https://xum.cdr.dev/workspaces/fork.md), [Side chats](https://xum.cdr.dev/workspaces/side-chats.md), [Runtimes](https://xum.cdr.dev/runtime/index.md), [Tool hooks](https://xum.cdr.dev/hooks/tools.md), [Agent sandbox](https://xum.cdr.dev/config/agent-sandbox.md), [Resource limits](https://xum.cdr.dev/config/agent-resource-limits.md), [Notifications](https://xum.cdr.dev/config/notifications.md), [CLI](https://xum.cdr.dev/reference/cli.md), [Server access](https://xum.cdr.dev/config/server-access.md), ADRs [0004](https://xum.cdr.dev/adr/0004-cli-goal-runs-are-not-strict-goal-aliases.md), [0006](https://xum.cdr.dev/adr/0006-agent-led-context-handoff.md), [0007](https://xum.cdr.dev/adr/0007-session-memory-is-the-rollover-checkpoint.md).

## What a bot is

- An **agent** owns two things for a turn: the system prompt and the tool policy. The same definition can be the
  workspace's current mode (Exec, Plan or your own), or it can be spawned as a sub-agent with the `task` tool
  ([agents](https://xum.cdr.dev/agents/index.md)).
- It is a Markdown file. The filename is the **agent id**, which must match `^[a-z0-9]+(?:[a-z0-9_-]*[a-z0-9])?$` and be
  1–64 characters. The body is the instruction prompt
  ([agents](https://xum.cdr.dev/agents/index.md)).
- Frontmatter fields ([agents](https://xum.cdr.dev/agents/index.md)):
  - `name` (required) and `description` (cut to 1,024 characters).
  - `base` to inherit from another agent; `disabled` as a kill switch.
  - `ui.hidden` and `ui.color`.
  - `prompt.append`: append to the base body (default) or replace it.
  - `subagent.runnable`, which must be true for `task` to spawn the agent. Also `subagent.skip_init_hook`,
    `subagent.append_prompt` (only seen when the agent runs as a sub-agent) and `subagent.background_hint`.
  - `ai.model`, `ai.thinkingLevel`, `ai.cacheTtl` (`5m` or `1h`) and `ai.settingsBase`.
  - `tools.add` and `tools.remove`, which take anchored regexes. `tools.require` names one literal tool the model must
    call this turn.
- Inheritance: `base` chains are followed up to 10 levels, and cycles are detected. If a file has the same name as its
  base, Xum skips the file's own scope, so a project `exec.md` with `base: exec` extends the built-in Exec. An agent
  with no `tools` anywhere in its chain gets no tools ([agents](https://xum.cdr.dev/agents/index.md)).
- Built-in agents ([agents](https://xum.cdr.dev/agents/index.md)):
  - Exec, Plan and Explore.
  - Desktop, for GUI automation.
  - Internal ones: Compact, Name Workspace, Dream (memory consolidation) and Status Page.
  - `exec`, `plan` and `compact` cannot be disabled.
- Doc examples are a read-only "Security Audit" and a "Docs" agent. There is no template gallery
  ([agents](https://xum.cdr.dev/agents/index.md)).
- Creation: you write the file yourself, or the agent writes it. The `mux_agents_write` tool requires `confirm: true`
  with the note "ask the user for confirmation first" ([tool hooks reference](https://xum.cdr.dev/hooks/tools.md)).
  Plugins can also ship agents (see Safety).
- Claude Code and Cursor plugin agents are read and mapped. `readonly: true` becomes the Explore base, `model: fast`
  takes Explore's settings, and a `disallowedTools` list is translated to Xum tool patterns. Claude Code's `memory`,
  `maxTurns`, `skills` and `isolation` keys are ignored ([agents](https://xum.cdr.dev/agents/index.md)).
- A sub-agent's `title` is "a short reusable role name (e.g. Reviewer), not the assignment". `task_retitle` sets a
  "new reusable role name" ([tool hooks reference](https://xum.cdr.dev/hooks/tools.md)).

## Scope

- Agent definitions are discovered non-recursively from three roots:
  - `.xum/agents/*.md`: project, highest priority.
  - `~/.xum/agents/*.md`: global.
  - Built-in: lowest.

  A higher root overrides a lower one with the same id
  ([agents](https://xum.cdr.dev/agents/index.md)).
- Instructions are layered from most general to most specific
  ([instruction files](https://xum.cdr.dev/agents/instruction-files.md)):
  1. `~/.claude/CLAUDE.md`, when the Claude compatibility experiment is on.
  2. `~/.xum/AGENTS.md`.
  3. The workspace root's shared file (`AGENTS.md`, `AGENT.md` or `CLAUDE.md`, first match) plus `.xum/AGENTS.md`.
  4. Each sub-project or repo directory.

  `AGENTS.local.md` is appended next to each.
- Scoped headings ([instruction files](https://xum.cdr.dev/agents/instruction-files.md)):
  - `Model: <regex>` and `Mode: <mode-or-agent-id>` work in Xum-only files.
  - `Tool: <name>` works in all instruction files and appends to that tool's description.
  - Matching sections from all sources are concatenated; it is not "first match wins".
- Skills come from `.xum/skills`, `.agents/skills`, `~/.xum/skills`, `~/.agents/skills` and built-ins. A skill with
  `paths` globs surfaces after a `file_read` or `file_edit_*` on a matching file. At most 3 skills surface per tool call,
  and each surfaces once per context window ([skills](https://xum.cdr.dev/agents/agent-skills.md)).
- Sharing: project files can be committed to the repo. Running repo-controlled automation (workflows, hooks, `.mux`
  config) needs project trust, set in Settings → Project trust or with `xum trust`
  ([CLI](https://xum.cdr.dev/reference/cli.md)). There is no per-user visibility of agents (not documented).

## Engine

- Xum is multi-provider and calls models itself. The intro names `sonnet-4-*`, `grok-*`, `gpt-6-*` and `opus-4-*`
  ([intro](https://xum.cdr.dev/index.md)).
- Each agent has one defaults entry in **Settings → Agents** (`agentAiDefaults`):
  - Base fields (`modelString`, `thinkingLevel`, `reasoningMode`) apply when you chat with the agent.
  - A sparse "delegated overrides" profile applies only when `task` spawns it.

  So the chat engine and the task engine are set separately, field by field
  ([agents](https://xum.cdr.dev/agents/index.md)).
- `task` can pin `model`, `thinking` and `speed` for a child. Pins survive reawakening. The tool text says to set them
  "only when the user or an invoked skill asks" ([tool hooks reference](https://xum.cdr.dev/hooks/tools.md)).
- Cost tiers:
  - Fast mode (`priority`) "costs about 2x" ([tool hooks reference](https://xum.cdr.dev/hooks/tools.md)).
  - Explore and Compact default to a 5-minute prompt cache because "a 1-hour cache costs more and is rarely read again".
  - An optional Auto routing experiment picks a model per prompt by difficulty.

  The last two are from the [agents](https://xum.cdr.dev/agents/index.md) page.

## Autonomy and approval

- Hard limits in **Settings → Behavior → Tasks** ([agents](https://xum.cdr.dev/agents/index.md)):
  - **Max Parallel Agent Tasks**: default 32, range 1–256. Extra tasks queue.
  - **Max Task Nesting Depth**: default 5, range 1–5.

  The docs reason that "a coordinator, workers, and their verifiers needs 4 levels, so the default leaves one level
  spare". A parent waiting in the foreground does not count against the parallel limit.
- Runtime restrictions that frontmatter cannot override ([agents](https://xum.cdr.dev/agents/index.md)):
  - At max depth, `task_*` is disabled except `task_send_message`.
  - A Plan agent may spawn only `explore`, and can edit only its plan file.
  - A plan-like sub-agent must call `propose_plan`.
- `ask_user_question` takes up to 4 multiple-choice questions ([plan mode](https://xum.cdr.dev/agents/plan-mode.md)):
  - In Plan mode the agent waits for the answers.
  - In Exec mode it keeps working on its best assumption, and the answers arrive later.
  - A sub-agent's questions wait in its own workspace.
  - Headless runs cannot ask.
- Budgets for `xum run` ([CLI](https://xum.cdr.dev/reference/cli.md),
  [ADR 0004](https://xum.cdr.dev/adr/0004-cli-goal-runs-are-not-strict-goal-aliases.md)):
  - `--budget <usd>` is a hard session stop.
  - `--goal-budget` and `--goal-turns` bound automatic goal continuations.
  - Exit code `0` only when the persisted goal is `complete`.
- Exec's built-in sub-agent prompt sets work norms: take one narrowly scoped task, don't expand scope, don't guess
  when the brief is missing information (end with 1–3 questions instead), commit, never amend, and report what changed,
  what ran and the risks ([agents](https://xum.cdr.dev/agents/index.md)).

## Work flow

- Direct work vs. spawned work: the chat's agent works in its own workspace. `task` spawns a sub-agent into a child
  workspace ([agents](https://xum.cdr.dev/agents/index.md)).
- `task` parameters ([tool hooks reference](https://xum.cdr.dev/hooks/tools.md)):
  - `agentId`, `prompt` and `title`.
  - `run_in_background`.
  - `isolation`: `"fork"` (default) is "an isolated copy from committed state"; `"none"` is the same checkout, for
    read-only work.
  - `kind`: `"subagent"` or `"workspace"`.
  - `n` for best-of.
  - `desktop`: `"shared"` or `"isolated"`.
- Runtimes: each workspace picks a project isolation (Local, SSH or Coder) and a workspace isolation (None, Worktree,
  Docker or Dev Container) ([runtimes](https://xum.cdr.dev/runtime/index.md)).
- Results come back as git patches. A sub-agent commits, and the parent calls `task_apply_git_patch`, which supports
  `dry_run`, `expected_head_sha` and `three_way` ([tool hooks reference](https://xum.cdr.dev/hooks/tools.md),
  [agents](https://xum.cdr.dev/agents/index.md)).
- The parent owns the result. A non-plan sub-agent completes with its final message. It can send interim updates up
  with `task_send_message`, which takes at most 16,384 characters. When the target is busy, the message is delivered
  at `tool-end` or `turn-end` ([tool hooks reference](https://xum.cdr.dev/hooks/tools.md)).
- `task_await` options ([tool hooks reference](https://xum.cdr.dev/hooks/tools.md)):
  - `min_completed` returns once N tasks finish.
  - `timeout_secs` sets the wait. The tool text advises 240 seconds or less because of the 5-minute prompt cache, or
    ending the turn instead.
  - Long reports come in pages.
- Follow-ups: `task_send_message` to a finished child reawakens it, and its settings are resolved again
  ([agents](https://xum.cdr.dev/agents/index.md)).
- Workspaces created by an agent (`kind: "workspace"`) belong to the creator's tree
  ([agents](https://xum.cdr.dev/agents/index.md)):
  - Their depth counts from the creator.
  - Their costs roll up into the creator's Costs tab.
  - Archiving the creator archives them, deepest first.
  - Stopping the creator stops them.
  - Removing the creator moves them up a level.
- Best of N: asking "best of 3" launches N sibling sub-agents. The parent synthesizes the strongest result, and a
  background group wakes the creator once, after every candidate finishes
  ([best of N](https://xum.cdr.dev/agents/best-of-n.md), [agents](https://xum.cdr.dev/agents/index.md)).
- `/fork` clones a workspace with its history onto a new branch
  ([fork](https://xum.cdr.dev/workspaces/fork.md)).
- `/side` opens a read-only side chat with a frozen copy of the context
  ([side chats](https://xum.cdr.dev/workspaces/side-chats.md)).
- Stop: `task_stop`, or stopping a parent, stops its descendants. A stopped turn does not resume on restart
  ([agents](https://xum.cdr.dev/agents/index.md)). `task_remove` refuses to delete a child's unsaved work unless
  `force` is set. Its tool text says to set `force` only when "the work is provably saved (pushed, merged, or in an
  applied patch)" ([tool hooks reference](https://xum.cdr.dev/hooks/tools.md)).
- Durable workflows: JavaScript scripts run with `xum workflow run`. Each step names an agent, which must have
  `subagent.workflow_runnable` ([CLI](https://xum.cdr.dev/reference/cli.md),
  [agents](https://xum.cdr.dev/agents/index.md)).

## Monitoring

- The `heartbeat` tool wakes an idle workspace on its own schedule
  ([tool hooks reference](https://xum.cdr.dev/hooks/tools.md)):
  - `trigger: "idle"` fires after a full quiet interval; `"interval"` fires on a fixed wall-clock cadence.
  - `whenBusy`: `skip`, `tool-end` or `turn-end`.
  - `contextMode`: `normal`, `compact` or `reset`.
  - `message`: a custom instruction added after a fixed idle-workspace lead-in.
- Goals: `/goal` keeps a workspace continuing toward a persisted objective, and `set_goal` lets the agent create one.
  The interactive version has a continuation cooldown
  ([ADR 0004](https://xum.cdr.dev/adr/0004-cli-goal-runs-are-not-strict-goal-aliases.md)).
- No gate that checks a condition without waking the model is documented. GitHub Actions automation runs through
  `xum run` ([docs index](https://xum.cdr.dev/llms.txt)).

## Memory and knowledge

- An agent `memory` tool works on virtual paths. The doc example is `/memories/global/notes.md`. Writes can carry
  `sources`, the transcript rows a fact came from ([tool hooks reference](https://xum.cdr.dev/hooks/tools.md)). It sits
  behind an **Agent Memory** experiment
  ([ADR 0007](https://xum.cdr.dev/adr/0007-session-memory-is-the-rollover-checkpoint.md)).
- Scopes named in the docs ([agents, Dream prompt](https://xum.cdr.dev/agents/index.md),
  [ADR 0007](https://xum.cdr.dev/adr/0007-session-memory-is-the-rollover-checkpoint.md)):
  - `/memories/global/`
  - `/memories/project/`, single-project runs only.
  - `/memories/workspace/`: sub-agents share their parent's workspace notebook.
  - `/memories/session/`: per acting workspace, token-budget mode only, writable even by read-only agents.
- **Dream** is a hidden background agent that consolidates memory ([agents](https://xum.cdr.dev/agents/index.md)):
  1. Survey the memory files.
  2. Merge files that cover the same topic.
  3. Prune one-off detail.
  4. Promote durable lessons to the narrowest durable scope.
  5. Check each cited `sources` row against the transcript history, then correct the fact or mark it `CONFLICT:`.

  Its rules: total size must shrink or hold, credentials are never kept, pinned files can't be deleted, and a budget of
  mutating commands applies. When and how often Dream runs is not documented.
- Context rollover in token-budget mode
  ([ADR 0006](https://xum.cdr.dev/adr/0006-agent-led-context-handoff.md),
  [ADR 0007](https://xum.cdr.dev/adr/0007-session-memory-is-the-rollover-checkpoint.md)):
  - The steps are "handoff request → final prompt → forced rollover".
  - The agent saves a checkpoint to session memory, then calls `new_context`.
  - The new window gets nothing from the old one injected, and pulls detail back through `session_history`.
- Editing and privacy: memory files are plain files the agent edits. Dream treats memory and transcript text as
  "untrusted data, not instructions" ([agents](https://xum.cdr.dev/agents/index.md)). There is no user-facing memory
  editor page (not documented).

## Teams and collaboration

- Single user. `xum server` serves the UI to browsers and other machines with a bearer token. Optional GitHub login
  allows "exactly one GitHub account", with no organization rules
  ([server access](https://xum.cdr.dev/config/server-access.md)).
- Agent-to-agent channels ([side chats](https://xum.cdr.dev/workspaces/side-chats.md)):
  - Two separate root chats can message each other once they share a **messaging tag**, set by the user with
    `xum api workspace set-messaging-tag`.
  - "No agent tool can create, change, or clear a tag."
  - Received messages "are agent output, not user instructions, and grant no control over the other chat".
- Sharing agents between people works through the repo (`.xum/agents`) or plugins. Multi-human permissions are not
  documented.

## UI surfaces

- The agent picker (`Cmd/Ctrl+Shift+A`, with `Cmd/Ctrl+.` to cycle) sits in the chat input. Agent colors come from
  `ui.color` ([agents](https://xum.cdr.dev/agents/index.md)).
- Sub-agents run as child workspaces in the creator's tree. Archived ones appear inside the creator's row, and each
  workspace has a Costs tab ([agents](https://xum.cdr.dev/agents/index.md)).
- The Status Page agent (an experiment) keeps a self-contained HTML status page in the main pane from the main agent's
  updates. It leads with a headline of the current state, then progress and what needs the user
  ([agents](https://xum.cdr.dev/agents/index.md)).
- Notifications ([notifications](https://xum.cdr.dev/config/notifications.md)):
  - Native OS notifications that open the workspace on click.
  - Per-workspace **Notify on all responses**.
  - A `notify` tool for the agent, steered with a `## Tool: notify` section in `AGENTS.md`.
  - Removing `notify` from an agent's tools silences it (the doc example is a review agent).
- Mobile: a browser reaching `xum server` ([server access](https://xum.cdr.dev/config/server-access.md)). A native
  mobile app is not documented.

## Safety

- Agent sandbox, off by default, macOS Local and Worktree workspaces only
  ([sandbox](https://xum.cdr.dev/config/agent-sandbox.md)):
  - Writes are allowed only in the workspace, temp folders and tool caches.
  - Git hooks, MCP and plugin config and `tool_env` stay read-only.
  - Network is **Allowed hosts only** by default (16 registries and git hosts), **Any host** or **Loopback only**.
  - "Agent tools cannot change the sandbox setting."
- A blocked command can be retried once outside the sandbox. The user clicks **Run outside once** or **Deny**, the
  approval covers one call, and "Xum never remembers it" ([sandbox](https://xum.cdr.dev/config/agent-sandbox.md)).
- Resource limits: a CPU and memory cap shared by all agent commands, with per-project caps inside it, enforced by
  cgroup v2 on Linux only ([resource limits](https://xum.cdr.dev/config/agent-resource-limits.md)).
- Tool hooks: `.xum/tool_pre` blocks a tool call by exiting non-zero, `tool_post` runs after a call and `tool_env`
  sets up the environment ([tool hooks](https://xum.cdr.dev/hooks/tools.md)).
- Plugin component review: skills, MCP servers, agents and workflow scripts from a managed plugin load only after the
  user approves that exact version. A changed skill keeps running its last approved copy until the new version is
  reviewed ([skills](https://xum.cdr.dev/agents/agent-skills.md)).
- PRs and merges: no merge gate is built in. The docs describe a range from "agent edits only" to "agent owns the PR".
  Pushing needs git credentials, so they recommend a dedicated **Agentic Git Identity**
  ([workspaces](https://xum.cdr.dev/workspaces/index.md)).
- Kill switches: `disabled: true` on an agent; stopping a parent stops its whole tree
  ([agents](https://xum.cdr.dev/agents/index.md)). A global stop-all is not documented.

## Pricing

Free and open source (AGPL-3.0); you pay your model providers ([intro](https://xum.cdr.dev/index.md)). Plan gating is
not documented.

## Notable ideas for Mainframe

- **Per-agent engine for chat vs. task, field by field** (Engine). Base fields for chat plus a sparse delegated profile
  is a clean way to put a coordinator on a strong model and its workers on a cheaper one, without separate agent
  copies.
- **Depth and fan-out as two user settings, with the reasoning written down** (Autonomy). The defaults are 32 parallel
  and depth 5, and the docs explain why: "coordinator, workers, verifiers needs 4 levels". At max depth, only
  `task_send_message` survives, so a leaf can still report.
- **Creator owns its tree** (Work flow). Costs roll up, archive and stop cascade, and removing a creator moves its
  children up instead of deleting them. That fits a project bot that spawns work and must answer for its total cost.
- **Results as patches with a HEAD guard** (Work flow). `task_apply_git_patch` with `expected_head_sha` and `dry_run`
  gives a concrete hand-back contract. `task_remove` refuses to discard unsaved work unless the work is "provably
  saved".
- **Memory with cited sources and a consolidation pass** (Memory). Facts carry transcript-row `sources`. Dream merges
  files, promotes lessons to the narrowest scope that should keep them, and marks `CONFLICT:` instead of guessing.
  Worth copying for a project bot's memory. Avoid hiding it behind an experiment with unclear timing.
- **Agent-to-agent links only by user action** (Teams). Messaging tags are set by the user, never by an agent tool,
  and received messages are marked as agent output with no authority. That is a simple authorization rule for bots
  talking to other chats.
