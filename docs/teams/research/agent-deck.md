# Agent Deck

Agent Deck is an open-source (MIT) terminal session manager for coding agents, a single Go binary with a TUI, a CLI and a
web UI, where each agent runs in its own tmux session ([README](https://github.com/asheshgoplani/agent-deck)). It calls
itself a "research preview" ([security guide](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/security.md)).
Its bot concept is the **conductor**: a persistent agent session that supervises all other sessions, answers routine
questions by policy, escalates to the human over Telegram/Slack/Discord/Mattermost, and is woken by heartbeats, standing
orders and watchers.

Sources:
- [README](https://github.com/asheshgoplani/agent-deck)
- [Conductor and watchers guide](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/conductor.md)
- [Conductor reference](https://github.com/asheshgoplani/agent-deck/blob/main/docs/conductor/README.md)
- [Standing orders](https://github.com/asheshgoplani/agent-deck/blob/main/docs/orders.md)
- [Sessions, groups and config](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/sessions.md)
- [Connect an assistant](https://github.com/asheshgoplani/agent-deck/blob/main/docs/assistants/README.md)
- [Security](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/security.md),
  [Worktrees and sandboxes](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/worktrees.md),
  [Remote and web](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/remote-and-web.md)

## What a bot is

A conductor is a `claude`, `codex`, `hermes` or `pi` process in a named tmux session, plus a directory of files, plus a
session record with `is_conductor: true` ([conductor reference](https://github.com/asheshgoplani/agent-deck/blob/main/docs/conductor/README.md)).
It is created by the user with `agent-deck conductor setup <name> [--description "..."] [--agent claude|codex|hermes|pi]
[--heartbeat|--no-heartbeat] [--instructions-md path] [--policy-md path]` (same source). The session is registered as
`conductor-<name>`.

Its directory (`~/.local/share/agent-deck/conductor/<name>/`) holds the bot's definition as files
([conductor reference](https://github.com/asheshgoplani/agent-deck/blob/main/docs/conductor/README.md)):

| File | Role |
| --- | --- |
| `CLAUDE.md` / `AGENTS.md` | Identity and startup checklist ("You are ops, a conductor for the work profile"), scope, reading order. Read on every start or resume. |
| `POLICY.md` | Auto-response contract: which worker questions to answer, which to escalate with `NEED:`. Read every turn. |
| `LEARNINGS.md` | Append-only patterns that worked or failed. |
| `state.json` | Working memory across compactions: child summaries, current goal, handoff notes. |
| `task-log.md` | Append-only timestamped log of actions. |
| `meta.json` | Name, profile, description, env vars. |
| `ORDERS.md` | Standing orders ([orders](https://github.com/asheshgoplani/agent-deck/blob/main/docs/orders.md)). |

Shared `CLAUDE.md`/`AGENTS.md` in the conductor base directory act as knowledge for all conductors; `POLICY.md` and
`LEARNINGS.md` are agent-neutral ([conductor guide](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/conductor.md)).
No avatar or template gallery is documented. Worker sessions have no identity beyond title, group and tool.

## Scope

Conductors belong to a **profile** (`-p work`), and the docs recommend "one conductor per logical scope. Work conductor,
personal conductor, each customer, each repo" ([conductor reference](https://github.com/asheshgoplani/agent-deck/blob/main/docs/conductor/README.md)).
Each conductor has independent state and never shares it with another (same source). Groups carry policy:
`max_concurrent`, `default_path`, and per-group Claude account/config
([sessions](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/sessions.md)). There is no folder-glob scope.
Single human; not shared between people (not documented otherwise).

## Engine

Per conductor: `--agent claude|codex|hermes|pi`, plus env overrides for custom endpoints (for example
`ANTHROPIC_BASE_URL`, `ANTHROPIC_DEFAULT_OPUS_MODEL=glm-5`) via `-env` or `-env-file`
([conductor guide](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/conductor.md)). Children pick their
tool per launch with `-c` (same source). Account resolution order: `account > conductor > group > env > profile > global
> default`, with `[conductors.<name>.claude]` blocks
([sessions](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/sessions.md)). A Cost Dashboard exists (`$`
key, same source); no budgets are documented.

## Autonomy and approval

The conductor "auto-responds when its policy matches, and asks you when it cannot decide"
([conductor reference](https://github.com/asheshgoplani/agent-deck/blob/main/docs/conductor/README.md)); the default
policy includes "if a worker asks whether to run tests, say yes". If permission prompts stall it, the docs suggest
`[claude].allow_dangerous_mode = true` ([conductor guide](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/conductor.md)).

Standing orders constrain autonomy per order: `ask_first: merge, push, posting anywhere` lists actions that need the owner
first; in a turn started by an order, permission prompts are denied and turned into an urgent `NEED:`, and the turn
cannot add or change orders (`orders add|pause|resume|rm` exit 2)
([orders](https://github.com/asheshgoplani/agent-deck/blob/main/docs/orders.md)). Each order has `max_wakes_per_day`
(default 6). Fan-out limits: group `max_concurrent`
([sessions](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/sessions.md)). No depth limit is documented.

## Work flow

The conductor launches workers with `agent-deck launch . -t "child-task" -c claude -m "Do task"`; children inherit the
conductor as parent when `AGENT_DECK_SESSION_ID` is set, and `--no-parent` opts out
([conductor guide](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/conductor.md)). The docs say not to
encode dispatch in group names: "that's what parent linkage is for", read back with `agent-deck session children`
([sessions](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/sessions.md)).

Results come back by pull, not push: a child that finishes mid-turn writes its completion to a durable outbox
(`~/.local/share/agent-deck/inboxes/<id>.jsonl`) instead of typing into the conductor's pane; the conductor's Stop hook
drains it at each turn boundary and the heartbeat drains it when idle (`agent-deck inbox drain self`)
([conductor reference](https://github.com/asheshgoplani/agent-deck/blob/main/docs/conductor/README.md)). A notify daemon
sends parent nudges on `running -> waiting|error|idle`; it can be muted globally (`[notifications] transition_events =
false`) or per session (`--no-transition-notify`), and a muted child's `===AGENTDECK_DONE===` is still recorded as
`done_suppressed` ([conductor guide](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/conductor.md)).
`session output` caps output at about 25,000 tokens, keeping start and end
([conductor reference](https://github.com/asheshgoplani/agent-deck/blob/main/docs/conductor/README.md)). Cross-machine
workers need `agent-deck remote drain <name> --into <conductor-session-id>`
([remote](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/remote-and-web.md)).

Isolation: git worktrees, `.worktreeinclude`, setup/destroy scripts, and an optional Docker sandbox
([worktrees](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/worktrees.md)). `session handoff` builds a
prompt to carry a Claude conversation into a fresh Codex session ([README](https://github.com/asheshgoplani/agent-deck)).

## Monitoring

Three wake sources ([conductor guide](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/conductor.md),
[orders](https://github.com/asheshgoplani/agent-deck/blob/main/docs/orders.md)):

- **Heartbeat**: `[HEARTBEAT]` on an interval (default 15 minutes); the conductor drains its inbox and replies
  `[STATUS] ...` or `NEED: ...`. `HEARTBEAT_RULES.md` is read only when a heartbeat fires, and a heartbeat fires only when
  a child is waiting or errored or the inbox has records.
- **Standing orders** (`ORDERS.md`): one timer per host runs `check:` every minute with `bash -lc`, a 60 s timeout and
  "no AI, no tokens". First run records a baseline; same output sends nothing; changed output sends one message with
  `Was:`, `Now:`, `Do:` and the ask-first list. Fields: `every` (1m minimum, default 15m), `active` hours with time zone,
  `check`, `do`, `ask_first`, `max_wakes_per_day`, `expires`, `status`. The tick advances `next_check` before running so
  a slot never runs twice, and saves the new value only after delivery.
- **Watchers** (`webhook`, `github`, `ntfy`, `slack`): "Doorbell rule: watchers are triggers, not launchers"; they send
  a short event string to the conductor and never launch sessions themselves. Events are deduplicated by
  `(watcher_name, event_id)`.

The stated reason for the heartbeat: a conductor can look healthy but drift, "it thinks it is waiting on you, you think it
is waiting on a worker, nothing moves for hours" ([conductor reference](https://github.com/asheshgoplani/agent-deck/blob/main/docs/conductor/README.md)).

## Memory and knowledge

Per conductor: `LEARNINGS.md` (the conductor is told to add an entry "whenever a pattern stabilizes" and after each user
correction), `state.json` (working memory across compactions), `task-log.md` (audit trail). Shared across conductors: base
`CLAUDE.md`/`AGENTS.md`. All are plain files the user can edit
([conductor reference](https://github.com/asheshgoplani/agent-deck/blob/main/docs/conductor/README.md)). `teardown
--remove` deletes them. A per-project skills pool (`.agent-deck/skills.toml`) and per-session MCP toggles exist
([sessions](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/sessions.md)).

## Teams and collaboration

Single user. External assistants (Hermes, OpenClaw, Slack/Telegram bots, any MCP client) can connect with one scoped token:
`read` (default), `send`, `approve`, `launch`; "There is **no** stop, delete, restart or kill tool"
([assistants](https://github.com/asheshgoplani/agent-deck/blob/main/docs/assistants/README.md)). The web UI has a
`--read-only` mode for watch-only screens ([security](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/security.md)).

## UI surfaces

TUI session list with statuses running, waiting, idle, error; filters `!`, `@`, `#`, `&`; `w` opens the watcher panel
([sessions](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/sessions.md),
[conductor guide](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/conductor.md)). Chat bridges: one bot
per conductor, routed by a `name: message` prefix (`ops: check the frontend session`); Slack replies in threads and offers
`/ad-status`, `/ad-sessions`, `/ad-restart`, `/ad-help`. Replies are tiered: `NEED:`/`[urgent]` go out at once (retired
after 3 unanswered cycles), `[info]` is batched into a digest, `[STATUS]`/`AUTO:` stay local
([conductor reference](https://github.com/asheshgoplani/agent-deck/blob/main/docs/conductor/README.md)). Web UI has a phone
layout ([README](https://github.com/asheshgoplani/agent-deck)).

## Safety

Order turns cannot change orders and cannot approve prompts
([orders](https://github.com/asheshgoplani/agent-deck/blob/main/docs/orders.md)). Assistant scopes "are not a sandbox"
([assistants](https://github.com/asheshgoplani/agent-deck/blob/main/docs/assistants/README.md)). Kill switches:
`conductor teardown --all --remove`, global `transition_events = false`, `orders pause`
([conductor guide](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/conductor.md)). Web server requires an
owner token by default; tokens live in 0600 files
([security](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/security.md)). No PR/merge gate is built in;
merge is something an order lists under `ask_first`.

## Pricing

Free, MIT ([README](https://github.com/asheshgoplani/agent-deck)).

## Notable ideas for Mainframe

- **Watches without tokens** (Monitoring): a shell `check:` diffed against its last output, a daily wake cap, active hours
  and expiry; only a change wakes the bot, and the wake carries `Was`/`Now`/`Do`/ask-first. Close to Synara's gated watches.
- **Turns started by a trigger lose authority** (Autonomy): a scheduled turn cannot edit schedules, and its permission
  prompts are denied and turned into an escalation instead of hanging.
- **Pull-based result delivery** (Work flow): child completions go to a durable inbox drained at turn boundaries, so a
  busy coordinator is never typed into mid-turn and nothing is lost.
- **Bot as editable files** (What a bot is, Memory): identity, policy, learnings, working state and an action log as five
  separate files with distinct write rules.
- **Tiered escalation** (UI surfaces): `NEED:` goes to the phone at once, `[info]` is digested, status stays local; unanswered
  urgent items retire after 3 cycles.
- **Avoid**: telling users to turn on dangerous mode to stop a coordinator stalling on prompts (Autonomy).
