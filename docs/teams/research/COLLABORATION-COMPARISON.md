# Comparison: teams, collaboration, projects, artifacts and remote workers

Round 2 of the research (see [README.md](README.md)) compares 46 products on five topics. Each row links to the
product's file in [collaboration/](collaboration/), which carries the source URLs and lists the upstream docs copied
for it. Cells are short. "—" means the product doesn't document it. What Mainframe's design is missing and the
decisions for the owner are in [COLLABORATION-GAPS.md](COLLABORATION-GAPS.md).

Short version: most products are single-user and spread one person's work across their own devices. Fifteen have a
team unit with roles and invitations, and three more add one through an optional server (bb box, CityHall, Paseo Hub). Only a few share a session between people, and they split three ways: read-only, steering
through a queue, or full takeover. Remote workers are common, and almost all of them belong to one person.

## Table A: teams and collaborative work

| Product | Team unit, roles, hosting | Sharing sessions | Other collaboration |
| --- | --- | --- | --- |
| [Synara](collaboration/synara.md) | WorkOS account, personal org; a team is the same org with more members | None between people; Continue on another computer | Public artifact links |
| [Claude Projects](collaboration/claude-projects.md) | claude.ai org, Owner/Admin/User; classic projects Can view/Can edit; new projects single-user | Chats private, snapshot links; Code sessions live Team/Public links | Multi-person steering in Slack (Claude Tag) |
| [Glasshouse](collaboration/glasshouse.md) | Single user | — | Needs-you decision queue; Linear as approval board |
| [Paperclip](collaboration/paperclip.md) | Company; Owner/Admin/Operator/Viewer; people and agents share one membership; invite links | Members read every person-agent chat, only its owner sends | Passage-anchored comments (stale/orphaned); private tasks with grants; atomic checkout |
| [Multica](collaboration/multica.md) | Workspace; owner/admin/member plus project guests; Cloud per seat or self-host | Chats private; run transcripts live to anyone who sees the issue | Assignment, comments, @mentions, inbox subscriptions |
| [Fusion](collaboration/fusion.md) | No users; one dashboard token, login URLs or QR | Server terminals several browsers attach to | Task and steering comments, review tab, ntfy/webhooks |
| [Kandev](collaboration/kandev.md) | Self-hosted; opt-in accounts, owner/maintainer/collaborator/viewer, invite links | Members prompt and take over; prompts queue; viewer read-only | Shared boards, human and agent assignees, secret-Gist export |
| [Agent Orchestrator](collaboration/agent-orchestrator.md) | Cloud org, owner/admin/member; members see every session | Can watch / Can write with agent-permission cap; turn lease (Request turn, Take over) | Forks |
| [Vibe Kanban](collaboration/vibe-kanban.md) | Org on self-hosted server; Admin/Member; 7-day email invites | Not shared | Issues with assignees, comments, sub-issues; linked workspace status and PR |
| [Agent Teams](collaboration/agent-teams.md) | Agent teams only; one local user | — | Human-to-agent review; notifications carry no content |
| [Gas Town](collaboration/gas-town.md) | One human per town; paid team server separate | tmux attach, feed, dashboard | Wasteland: federated claims, peer-stamped completion |
| [Orca](collaboration/orca.md) | No team; shared machines (link) and shared bots (≤50 accounts) | Through bots: "Who can ask" start, steer, approve, stop, stamped | Batched line review notes |
| [Happy](collaboration/happy.md) | Team server: WorkOS org, owner/member; Cloud: nested groups, ~20 permissions | Team server shares every session; members type under their name | Presence, viewers, Feed, loop-in |
| [Happier](collaboration/happier.md) | One account per relay; Friends (experimental); Teams announced | View / Edit / Manage plus approve switch; expiring public read-only links | Durable offline queue, versioned writes |
| [Omnara](collaboration/omnara.md) | Org owner/admin/member; project admin/developer/operator/viewer | Queued or steering input with actor; first approval wins | Slack approvals without an account |
| [cmux](collaboration/cmux.md) | cmux.com teams admin/member, $60 seat | Several viewers on one Cloud terminal, presence | Team contacts and group chats |
| [Nimbalyst](collaboration/nimbalyst.md) | Stytch org Owner/Admin/Member, per-project grants | Never, except read-only expiring links | Share to Team, live co-editing, comments, rooms, DMs |
| [Ghostex](collaboration/ghostex.md) | Workspace per company on team's own Convex; owner/member | Collab link plus code; guest messages wait for owner (Ask me / Send / View) | Slack request → one ticket → one session |
| [PandaCode](collaboration/pandacode.md) | Single user; per-host device grants View/Control/Full | Own devices mirror a task and can steer and approve | Signed, pinned comments on design artboards |
| [MonoCode](collaboration/monocode.md) | Single user | Several clients reattach to host sessions | — |
| [Parallel Code](collaboration/parallel-code.md) | Single user; sharing a non-goal | — | Agent reviews and hand-offs only |
| [Xum](collaboration/xum.md) | One user per server | — | Chats message each other only with a user-set tag |
| [Agent Deck](collaboration/agent-deck.md) | No accounts; owner token; scoped tokens for assistants | Export/import as redacted JSON; tmux viewers | Fleet kanban, push |
| [OpenChamber](collaboration/openchamber.md) | No team; per-device password, passkeys; teams planned | — | Agent pages answered by link plus PIN; config shared via Git |
| [CodeNomad](collaboration/codenomad.md) | No team; host password, ≤32 paired devices | Own devices see the same conversations | — |
| [Paseo](collaboration/paseo.md) | Daemon principals (owner/operator/viewer presets); Hub org owners/admins/members | Not shared; `workspace.read` exposes all | Hub run per Slack thread, issue or PR |
| [Paradev](collaboration/paradev.md) | Org owner/admin/member, teams, per-resource access; SSO Enterprise | Share a cloud workspace or host: teammate can prompt | Element-pinned page comments; Mine/Team automations |
| [Traycer](collaboration/traycer.md) | Task Owner/Editor; team for billing | Agents private; "Share my agents" view and clone | Live co-edited artifacts, anchored comments, @mentions |
| [bb](collaboration/bb.md) | Owner per server; bb box: owner/member, invite links | Own devices only | Task comments to agent threads |
| [Alethe](collaboration/alethe.md) | Single user | — | Cross-provider hand-off packet with redaction |
| [Aperant](collaboration/aperant.md) | Single user; teams only in a design doc | — | PR reviews to GitHub |
| [CodeLayer](collaboration/codelayer.md) | WorkOS org Member/Admin, teams; hosted cloud closing | Time-limited multiplayer prompting, presence, attributed messages | Task ACL read/comment/edit; diff and artifact comments |
| [Maestro](collaboration/maestro.md) | No team; Web Login equal operators | Several people drive one hosted agent via a shared queue | Per-host shared history files |
| [TUIOS](collaboration/tuios.md) | OS user per daemon; pane grants | Live multi-client, full control | Task cards, mail, one inbox across machines |
| [Agent of Empires](collaboration/agent-of-empires.md) | Single-user daemon; CityHall: OIDC, invites, permission-key roles | Many viewers, one key writer, explicit takeover | — |
| [Cloudroom](collaboration/cloudroom.md) | Business org admin/member, invites | Classifier shares team threads per member's rule; lock wins; take over | Messages-only public links, secrets removed |
| [Cezar](collaboration/cezar.md) | One OS user; shared Basic-Auth | — | Review gate, Now list across devices |
| [Herdr](collaboration/herdr.md) | OS account | Screens share terminals; `hc attach` takeover | "Seen" syncs only when really viewed |
| [Jean](collaboration/jean.md) | One shared token per instance | — | Phone presence gates push |
| [T3 Code](collaboration/t3-code.md) | One owner per server; T3 Connect links 3/10/100 hosts | Guest link: one person, 24 h, messages wait as Requests | Read-only following of linked threads |
| [Zeron](collaboration/zeron.md) | Local or Synced profile; per user | Own devices queue, host executes | Edit leases on queued messages |
| [Cate](collaboration/cate.md) | Workspace = folder plus daemon; paired devices full access | Devices share one live workspace and PTY | Presence, Yjs buffers |
| [Codex Monitor](collaboration/codex-monitor.md) | Single user | — | — |
| [Claude Squad](collaboration/claude-squad.md) | Single user | — | — |
| [dmux](collaboration/dmux.md) | No accounts; committed team defaults | — | Agent A/B runs |
| [Ralph TUI](collaboration/ralph-tui.md) | Single user | — | Jira and Linear write-back comments |

## Table B: projects and artifacts

| Product | Project unit and contents | Artifacts | Versions and publishing |
| --- | --- | --- | --- |
| [Synara](collaboration/synara.md) | Folder(s) on one computer; linked projects across computers; repo-less Hubs with memory and Library | Private HTML/JSX drafts; Design canvas | Alto: anyone-with-link pages, update keeps link; git-versioned Library |
| [Claude Projects](collaboration/claude-projects.md) | Coordinator plus cloud threads, Overview lanes, memory, instructions, optional repos, files | Thread outputs in the Context tab; claude.ai artifacts | Viewer/Commenter/Contributor/Editor; org or public links; personal or shared storage |
| [Glasshouse](collaboration/glasshouse.md) | Space per project (lead, decisions, PRs, Meetings, Files); outlives its lead | Files tab with PDF/HTML/CSV/SVG/audio previews | None |
| [Paperclip](collaboration/paperclip.md) | Groups tasks; several GitHub repos (one primary), local folder, env, budget, privacy | Task documents, attachments, work products; company Artifacts page | Versioned task documents; sandboxed HTML preview |
| [Multica](collaboration/multica.md) | Groups issues; lead, workflow, linked repos; each member binds a local folder per daemon | Issue deliverables; Workspace Docs co-edited live | Re-upload makes a new version; publishing a private doc keeps link and history |
| [Fusion](collaboration/fusion.md) | Git work tree in a central registry; multi-repo project = worktree per repo | Registry of documents, images, media; gallery | Task document revisions with conditional saves |
| [Kandev](collaboration/kandev.md) | Workspace (repos, workflows, tasks); optional Agent Project with coordinator and context folder | Markdown plan per task; Office docs; canvases (static web apps) | Canvas releases immutable; only the user promotes |
| [Agent Orchestrator](collaboration/agent-orchestrator.md) | Repo, multi-repo workspace or Scratch; per-role agents, rules; Cloud: encrypted env, admin-only instructions | Per-session artifact folder | Automatic versions; agents publish private links only, user widens |
| [Vibe Kanban](collaboration/vibe-kanban.md) | Local project groups repos; server project is a board; workspace = task across repos | Diffs, preview browser, notes, attachments | None |
| [Agent Teams](collaboration/agent-teams.md) | Folder or repo; reusable team definition with a per-project copy | Task attachments, read-only previews | None |
| [Gas Town](collaboration/gas-town.md) | Rig = one repo (config, directives, Dolt issues, clones, worktrees); convoys span rigs | Branches, merge requests, beads | Dolt commits; JSONL archive |
| [Orca](collaboration/orca.md) | Repo or folder on one host; task worktrees; multi-repo task folders; `orca.yaml` | HTML or Markdown files | Public links <10 MiB; only a human may enable agent publishing; unpublish always allowed |
| [Happy](collaboration/happy.md) | Folder or repo at the root of a nested workspace tree; compute record | Global catalog incl. collaborative todo, doc, calendar, HTML apps with storage | Immutable version per save, no draft; Auto-mode edits to others' artifacts go to review |
| [Happier](collaboration/happier.md) | No object; headings from working directory | Files tab; peer-to-peer transfer ≤2 GiB | None |
| [Omnara](collaboration/omnara.md) | Container for agents, configs, memory stores, secrets, skills; resources by grant; no repo | Immutable files per agent, digest-checked | None |
| [cmux](collaboration/cmux.md) | None; workspaces, `cmux.json`; proposed per-user work environment with revisions | Markdown panel, previews, pane canvas | Disk checkpoints only |
| [Nimbalyst](collaboration/nimbalyst.md) | Folder plus 8 attached; team project = repo matched by `origin` | Editors, `.canvas` board; Share to Team keeps link to local file | Author history, compare, restore; encrypted links 1/7/30 days |
| [Ghostex](collaboration/ghostex.md) | Folder or repo; copies with the same remote merge | Live pages, Ghostex Apps with own data and declared permissions | App keeps address on republish; Share Links with passcode and expiry |
| [PandaCode](collaboration/pandacode.md) | Registered folder; four-stage board | Design artboards, tokens, comments in `.pandacode/design/` | Git only |
| [MonoCode](collaboration/monocode.md) | Local or SSH folder; Monos span projects | Notes; Markdown or sandboxed HTML documents | Overwrite |
| [Parallel Code](collaboration/parallel-code.md) | Folder; Overview/History/Memory/Schedules page; agent-proposed memory with citations | Library snapshot per closed task; document workspaces | Git-backed versions, agent proposals, passage comments |
| [Xum](collaboration/xum.md) | Directory with workspaces, runtime defaults, secrets, AGENTS.md layers; multi-repo | Scratch `artifacts/` folder; project shelf | Read-only pinned copies |
| [Agent Deck](collaboration/agent-deck.md) | None; nested groups with policy | — | — |
| [OpenChamber](collaboration/openchamber.md) | Folder with notes, todos, plans, memory; each item personal or in a repo file | Agent pages (sandboxed HTML); plans | Encrypted share for two days; none |
| [CodeNomad](collaboration/codenomad.md) | Folder tab; worktrees move conversation families; Missions | Files panel previews, mission reports | Git only |
| [Paseo](collaboration/paseo.md) | Repo with workspaces; `projectKey` groups one project across hosts | Files, diffs, screenshots | None |
| [Paradev](collaboration/paradev.md) | Org-wide repo record attached per machine; cloud env ≤20 repos | Pages: agent-published HTML with storage | Versioned at a stable link; you/org/public; pinned comments for agents |
| [Traycer](collaboration/traycer.md) | Task holds agents, artifacts, terminals, folders; `.traycer/` per repo | Typed tree: spec, ticket, story, review, HTML, canvas | Every edit versioned with author; no draft/publish |
| [bb](collaboration/bb.md) | Repo with per-machine sources; environments; `.bb/AGENTS.md` | Docs vaults (Markdown, HTML) on any host | Inline diffs to accept or reject; no versions |
| [Alethe](collaboration/alethe.md) | Group → Project → Terminal; cloud project relinks by git remote | Result files, HTML report | Synced settings docs with `If-Match` versions |
| [Aperant](collaboration/aperant.md) | Local repo; project index of services and conventions | Spec folders, plans, QA reports | Git only |
| [CodeLayer](collaboration/codelayer.md) | Org project with repos list, private flag, team; `workspace.json` plus local override | Task files synced when an agent touches them | Numbered version per write; public links off/view/comment |
| [Maestro](collaboration/maestro.md) | None; agent = named session on one directory | Concerto live views, playbooks | Gist or HTML export |
| [TUIOS](collaboration/tuios.md) | Folder or repo; task cards found by origin | Task attachments, file stash, recordings | Per-turn git checkpoints with restore |
| [Agent of Empires](collaboration/agent-of-empires.md) | Registered repo; worktree, multi-repo, sandbox or scratch; CityHall bundle | — | — |
| [Cloudroom](collaboration/cloudroom.md) | GitHub repo with sources on several machines; Local/Worktree/Personal/Cloud | Branch per thread, previews | None |
| [Cezar](collaboration/cezar.md) | Registered repo; tags; settings bundle matched by git remote | Per-run artifacts folder outside the worktree | Impact report versioned |
| [Herdr](collaboration/herdr.md) | None; spaces follow a folder | — | — |
| [Jean](collaboration/jean.md) | Folder > project > worktrees > sessions; canvas overview by status | Saved contexts, recaps | None |
| [T3 Code](collaboration/t3-code.md) | Folder record per environment; multi-repo; settings cascade with inspector | Inline HTML visual replies, MCP Apps | None |
| [Zeron](collaboration/zeron.md) | Space = device + folder, grouped by root commit | Inline visuals, images, dev previews | None |
| [Cate](collaboration/cate.md) | One folder per workspace; canvas home; trust outside the repo | Panels; editor drafts agents read | None |
| [Codex Monitor](collaboration/codex-monitor.md) | Folder; worktree and clone children; home dashboard | — | — |
| [Claude Squad](collaboration/claude-squad.md) | None; runs inside a repo | Commits | — |
| [dmux](collaboration/dmux.md) | Repo with `.dmux/`; several repos per session; nested worktrees | Commits; tunnelled dev URL | — |
| [Ralph TUI](collaboration/ralph-tui.md) | Repo with `.ralph-tui/`; tasks from prd.json, Beads, Jira, Linear | Commits, logs | — |

## Table C: remote workers and shared cloud

| Product | Where agents run | Pairing and route | Who can use a worker | Self-host |
| --- | --- | --- | --- | --- |
| [Synara](collaboration/synara.md) | Own computers, VPS, SSH hosts | 9-min code plus fingerprint; Cloudflare tunnel per host | Owner, or whole org if discoverable | Hosts yes |
| [Claude Projects](collaboration/claude-projects.md) | Anthropic sandbox per thread; self-hosted runners; local via Remote Control | Runners poll outbound | Org-shared environments; runner locked to one owner at a time | Runners only |
| [Glasshouse](collaboration/glasshouse.md) | T3 on a VPS and a Mac | Tailscale | One person | Yes |
| [Paperclip](collaboration/paperclip.md) | Host, SSH machines, sandbox plugins | Runner dials out; Tailscale | Instance-wide, admin-managed | Yes |
| [Multica](collaboration/multica.md) | Members' machines, VMs, containers | Daemon dials out over WebSocket | Private, public, or chosen members | Yes |
| [Fusion](collaboration/fusion.md) | Engine anywhere; Docker | URL plus API key; one shared database | Whole installation | Yes |
| [Kandev](collaboration/kandev.md) | Worktree, Docker, SSH, Kubernetes, Sprites | Server uploads a helper, forwards its port | Shared or private executors | Yes |
| [Agent Orchestrator](collaboration/agent-orchestrator.md) | Local, own hosts, Cloud sandboxes (own VM, Coder, BYO Daytona/E2B) | One-time code, per-device tokens, Cloudflare tunnel | Org | Hosts yes, control plane no |
| [Vibe Kanban](collaboration/vibe-kanban.md) | Own machine only | SPAKE2 code, signed requests, WebRTC then relay | Owner | Yes |
| [Agent Teams](collaboration/agent-teams.md) | Local | — | One person | — |
| [Gas Town](collaboration/gas-town.md) | tmux or Docker; proposed sandboxes behind an mTLS proxy | Per-agent certificates (proposed) | One person | Yes |
| [Orca](collaboration/orca.md) | Local, SSH host, Remote Orca Server, cloud VM | Per-client revocable tokens; Tailscale, LAN, relay for phones | Every paired client, full access | Yes |
| [Happy](collaboration/happy.md) | Local, remote daemons, runners, Happy Cloud computers | WireGuard (Tailcat), runner tokens; credentials injected by proxy | Shared or private computers | Yes |
| [Happier](collaboration/happier.md) | Own machines | QR, web login, SSH; encrypted relay | One account | Yes |
| [Omnara](collaboration/omnara.md) | Tools on BYO machines or 13 sandbox providers; loop in control plane | Daemon dials out with one-time token | Org machines granted to projects | Yes |
| [cmux](collaboration/cmux.md) | Mac, SSH hosts, team Cloud microVMs | 5-min invitations; WireGuard | Team owns Cloud machines | No (BUSL) |
| [Nimbalyst](collaboration/nimbalyst.md) | Desktop, headless node, Cloudflare sandbox in own account | E2E personal sync, QR | One person | — |
| [Ghostex](collaboration/ghostex.md) | Paired computers, Claude cloud, Cloud Boxes in own account | Relay, Tailscale, SSH; three-word approval | One person | Partly |
| [PandaCode](collaboration/pandacode.md) | Own computers, servers, ~20 cloud sandbox providers | E2E relay, GitHub sign-in | One person; per-device grants | Relay yes |
| [MonoCode](collaboration/monocode.md) | Desktop or SSH host as user service | SSH tunnel; per-desktop credential | One person | Yes |
| [Parallel Code](collaboration/parallel-code.md) | Local, Docker | LAN or Tailscale token | One person | — |
| [Xum](collaboration/xum.md) | Local, SSH, Coder, containers | System ssh or Coder CLI | One person | Yes |
| [Agent Deck](collaboration/agent-deck.md) | Remote installs, SSH hosts, Docker, sandbox providers | Controller connects out over SSH | One person | Yes |
| [OpenChamber](collaboration/openchamber.md) | Other OpenChamber machines, Docker spaces | Pairing link, address or SSH; E2E relay | Owner | Yes |
| [CodeNomad](collaboration/codenomad.md) | One self-hosted host | HTTPS with pin, OpenTunnel relay, SSH | Paired devices | Yes |
| [Paseo](collaboration/paseo.md) | Daemon anywhere; daemon-to-daemon delegation | SSH, E2E relay by QR, Tailscale | Hub only after the owner grants `hub.execute` | Yes |
| [Paradev](collaboration/paradev.md) | Local, hosts, own server, cloud sandbox | Login or API key; Paradev Relay | Per member or team | No |
| [Traycer](collaboration/traycer.md) | Personal hosts, team computers, cloud sandboxes | CLI login, one-hour install token; E2E relay | Owner or team (billed to team) | No |
| [bb](collaboration/bb.md) | Server host, enrolled machines, Modal sandboxes | One-time code; relay, Tailscale, LAN | Owner; bb box: everyone, named members, or read-only | Yes |
| [Alethe](collaboration/alethe.md) | Local only | LAN QR web view | One person | — |
| [Aperant](collaboration/aperant.md) | Local only | — | One person | — |
| [CodeLayer](collaboration/codelayer.md) | Desktop, VM, container, SSH host; sandboxes by teleport | Device login or launch token; outbound only | Org-visible | Yes |
| [Maestro](collaboration/maestro.md) | Local or SSH hosts | SSH tunnel, no pairing | Anyone with the SSH login | Yes |
| [TUIOS](collaboration/tuios.md) | SSH-linked hosts | QUIC with pinned keys; own relay | Per key | Yes |
| [Agent of Empires](collaboration/agent-of-empires.md) | Local daemon; CityHall per-user containers | Tunnel, token plus QR, passkeys | One person; CityHall one workspace per user | Yes |
| [Cloudroom](collaboration/cloudroom.md) | Mac, enrolled machines, own VPS, hosted sandbox per thread | Relay or Tailscale | Per account; org Cloud environment | Core only |
| [Cezar](collaboration/cezar.md) | Host laptop or VPS; paid cloud sandbox | Basic-Auth proxy; phone by QR to E2E relay | One person | Yes |
| [Herdr](collaboration/herdr.md) | Any machine via SSH or a `--via` command | SSH | One person | Yes |
| [Jean](collaboration/jean.md) | Desktop or Linux server | SSH install with managed tunnel; URL plus token | One person | Yes |
| [T3 Code](collaboration/t3-code.md) | Server on each machine; peer-linked environments | T3 Connect brokers credentials; Cloudflare tunnels, LAN, SSH | Owner; load balancing across own machines | Servers yes |
| [Zeron](collaboration/zeron.md) | Own devices; Cloud sandbox per session | Durable Object relay; credential vault | One person; ≤5 awake sandboxes | — |
| [Cate](collaboration/cate.md) | Where the files are (local, SSH, WSL) | Noise-pinned pairing; relay sees ciphertext | Paired devices | Yes |
| [Codex Monitor](collaboration/codex-monitor.md) | Daemon on own machine | Shared token over Tailscale | One person | Yes |
| [Claude Squad](collaboration/claude-squad.md) | Local tmux | — | One person | — |
| [dmux](collaboration/dmux.md) | Local tmux | — | One person | — |
| [Ralph TUI](collaboration/ralph-tui.md) | Any instance with `--listen` | 90-day server token plus 24-hour connection token | One operator | Yes |
