# TUIOS: teams, collaboration, projects, artifacts and remote workers

TUIOS is a terminal window manager with a per-user daemon that keeps sessions, panes and coding agents running, and
links other machines over SSH. MIT licence. Self-hosted only: no account, no cloud service. Repo pinned at `e8a0be3`.
Round 1 (bots and crews): [../tuios.md](../tuios.md).

## Teams, spaces and workspaces

- **No team, organisation or user model.** The trust unit is one OS user on one machine: "one user on one machine
  always reaches one daemon"
  ([SESSIONS.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/docs/SESSIONS.md#one-daemon-per-user)).
  There is no sign-in; access comes from Unix socket permissions, SSH keys or a web password.
- **The unit is a session**: windows (panes) and workspaces held by the daemon. A client is "only a viewer" that draws
  PTY output and forwards keys
  ([SESSIONS.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/docs/SESSIONS.md#daemon-sessions)).
  `--server NAME` runs a fully separate daemon with its own sessions
  ([SESSIONS.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/docs/SESSIONS.md#running-a-separate-daemon)).
- **Roles and permissions** apply to agents and machines, not people:
  - Pane **grants** (`read`, `write`, `mail`, `fan`, `respond`, `files`, `task`, `admin`) limit what a process in a pane
    may do through tuios; a child agent never runs wider than its parent. See
    [upstream/tuios/grants.md](../upstream/tuios/grants.md).
  - Each machine decides what linked machines may do: `list`, `mail`, `open`, `write`, `respond`, `files`,
    `transcripts`; by default all but `respond`
    ([hosts.md](../upstream/tuios/hosts.md#what-another-machine-allows)).
  - Human clients have no tiers: "Every attached client has full control … There is no per-client permission tier, so
    share a session only with people you would hand the keyboard to"
    ([SESSIONS.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/docs/SESSIONS.md#restart-the-daemon-after-an-update)).
    The one exception is `tuios-web --read-only` ([site: sessions](https://tuios.dev/docs/sessions)).
- **Invitations**: none for people. A phone is "invited" with `tuios pair` (QR code, one use, 5 minutes, fingerprint
  check), which writes a `[hosts.DEVICE]` table with an allow list (default `list`, `mail`) and a forced-command line in
  `~/.ssh/authorized_keys`
  ([SESSIONS.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/docs/SESSIONS.md#adding-a-phone)).
  Scripts and agents on other machines get scoped, expiring **agent tokens** (grants + session + pane, 1 h default,
  30 days max) ([TRP.md](../upstream/tuios/TRP.md#security-model)).
- **Multi-device**: terminal, SSH and browser (`tuios-web`) clients ([site: sessions](https://tuios.dev/docs/sessions)),
  an experimental desktop app (guios) and an Android app in private testing
  ([README](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/README.md#apps)).

## Collaborative work

- **Live shared sessions.** Several clients attach to one session and see the same windows and output; focus is shared
  (last change wins), layout edits are serialised by the daemon, input mode and copy position are per client
  ([site: sessions](https://tuios.dev/docs/sessions)). Session size follows `window_size` = `latest`, `smallest` or
  `largest`, as in tmux
  ([SESSIONS.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/docs/SESSIONS.md#session-size-with-more-than-one-client)).
- **Presence**: a notice when a client joins or leaves is the only presence feature
  ([site: sessions](https://tuios.dev/docs/sessions)). `tuios list-clients` and `tuios whoami` show who is attached
  ([clients.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/skills/tuios/clients.md)).
- **Taking over**: `tuios attach -d` detaches the others; `single_client = true` makes that the default
  ([clients.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/skills/tuios/clients.md#detaching-clients)).
- **Hand-off between agents** goes through task cards (claim, release, stages `todo` → `plan` → `doing` → `verify` →
  `review` → `shipped` → `done`), mail threads, holds (named locks every session sees) and selectors for broadcast
  ([tasks.md](../upstream/tuios/tasks.md),
  [crew.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/skills/tuios/crew.md)).
  A lead's procedure is in [lead.md](../upstream/tuios/lead.md).
- **Review**: `tuios review` diffs a worktree against its base with per-hunk origin (which agent turn, or the person);
  line notes follow the line as the file changes and are sent to the agent "when it comes to rest"; the person reviews
  in the client (`ctrl+b v`)
  ([fleet.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/skills/tuios/fleet.md#reviewing-an-attempt-and-sending-it-notes)).
- **Notifications and attention**: one Inbox across every session and linked machine (approvals, plans, held edits,
  questions, mail to `human`, errors, unseen finished turns, queued outbound mail). See
  [inbox.md](../upstream/tuios/inbox.md). Hosts can be muted in the Inbox
  ([SESSIONS.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/docs/SESSIONS.md#switching-a-host-off)).
  The Android app gets encrypted Web Push via UnifiedPush with Allow, Deny and Reply
  ([tuios-mobile README](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/cmd/tuios-mobile/README.md#push-while-the-app-is-closed)).
- **Conflict handling**: two panes claiming at once get different cards; a card held elsewhere returns `task_held`
  ([tasks.md](../upstream/tuios/tasks.md#take-a-card-do-it-finish-it)). No document or text co-editing.
- **Offline**: mail to a host whose link is down is queued and sent in order later
  ([hosts.md](../upstream/tuios/hosts.md#mail-and-files-across-a-link)); a TRP client resumes after a laptop sleep and
  receives output it missed ([TRP.md](../upstream/tuios/TRP.md#lost-connections)).
- No comments on artifacts, assignment to people, or human-to-human chat. Not documented.

## Projects

- **No project object.** A project is a folder or git repository:
  - The **sessionizer** recipe opens a folder as a session, creating it with `--cwd`; works for a folder on a host too
    ([SESSIONS.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/docs/SESSIONS.md#sessionizer)).
  - **Worktree sessions**: `tuios worktree new BRANCH --agent claude` makes a worktree and a session named
    `<repo>-<branch>`; the rail groups such sessions under their repository; jj workspaces too; optional `setup` command
    runs before the agent
    ([fleet.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/skills/tuios/fleet.md#a-worktree-as-a-session)).
  - **Project task cards**: `tuios task add --project .` ties a card to the repository by origin URL; it "shows in every
    session of the repository and on linked machines"; the machine that added it owns it
    ([tasks.md](../upstream/tuios/tasks.md#cards-for-a-repository-across-machines)).
  - **Project tapes**: a `.tuios.tape` in a folder builds the project's session and layout when you `cd` in, after
    review; trust is per path and content hash, like direnv. See [PROJECT_TAPES.md](../upstream/tuios/PROJECT_TAPES.md).
- Repositories on other machines are found by origin URL under `repos_root` (or common folders), with `--clone` when
  missing ([SESSIONS.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/docs/SESSIONS.md#agents-and-worktrees-on-another-machine)).
- No project home screen, shared instructions, knowledge or memory store. Not documented.

## Artifacts

- **Task card attachments**: screenshots, pane captures, files and links (PR links named `PR #N`) on a card; kept across
  restarts; 8 MiB per file, 20 per card; at most 3 MiB crosses a link
  ([tasks.md](../upstream/tuios/tasks.md#attach-proof-to-a-card)).
- **Session stash**: content-addressed files that live as long as the session (16 MB per file, 256 MB per session),
  attached to mail by path; 8 MB to another machine
  ([mail.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/skills/tuios/mail.md#the-session-stash-a-file-the-reader-can-still-open)).
- **Checkpoints** (versioning of agent output): after each agent turn that changed files, the daemon commits the work
  tree under `refs/tuios/checkpoints/<window>/<n>`; list, diff and restore, with a safety checkpoint before restore
  ([checkpoints.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/skills/tuios/checkpoints.md)).
- **Pane recordings and logs**: asciicast v2 `.cast` files (mode 0600) and raw pane logs
  ([PANE_RECORDING.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/docs/PANE_RECORDING.md),
  [PANE_LOGGING.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/docs/PANE_LOGGING.md)).
- **File copies** between machines with `tuios cp`, run by the daemon, resumable, sha256-checked, written only into the
  receiver's `files_roots`
  ([files.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/skills/tuios/files.md)).
- No documents, previews, canvases or publishing. Not documented.

## Remote workers and shared cloud

See [upstream/tuios/SESSIONS.md](../upstream/tuios/SESSIONS.md) (machines, hosted panes, global sessions, phone,
tailnet), [upstream/tuios/hosts.md](../upstream/tuios/hosts.md) and [upstream/tuios/TRP.md](../upstream/tuios/TRP.md).
Key facts:

- **Where agents run**: local panes; a whole session on another machine (`start-agent -s build:api`, `fan --host`,
  `worktree new --host`), which survives the link; or a **hosted pane** whose process runs remotely inside a local
  session, kept for `hosted_grace` (10 min) after a drop. A **global session** mixes panes from several machines and
  asks which machine for each new window.
- **Registration**: `tuios hosts setup DEST` tests SSH, installs tuios (copy, release, package manager or script),
  starts the daemon, optionally installs a boot service and adds the reverse link (`--both-ways`). Tailscale machines
  can be listed and added; Tailscale SSH check mode surfaces a sign-in URL to the person. tuios never types passwords
  or accepts host keys.
- **Authentication and relay**: host links are SSH. TRP (experimental, off by default) serves a daemon over QUIC with a
  pinned Ed25519 server key and SSH-key or agent-token client auth. A TRP relay for NAT is a draft that "the person who
  owns the servers runs … The tuios project runs no relay"
  ([TRP-RELAY.md](https://github.com/Gaurav-Gosain/tuios/blob/e8a0be3aad4453159df4f88891b137e31623af66/docs/protocol/TRP-RELAY.md)).
- **Who can use a worker**: whoever holds an accepted SSH key or token; each machine's `[hosts]` table caps what a linked
  machine may do. No team pool.
- **Placement**: `start-agent -s any:SESSION` and `fan --host any` pick a machine where the agent is installed, signed in,
  not at a usage limit, has a checkout and is under `machine_cap`; most spare cores wins
  ([hosts.md](../upstream/tuios/hosts.md#agents-and-worktrees-on-another-machine)).
- **What syncs**: the repository by origin URL (each machine has its own checkout); `worktree pull HOST:SESSION` brings
  commits as a git bundle plus uncommitted work back into a new local worktree. Agent state, Inbox and mail cross the
  link; secrets do not (remote `start-agent` refuses `env`). `tuios hosts sync` keeps tuios versions aligned and can
  live-upgrade remote daemons.
- **Offline**: rows from a down link stay listed as `stale`; hosted panes show `[reconnecting]`; queued mail is sent
  when the link returns.
- Billing and quotas: none (free software). Self-hosting is the only model.

## Upstream docs copied

- `upstream/tuios/SESSIONS.md` — `docs/SESSIONS.md`, 1,777 lines; teams (multi-client, access), collaboration, projects
  (sessionizer), remote workers.
- `upstream/tuios/TRP.md` — `docs/TRP.md`, 240 lines; remote workers (QUIC server, pins, agent tokens, resume).
- `upstream/tuios/hosts.md` — `skills/tuios/hosts.md`, 295 lines; remote workers (setup, per-machine capabilities,
  hosted panes, placement on `any`).
- `upstream/tuios/PROJECT_TAPES.md` — `docs/PROJECT_TAPES.md`, 245 lines; projects (per-folder session autorun, trust).
- `upstream/tuios/tasks.md` — `skills/tuios/tasks.md`, 253 lines; collaboration and projects (task cards, dispatch,
  attachments, cross-machine cards); round 1 bot topic.
- `upstream/tuios/lead.md` — `skills/tuios/lead.md`, 301 lines; collaboration (leading a crew); round 1 bot topic.
- `upstream/tuios/grants.md` — `skills/tuios/grants.md`, 189 lines; teams (permissions for panes); round 1 bot topic.
- `upstream/tuios/inbox.md` — `skills/tuios/inbox.md`, 249 lines; collaboration (Inbox, approvals, questions).

Not copied: `docs/AGENT_STATE.md` (6,242 lines, over the copy limit), `skills/tuios/pair.md` (same
content as the phone section of SESSIONS.md), `docs/WEB.md` (points to the docs site).
