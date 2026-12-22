# Herdr

Herdr is an open-source (Apache 2.0) app for running coding agents on macOS, Windows and Linux, with iOS and Android
companions ([site](https://herdr.dev/)). Agents run in terminals kept by a background server, **herdr-core** (CLI `hc`),
so they survive closing or updating the window ([site](https://herdr.dev/),
[herdr-core README](https://github.com/herdrdev/herdr-core)). The older Herdr TUI is a separate program that does not share
agents with the app ([site](https://herdr.dev/)). Its bot concept is light: **templates** give an agent "a command and a
role", and any agent can start helper agents with `hc run`, which report back to it
([templates](https://github.com/herdrdev/herdr-core/blob/main/docs/templates.md)).

Sources:
- [herdr.dev](https://herdr.dev/), [Guide](https://herdr.dev/guide/), [Mobile](https://herdr.dev/mobile/)
- [herdr-core README](https://github.com/herdrdev/herdr-core),
  [Agent templates](https://github.com/herdrdev/herdr-core/blob/main/docs/templates.md),
  [Commands](https://github.com/herdrdev/herdr-core/blob/main/docs/commands.md),
  [Security and trust](https://github.com/herdrdev/herdr-core/blob/main/docs/security.md)
- [App agent guide `defaults/AGENTS.md`](https://github.com/herdrdev/herdr-app/blob/main/defaults/AGENTS.md)

## What a bot is

A template is one Markdown file in `~/.config/herdr-core/templates/<name>.md`; the filename is the name
([templates](https://github.com/herdrdev/herdr-core/blob/main/docs/templates.md)). Header fields: `command` (required),
`description`, `ready` (default waits for an OSC 7501 status report; `quiet` waits for output to settle), `submit`,
`stop`, `paste_gap_ms`. The body is the agent's opening instructions, and the task is appended after a blank line. The
shipped example is a read-only `reviewer`: "Do not edit files or start other agents ... If a parent assigned the review,
report back with hc send" (same source). "Templates are shell commands and opening instructions, not isolation rules"
([security](https://github.com/herdrdev/herdr-core/blob/main/docs/security.md)). No avatar, memory or skills fields.
Templates are made by the user (or by an agent writing the file); `hc templates` lists them.

## Scope

A **space** per repo and a **tab** per task; a worktree request creates a new space nested under its repo
([guide](https://herdr.dev/guide/)). Terminals are labelled `herdr.space=<id>` and `herdr.tab=<id>`; helpers "belong to
their parent's tab without a pane" ([AGENTS.md](https://github.com/herdrdev/herdr-app/blob/main/defaults/AGENTS.md)).
Templates are global per config home and shared across `HC_SESSION`s
([security](https://github.com/herdrdev/herdr-core/blob/main/docs/security.md)). No per-project or folder scope.

## Engine

The template's `command` picks the agent; "Put model choices and other agent options in that command"
([templates](https://github.com/herdrdev/herdr-core/blob/main/docs/templates.md)). On another machine, that machine
resolves the template (same source). No cost tiers.

## Autonomy and approval

Not enforced by Herdr. Core "is not a sandbox or a permission broker for agents", there is "no separate API password or
per-client permission check", and a `blocked` status "is not an access boundary against another client"
([security](https://github.com/herdrdev/herdr-core/blob/main/docs/security.md)). No depth or fan-out limits are
documented.

## Work flow

`hc run --bg --name review --cwd /path/to/repo reviewer "Review src/x.rs only."` starts a helper; `hc read review`, `hc
send review "..."` and `hc attach review` observe, steer and take over
([templates](https://github.com/herdrdev/herdr-core/blob/main/docs/templates.md)). Core waits for the agent's first status
report (30 s default) before typing the opening message, and leaves the screen alone if it never arrives (a trust dialog
may be waiting) (same source).

Agents started inside an hc terminal become its children. They "report back with `hc send`", the parent waits with
`hc wait --children all`, and "The parent gets notes when a child needs attention or ends". Children end with their
parent unless started with `--outlive-parent` ([herdr-core README](https://github.com/herdrdev/herdr-core)). Messages from
helpers arrive tagged, for example `<hc from="t3 reviewer">` ([site](https://herdr.dev/)). Delivery respects the human: a
parent note waits `notes_quiet = 3` seconds of quiet, and sends and notes are held while you have an unfinished draft, up
to `draft_wait = 60` seconds after your last key; `notes = false` stops hc typing on its own
([commands](https://github.com/herdrdev/herdr-core/blob/main/docs/commands.md),
[README](https://github.com/herdrdev/herdr-core)). A lost terminal comes back as a shell at the same address; "its
original command is never run again" ([AGENTS.md](https://github.com/herdrdev/herdr-app/blob/main/defaults/AGENTS.md)).

## Monitoring

Agents report state with OSC 7501: `working`, `blocked`, `idle`, or `done` (finished while the user wasn't looking); a
space or tab shows its most urgent agent, `blocked > done > working > idle`
([AGENTS.md](https://github.com/herdrdev/herdr-app/blob/main/defaults/AGENTS.md)). `hc wait <t> --output X` replaces
sleep loops ([commands](https://github.com/herdrdev/herdr-core/blob/main/docs/commands.md)). No schedules or watches.

## Memory and knowledge

Not documented. `~/.config/herdr-app/AGENTS.md` explains to agents how to change the app itself, not project knowledge
([guide](https://herdr.dev/guide/)).

## Teams and collaboration

Single user across several machines; "No account", and phones connect over SSH directly
([site](https://herdr.dev/), [mobile](https://herdr.dev/mobile/)).

## UI surfaces

Sidebar groups spaces by machine and shows agents with their helpers; a Helpers setting controls whether they start shown,
and "a helper that needs you always shows" ([AGENTS.md](https://github.com/herdrdev/herdr-app/blob/main/defaults/AGENTS.md)).
The layout, sidebar and tabs are plain files an agent can rewrite on request (for example a board with columns "needs you,
working, done") ([site](https://herdr.dev/), [guide](https://herdr.dev/guide/)). The mobile app has an Inbox ranked
"needs you, done, working, idle", groups helpers under the agent that started them, and opens the real terminal
([mobile](https://herdr.dev/mobile/)).

## Safety

Trust boundary is the OS account; see Autonomy ([security](https://github.com/herdrdev/herdr-core/blob/main/docs/security.md)).
No merge gate or stop-all is documented.

## Pricing

Free, Apache 2.0, including the mobile app ([mobile](https://herdr.dev/mobile/)).

## Notable ideas for Mainframe

- **Role as a one-file template** (What a bot is): a Markdown file with a command header and opening instructions,
  started by name with a task (`hc run reviewer "..."`). Cheap to create, easy for an agent to propose.
- **Don't type into a human's draft** (Work flow): bot-to-bot notes wait for a quiet pause and are held while the person
  has unsent text in the box.
- **Helpers die with their parent by default** (Work flow): `--outlive-parent` is the opt-out, which bounds orphaned work.
- **Helpers grouped under their starter, surfaced when blocked** (UI surfaces): hidden by default, always shown when they
  need the human.
- **Avoid**: no permission broker at all; role text is the only constraint on a "read-only" reviewer (Safety).
