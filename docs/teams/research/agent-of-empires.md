# Agent of Empires

Agent of Empires (`aoe`) is an open-source (MIT) Rust session manager on tmux that runs coding agents side by side, with a
TUI, a web dashboard usable from a phone, git worktrees and container sandboxes ([site](https://www.agent-of-empires.com/)).
It has no named bots. Its relevant parts are an MCP control surface where any session can start and steer child sessions
under scoped access levels, **suggested sessions** that agents or plugins propose for a human to start, and **CityHall**, an
experimental self-hosted server that adds users, roles and SSO for teams ([site](https://www.agent-of-empires.com/),
[CityHall](https://www.agent-of-empires.com/cityhall/)).

Sources:
- [Site](https://www.agent-of-empires.com/), [Docs](https://www.agent-of-empires.com/docs/)
- [Controlling AoE over MCP](https://www.agent-of-empires.com/guides/mcp-control/)
- [Suggested sessions](https://www.agent-of-empires.com/guides/suggested-sessions/)
- [CityHall](https://www.agent-of-empires.com/cityhall/), [CityHall docs](https://cityhall.agent-of-empires.com/docs/),
  [CityHall workspaces](https://cityhall.agent-of-empires.com/docs/workspaces/)

## What a bot is

Not documented. A session is a running agent CLI in a worktree; it has no persona, instructions or memory of its own
([site](https://www.agent-of-empires.com/)). Profiles are "separate settings and session lists per context"
([docs](https://www.agent-of-empires.com/docs/)).

## Scope

Access between sessions is scoped by `[mcp] access`, overridable per profile, project or session (`inherit` defers
upward; global default `tree`) ([MCP control](https://www.agent-of-empires.com/guides/mcp-control/)):

| Level | send / read_output / wait_for | list_approvals / approve |
| --- | --- | --- |
| `tree` | itself, its children, its siblings | only sessions it started |
| `profile` | any live session in its profile | any live session in its profile |
| `full` | any session | any session |

"A repo's own config cannot set the level" (same source). Projects are registered entities used by suggestions and
multi-repo workspaces ([suggested sessions](https://www.agent-of-empires.com/guides/suggested-sessions/)).

## Engine

Agent per session, from 16 supported CLIs; `default_tool` per project and `session.default_tool` per profile set the
default, falling back to Claude Code ([docs](https://www.agent-of-empires.com/docs/),
[suggested sessions](https://www.agent-of-empires.com/guides/suggested-sessions/)). No cost tiers documented.

## Autonomy and approval

A session can `create_session` (nesting "can go to any depth"); a created session gets the creator's level unless a lower
`mcp_access` is passed, never more, and keeps it even if settings are lowered later
([MCP control](https://www.agent-of-empires.com/guides/mcp-control/)). "A Session never handles its own approvals."
Sandboxed sessions never exceed `tree`, get no siblings and cannot use `create_session` (same source). To widen reach a
session calls `request_access`, `request_link` or `request_adopt`; the request shows as a permission prompt in the
dashboard's structured view, the user may grant a lower level or deny, and terminal-view sessions have nowhere to answer so
the request times out (same source).

## Work flow

MCP tools for sessions: `whoami`, `send_to_parent`, `send`, `read_output`, `wait_for`, `create_session`, `list_sessions`,
`request_access`, `request_link`, `request_adopt`, `find_session`, `list_approvals`, `approve`, `set_mcp_access`
([MCP control](https://www.agent-of-empires.com/guides/mcp-control/)). `send_to_parent` reports to the managing session;
`request_link` links two sessions so each reaches the other at `tree`, with "no approval authority" (same source).
Isolation: worktrees and Docker, Podman or Apple Container sandboxes ([docs](https://www.agent-of-empires.com/docs/)).

Suggested sessions: agents call `suggest_session` (or a human runs `aoe suggest "<title>" --prompt ... --reason ...`), and
"nothing runs until you start one". Fields: title, reason, proposer, draft prompt, kind, source reference such as
`owner/repo#123`. **Start** launches with the kind's preset; **Start with changes** edits the prompt first; unapproved repo
hooks force **Approve and start** ([suggested sessions](https://www.agent-of-empires.com/guides/suggested-sessions/)).

## Monitoring

Plugin providers (for example a GitHub plugin) refresh suggestions every 5 min to 2 h. **Auto start** is off by default and
needs a confirm per kind "because it launches agents on text written by others"; per-refresh cap 1-10 (default 3),
in-flight per project 1-10 (default 3); kinds with Yolo on are never auto-started and the Agent kind has no auto start
([suggested sessions](https://www.agent-of-empires.com/guides/suggested-sessions/)). Status detection shows working,
waiting or idle ([site](https://www.agent-of-empires.com/)).

## Memory and knowledge

Not documented.

## Teams and collaboration

CityHall (labelled "Experimental · Labs · v0.1.0") is a self-hostable control plane: accounts, email invites, OIDC SSO,
and roles built from permission keys ([CityHall](https://www.agent-of-empires.com/cityhall/)). Each user gets one
long-lived aoe **workspace** container with a persistent home volume; idle stop after 30 minutes
([workspaces](https://cityhall.agent-of-empires.com/docs/workspaces/)). Permission keys: `workspaces.use`,
`workspaces.read`, `workspaces.write`, `workspaces.full` (full dashboard with terminal), `workspaces.activity`,
`workspaces.impersonate`, `dashboard.read`. Session content is private per workspace: the activity view reads "counts,
timestamps and the error text only, never session titles, prompts or transcripts"; impersonation links last up to 30
minutes and grants are logged but actions are not (same source). Git credentials and provider keys are per user, "so pushes
are attributed to the right person" (same source). No shared sessions or shared agents between users are documented.

## UI surfaces

TUI, web dashboard (PWA), and a mobile-first **Structured view** over the Agent Client Protocol with plan panels, tool-call
cards and "hold-to-confirm for destructive actions"; remote phone access via Tailscale Funnel or Cloudflare Tunnel with QR
pairing; push notifications ([site](https://www.agent-of-empires.com/), [docs](https://www.agent-of-empires.com/docs/)).
Suggestions show on the homepage (up to 3), at `/suggestions` and in the TUI (`S`)
([suggested sessions](https://www.agent-of-empires.com/guides/suggested-sessions/)).

## Safety

Access only narrows down the tree; approvals are never self-handled; widening needs a human prompt; the pasted daemon
token is full control and must stay out of a project `.mcp.json`
([MCP control](https://www.agent-of-empires.com/guides/mcp-control/)). No merge gate documented.

## Pricing

Free, MIT, including CityHall ([site](https://www.agent-of-empires.com/), [CityHall](https://www.agent-of-empires.com/cityhall/)).

## Notable ideas for Mainframe

- **Three reach levels for agent control** (Scope): `tree` / `profile` / `full`, inherited downward and capped at the
  creator's level, with a repo unable to raise its own level.
- **Ask the human for more reach** (Autonomy): `request_access` / `request_adopt` / `request_link` become permission
  prompts the human can grant lower or deny.
- **Proposals, not actions** (Work flow, Monitoring): agents `suggest_session` with title, reason and draft prompt; a human
  starts it; auto-start is opt-in per kind with caps and never for Yolo kinds.
- **Per-user workspaces with private content** (Teams): admins see counts and errors, never prompts; impersonation is
  time-boxed and logged. A model for shared projects where bot history stays private.
