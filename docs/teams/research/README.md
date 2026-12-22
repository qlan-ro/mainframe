# Research: bots, teams and collaboration in other products

This folder backs the design in [OVERVIEW.md](../OVERVIEW.md). Round 1 covered bots; round 2 (below) covers teams,
collaboration, projects, artifacts and remote workers.

## Round 1: bots

The round 1 files sit at the top of this folder. Each file covers one product's design across the
same sections (what a bot is, scope, engine, autonomy, work flow, monitoring, memory, teams, UI, safety and pricing),
with a source link for every claim. [COMPARISON.md](COMPARISON.md) puts them side by side and lists what Mainframe's
design is missing and the decisions the owner needs to make. The research was done on 17 December 2026.

### Sources and scope

- **Synara**: [synara.md](synara.md) covers Hubs, the coordinator that every mate is built on. The mates themselves are
  in [../synara-bots.md](../synara-bots.md).
- **Claude Projects** on claude.ai: [claude-projects.md](claude-projects.md).
- **Glasshouse**, a personal frontend for T3 Code, together with the same author's agent setup: [glasshouse.md](glasshouse.md).
- **[yetanotherorchestrator.app](https://yetanotherorchestrator.app/)**, a directory of 80 apps. The owner limited this
  source to open-source apps with at least 1,000 GitHub stars. An app that passed that bar was researched if it has
  anything like named agents, roles, a coordinator that delegates, teams of agents, or a project that carries shared
  agent instructions, knowledge or memory. Star counts were taken from the GitHub API on 17 December 2026. Synara is
  also listed there.

### Covered (38 from the directory, plus the 3 sources above)

[agent-deck](agent-deck.md), [agent-of-empires](agent-of-empires.md), [agent-orchestrator](agent-orchestrator.md),
[agent-teams](agent-teams.md), [alethe](alethe.md), [aperant](aperant.md), [bb](bb.md), [cezar](cezar.md),
[cloudroom](cloudroom.md), [cmux](cmux.md), [codelayer](codelayer.md), [codenomad](codenomad.md), [fusion](fusion.md),
[gas-town](gas-town.md), [ghostex](ghostex.md), [happier](happier.md), [happy](happy.md), [herdr](herdr.md),
[jean](jean.md), [kandev](kandev.md), [maestro](maestro.md), [monocode](monocode.md), [multica](multica.md),
[nimbalyst](nimbalyst.md), [omnara](omnara.md), [openchamber](openchamber.md), [orca](orca.md),
[pandacode](pandacode.md), [paperclip](paperclip.md), [paradev](paradev.md), [parallel-code](parallel-code.md),
[paseo](paseo.md), [t3-code](t3-code.md), [traycer](traycer.md), [tuios](tuios.md), [vibe-kanban](vibe-kanban.md),
[xum](xum.md), [zeron](zeron.md).

Notes on the bar: Multica's licence is source-available (Apache 2.0 plus hosting and branding conditions). It was kept
because of its size and relevance. Supacode's source-available commercial licence was counted as closed source.

### Skipped

**Closed source**

- Atrium: only the adapter SDK is open; the public repo is an issue tracker.
- Caudex, CNVS, Conductor, Granular, Harness (Autonomous): no public repository.
- chaar: binary releases only.
- Emdash: Emdash 2.0, the team product, is closed. The open-source Emdash Classic (6,378 stars) only runs parallel agents
  in worktrees.
- jat: its linked repository returns 404.
- Supacode (2,406 stars): source-available under a commercial licence.

**Under 1,000 stars**

- Desktop: agentglass (351), Aizen (313), Clave (55), Constellagent (217), dev-3.0 (339), diri (541), Dorothy (360),
  Prowl (709), Runner (626), Termic (348), Termio (735), Unpeel (146), Vicoa (565), wmux (478).
- Web and cloud: Agent Kanban (510), AI Maestro (874), amux (596), CliDeck (161), omg.dev (562), Open Session (429),
  Sortie (246).
- Terminal: agent-manager (738), agentbox (600), Kander (347), OpenKanban (160).
- Agent teams: OmegaStar (21).
- Five of these would otherwise be relevant: Runner (crews with one lead), wmux (named bots, an orchestrator role,
  channels), agentbox (a manager agent, a per-person "double", a team hub), AI Maestro and OmegaStar (agent
  organisations).

**Open source, 1,000+ stars, but no bot concept**

These run parallel sessions or task loops in worktrees, with no agent identity, roles, delegation or project knowledge.

- Cate (2,285): a canvas of parallel agents.
- Codex Monitor (4,391): Codex threads per workspace.
- Claude Squad (8,985): its profiles are only a name and a launch command.
- dmux (1,831): a tmux pane and worktree per task.
- Ralph TUI (2,479): one task loop, with only a progress file between iterations.

## Round 2: teams, collaboration, projects, artifacts and remote workers

Round 2 covers 46 products: the 38 from round 1, Synara, Claude Projects and Glasshouse, and the five open-source apps
with 1,000+ stars that round 1 skipped only for having no bot concept (Cate, Codex Monitor, Claude Squad, dmux, Ralph
TUI). Each product gets one file in [collaboration/](collaboration/). It covers five topics: teams, spaces and
workspaces; collaborative work; projects; artifacts; remote workers and shared cloud. Every claim cites a URL, and repo
links are pinned to one commit per product. [COLLABORATION-COMPARISON.md](COLLABORATION-COMPARISON.md) puts the
products side by side. [COLLABORATION-GAPS.md](COLLABORATION-GAPS.md) lists what Mainframe's design is missing and the
decisions for the owner. The research was done on 17 December 2026.

### Upstream docs, copied as they are

When a product's repository documents one of the five topics (or a bot doc that round 1 summarized), the file is
copied unchanged into [upstream/](upstream/)`<product>/`. Each copy adds one attribution comment at the top: the
source URL at the pinned commit, the licence and the copyright line from LICENSE or NOTICE. Relative links are
rewritten to absolute URLs at that commit. Root-relative docs-site links point to the matching file in the repo, or,
for Paseo and Omnara, to the docs site. A few links stay broken because they are broken in the upstream doc too.

- Copied only under permissive licences: MIT, Apache-2.0, BSD-2/3, ISC, 0BSD, Unlicense, CC-BY, CC0. For any other
  licence, the product file links the docs at the pinned commit and summarizes them.
- Install guides, changelogs and unrelated docs are skipped. Files over 2,000 lines are summarized instead of copied
  (Ghostex `features.md`).
- Some Apache-2.0 repos (Omnara, Herdr, Vibe Kanban) name no copyright holder in LICENSE or NOTICE, and their headers
  say so.

[Upstream licences and notices](licences/README.md) lists the source revision for each repository.

### Copied vs written, per product

246 files were copied for 34 products. Each product file lists its copies with source path and line count.

- **Copied and summarized:** Agent Deck 9, Agent of Empires 7, Agent Orchestrator 9, bb 8, Cate 3, Cezar 8,
  Cloudroom 7, CodeLayer 7, CodeNomad 7, Codex Monitor 3, dmux 1, Fusion 7, Gas Town 8, Ghostex 7, Happier 8, Happy 9,
  Herdr 5, Jean 7, MonoCode 2, Nimbalyst 8, Omnara 8, OpenChamber 9, Orca 12, Paperclip 8, Paradev 9, Parallel Code 7,
  Paseo 8, Ralph TUI 5, Synara 8 (plus `mates.md` from round 1 as [../synara-bots.md](../synara-bots.md)), T3 Code 8,
  Traycer 11, TUIOS 8, Vibe Kanban 8, Zeron 7.
- **Written only, licence not permissive:** Agent Teams, Alethe, Aperant, Claude Squad, Kandev, Maestro and Xum
  (AGPL-3.0); cmux (GPL-3.0-or-later, with BUSL-1.1 server code); Multica (Apache-2.0 plus hosting and branding
  conditions); PandaCode (MIT plus a fork-attribution clause, treated as non-standard).
- **Written only, no repository:** Claude Projects (closed source; Anthropic docs and help articles) and Glasshouse
  (blog posts with no licence).

