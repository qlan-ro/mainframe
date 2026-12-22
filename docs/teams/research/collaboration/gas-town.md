# Gas Town: teams, collaboration, projects, artifacts and remote workers

Gas Town is a Go CLI (`gt`) plus the Beads tracker (`bd`) on a Dolt SQL server that runs coding agents in tmux
sessions on one machine ([README](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md)). MIT licence ([LICENSE](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/LICENSE)). It is local-first: one town per
machine, no hosted service in the repo. Repo pinned at `94cc822`. Round 1 covered its bots: [gas-town.md](../gas-town.md).

## Teams, spaces and workspaces

- **Unit:** the **town** (`~/gt/`), "the management headquarters" that houses town-level agents and all rigs
  ([glossary](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/docs/glossary.md)). Created with `gt install ~/gt --shell --git` ([README](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md)).
- **Membership:** one human per town, the **Overseer** ([overview](../upstream/gas-town/overview.md)). The README's role
  table lists "Human (You)" as a crew member whose interface is "Your crew directory" ([README](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md)).
  Roles, permissions, invitations and sign-in for people: not documented. There is no user account in Gas Town.
- **Identity:** agents act as `BD_ACTOR` paths such as `greenplace/crew/joe`; commits carry that name with the
  workspace owner's email ([identity](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/docs/concepts/identity.md),
  [federation](../upstream/gas-town/federation.md)). Town metadata (owner, name, public_name) is in `.town.json`
  (same doc).
- **Provider accounts:** `gt account add|list|default` registers several Claude Code accounts in
  `mayor/accounts.json`. `gt quota scan|rotate` finds rate-limited sessions and moves them to a free account
  (from source: [account.go](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/internal/cmd/account.go), [quota.go](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/internal/cmd/quota.go),
  [architecture](../upstream/gas-town/architecture.md)).
- **Hosting:** native install on macOS, Linux or Windows, or one Docker Compose service that bind-mounts the town
  ([README](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md), [docker](../upstream/gas-town/docker.md)).
- **Across towns:** **federation** lets towns reference each other's work. Only identity, `.town.json`, the URI scheme
  and Dolt remotes exist. Remote registration, cross-workspace queries and delegation are unchecked
  ([federation](../upstream/gas-town/federation.md)). The planned entity model is person or organization →
  chain (town) → work unit, with planned "employment" (entity-to-org membership) relationships (same doc).
- **Multi-operator teams:** sold separately by Gas City, Inc. as Beads Team Server (early access) and Gasworks
  ("Coming soon") ([gascity.com](https://gascity.com/)). Not part of this repo.

## Collaborative work

- **Watching agents:** every agent is a tmux session (`gt mayor attach`, `gt crew at <name>`). `gt feed` is a TUI
  with an agent tree, convoys and an event stream; `gt dashboard` is a web page on port 8080 with agents, convoys,
  hooks, queues, issues, escalations and a command palette, refreshed through htmx ([README](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md)). The
  sandboxing proposal names `tmux attach -t <session> -r` for read-only watching
  ([sandboxed execution](../upstream/gas-town/sandboxed-polecat-execution.md)).
- **Hand-off:** between sessions of one agent, `gt handoff` mails a Context / Status / Next note to its successor
  ([reference](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/docs/reference.md)). Between people: not documented.
- **Notifications to the human:** `gt mail send --human` ([reference](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/docs/reference.md)); convoy subscribers
  (`--notify overseer`) get a "Convoy Landed" summary ([overview](../upstream/gas-town/overview.md)); escalations
  route to `mail`, `email:human`, `sms:human`, `slack` or `log`
  ([escalation](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/docs/design/escalation.md)).
- **Review:** code review is the Refinery merge queue, which gates merges on configured commands
  ([architecture](../upstream/gas-town/architecture.md)). Human comments on sessions: not documented.
- **Conflicts:** all agents write Beads straight to Dolt `main` in one transaction per command; the branch-per-worker
  strategy was removed, so writes are visible at once
  ([dolt-storage](../upstream/gas-town/dolt-storage.md)). Git conflicts go back to the author by default
  (`on_conflict: assign_back`) ([reference](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/docs/reference.md)).
- **Across people (Wasteland):** a federated "wanted board" on DoltHub. Rigs post, claim (`gt wl claim`) and
  complete (`gt wl done --evidence <url>`) items; a maintainer reviews and issues a **stamp** (quality,
  reliability, creativity). Nobody can stamp their own work. Phase 1 has no trust enforcement, and a claim is only
  written to the local fork, so two rigs can claim the same item
  ([WASTELAND](../upstream/gas-town/WASTELAND.md)).
- **Presence:** agent heartbeats only (`gt heartbeat --state=working|idle|exiting|stuck`)
  ([heartbeats](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/docs/concepts/heartbeats.md)). Human presence: not documented.
- **Offline:** everything is local; offline behaviour beyond that is not documented.

## Projects

See [architecture](../upstream/gas-town/architecture.md) for the full directory layout.

- **A project is a rig:** a "project container" that "wraps a git repository" ([README](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md)). Added with
  `gt rig add <name> <url> [--prefix mp]` ([README](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md)). The rig directory is not itself a clone.
- **What a rig holds:** `config.json` (identity, beads prefix), `directives/<role>.md` and `formula-overlays/`
  overriding the town's, `mayor/rig/` (canonical clone with the rig's beads), `refinery/rig/` (worktree),
  `witness/`, `crew/<name>/` (human full clones) and `polecats/<name>/` (worktrees)
  ([architecture](../upstream/gas-town/architecture.md)). Each rig has its own Dolt database of issues and MRs
  ([dolt-storage](../upstream/gas-town/dolt-storage.md)).
- **Town level:** cross-rig coordination, Mayor mail, convoys, agent identity and role templates live in the `hq`
  database ([architecture](../upstream/gas-town/architecture.md)).
- **Settings:** four layers, wisp (local, never synced) → rig bead (synced through git to every clone) → town defaults
  → compiled defaults. `gt rig park` stops a rig in this town only; `gt rig dock` sets a label that every clone
  of the rig sees ([property layers](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/docs/design/property-layers.md)).
- **Multiple repos:** one rig per repo in one town. Convoys track work across rigs, and `routes.jsonl` lets any
  agent resolve any prefix ([architecture](../upstream/gas-town/architecture.md)). Nesting: not documented.
- **Worktrees:** polecats get worktrees of `mayor/rig`; crew get full clones
  ([architecture](../upstream/gas-town/architecture.md)). Epic children can merge into `integration/<epic>` first
  ([integration branches](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/docs/concepts/integration-branches.md)).
- **Memory and instructions:** no per-directory CLAUDE.md; `gt prime` injects context at session start
  ([architecture](../upstream/gas-town/architecture.md)). Town-wide memories via `gt remember` are covered in round 1.
- **Overview screen:** `gt feed` groups agents by rig and role, and `gt dashboard` covers the whole town
  ([README](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md)). A per-rig home page: not documented.

## Artifacts

- Agents produce git branches and merge requests, plus beads (issues, MR beads, mail, molecule steps)
  ([architecture](../upstream/gas-town/architecture.md)). There is no artifact or document store.
- **Versioning:** beads are versioned by Dolt; every `bd create|update|close` is a Dolt commit
  ([dolt-storage](../upstream/gas-town/dolt-storage.md)).
- **Three data planes:** operational (local Dolt, live), ledger (completed work exported as JSONL to a git archive
  every 15 minutes, live) and design (epics, RFCs, specs on a shared DoltHub commons, planned)
  ([dolt-storage](../upstream/gas-town/dolt-storage.md)).
- **Lifecycle:** create → live → close → decay → compact → flatten, run by Dogs; stages 4–6 are being shipped
  ([architecture](../upstream/gas-town/architecture.md)).
- **Publishing:** `gt dolt sync` pushes Dolt databases to GitHub over git SSH, stopping the server during the push
  ([dolt-storage](../upstream/gas-town/dolt-storage.md)). Wasteland completions link evidence such as a PR URL
  ([WASTELAND](../upstream/gas-town/WASTELAND.md)).
- Previews, canvases or sharing of individual files: not documented.

## Remote workers and shared cloud

- **Where agents run today:** tmux sessions on the host under the user's UID, with full access to its files, network
  and credentials ([sandboxed execution](../upstream/gas-town/sandboxed-polecat-execution.md)). Or the whole town
  runs inside one Docker container built on Anthropic's `claude-code` sandbox template; you `docker compose exec` in
  and the dashboard port is the only one forwarded ([docker](../upstream/gas-town/docker.md)).
- **Remote Dolt:** if Dolt runs on another machine "(e.g., over Tailscale)", set `GT_DOLT_HOST`; a rig can override
  it with `dolt.host` ([dolt-storage](../upstream/gas-town/dolt-storage.md)).
- **Sandboxed and cloud workers (proposal):** an `exec_wrapper` prefix runs the agent under exitbox locally or
  `daytona exec <ws> --` in a cloud container. The daytona container has no outbound internet; its control-plane
  calls (`gt`, `bd`) and git fetch/push go through the host
  ([sandboxed execution](../upstream/gas-town/sandboxed-polecat-execution.md)). The `ExecWrapper` field exists in
  config (from source: [types.go](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/internal/config/types.go)); daytona provisioning is not in the source.
- **Pairing and auth:** `gt-proxy-server` on the host and `gt-proxy-client` (installed as `gt` and `bd`) in the
  container talk mTLS 1.3. The server runs its own CA, issues one leaf certificate per polecat with CN
  `gt-<rig>-<name>`, derives the agent identity from the certificate, allow-lists commands and subcommands, rate
  limits per certificate and can deny serials at runtime ([proxy-server](../upstream/gas-town/proxy-server.md)).
- **Who can use a worker:** one town, one human. Team or organization pools: not documented.
- **What syncs:** the container clones from the proxy's git endpoint and pushes back to the host's bare repo; the host
  pushes to GitHub. Credentials stay on the host
  ([sandboxed execution](../upstream/gas-town/sandboxed-polecat-execution.md)). Session state stays in tmux on the
  host, which renders the remote TUI through the `daytona exec` tunnel (same doc).
- **Moving sessions between devices:** not documented. Do not run a host `gt` and a container `gt` on the same
  folder; each starts its own Dolt server and they clobber each other ([docker](../upstream/gas-town/docker.md)).
- **Town-to-town:** DoltHub, self-hosted DoltLab, or a town's own `remotesapi` on port 8000 (read-only by default)
  ([federation](../upstream/gas-town/federation.md)).
- **Billing or quotas:** Gas Town is free; account rotation handles provider rate limits (see Teams). Self-hosting is
  the only mode.

## Upstream docs copied

- `upstream/gas-town/overview.md`: `docs/overview.md`, 205 lines. Roles, human vs agent, crew vs polecats
  (teams, projects).
- `upstream/gas-town/architecture.md`: `docs/design/architecture.md`, 382 lines. Town and rig layout, beads levels,
  worktrees, data lifecycle (projects, artifacts).
- `upstream/gas-town/federation.md`: `docs/design/federation.md`, 210 lines. Cross-town entities, URIs, Dolt
  remotes (teams, remote).
- `upstream/gas-town/WASTELAND.md`: `docs/WASTELAND.md`, 470 lines. Federated wanted board, claims, stamps
  (collaboration, teams).
- `upstream/gas-town/docker.md`: `docs/docker.md`, 301 lines. Container hosting (remote).
- `upstream/gas-town/proxy-server.md`: `docs/proxy-server.md`, 622 lines. mTLS proxy for sandboxed workers
  (remote).
- `upstream/gas-town/sandboxed-polecat-execution.md`: `docs/design/sandboxed-polecat-execution.md`, 663 lines.
  exitbox and daytona worker proposal (remote).
- `upstream/gas-town/dolt-storage.md`: `docs/design/dolt-storage.md`, 575 lines. Storage, concurrency, data planes,
  remote Dolt, push (collaboration, artifacts, remote).
