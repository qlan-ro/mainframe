# Research: bots and persistent agent teammates in other products

This folder backs the bots design in [OVERVIEW.md](../OVERVIEW.md). Each file covers one product's design across the
same sections (what a bot is, scope, engine, autonomy, work flow, monitoring, memory, teams, UI, safety and pricing),
with a source link for every claim. [COMPARISON.md](COMPARISON.md) puts them side by side and lists what Mainframe's
design is missing and the decisions the owner needs to make. The research was done on 17 December 2026.

## Sources and scope

- **Synara**: [synara.md](synara.md) covers Hubs, the coordinator that every mate is built on. The mates themselves are
  in [../synara-bots.md](../synara-bots.md).
- **Claude Projects** on claude.ai: [claude-projects.md](claude-projects.md).
- **Glasshouse**, a personal frontend for T3 Code, together with the same author's agent setup: [glasshouse.md](glasshouse.md).
- **[yetanotherorchestrator.app](https://yetanotherorchestrator.app/)**, a directory of 80 apps. The owner limited this
  source to open-source apps with at least 1,000 GitHub stars. An app that passed that bar was researched if it has
  anything like named agents, roles, a coordinator that delegates, teams of agents, or a project that carries shared
  agent instructions, knowledge or memory. Star counts were taken from the GitHub API on 17 December 2026. Synara is
  also listed there.

## Covered (38 from the directory, plus the 3 sources above)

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

## Skipped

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
