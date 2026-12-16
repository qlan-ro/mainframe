# Comparison: bots and persistent agent teammates

This compares the 41 products in this folder (see [README.md](README.md) for the scope and the skipped apps) against
Mainframe's bot design in [OVERVIEW.md](../OVERVIEW.md). Cells are short. Every claim comes from the linked product
file, which carries the source URLs. "—" means the product does not document it.

## Table A: bot, scope, engine, autonomy, work flow

| Product | Bot | Scope | Engine | Autonomy and limits | Work flow and results |
| --- | --- | --- | --- | --- | --- |
| [Synara](synara.md) | Mate (built on a Hub): name, role, mascot, instructions, scope, engine, autonomy, pinned skills | All or chosen projects plus folder globs (`apps/web/**`); out-of-scope edits warn | Per-mate chat model plus optional task model; new mates start on economy model | Starts on its own or Asks first; depth 3, 4 hand-offs/turn, 2 follow-ups; 8 parallel (1–12) | Tasks in own worktrees; one recap per request; **Yes now** card pushes and opens PR |
| [Claude Projects](claude-projects.md) | Classic: project (instructions, knowledge, memory); new: Project coordinator plus cloud threads | Repos, uploaded files, cloud environment; 1,000 files / 2 GB per upload | Anthropic only; separate Coordinator and Threads model plus effort | Threads in auto mode; limits conversational, "isn't a hard cap"; `CLAUDE_CODE_MAX_TURNS` | One cloud thread per task, own branch; PR auto-fix watch; files to Context tab |
| [Glasshouse](glasshouse.md) | none (T3 threads); Friday orchestrator plus per-project leads by convention | Space per project; outlives its lead via `context-rollover` | T3 per-thread Claude/Codex/Cursor; Friday moves threads on rate limit | T3 Approve / Always allow / Decline cards; Linear as approval board; limits — | Thread plus worktree per task; delegation ledger with proof check; `t3-peer` cross-machine |
| [Paperclip](paperclip.md) | AI employee: role, `reportsTo`, adapter, monthly budget, instructions bundle (AGENTS.md, SOUL.md) | Company boundary; strict org tree; low-trust `trustBoundary` project/issue IDs | One adapter per agent (7 local CLIs); per-message model override; account pools | Hire and strategy approvals; tree depth 2; 20 cross-issue writes/run; budget stop at 100% | Issues; 9-step heartbeat with atomic checkout; 3 review rounds, then human |
| [Multica](multica.md) | Agent: instructions, skills, runtime/model, Access, concurrency; built-in coordinator Mika | Workspace; project resources; Access Only me / Workspace / Specific people; no folder scope | One runtime per agent from 31 CLIs; model plus thinking level | Never self-starts; approvals bypassed; 6 runs/agent, 20/daemon; squad 3 rounds, 20 hand-offs/24h | Issue run in own worktree; agents stop at In Review; squad leader delegates |
| [Agent Teams](agent-teams.md) | Team (≤30 agents) with lead; member: role, workflow, provider, model, effort, `mcpPolicy` | One project path per team; `per_project` history; organization tree | Per-member provider mix (Claude, Codex, OpenCode, local); effort, Fast mode | Skip-permissions by default; Do / Ask / Delegate modes; cross-team depth 5, 10 msgs/min | `agent-teams` MCP board; work status plus review state; optional worktree; manual merge |
| [Gas Town](gas-town.md) | Fixed roles: Mayor, Deacon, Witness, Refinery, Polecat, Crew, Dog; agent bead with `role_bead` | Town root; one rig per git repo; bead-prefix routing | Presets (claude, codex, gemini…); `role_agents` per role; `--agent` per sling | GUPP: hooked work runs, no approval; `max_polecats` (-1 uncapped); escalates after 3 failures | bead → convoy → sling → hook; polecat worktree; `gt done` → Refinery merge queue |
| [Fusion](fusion.md) | Durable agent: role, soul, instructions, memory, heartbeat, `reportsTo` manager | Per project; `assignmentPolicy` auto/explicit-only/none; no folder scope | 6 model lanes; per-agent `runtimeConfig` model; task model wins | 3 `permissionPolicy` presets; spawn 5/parent, 20 global; 100 tool calls/heartbeat | Triage→Todo→In Progress→In Review→Done; `fusion/{task-id}` worktree; `delegate_task`/`spawn_agent` |
| [Kandev](kandev.md) | Office agent: name, role, reports-to, max concurrent, monthly budget | Office workspace; agent chat covers up to 500 unfinished assignments | Frontier/Balanced/Economy tier profiles; ~20 CLIs via ACP; per-step agents | Earned autonomy: 20 cards/30 days, 90% unedited; 10 auto/24h | Backlog→Work→Review→Approval→Done; wait on child tasks; hand-off record |
| [Orca](orca.md) | Folder bot: `SOUL.md`, `MEMORY.md`, connectors, automations, items; 24 templates | Machine-bound under `~/.orca/bots`; optional `projectId`; no globs | Claude Code/Codex on own sign-in; per-worker `--agent/--model/--effort` | 4 modes, Full access default; worker depth 4; 2 PR fix attempts | Code goes to worktree workers; Items with needs-you; Run/Task/Dispatch DAG |
| [Happy](happy.md) | Name, picture, folder, one continuous conversation; Chief of Staff admin bot | Own workspace; settings `allowedSecretIds`, `crossWorkspace`, `compute` host/docker | Per-session model/effort, switchable; `round_robin` account pools | Depth 3; 8 concurrent (10 Codex v2); Auto-mode reviewer; subtasks 2 levels | Subtasks in `~/Happy/Workspaces` worktrees; `agent_send` handshake; results to Feed |
| [Happier](happier.md) | none (sessions only); Profiles are named backend configs | Session = one machine, one folder; MCP "Applies to" scopes | One backend per session; "Continue with another Agent"; delegate per backend | 12 spawn-policy switches; permission ceiling; child never above creator | Review/Plan/Delegate runs; `session.spawn_new`, `message.send`, `wait.idle` |
| [Omnara](omnara.md) | Immutable config (`acfg_`) behind profile (`aprf_`): instruction, model, tools, subagents | Org → project → agents; resources need ownership or explicit grant | Bring your own keys, many providers; subagent model override; live config changes | `always_allow`/`ask`/`deny` tools; `max_depth` ≤8 (default 1); `max_subagents` | Subagents of type profile/self; final answer auto-returned; Postgres durable steps |
| [cmux](cmux.md) | Chief: name, avatar, picture; `person.md`, `instructions.md`, `memory.jsonl` | Per user, sees all workspaces; cwd is home; prompt rules, not globs | `chief.harness` claude/codex, model, effort; worker agent per dispatch | Bypass/Auto/Manual; approval card per write; question cards ≤4 items | `chief dispatch` to one-agent workspace or worktree; agent message queue; no polling |
| [Nimbalyst](nimbalyst.md) | Crew member (alpha, off by default): name, role, schedule, notify, budget; 6 templates | Per workspace `nimbalyst-local/crew/`; up to 8 attached folders | Per-member provider/model, default claude-code + sonnet; frozen per chapter | `tokensPerWeek`, `shiftsPerDay` 6; Meta Agent 4 concurrent, 50 children | Shifts in chapter sessions, journal summaries; Meta Agent `spawn_session` reporting modes |
| [PandaCode](pandacode.md) | Bot: name, role, goals, instructions, soul, heartbeat, backup models | Own hidden workspace project per bot; team workers declare file scopes | Per-bot harness/model, ordered backups; Panda Router ONNX picks team models | Bots ask by default, Guard rules; workers full access; sub-workers 1 level; bot hops ≤3 | Architect dispatches scoped workers; completion wakes lead; Council lowest score gates finish |
| [Ghostex](ghostex.md) | GBot: name, title, soul, agent/model, approval, department, isLead, memory | One coordinator per project; GBot own folder on main computer | Per-session agent/model; panel routing rules; account under weekly cap | GBot hand-offs depth 4, 24 per chain, 2 reworks; lead-only delegation | Coordinator start-thread W<n>; reports pushed back; GBot assignments A<n> |
| [MonoCode](monocode.md) | Mono: name, mascot, color, projects, SOUL.md, MEMORY.md, habits, heartbeat | Assigned project list only; soul and memory in app data | Per-Mono harness/model/effort; heartbeat on small model; rotate at 80% context | Starts in Auto mode; heartbeat ≤2 proposals; ≤20 habits; orchestrator ≤4 workers | sessions.start with notifyOnComplete; one grouped completion report; status cards |
| [OpenChamber](openchamber.md) | none persistent; lead session: name, icon/color, brief file | Project and machine where started; brief ≤12,000 chars outside repo | OpenCode providers; models agreed per direction in brief; Jev Auto routing | ≤12 open questions; workflows 8 concurrent, 200 agents; goal auto-turns default 20 | Non-blocking dispatch; child reports done/waiting/needs-decision/failed; lead.publish to Chat |
| [Parallel Code](parallel-code.md) | Project chat: one hidden per-project coordinator, no name or state | Project main checkout; follows only tasks it created or was handed | Fast front desk (Sonnet low) plus Opus high strategist via consult | Tasks confirmed by default, ≤8 cards; 4 concurrent, 12 open; depth 1; no merge | KANBAN.md cards; signal_done result ≤16 KiB; 30-s batched task reports |
| [Xum](xum.md) | Agent definition Markdown: prompt, tool regex policy, ai.model, base inheritance | .xum/agents project, ~/.xum/agents global, built-in; project trust gate | Own harness calls providers; chat and delegated model defaults set separately | Depth max 5; 32 parallel tasks (≤256); `xum run --budget` USD stop | task spawns child workspace; results as git patches; task_await; best-of-N |
| [Agent Deck](agent-deck.md) | Conductor: tmux session plus CLAUDE.md, POLICY.md, LEARNINGS.md, state.json, ORDERS.md | Per profile; one conductor per scope (work, customer, repo) | claude, codex, hermes or pi per conductor; env endpoint overrides; account chain | POLICY.md auto-answers, NEED: escalates; orders ask_first, 6 wakes/day; no depth limit | Launch children with parent link; durable outbox drained at turn boundary |
| [TUIOS](tuios.md) | none; pane is the address; presets set agent, grants, model, effort | Session, pane grants (read, write, mail, fan, respond…), machine | Per-launch agent/model/effort; 1–8 attempts in worktrees, judge agent | Child never wider than parent; chain stops at 8; dispatch cap 3, machine 2 | `tuios delegate --role`; last answer mailed to parent; card stages with verify command |
| [Agent of Empires](agent-of-empires.md) | none (tmux sessions; profiles are settings per context) | MCP access `tree`/`profile`/`full`; repo config cannot set level | 16 CLIs; `default_tool` per project/profile, falls back to Claude Code | Child gets creator's level or lower; any depth; widening needs human prompt | `create_session`, `send_to_parent`, `wait_for`; worktrees plus Docker/Podman/Apple sandboxes |
| [Zeron](zeron.md) | none (chats only: standalone, side, fork) | Spaces = device+folder; child uses parent folder; cross-device children | Any harness per child; switch replays ~80k chars; Cloud: Codex/Claude only | Depth 1; fan-out 1–32/call; 5 awake Cloud machines; humans approve | Background delegation: one batched wake (800 ms), tasks in `delegated-tasks.json` |
| [T3 Code](t3-code.md) | none (threads); delegates, workflow `T3.agent` steps, scheduled tasks | Project folder; multi-repo, 128 external folders; `t3.json` up to 50 actions | Per-thread provider/model; `delegate_task` to other provider, worktree, machine | 4 modes, default Full access; child ≤ parent; workflow pools `limit: 4` | `delegate_task` returns `taskId`, parent woken; workflows checkpoint, retry 5/20/80 min |
| [Traycer](traycer.md) | Bot: name (unique per Task), description, mascot, channels, triggers; agents are durable sessions | Task with workspace folders; agents reach other Tasks and hosts | Per-agent model/effort; `agent-selection-guide.md` routes work; automatic model routing | Full access default or Auto judge; repo `auto-policy.md` only restricts | `traycer agent send --expect-reply`; 24 h cross-host delivery; `traycer-execute` batches tickets |
| [Paseo](paseo.md) | none; Agent profile: provider, model, mode, system prompt, "When to use" notes | Host-wide profiles; workspaces with JSON `metadata`; Hub trigger per daemon+cwd | Any host provider per worker; `/paseo-committee` prefers different families | Tool groups toggle; agents answer permissions; Hub `max_runtime`, `idle_timeout` | `create_agent` subagent notifies on settle; `send_agent_prompt` queue/steer/interrupt |
| [Paradev](paradev.md) | none; coordinator via `paradev:orchestrate` skill; automations; `@Paradev` Slack bot | Git repo project; org Mine/Team automations; per-role org plugins | User's own CLIs and keys; per-launch model/effort overrides | Asks before SSH host or deletes; never merges; 25 triggers/automation | One workspace+branch per worker; checked `SUPERSET_WORKER_DONE`/`BLOCKED` envelope |
| [CodeLayer](codelayer.md) | none; sessions with phase labels; fixed RPI sub-agent roster | Task groups sessions and `.humanlayer/tasks/<slug>/` files; org-shared by default | Per-session `--coding-agent` claude/codelayer/fold/opencode; sub-agents on Sonnet/Haiku | Phase checkpoints; 5 auto-advance flags, off by default; `bypass` confirmed | RPI/PRD/Oneshot/Freeform phases write numbered artifacts; `/rpi:describe-pr` opens PR |
| [CodeNomad](codenomad.md) | none; Mission: objective, notes, playbook, per-role agents/models, coordinator | Per project in OpenCode KV; agents read all project Missions | Agent/Model/Thinking per playbook role; Compare needs 2 models | Subagent depth 1–10; pause after 5 turns without progress; 3 restart resumes | Coordinator declares tasks; sub-missions report up; final report: delivered/remaining/needs decision |
| [bb](bb.md) | none; manager is a long-lived job thread with a saved skill | Project+environment; `~/.bb/AGENTS.md` + `.bb/AGENTS.md` injected into every thread | Per-thread provider; children on other providers; Account Pooler rotates accounts | Owner-only `maxPermissionMode` ceiling; workflows: 4 runs, 8 agents, 100 calls | `bb thread spawn --parent-self`, `wait`, `output`; parent hears only nested children |
| [Alethe](alethe.md) | none; lead agent plus playbook roles (tier, readOnly, workers, gate) | Board per project; worker cwd stays in invoking checkout | Tier→model profile per worker; quota routing, stopAt 95% | Depth 1; asks above 2 workers; per-wave budget; 1 retry | Waves; result.md, outcome.json, diff.patch, STATUS line; lead integrates |
| [Aperant](aperant.md) | none; 25+ built-in agent types (planner, coder, qa_reviewer) | Project plus task spec dir `.auto-claude/specs/` | Vercel AI SDK; model per phase, Balanced = sonnet; account swap | Subagent 100 steps, 3 parallel; QA 50 iterations, recurring×3 escalates | spec→plan→code→QA review→QA fix in worktrees; user merges |
| [Agent Orchestrator](agent-orchestrator.md) | none; roles orchestrator, worker, reviewer: agent, agentConfig, rules | Project: repo, workspace or scratch; standalone workers | 38 harnesses per role; defaults worker codex, orchestrator claude-code | Permissions per role; no caps on workers or depth; explicit merge | Worktree per worker; worker claims PR; reviewer posts inline comments |
| [Maestro](maestro.md) | Named agent: provider, dir, New Session/Nudge message, model, R/W dirs | One working dir per agent; `.maestro/cue.yaml` per project | Per agent, per-tab override; Cue tiers low/medium/high | Cue presets: chain depth 5/10/12, $10/$25/$100 per day | @agent consults and hand-offs; moderated Group Chat; Pianola task DAG |
| [Jean](jean.md) | none; fixed Mr. Robot issue-sweep automation; custom commands | Project; linked projects read-only via `--add-dir` | Per session; Mr. Robot planning and full-access backend slots | Plan/Build/Yolo; Mr. Robot every 30 min, 1 issue, 3 attempts | Worktree per task; forkable sessions; `## Recap`; no delegation |
| [Cloudroom](cloudroom.md) | none (threads only); lead thread spawns subagents | Project thread; cloud sandbox with its own branch | Harness and model per thread/subagent; lead picks if unnamed | No approval prompts; no subagent limits; 2–200 Cloud Loops per plan | `room-cli thread spawn/wait/tell`; lead notified on finish, merges |
| [Cezar](cezar.md) | none; workflow steps pick runner plus optional Markdown skill | Per-user project registry `~/.cezar/config.json` | 11 runner CLIs per step; switch runner/model mid-thread | 4 children in flight, shared budget; maxParallel 2; no auto-merge | `cez task create/report`; worktree per child; file inbox wakes parked tasks |
| [Herdr](herdr.md) | Markdown template: command, description, ready, submit, stop, instructions | Space per repo, tab per task; templates global | Template `command` sets agent and model | Not enforced; no sandbox, depth or fan-out limits | `hc run` helpers report via `hc send`; parent `hc wait --children` |
| [Vibe Kanban](vibe-kanban.md) | none; named agent configurations (DEFAULT, PLAN): flags, append_prompt | Org→project issues on self-hosted cloud; workspaces local | 10+ CLIs, chosen per workspace via agent configuration | Each CLI's own flags; fan-out limits — | Issue→workspace prompt; MCP `start_workspace`; diff review→PR or merge |

## Table B: monitoring, memory, people, UI, safety, pricing

| Product | Monitoring and gates | Memory | Multi-human | UI and mobile | Safety and stop | Pricing |
| --- | --- | --- | --- | --- | --- | --- |
| [Synara](synara.md) | Gated watches: pr-checks, branch-head, url; 4 wakes/day; Hub health ladder | Hub `MEMORY.md`; background capture after 2 quiet min, 3 msgs; SynMate memory global | — (single user) | Mates page, task cards, dock badge; iPhone Mate tab | **Stop all**; merge proof (green checks, red flags), off by default; user-only authority | Free OSS; Synara Alto $9.99/mo or $79.99/yr adds remote, approvals |
| [Claude Projects](claude-projects.md) | Scheduled tasks (cron at most hourly), PR-watch wakes; 100 runs/hour/account | Per-project memory, isolated; `MEMORY.md` files; classic RAG "up to 10x" | Classic: Can view / Can edit (Team/Ent); new projects single-user; Claude Tag | Overview: Ready for review, Waiting on you, Working, Landing; mobile steers threads | Approvals inside threads; Stop, Pause, Archive, org toggle; no merge gate | Free 5 projects; Pro $20, Max $100, Ultra $200; Team $25/$125 seat |
| [Glasshouse](glasshouse.md) | Hourly pulse closes ledger rows; decision sweep thresholds 0.65/0.55/0.45 | Honcho over MCP, max 3 facts/session; daily self-learning skill edits | — (single user) | Home "Needs you" queue, Spaces, Pulse; iPhone Shortcut to Friday | Secrets injected from manager; 8-char key fingerprints; kill switches — | Not sold |
| [Paperclip](paperclip.md) | Timer off by default (300 s); activity gate skips quiet ticks; per-issue task watchdog | `AGENT_HOME` folder synced (2 GiB cap); goal ancestry; opt-in Mem0/Zep/Honcho | Owner/Admin/Operator/Viewer; writes on behalf of responsible user; paired agent permissions | Chat / Tasks / Inbox, org chart, ranked Decisions inbox; responsive web only | Board pause/terminate; secrets redacted, short-lived JWT; no stop-all button | Free MIT, self-hosted; Cloud on waitlist, price — |
| [Multica](multica.md) | Issue wakeups checked by server (~30 s); silent check-ins; autopilots pause at 90% failures | No agent memory; issue context, workspace docs; Codex native memory off | owner/admin/member/guest; squads mix people and agents; private chats | Board with agents as assignees, ⌘J chat, Slack/Telegram bots; iOS app built from source | No sandbox; run-scoped `MULTICA_TOKEN`; never auto-merges; no workspace stop-all | Free 2 members; Pro $15, Business $30 per member/mo; agents unlimited |
| [Agent Teams](agent-teams.md) | Cron schedules (`maxTurns` 50, pause after 3 failures); fingerprinted work-sync nudges | None; task comments; team rules restored after compaction | — (single local user) | 5-lane kanban, live graph, Attention page; Slack/Telegram webhooks; mobile — | Review flow `human_approval`/`lead_then_human`; budget `stop_team`; no global stop-all | Free (AGPL-3.0); provider usage billed by the provider |
| [Gas Town](gas-town.md) | Daemon 3-min heartbeat → Boot → Deacon patrol; plugin gates: cooldown, cron, condition | `gt remember` in Dolt, town-wide, injected at prime; `gt seance` | One Overseer per town; Wasteland federation; Team Server sold separately | tmux sessions, `gt feed` TUI, web dashboard :8080; mobile — | `dangerous-command-guard`; Refinery verification gate; `gt estop` freezes, `gt down` | Free MIT; Beads Team Server early access, no prices |
| [Fusion](fusion.md) | Heartbeat ≥5 min; 5 trigger types; `skipHeartbeatWhenIdle` | Agent/project scopes; `MEMORY.md`, `DREAMS.md`, daily notes; 4h self-improve | — (single daemon token, no accounts) | Agents roster, org chart, Mailbox with Approvals; iOS/Android apps | Recorded human confirmation for merges; `globalPause`/`enginePaused`; token budgets | — (MIT; provider costs separate) |
| [Kandev](kandev.md) | Coordinator heartbeat cron `*/5`, coalesce, catch-up max 25 | Per-agent Memory page; daily Shadow dream proposals; Config Sync from Git | Org units; owner/maintainer/collaborator/viewer; agent plus person assignee | Office sidebar: Inbox, Org, Costs; mobile web; Telegram/Slack channels | Pause workspace with reason; $50/day default ceiling; budget Pause/Block | — (AGPL, self-hosted) |
| [Orca](orca.md) | Cron/RRULE automations; `--precheck` skips model; `watch-pr` 2h; look-around 4h | `MEMORY.md` index (200 lines) + `memory/<topic>.md`; nightly tidy-up with Undo | Who can ask per connector; share up to 50; own Home Chat each | Bots sidebar with nested workers; Needs you; mobile approvals, memory edits | Enable bots off switch; Keep only me; enforced read-only look-around; no merge gate | Free MIT; Orca Cloud relay unpriced |
| [Happy](happy.md) | Durable `wait`/`wait_until` ~24h; `schedule_message`; no model-free gates | One kept conversation + folder; Cloud handbook; memory graph experiment | Team server: equal authority; Cloud: owners/members, 64 groups, ~20 permissions | Sidebar Tasks/Bots, Feed, Inbox; encrypted mobile: answer, stop, switch model | Auto reviewer fails closed; protected `AGENTS.md`; Cloud deny policies; `TaskStop` | Free MIT; voice 20 free min/30 days; Cloud unpriced |
| [Happier](happier.md) | Scheduled sessions and session automations, interval or cron; `session.wait.idle` | Opt-in machine-local memory search, Light/Deep; no shared memory | Share View only/Can edit/Can manage; public links; Teams $10/person | Agents tab LAUNCH/ACTIVE/RECENT; global Inbox; push Allow/Deny | Durable approval requests; per-surface Ask first; agents can't answer prompts | Features free; Cloud Free/Lite $2.99/Plus $6.99; Teams $10/seat after 3 |
| [Omnara](omnara.md) | Cron triggers; `scheduled_for` self-input; GitHub PR and mention triggers | Project memory stores `/memory/<name>`, read or read_write; no history | Org owner/admin/member; project admin/developer/operator/viewer | Dashboard interaction cards; Slack/Discord threads; mobile — | USD budgets day/week/month/lifetime stop model calls; no stop-all | $0 platform; machines $0.0414/GiB-hour; 5% credit fee |
| [cmux](cmux.md) | Model-free `automations.json` rules: notify/rpc/run/webhook; one pending one-shot wake | `memory.jsonl` facts ≤1,000 bytes, 16 KiB block; Undo row; credentials refused | Team contacts; group chats with people and Chiefs; per-user read cursor | Messages-style Home; notification rings; iOS beta mirror | Approval cards answerable only in Home; `agentMessages` off switch; no stop-all | Free app; credits (1 = $1) for cmux models, Cloud |
| [Nimbalyst](nimbalyst.md) | Crew triggers; 10-min wake coalescing; quiet hours; `schedule_wakeup` 60s–7d | Wiki with decision marks, capture/recall; crew `notes.md`, `journal.md` | Owner/Admin/Member orgs; shared trackers and wiki; feedback requests | Crew roster statuses; note/flag/page alert levels; iOS Live Activity | Explicit project trust; crew can't push/publish; `allPaused` crew pause | Local app free; Teams free in beta, paid later |
| [PandaCode](pandacode.md) | Schedules once/interval/daily/weekdays; heartbeat up to 7 days; 20-min silence watchdog | bot_memories ≤500, newest 200 in brief; team notes blackboard | Single user; channel senders paired by 4-digit code | Bots sidebar, settings tabs; phone manages bots with full grant | Rule-based Guard, risky actions always ask; /stop, Pause, team Stop | Free, open source; bring own CLI subscriptions |
| [Ghostex](ghostex.md) | Routines ≤24/day; model-free precheck: mail, calendar, url, files, command, connector | MEMORY.md first 200 lines; auto-capture ≤3 notes; undo journal | Collab chat links (Ask me/Send/View only); Convex team backend | Crown coordinator, Inbox/Work panel, GBots space; phone approves after QR pairing | Hard-limit switches (push, merge, public post); GBot pausedAt; no stop-all | Free MIT; Cloud Boxes billed to user's provider |
| [MonoCode](monocode.md) | Habits hourly/daily/weekdays/weekly; heartbeat skipped on empty digest; backoff to 4h | MEMORY.md 200 lines/24 KB, dated facts, archive overflow, secret redaction | Single user; no Mono-to-Mono messaging | Project rail Monos, overview tabs, menu-bar floating chat; phone chats/edits Monos | Per-session capability token; hash-checked soul; stop reply; no stop-all | Free MIT; own CLI subscriptions |
| [OpenChamber](openchamber.md) | Script Wait gate without model; "Run only if" shell gate; 3-h strategic review | Agent memory (off by default) ≤200 project/60 global entries; notes/todos/plans | Single user; teammate pages by link and PIN, one answer each | Lead Chat/Activity, Overview with Needs you; phone starts and answers leads | Safety net holds risky actions; enterprise policy file; per-tool toggles, no stop-all | Free, open source; Jev needs provider key or Zen promo |
| [Parallel Code](parallel-code.md) | Preset schedules; "Close if nothing changed" skips model; Babysit CI failures | User-accepted agent proposals; 8 KB injected; cited-code staleness check; Library | Single user; sharing is a non-goal | Project chat beside Plan board, Threads page; phone pinned chat ≤4000 chars | Only user merges; reports marked not instructions; Stop messages, Take back | Free MIT, no paid tier |
| [Xum](xum.md) | heartbeat tool idle/interval with whenBusy; /goal continuation; no model-free gate | /memories global/project/workspace/session; Dream consolidates (experiment) | Single user; one GitHub login; messaging tags between root chats | Agent picker, child workspace tree with Costs tab; mobile via browser | macOS sandbox (off by default) with allowed hosts; tool_pre hooks; parent stop stops tree | Free AGPL-3.0; pay model providers |
| [Agent Deck](agent-deck.md) | 15-min heartbeat only if child waits; no-token order checks each minute; watchers | LEARNINGS.md, state.json, task-log.md plain files; shared base AGENTS.md | Single user; scoped assistant tokens read/send/approve/launch; read-only web | TUI list; Telegram/Slack/Discord/Mattermost bridges; web phone layout | Order turns cannot approve or edit orders; teardown --all; orders pause | Free MIT |
| [TUIOS](tuios.md) | Hook/OSC 7501 states, stall timer; mail wakes after 5 s; no schedules | — (only an away recap after 10 min) | Multi-client SSH attach, no accounts or roles; cross-machine mail ≤32 unread | Parent rail headline, Inbox with Needs you on top; ntfy/Pushover/Web Push | Untrusted-fenced mail, loop and rate guards; agents.enabled off; Ctrl+X pauses dispatch | Free MIT |
| [Agent of Empires](agent-of-empires.md) | Suggestions refresh every 5 min to 2 h; auto start off, cap 3/refresh | — | CityHall v0.1: OIDC SSO, permission-key roles, one workspace container per user | TUI, web PWA, ACP Structured view, QR phone pairing, push | Sessions never approve themselves; hold-to-confirm destructive actions; no merge gate | Free, MIT, including CityHall |
| [Zeron](zeron.md) | Status lease every 10 s, stale after 45 s; no schedules or watches | — (injects ~150-token rules block) | Device sync per account; multiple humans — | Lanes card; Subagents tray with Allow/Deny/Stop; iOS/Android follow and drive | `peer: true` needed for other chats; parent Stop cascades | Free, MIT; Cloud credits by machine size, price — |
| [T3 Code](t3-code.md) | Schedules, webhooks (HMAC, 120 s coalesce, 60/min), quiet runs, PR watch | — (16,000-token handoff cap; workflow `store`) | Single owner; 24 h guest links with Send/Dismiss | Right-panel subagent tab; iOS/Android push, Live Activities, widget | Managed policy caps modes; parent Stop cascades; no merge gate | Free, MIT; bring your own subscriptions |
| [Traycer](traycer.md) | Bot triggers: Slack, GitHub, Linear, Sentry, PagerDuty, webhook; cron via CLI | Task artifacts with comments and versions; memory feature — | Owner/Editor; Share my agents (view/clone only); team Admin/Member credit pool | Bots panel, Agent office, 4 notification severities; mobile via relay | Never allow always asks; message only own agents; `--cascade` stop, Stop all | Free; Sync $20/user/mo; $1 credits, Traycer provider +20% |
| [Paseo](paseo.md) | Cron schedules, heartbeats, PR watch; Hub triggers filtered by `from_users`, labels | — (profile notes, workspace metadata, `${{ paseo.context }}`) | Daemon permissions such as `hub.execute`; Hub org owner/admin/member | Subagents track; Hub dashboard; iOS/Android push filtered by daemon | Grants only authority already held; Hub doesn't sandbox; no merge gate or stop-all | Free; hosted Hub Free 50 runs/mo, Pro $15/seat/mo |
| [Paradev](paradev.md) | RRULE schedules; GitHub/Slack/Linear/Sentry events; people filter; no outcome tracking | — (org plugins; Pages storage `slot`/`private`/`shared`) | Org owner/admin/member; shared hosts; Pages comments go to listening agents | Board view, 7-day Automations health; mobile (Pro) merges PRs | Relay needs a typed phrase; Slack `!stop` doesn't stop agents; no stop-all | Free; Pro $20, Team $60, Ultra $200/user/mo |
| [CodeLayer](codelayer.md) | `humanlayer automation run` in CI/cron, 2 min inactivity shutdown; Linear states | Task artifacts synced (10 MB cap); Context Shards injected at first launch | Shared tasks; multiplayer sessions with `<message from>`; public review links | Same UI on desktop/web/phone; notification bell; Slack event posts | Daemon has the user's access; session fails after ~2 min silence; no stop-all | Starter free (3 users, 200 sessions); Pro $100/user/mo; cloud shutting down |
| [CodeNomad](codenomad.md) | Cron and repo/branch/file events; `if` gate; 15-min poll | Opt-in memory: About you 60, Project 200 entries; injection guard | Paired devices via 7-day invites, max 32; no roles | Missions tab, status colours, interruption dock; Android APK, iOS IPA | No push or PR unless Notes ask; Pause/Interrupt/Stop cascade; no rollback | Free, MIT; sponsor page |
| [bb](bb.md) | Cron automations into one thread; `--script-file` gate without model; pauses after 3 failures | AGENTS.md files and skills, saved on request | — (single server; owner session only) | Nested sidebar threads, context card; child push only when input needed; iOS/Android | PR gates are prompt rules only; per-thread stop, Stop workflow, concurrency `0` | Free, MIT; bring your own subscriptions |
| [Alethe](alethe.md) | Hook checks every 15 min or $5 spend; no schedules | Up to 8 standing rules; run folders cleaned after 14 days | — (single user) | Orchestration board cards; LAN Remote Control web view via QR | Workers denied sudo, rm, git push/commit; `/alethe stop` | Free; AGPL app, MIT skill |
| [Aperant](aperant.md) | No schedules; PR review skips already-seen commits | libSQL memory: 8 types, 4 scopes; promotion gates design-only | Repo single-user; site claims team workspaces, RBAC, SSO | Kanban, 12 agent terminals; mobile only claimed on site | OS sandbox, project fs, command allowlist; PAUSE file | Free AGPL; site waitlist, Pro/Team/Enterprise unpriced |
| [Agent Orchestrator](agent-orchestrator.md) | Lifecycle events, signature-deduped; cron/RRULE automations; HMAC webhooks | Per-role rules files ≤16 KB; no agent memory | Single user locally; Enterprise cloud collaboration, SSO | Board Building/Validating/In review/Ready; phone pairing, push | Merge needs `--expected-head-sha`; Revoke all devices; no stop-all | Local free; Starter $20, Pro $40/mo, Enterprise custom |
| [Maestro](maestro.md) | Cue triggers: heartbeat, schedule, file, GitHub, presence; filter/command gates | Per-agent History synopses; Director's Notes; Recall search | Federation: several conductors drive one hosted agent | Left Bar status dots; Pianola dashboard; phone web via QR/tunnel | 4 Cue rule tiers; approvals expire 15 min; Cue Enabled toggle | Free, AGPL-3.0; no paid plan |
| [Jean](jean.md) | Mr. Robot only: interval scan, active hours 20:00–08:00 | None; linked repos' AGENTS.md; `jean.json` prompt layer | — (single user; shared `jean.json` only) | Inbox; Mr. Robot panel; mobile UI from every server | Linked projects read-only; Yolo needs Auto-approve; Pause switch | Free, Apache 2.0 |
| [Cloudroom](cloudroom.md) | Loops: cron/webhook; check script ≤100 s gates agent; 3 fails pause | — (thread history, repo `skills/`) | Team $100/seat, 2–50; take over each other's cloud threads | Subagents nested under lead; side chat; mobile — | Per-automation secrets; `--allow-mac` toggle; non-admin Linux user | Free + 1,000 credits; Pro $50, Super $150, Ultra $500/mo |
| [Cezar](cezar.md) | Automations on schedule or GitHub/Jira/Linear events; gates — | Skills only; shared team skills repo | — (single htpasswd login) | Web cockpit: dashboard, task tree, Graph, Usage & cost; phone-responsive | `CEZ_REVIEW_GATE`: Accept/Send back/Draft PR; `memoryLimitMb` pause | $0 MIT; Cloud/Enterprise unpublished |
| [Herdr](herdr.md) | OSC 7501 states working/blocked/idle/done; no schedules | — | Single user, several machines; no account | Sidebar by machine; mobile Inbox ranked needs you/done/working/idle | OS account is trust boundary; no merge gate or stop-all | Free, Apache 2.0, including mobile |
| [Vibe Kanban](vibe-kanban.md) | — | — (append_prompt, setup scripts only) | Admin/Member roles; email invites expire after 7 days; assignees | Kanban To do/In progress/In review/Done; diff review, browser preview | — (human diff review before PR or merge) | Free OSS; paid cloud ended at shutdown |

## What Mainframe's design is missing

Each gap names what [OVERVIEW.md](../OVERVIEW.md) says today, which products cover it and how, and a recommended
default. Details and source links are in the product files.

**1. Hard delegation limits.** The overview has three delegation modes but no numbers. Every mature product enforces
limits in code. [Synara](../synara-bots.md) allows chains 3 mates deep with no revisits, 4 hand-offs per turn, 8 parallel
tasks and 2 unprompted follow-ups per request. [Ghostex](ghostex.md) allows depth 4, 24 hand-offs per chain and 2 reworks.
[Paperclip](paperclip.md) flattens agent task trees at two levels, refuses `delegation_cycle` and escalates after 3
change-request rounds. [Multica](multica.md) caps 3 rounds between the same pair and 20 hand-offs a day. [Omnara](omnara.md)
copies `max_depth` (default 1) into every child, and children cannot raise it. [Claude Projects](claude-projects.md) is
the warning: "run at most two threads" is saved as memory and "isn't a hard cap".
*Default:* enforce in the daemon. Depth 2 (coordinator → specialist → task), no revisits, 4 hand-offs per turn,
2 follow-up steps without a new member message, 4 parallel tasks per member. Show the limits in settings.

**2. Permission ceiling for delegated work.** The overview says automatic delegation stays "within the member's
permissions", but not how. [T3 Code](t3-code.md), [TUIOS](tuios.md), [Zeron](zeron.md), [Happy](happy.md) and
[Happier](happier.md) never let a child run in a wider mode than its parent. Synara and Claude Projects keep approvals in
the thread that asked; the coordinator has "no approval tool". Avoid [Traycer](traycer.md) and [Orca](orca.md), whose
new agents default to full access, and [Nimbalyst](nimbalyst.md), where a coordinator can answer a child's prompt.
*Default:* a child gets at most its parent's mode. Only a human answers tool approvals, wherever the request shows.

**3. What counts as authorization.** The overview does not say. Synara, Claude Projects, [Happy](happy.md) and
[xum](xum.md) treat only the member's own message as authority. Text from bots, task results, memory, trackers and
scheduled prompts is data. In [Agent Deck](agent-deck.md) and Claude's scheduled tasks, a turn started by a trigger
cannot approve anything or edit schedules.
*Default:* copy Synara's rule verbatim and put a provenance label on every section of the bot's context
([Synara](synara.md), context packet).

**4. Result contract and acceptance.** The overview says a result "returns to the coordinator like any delegated task
result". Others separate "the agent says it finished" from "the work is accepted". [Synara](synara.md) moves a finished
task to `review`, and `done` needs evidence classed `observed`, `reported` or `user-confirmed`. In
[Paperclip](paperclip.md) the runtime, not the agent, owns done. [Agent Teams](agent-teams.md) splits `completed` from
`approved`. [OpenChamber](openchamber.md) and [Paradev](paradev.md) require a status envelope (`done`, `waiting` with what
it waits on, `needs-decision`, `failed`). [Glasshouse](glasshouse.md) records a proof per hand-off that a check closes.
*Default:* delegated work returns a fixed envelope (status, summary, branch/PR, checks, blockers). A task is accepted
only by the member or by a check that passes.

**5. Wake and recap rules.** Nothing in the overview says when the coordinator wakes or how many messages the member
gets. Mature products wake the parent once per settled batch and never poll: [Zeron](zeron.md) batches 800 ms,
[Parallel Code](parallel-code.md) 30 s and [Nimbalyst](nimbalyst.md) 10 minutes. Synara uses a durable inbox that
coalesces events while the coordinator is busy, a `SILENT` answer for quiet check-ins, one recap per request, and a
Synara-written fallback recap if the model stays silent twice. A stopped task gets no recap.
*Default:* durable per-bot inbox, one wake per settled batch, one recap per member request, silent check-ins hidden.

**6. Watches and schedules with model-free gates.** The overview has none. The good designs keep heartbeats off and
wake on events, with a code check before any model call. [Paperclip](paperclip.md) turns the heartbeat off by default
and skips routines without new activity. Synara has built-in gates (`pr-checks`, `branch-head`, `url`) and 4 wakes a day.
[Agent Deck](agent-deck.md) diffs a shell check with a daily cap of 6, active hours and expiry.
[Cloudroom](cloudroom.md) and [bb](bb.md) skip the run when a script prints nothing, and pause after 3 failures.
*Default:* event wakes plus built-in gates (PR checks, branch head, tracker item), a daily wake cap, and auto-pause after
3 failures. A watch in a shared project names the member it acts for.

**7. Stalls and failures.** The overview covers a sleeping Mac but not a stuck agent. [Synara](synara.md) runs a server
health ladder: a lost session after 90 s, a re-send if a task never starts within 3 min, a nudge after 10 quiet
minutes, then **Waiting on you** after 2 recoveries. [OpenChamber](openchamber.md) checks in with the child before
waking the lead. [Zeron](zeron.md) reports a sleeping device as `unreachable`, not failed.
*Default:* adopt Synara's ladder. Never nudge or interrupt turns the member sent.

**8. Stop, pause and kill switches.** The overview has none. Products offer **Stop all** ([Synara](../synara-bots.md)),
`gt estop`, which freezes everything except the coordinator ([Gas Town](gas-town.md)), project **Pause** / **Archive**
([Claude Projects](claude-projects.md)), and pause-versus-off, where pause keeps queued wakes and off drops them
([Kandev](kandev.md)).
*Default:* Stop on each task and bot, Stop all per member, Pause project (stops new work and wakes, lets running work
settle). A stopped task is never reported as finished.

**9. Memory capture rules.** The overview says memory is private and editable, not when it is written, by whom, or with
what limits. [cmux](cmux.md) saves at once and shows "Chief will remember: … Undo", with a 1,000-byte cap per fact and a
credential filter. [Glasshouse](glasshouse.md) saves at most three facts per session and [Ghostex](ghostex.md) three per
finished task. Synara keeps a note only if it quotes the member's words. [xum](xum.md) cites each fact's source and marks
contradictions `CONFLICT:`. [MonoCode](monocode.md) gives entries `until` dates and an archive order.
*Default:* inline "will remember … Undo", the source on every entry, a per-session cap of 3, a credential filter,
optional expiry, and an explicit tidy pass.

**10. Coordinator context rollover.** The overview promises one continuous conversation per member, which will outgrow
any context window. [Nimbalyst](nimbalyst.md) rolls a "chapter" at 70% context or 7 days and restarts from notes.
[Parallel Code](parallel-code.md) rebuilds the coordinator from a handover note of at most 1,500 characters.
[Glasshouse](glasshouse.md) keeps files, PRs and child threads in the Space while a fresh lead takes over.
*Default:* Project Home stays one visible thread, built from chapters behind the scenes. Each chapter starts from
memory, decisions and open tasks.

**11. Coordinator role discipline.** The overview says the coordinator "handles everyday project questions" but not
whether it does the work itself. [Synara](synara.md)'s playbook opens "You direct work; threads do the work".
[Ghostex](ghostex.md), [Gas Town](gas-town.md), [Fusion](fusion.md) and [cmux](cmux.md) also forbid coordinators from
coding. [Agent Teams](agent-teams.md) lets the member pick Do, Ask or Delegate on each message.
*Default:* see decision 1.

**12. Bot definition versions and editing.** The overview lets owners edit shared bots, with no versioning. In
[Omnara](omnara.md) configs are immutable versions, so edits affect only new runs. [Nimbalyst](nimbalyst.md) shows "edit
applies next chapter". [Multica](multica.md) layers user notes over a product-owned prompt that improves with releases.
[Jean](jean.md) does not let repo-shared definitions choose an engine or permission mode.
[Agent Orchestrator](agent-orchestrator.md) reads reviewer rules from the default branch, so a PR cannot rewrite them.
*Default:* versioned definitions, where a running session keeps its version. Default coordination instructions are
product-owned, with member text layered on top. A definition never carries a permission mode.

**13. Engine per chat and per task.** The overview stores one provider and model per member per bot.
[Synara](../synara-bots.md), [xum](xum.md) and [Claude Projects](claude-projects.md) use separate chat and task engines.
[Kandev](kandev.md) uses tiers (Frontier, Balanced, Economy). [CodeLayer](codelayer.md) runs research children on a
cheaper model. [Glasshouse](glasshouse.md) and [Alethe](alethe.md) switch provider when a usage limit hits.
*Default:* per member, a chat engine and a task engine for each bot. On a usage limit, pause and ask; never switch the
billing route silently.

**14. Who a run acts for.** The overview applies the requester's access, but scheduled and automatic runs have no
requester. [Paperclip](paperclip.md) gives every bot write a responsible user and routines a default one.
[Multica](multica.md) re-checks access before each run and follows the human through delegation chains.
[Happy](happy.md) stamps every turn with the one person it acts for; a turn written by two people changes shared content
only if both could. [Orca](orca.md) writes "asked by X via bot" on external writes.
*Default:* every session, task and watch records the member it acts for. Access is re-checked when each run starts.

**15. Reach over other chats.** The overview has only `delegate_task`. [Agent of Empires](agent-of-empires.md) has
`tree` / `profile` / `full` reach, inherited downward and raised only on the human's grant. [Zeron](zeron.md) leaves a
bot's own children free; touching any other chat needs `peer: true`. In [xum](xum.md), only the user can link two chats.
In [Paperclip](paperclip.md), both bots must allow an interaction. Synara lets user-initiated turns steer other chats
and asks first for automated turns.
*Default:* a bot drives only sessions it started. Reading other sessions follows the member's access. Writing to any
other session asks first.

**16. Attention model and notifications.** The overview plans a Bots page but no "what needs me" view. Claude Projects
groups threads as **Ready for review / Waiting on you / Working / Landing / Idle / Resolved**. [Glasshouse](glasshouse.md)
opens on a **Needs you** queue with stable card IDs. [Orca](orca.md) asks in one line under 140 characters, with a
recommended reply. [Agent Deck](agent-deck.md) and [Nimbalyst](nimbalyst.md) tier alerts (`note` / `flag` / `page`,
quiet hours). [bb](bb.md) notifies for child threads only when they need input.
*Default:* one Needs-you list per member across bots, lanes on Project Home, and child tasks that notify only when
blocked.

**17. Budgets.** The overview leaves "spending limits" open. [Nimbalyst](nimbalyst.md) has `tokensPerWeek` and
`shiftsPerDay` per bot. [Cezar](cezar.md) carves child budgets from the parent's, with 4 in flight.
[Omnara](omnara.md) bounds overshoot to one call per running agent. [Kandev](kandev.md) earns automatic mode after at
least 20 decided cards, 90% of them approved unedited, then caps it at 10 automatic actions a day.
*Default:* a per-member weekly budget per bot, checked at task start. Automatic mode is capped per day.

**18. Push and merge.** The overview never says whether a bot may push or merge. Synara asks **Open a pull request?**
and **Merge PR #N?** on cards and never takes a chat reply as consent. Its merge proof needs green checks on the
current head. [Agent Orchestrator](agent-orchestrator.md) and [xum](xum.md) bind merges and patches to an expected head
SHA.
*Default:* push and merge only from a member's press on a card bound to the head SHA.

**19. Creating bots.** The overview has only **New bot**. Synara offers templates, suggests mates when a project is
added, and lets a mate propose "Save … as a mate?". [Multica](multica.md)'s coordinator must show a preview and get
confirmation. In [Fusion](fusion.md), a bot may create or edit only bots below it in the org chart.
*Default:* templates plus coordinator proposals. A bot exists only after the member presses Create.

**20. Idempotent dispatch.** The overview's reconnect checks need this. Synara freezes a `taskKey` with the source
message IDs. [Paseo](paseo.md) reuses the run ID and reports "outcome unknown" instead of resending. [Orca](orca.md)
sends `worker_done` once with a `dispatchId`.
*Default:* every delegation carries a stable key, so retries after a crash or reconnect reuse the same task.

## Decisions the owner needs to make

1. **Does the coordinator do work itself?** (a) It routes only, like Synara and Ghostex. (b) It answers small things and
   delegates the rest. (c) The member picks Do, Ask or Delegate on each message, like Agent Teams. *Recommend (b) with
   (c)'s Delegate override.* Answers and lookups stay inline; any file change becomes a task.
2. **Delegation limits.** Accept the gap 1 defaults (depth 2, 4 hand-offs per turn, 2 follow-up steps, 4 parallel per
   member), or pick other numbers. *Recommend the defaults, enforced in the daemon.*
3. **Shared bot, private or shared conversation.** (a) Each member has a private thread, as in the overview, Paperclip,
   Orca and Multica. (b) One thread per project, like Claude Tag channels and Happy's team server. *Recommend (a); it is
   already confirmed. Re-confirm it now that (b) is a real alternative.*
4. **Memory capture.** (a) The bot saves at once with inline Undo, like cmux. (b) A background review saves quoted
   member words, like Synara. (c) Save only when asked, like Claude Projects. *Recommend (a) with gap 9's caps.*
5. **Watches and schedules in the first version.** (a) None. (b) Personal watches with built-in gates. (c) Project
   routines too, with a named responsible member. *Recommend (b), and (c) once collaboration ships.*
6. **Where bot definitions live.** (a) App or Cloud storage, like Synara and Paperclip. (b) Files in the repo, like xum,
   Herdr and Nimbalyst. *Recommend (a), with import and export. A repo file may never set the engine or permission mode.*
7. **Coordinator rollover.** (a) Automatic chapters. (b) A manual **Restart coordinator**. *Recommend (a) at about 70%
   context, with (b) also available.*
8. **Push and merge authority.** (a) Never from a bot. (b) Only through a card bound to the head SHA. *Recommend (b).*
9. **Engine per bot.** (a) One model per member per bot. (b) Separate chat and task engines. (c) Tiers instead of
   models. *Recommend (b); tiers can come later.*
10. **Account and plan gating.** Synara puts mates behind a paid plan, and Claude puts new projects behind paid plans.
    *Recommend local bots without an account, in line with the confirmed optional-account rule.* Gate only Cloud
    project bots and remote workers.
