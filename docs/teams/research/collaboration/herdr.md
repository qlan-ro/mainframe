# Herdr: teams, collaboration, projects, artifacts and remote workers

Herdr is a desktop app (`herdr-app`) and a background terminal server (`herdr-core`, CLI `hc`) for running coding
agents in terminals that outlive the window, with a phone app that connects to the same machines. Apache-2.0. Local
and self-hosted: no account is needed for the documented features. herdr-core is pinned at `0a7e36a`, herdr-app at
`11ca88f`. Round 1 (bots): [../herdr.md](../herdr.md).

Links below use these commits:

- core: `https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/`
- app: `https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/`

## Teams, spaces and workspaces

- **No users, teams or roles in the documented product.** The site says "No account, and your terminals never pass
  through us" ([herdr.dev](https://herdr.dev/)); the phone app has "No sign-in" ([mobile](https://herdr.dev/mobile/)).
- **The trust boundary is the OS account.** Core listens on a local Unix socket (named pipe on Windows) with mode
  0700 directories; "There is no separate API password or per-client permission check" and "Other programs running
  as your account are part of the trust boundary"
  ([security.md](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/security.md)).
- **Sessions** (`HC_SESSION`) separate terminals and state, "not permissions"
  ([security.md](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/security.md#sessions)).
- **Space, tab, pane.** "A **space** holds work on one machine, usually in one repo. Each space has **tabs**. Split a
  tab into **panes**" ([app README](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/README.md#find-your-work)).
  The site suggests "a space for each repo and a tab for each task" ([herdr.dev](https://herdr.dev/)).
- **Herdr Network (in source, hidden from help).** herdr-core contains a "Decentralized admin-device network
  membership, E2EE QUIC transport, and hosted/self-hosted relay coordination" module
  ([network.rs](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/crates/herdr-core/src/network.rs)).
  Its commands `hc login`, `hc invite`, `hc join` and `hc network` are marked `hide = true`
  ([cli.rs](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/crates/herdr-core/src/cli.rs#L114-L125))
  and do not appear in the generated command reference. From the argument definitions
  ([cli/network.rs](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/crates/herdr-core/src/cli/network.rs)):
  - `hc login` signs in "to Herdr Cloud" (default `https://cloud.herdr.dev`) through browser approval, "to start or
    attach your encrypted device network".
  - `hc invite` creates an invite code (`herdr-invite/2:...`) as admin or non-admin. `--inbound` and `--outbound`
    scope who may connect to or from the device (everyone, nobody/off, or named devices). `--ttl` limits "member access
    duration" and implies non-admin.
  - `hc network new --relay <url>` creates "a fresh self-hosted network using your own relay", claimed with a one-time
    token from `herdr-relay --self-hosted`.
  - Membership is a signed chain with operations `genesis`, `add_member`, `revoke_member`, `set_admin`, `set_policy`,
    `set_expiry` and `set_relays`, capped at 256 members
    ([chain.rs](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/crates/herdr-core/src/network/chain.rs)).
  - In the app, Add machine "opens Your herd by default. Sign in to start a herd, paste an invite to join one, or
    create a one-time QR and join command for another device"
    ([app AGENTS.md](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/defaults/AGENTS.md#L898-L900)).
  - Whether a herd is meant for one person's devices or for several people is not documented. Pricing and quotas are
    not documented.

## Collaborative work

- **Nothing between people is documented.** No session sharing, comments, reviews, assignment or presence. Community
  sharing is limited to layouts and mods published in the gallery ([herdr.dev](https://herdr.dev/),
  [guide](https://herdr.dev/guide/)).
- **Several screens, one state.** "Each machine keeps its spaces, tabs and splits in its core. Connected screens share
  that structure and the live terminals, but keep their own focus and zoom"
  ([app README](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/README.md#work-on-another-machine)).
- **Conflicts:** "On simultaneous edits the newest accepted document wins (no merging)"
  ([app AGENTS.md](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/defaults/AGENTS.md#L98-L105)).
- **Seen and pinned state across clients** live in terminal labels: `herdr.seen=<turn>` and `herdr.pinned=1`. "Look
  at an agent on one client and it stops being 'done' on all of them". Only a client actually in front of someone
  writes `seen`, once per turn, so a screen in an empty room does not clear everyone's "done". See
  [upstream/herdr/labels.md](../upstream/herdr/labels.md).
- **Take over a terminal:** `hc attach` puts your terminal on a running one; Ctrl+\ detaches without ending it
  ([core README](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/README.md#run-it-and-come-back)).
- **Draft wait:** sends and parent notes wait up to 60 seconds after your last key while you have an unfinished draft
  in the terminal ([core README](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/README.md#draft-wait)).
- **Notifications:** the phone app shows a banner while open when an agent needs you or is done; push when closed is
  not described ([mobile](https://herdr.dev/mobile/)). The guide shows a mod that calls ntfy.sh for phone pings
  ([guide](https://herdr.dev/guide/)).
- **Offline:** not documented. Remote work keeps running while the laptop sleeps
  ([app README](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/README.md#work-on-another-machine)).

## Projects

- **No project object.** The nearest unit is the space. An unnamed space "follows its first terminal's folder" and
  shows its repo ([app README](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/README.md#find-your-work),
  [app AGENTS.md](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/defaults/AGENTS.md#L111-L121)).
- **Worktrees as spaces.** The shipped `worktree` mod offers New, Open and Remove worktree. Checkouts go to
  `<worktrees.directory>/<repo>/<branch>` on the space's machine (default `~/.herdr/worktrees`), and the sidebar
  "nests worktree spaces under their repo's and shows each space's repo, branch, ahead/behind and uncommitted changes"
  ([app AGENTS.md](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/defaults/AGENTS.md#L1175-L1184)).
- **Instructions and roles** come from templates (Markdown files with a command and opening instructions), shared
  across sessions in one config home; see [upstream/herdr/templates.md](../upstream/herdr/templates.md). Agents read
  `hc --skill` and `~/.config/herdr-app/AGENTS.md` ([guide](https://herdr.dev/guide/)).
- Project memory, knowledge, tasks or a project home screen: not documented. Multi-repo projects: not documented.

## Artifacts

- **No artifact model.** Outputs are what agents write to disk and terminal history.
- **Viewing files:** mod panes can be "a markdown viewer, a board, a git panel", and the default layout has Files and
  Changes panels beside the panes ([app AGENTS.md](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/defaults/AGENTS.md#L135-L140)).
- **Moving files:** `hc put box/build ./report.txt` sends a file beside a terminal on another machine;
  `hc file read|write|edit --on box` edits remote files; pasting an image into a remote terminal copies it there
  ([machines.md](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/machines.md#commands-and-files-without-a-terminal),
  [app AGENTS.md](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/defaults/AGENTS.md#L840-L842)).
- **Terminal state as output:** saved screens and history live in the core's state directory, unencrypted, and "may
  contain secrets" ([security.md](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/security.md#state-and-endpoints)).
- Versioning, publishing, sharing: not documented. Layouts and mods are shared publicly through GitHub repos tagged
  `herdr-layout` and listed on herdr.dev
  ([app AGENTS.md](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/defaults/AGENTS.md#L655-L692)).

## Remote workers and shared cloud

See [upstream/herdr/machines.md](../upstream/herdr/machines.md) and
[upstream/herdr/security.md](../upstream/herdr/security.md). Key facts:

- **Where agents run:** in herdr-core on any machine: this computer, a server or VM over SSH, WSL, or a sandbox
  reached through a custom `--via` command (Fly, Vercel Sandbox). "The remote core owns its programs, terminal history,
  and files"; the local core "keeps the machine connection and combines terminal lists and events"
  ([machines.md](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/machines.md#what-runs-where)).
- **Registering a worker:** `hc machine add user@host --name box` uses SSH config, keys and host keys; it offers to
  copy hc there if missing (`--install` for scripts). On Linux it enables lingering so programs survive logout. Short-
  lived sandboxes can be added `--hidden`.
- **Auth:** "SSH handles login, host keys, and encryption." Core "does not add another encryption layer or
  authenticate a remote user itself". Adding a machine "gives local clients access to its hc account's commands,
  files, and terminals" ([security.md](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/security.md#remote-trust)).
- **Who can use it:** whoever holds SSH access to that account. No team or organization sharing is documented.
- **Reconnect:** core retries lost connections; on auth failure it shows `needs_login` and backs off 2, 5, then every
  10 minutes ([machines.md](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/machines.md#when-something-goes-wrong)).
- **Devices:** the phone app talks to herdr-core on each machine "over SSH, with nothing in between"; Tailscale or any
  VPN works away from home; it suggests other machines from Herdr's list, SSH config and Tailscale devices
  ([mobile](https://herdr.dev/mobile/)). Viewing from the phone "never resizes anything on your computer".
- **Hand-off between devices:** sessions do not move; every client attaches to the same live terminals on the machine
  that runs them ([app README](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/README.md#work-on-another-machine)).
- **Survival:** remote work keeps running while the laptop sleeps or the app is closed. After a reboot or core stop,
  kept panes come back as a shell in the same folder; agents are not restarted unless the program supports OSC 7577
  resume ([herdr.dev](https://herdr.dev/),
  [app README](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/README.md#find-your-work)).
- **Relay (source only):** Herdr Network uses iroh QUIC with hosted relays (`relay-eu1.herdr.dev`,
  `relay-us1.herdr.dev`) or a self-hosted relay, and adds `hc forward <machine> <port>` and `hc stream --on <machine>`
  for port forwarding and byte streams to network machines
  ([network.rs](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/crates/herdr-core/src/network.rs#L44-L47),
  [commands.md](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/commands.md#hc-forward)).
  Outbound-only members appear under "Other devices" and stay out of machine pickers
  ([app AGENTS.md](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/defaults/AGENTS.md#L916-L919)).
- **Billing:** free; no hosted compute ([herdr.dev](https://herdr.dev/), [mobile](https://herdr.dev/mobile/)).
- **Self-hosting:** everything runs on your machines; a self-hosted relay is supported in source.

## Upstream docs copied

- `upstream/herdr/machines.md`: herdr-core `docs/machines.md`, 170 lines. Remote workers (SSH, `--via`, sandboxes,
  remote files, reconnecting).
- `upstream/herdr/security.md`: herdr-core `docs/security.md`, 112 lines. Teams/trust boundary, sessions, remote trust,
  state storage.
- `upstream/herdr/templates.md`: herdr-core `docs/templates.md`, 89 lines. Agent roles (bot doc summarized in round 1),
  project instructions.
- `upstream/herdr/labels.md`: herdr-app `docs/labels.md`, 68 lines. Collaboration across clients (seen and pinned
  state, last writer wins).
- `upstream/herdr/README.md`: herdr-app `README.md`, 155 lines. Spaces, tabs and panes; working on another machine;
  connected screens.

Not copied: herdr-app `defaults/AGENTS.md` (1,539 lines, mostly the layout and mod API; cited by line instead) and
herdr-core `docs/commands.md` (generated command reference).
