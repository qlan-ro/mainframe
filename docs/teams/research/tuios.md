# TUIOS

TUIOS is an open-source (MIT) terminal window manager that combines a tmux-like multiplexer (tiling, daemon-backed
sessions, remote machines) with tracking and control of coding agents through one Inbox
([site](https://tuios.dev/), [repo](https://github.com/Gaurav-Gosain/tuios)). It runs in a terminal, with `tuios-web` for
browsers and push notifications for phones. Agents have no persistent identity, but TUIOS has a full crew model: a lead
agent starts workers with `tuios delegate` or presets, workers report by mail, a task board dispatches cards to free
agents, and per-pane **grants** limit what each agent may do.

Sources:
- [Agent Messaging](https://tuios.dev/docs/agent-messaging) (mail, delegate, leading a crew, safety, limits)
- [Task Boards](https://tuios.dev/docs/task-boards) (cards, stages, verify, dispatch)
- [Starting an Agent](https://tuios.dev/docs/new-agent) (fields, attempts, presets)
- [Configuration: Agents](https://tuios.dev/docs/configuration/agents) (depth cap, risk rules, recap, notifications)
- [Permissions](https://tuios.dev/docs/configuration/permissions) (grants)
- [Inbox and Review](https://tuios.dev/docs/agent-inbox), [Agents](https://tuios.dev/docs/agents)
- Blog: [Handing a task to a child agent](https://tuios.dev/blog/handing-a-task-to-a-child-agent),
  [Nine gaps from leading a crew of agents](https://tuios.dev/blog/nine-gaps-from-leading-a-crew-of-agents)

## What a bot is

There is no saved bot entity. "An agent's address is its pane. There is no separate agent namespace"
([messaging](https://tuios.dev/docs/agent-messaging)). The closest thing to a bot definition is a **preset** in
`config.toml` (`[agents.presets.<name>]`) with fields `agent`, `cwd`, `args`, `add_dirs`, `grants`, `model`, `effort`,
`permission_mode`, `env`, `after_ready` (keys typed once the agent is ready) and `ready_timeout`
([new agent](https://tuios.dev/docs/new-agent), [config](https://tuios.dev/docs/configuration/agents)). Started with
`tuios start-agent --preset worker --name w3 --print-id`. Presets have no instructions or memory fields.

A delegated child gets a `--role`: `implementation`, `research`, `review`, `design`, `test` or `general`. The role names
the child's window, shows in `list-agents`, and `research`/`review` get only the `read` grant
([messaging](https://tuios.dev/docs/agent-messaging#delegate)). A "lead" is any agent that follows the skill topic
printed by `tuios --skill lead` ([messaging](https://tuios.dev/docs/agent-messaging)).

## Scope

Scope is the session, the pane's grants and the machine. A task board is "a project's cards (`--project`) or a session's
own cards" ([task boards](https://tuios.dev/docs/task-boards)). Grants per pane: `read`, `write`, `mail`, `fan` (start
agents), `respond` (answer prompts for the person), `files`, `task` and `admin`; `[agents.permissions] mode = "strict"`
gives every pane `read`, `write`, `fan` by default, and `admin` never includes `respond`
([permissions](https://tuios.dev/docs/configuration/permissions)). No folder-glob scope.

## Engine

Per launch: agent (Claude Code, Codex, opencode and others), `--model`, `--effort`, `--permission-mode`, taken from the
`[launch]` table of the agent's manifest ([new agent](https://tuios.dev/docs/new-agent)). The New agent sheet allows 1 to
8 attempts, each in its own worktree, and `v` gives each attempt a different agent to compare Claude Code and Codex on one
task; `j` asks a judge agent and `k` keeps one (same source). No cost tiers.

## Autonomy and approval

- **Child never wider than parent**: a child gets no grant the parent does not hold, and the daemon reads the parent's
  permission mode from its process, ranks modes on one scale for Claude Code, Codex, Copilot and Gemini CLI, and refuses
  a wider child ([blog](https://tuios.dev/blog/handing-a-task-to-a-child-agent)).
- **Questions go up, approvals stay with you**: a child's question goes to the parent by mail; the Inbox holds it for 10
  minutes as "With the parent agent" without alerting, then alerts. An approval "is the person's alone. No pane, whatever
  its grants, may type into it" ([messaging](https://tuios.dev/docs/agent-messaging)).
  `[agents.mail] questions_to_parent = false` sends all questions straight to the person.
- **Depth**: `[agents] max_depth` (default 0, no cap); "A chain still stops at 8 agents"; a shell pane counts, so an agent
  cannot reset the count by opening a shell ([config](https://tuios.dev/docs/configuration/agents)).
- **Fan-out**: dispatch `cap` (default 3) and `--machine-cap` (default 2) ([task boards](https://tuios.dev/docs/task-boards)).
- **Risk rules**: `[[agents.approvals.risk.rule]]` with `name`, `tools`, RE2 `pattern`; a risky allow needs an explicit
  confirm, and `panes_may_allow = false` means only the person can allow one
  ([config](https://tuios.dev/docs/configuration/agents)).
- Loosening config waits for `tuios config apply` from outside tuios, "because a process in a pane can write
  config.toml" (same source).

## Work flow

`tuios delegate --role review '...'` starts a child, links it to the parent, types the task once the child is at its
prompt, and returns at once so the parent ends its turn. When the child is done the daemon reads its last answer from the
transcript and mails it to the parent; one wake line counts several finished children (`Child agents finished: 2 done.`).
`--wait 5m` (at most 10 minutes) blocks instead; a timeout does not stop the child. `--isolation worktree` runs the child
in a new worktree from the parent's commit, without the parent's uncommitted changes
([blog](https://tuios.dev/blog/handing-a-task-to-a-child-agent), [messaging](https://tuios.dev/docs/agent-messaging)).
If a child never reaches its prompt, nothing is typed and the pane is kept for inspection (same blog).

Task cards move through `todo`, `plan`, `doing`, `verify`, `review`, `shipped`, `done`. `tuios task claim --next` takes
the oldest unheld, unblocked card; a card added with `--ask-first` waits for a person. A verify command (the person's;
"a pane cannot set it") runs in the agent's worktree with a 600 s default timeout; a fail sends the card back to `todo`
with `attempts` +1. A PR opening moves the card to `review`, merging to `shipped`
([task boards](https://tuios.dev/docs/task-boards)). Dispatch modes: `manual` (default), `pull` (an agent that finishes a
card gets the next by mail) and `auto` (one new agent per open card, each in a worktree; never turns approvals off unless
named). A worker attaches proof to its card with `tuios task attach` (screenshot, log, diff, PR link)
([messaging](https://tuios.dev/docs/agent-messaging#leading-a-crew)).

## Monitoring

Agent states come from harness hooks or the OSC 7501 status protocol, with a stall timer for agents that stop reporting
([agents](https://tuios.dev/docs/agents)). Mail wakes an idle agent with one line after 5 seconds unread, with at least 30
seconds between wakes of one pane ([messaging](https://tuios.dev/docs/agent-messaging)). `tuios wait-for` and mail waits
replace polling. No schedules or cron-style watches are documented.

## Memory and knowledge

Not documented as a feature. Mail lives in memory and is lost when the daemon stops; the ring holds 256 messages or 512 KiB
per session, 8 KiB per message ([messaging](https://tuios.dev/docs/agent-messaging#limits)). A recap ("what an agent did
while you were away") is generated when you return after `away = "10m"`
([config](https://tuios.dev/docs/configuration/agents)).

## Teams and collaboration

Multi-client attach over SSH and linked machines are supported; no user accounts or roles
([site](https://tuios.dev/)). Agents across machines mail each other; each host accepts at most 32 unread messages per
session from other machines ([messaging](https://tuios.dev/docs/agent-messaging)).

## UI surfaces

The rail shows a parent's row with a headline over its children, such as `4 agents · 1 needs you · 2 working · 1 done`,
and the parent's thread shows a pill per child ([messaging](https://tuios.dev/docs/agent-messaging#delegate)). The Inbox
groups by state, session, machine or project, with "Needs you" always on top; the board view has columns per stage
([inbox](https://tuios.dev/docs/agent-inbox), [task boards](https://tuios.dev/docs/task-boards)). The person has a mailbox
called `human`; replies are marked `verified_human` and a pane cannot send as `human`. Push notifications via `[notify]`
(ntfy, Pushover, Web Push) with `cooldown_seconds`, `max_per_hour` and per-trigger switches (`approval`, `plan`,
`question`, `ask`, `mail`, `errored`, `finished`) ([config](https://tuios.dev/docs/configuration/agents)).

## Safety

Every message body is fenced as untrusted (`"untrusted": true`, each line prefixed `│ `). The one exception is mail marked
`from your lead`: the daemon works out at read time whether the sender is the reader's live parent, so "a message cannot
claim it", and it "directs the worker's task. It grants nothing more"
([messaging](https://tuios.dev/docs/agent-messaging#mail-from-your-lead)). Loop guards: a pane cannot message itself, an
ask that would close a cycle is refused (`loop_refused`), and a sender gets 10 messages in a burst then 30 a minute
(`rate_limited`) (same source). Kill switches: `agents.enabled` turns all agent features off; Ctrl+X pauses all dispatch
([config](https://tuios.dev/docs/configuration/agents), [task boards](https://tuios.dev/docs/task-boards)).

## Pricing

Free, MIT ([repo](https://github.com/Gaurav-Gosain/tuios)).

## Notable ideas for Mainframe

- **Child never wider than parent** (Autonomy): grants and permission mode are capped at the parent's, checked by the
  daemon, for every way of opening an agent.
- **Questions vs approvals** (Autonomy): a sub-agent's question goes to its coordinator first, held quietly for 10 minutes
  before alerting the human; tool approvals can never be answered by another agent.
- **Lead mail is verified, not claimed** (Safety): "from your lead" is computed from the live parent link at read time,
  and it directs work without granting anything.
- **Batched completion wake** (Work flow): the parent ends its turn after delegating and gets one line counting finished
  children, then reads results as mail.
- **Board with person-owned verify** (Work flow): agents claim cards; the verify command belongs to the human and a fail
  returns the card with `attempts` +1; PR events move cards automatically.
- **Config a pane cannot loosen** (Autonomy): changes that grant more wait for a command run outside every agent pane.
