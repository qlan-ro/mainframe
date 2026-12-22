# Glasshouse: teams, collaboration, projects, artifacts and remote workers

Glasshouse is one developer's custom web frontend for T3 Code desktop, described in two blog posts; there is no repo
and no licence, and it is "not as a drop-in yet". It keeps T3's bridge, threads, chat, composer and approvals, and adds
**Home** (a "Needs you" queue), **Spaces** and **Pulse**; some panels read the author's own small servers
([glasshouse][gh]). The machines, memory and secrets behind it are in [How I code with agents][cs]. For what T3 itself
provides, see [t3-code.md](t3-code.md). Round 1: [../glasshouse.md](../glasshouse.md).

## Teams, spaces and workspaces

- Single user. Teams, membership, roles, invitations and sign-in beyond T3's own: not documented.
- **Spaces** are per project, not per team: a lead agent plus its related threads ([glasshouse][gh]).
- **Work and personal separation** is by provider account pools, still being tested: a local CLIProxyAPI per
  account, each with its own config home ([coding setup][cs]).
- **Hosting**: a custom build loaded into T3 desktop with **View → Use Custom Frontend…**; it "runs as trusted app
  code" ([glasshouse][gh]). The extra feeds run on the author's servers, reached over Tailscale ([coding setup][cs]).

## Collaborative work

What it adds on top of T3 is about one person deciding fast, not about several people:

- **Needs you queue**: agents post decisions with a stable ID; a sweep finds asks that never reached the board. Card
  identity is decided in code from the threads and links it points at, so a reworded follow-up updates a card instead
  of reopening it ([glasshouse][gh]).
- **Answer on the card**: live questions show one-tap options and **Other…**; approvals show **Approve**,
  **Always allow** and **Decline**; the answer goes to the agent's session through T3's commands without opening the
  chat. Other cards turn a choice into a short instruction the human confirms ([glasshouse][gh]).
- **Hand-off state**: after the human acts, the item shows as handed off while the agent works, then clears
  ([glasshouse][gh]).
- **Dismiss with a reason** (already handled, stale suggestion, not relevant, wrong context) tunes ranking per project
  and card kind ([glasshouse][gh]).
- **Board outside the app**: Linear is the approval board; a card assigned to the human means a decision is due, and
  replies go on the card ([coding setup][cs]).
- **Hand-off between machines**: a `t3-peer` skill moves git state plus a `HANDOFF.md` note through a sync folder
  ([coding setup][cs]).
- **Optimistic archive and delete**: the sidebar updates at once and rolls back if the server refuses
  ([glasshouse][gh]).

## Projects

- **A Space** holds the lead's catch-up line (with its age and a link), waiting decisions, chats, open PRs, and tabs
  for **Meetings** (recaps and decisions) and **Files** ([glasshouse][gh]).
- **Leads come from convention**: pinned threads and naming; T3's thread lineage links work a lead hands off
  ([glasshouse][gh]).
- **The Space outlives its lead.** When a lead's context fills, a fresh agent takes over; files, meetings, PRs and
  child threads stay, and the old lead leaves the active list unless it is working or asking ([glasshouse][gh]).
- The Space row opens the lead chat in one click; a hover icon opens the overview ([glasshouse][gh]).
- Repos, worktrees and project settings come from T3 ([coding setup][cs]).

## Artifacts

- **Files tab** per Space: the lead's docs, attachments and recent file changes. PDF, HTML, CSV, SVG and audio
  preview inline; filters show only the types the Space has, with counts ([glasshouse][gh]).
- File previews, meeting recaps and catch-up text come from the author's own servers; without them those screens stay
  empty or say offline ([glasshouse][gh]).
- Publishing, versioning or sharing with others: not documented.

## Remote workers and shared cloud

- **Two machines**: a Hostinger VPS (Ubuntu, 4 vCPU, 16 GB) runs most agent work and keeps going with the laptop
  closed; the MacBook handles the iOS simulator, signed-in browsers and local apps ([coding setup][cs]).
- **Network**: Tailscale between the server, the Mac and the phone; T3 runs on both machines and the phone connects to
  both ([coding setup][cs]).
- **Shared resources are leased**: Pulse **Devices** shows which thread holds each simulator and a ledger of queued
  and active test slots; dev servers started through the `hum` skill get an owner and a lease
  ([glasshouse][gh], [coding setup][cs]).
- **What syncs**: one skills folder via Syncthing; memory in self-hosted Honcho over MCP; secrets in self-hosted
  Infisical, injected into processes, each machine signing in as itself ([coding setup][cs]).
- **Pulse** shows a self-hosted model gateway (spend, tokens, requests against a daily cap, per-machine errors),
  wallets and a services strip ([glasshouse][gh]).
- **Offline**: "Work that needs my Mac pauses when it sleeps or goes offline" ([coding setup][cs]).
- Sharing workers with other people, billing: not applicable.

## What it adds on top of T3 Code

- A decision queue across all threads with code-based card identity and learning from dismissals.
- Spaces that survive a lead's context rollover, with Meetings and Files.
- A device and test-slot ledger tied to threads.
- Pulse cards for gateway spend, wallets and services.
- Fixes in T3: optimistic archive and delete (19 lines in one T3 file) ([glasshouse][gh]).

## Upstream docs copied

None: the blog posts carry no licence, and there is no repository.

[gh]: https://www.harssha.com/blog/glasshouse.md
[cs]: https://www.harssha.com/blog/coding-setup.md
