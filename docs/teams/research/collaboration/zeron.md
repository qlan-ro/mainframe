# Zeron: teams, collaboration, projects, artifacts and remote workers

Zeron is an MIT-licensed, local-first desktop (Rust and Luau), mobile and headless workspace for third-party coding
agents. With no account, everything stays on the device. Signing in adds sync between one person's devices through
Cloudflare Durable Objects and an optional hosted **Cloud** that runs each session in its own sandbox. Repo pinned at
`83e1513`. Round 1 covered delegation: [../zeron.md](../zeron.md).

## Teams, spaces and workspaces

- **Two profiles, chosen at engine start.** `Local` (no account, no online transport) or `Synced` (a saved WorkOS
  session). The engine "never re-resolves an open store because `AuthState` changed", so sign-in cannot swap
  databases mid-run ([ARCHITECTURE](../upstream/zeron/ARCHITECTURE.md)).
- **Organizations exist for storage, not sharing.** Synced data lives under `orgs/{org_id}/{user_id}/`; the app has
  an org gate ("Create your workspace" plus memberships) ([ARCHITECTURE](../upstream/zeron/ARCHITECTURE.md),
  [PARITY][parity]). The workspace registry is a private per-user room, and its rows "are never visible to every
  member of an organization" ([ARCHITECTURE](../upstream/zeron/ARCHITECTURE.md)).
- **Trust boundary is the account.** "Devices signed in to the same account can read and write each other's workspace
  files, so only sign in devices you trust" ([README][readme]). Ignored files such as `.env` are reachable by peers;
  `.git` is not ([ARCHITECTURE](../upstream/zeron/ARCHITECTURE.md)).
- **Sign-in**: WorkOS through the edge `/auth/*` routes; loopback callback when headed, paste-code when headless
  ([ARCHITECTURE](../upstream/zeron/ARCHITECTURE.md)).
- Local sessions are never uploaded on sign-in; copying sessions between profiles is deferred work
  ([ARCHITECTURE](../upstream/zeron/ARCHITECTURE.md)).
- **Member cards**: a public profile card at `zeron.sh/@username` (first name, number, join date, badges) ([card-web][card]).
- Teams, roles, invitations to shared spaces: not documented.

## Collaborative work

Everything here is one person across devices; sharing with other people is not documented.

- **Any device drives any chat.** Phones and desktops enqueue sends, steers and answers as durable commands in the
  chat's document; only the chat's host device executes them ([ARCHITECTURE](../upstream/zeron/ARCHITECTURE.md)).
- **Shared message queue**: any device can enqueue and reorder; only the host delivers, removes or grants an edit
  lease ([message-queue](../upstream/zeron/message-queue.md)).
- **Sync model**: transcripts are Loro CRDT documents; the sidebar registry is a row table with per-field hybrid
  logical clocks, last write wins ([ARCHITECTURE](../upstream/zeron/ARCHITECTURE.md),
  [registry-sync](../upstream/zeron/registry-sync.md)).
- **Presence**: ephemeral room frames, not durable heartbeats ([ARCHITECTURE](../upstream/zeron/ARCHITECTURE.md)).
- **Offline**: every client keeps its own copy and can open any chat it loaded before with the host offline. A message
  to an offline host waits in a durable queue on the chat's Durable Object until the host confirms it saved it. A chat
  never loaded shows "This chat lives on another device" ([relay-layer](../upstream/zeron/relay-layer.md), design behind
  flags that default off).
- **Notifications**: the engine sends desktop notifications for finished runs, questions, failures and connection
  loss, even with the app closed ([ARCHITECTURE](../upstream/zeron/ARCHITECTURE.md)).
- **Hand-off**: a chat can fork into a sibling or child chat; delegation hands work to child chats on any of the
  person's devices ([mcp](../upstream/zeron/mcp.md), [delegation](../upstream/zeron/delegation.md)). Moving a chat to
  another host as a user action: not documented; the edge rule says "a chat is never re-homed" by a Cloud runner
  ([cloud-device](../upstream/zeron/cloud-device.md)).

## Projects

- **A project is a "space"**: a device plus folder pair. Spaces group in the sidebar by repository identity, the
  trunk's root commit, so clones and worktrees of one repository on several devices appear together
  ([ARCHITECTURE](../upstream/zeron/ARCHITECTURE.md)).
- **Repository looks**: a project's name and icon belong to its repository and are shared by every copy
  ([registry-sync](../upstream/zeron/registry-sync.md)).
- **Sidebar sections** and pins sync per user ([registry-sync](../upstream/zeron/registry-sync.md)).
- **Worktrees**: managed under `~/.zeron/worktrees`, with checkout diffs published to the registry
  ([ARCHITECTURE](../upstream/zeron/ARCHITECTURE.md)).
- **Project Actions**: named shell commands per project, one optionally run on new worktrees. They are private to
  the owning device; actions a repo offers in `zeron.json` must be imported explicitly ([project actions][actions]).
- **Cloud projects stay where they are**: the owning device stamps `githubRepo` so other devices can offer Cloud for
  it ([cloud-device](../upstream/zeron/cloud-device.md)).
- Project instructions, knowledge, memory or a project home screen: not documented.

## Artifacts

- **Visual replies**: `show_visual` runs a Luau script in a sandbox and shows an interactive chart, table, dashboard
  or 3D view inline in the chat; the script is stored as `{id}-visual.luau` ([mcp](../upstream/zeron/mcp.md)).
- **Generated images** are imported into the profile's uploads folder; originals stay on the host
  ([generated images][genimg]).
- **Attachments** for a sleeping Cloud chat are uploaded to the edge store first, then fetched by the machine on
  wake ([cloud attachments][attach]).
- **Previews**: local dev servers are discovered and can be tunnelled to the person's other devices through a
  `PreviewRoom` keyed by org and user ([preview networking][preview]).
- Markdown and Mermaid previews in Files and chat ([markdown preview][md]).
- Publishing, sharing with other people or versioning artifacts: not documented.

## Remote workers and shared cloud

See [cloud-device](../upstream/zeron/cloud-device.md) and [ARCHITECTURE](../upstream/zeron/ARCHITECTURE.md).

- **Own machines.** Every device runs the same Rust engine; `zeron headless` runs it on a Linux server or VPS, which
  hosts its `DeviceRoom` for remote control when signed in ([ARCHITECTURE](../upstream/zeron/ARCHITECTURE.md),
  [README][readme]). Pairing beyond signing in to the same account: not documented.
- **Transport**: RPCs and terminals ride a per-device `DeviceRoom` Durable Object relay; terminals try direct
  WebRTC first and fall back to the relay ([ARCHITECTURE](../upstream/zeron/ARCHITECTURE.md)).
- **Cloud**: "a place a session runs, and every Cloud session gets its own machine". It is a row in the composer's
  device menu for projects whose GitHub repo the Zeron GitHub App reaches. Each session runs `zeron headless` in its
  own sandbox (Boat today, behind a provider-neutral interface), clones the picked branch, sleeps when idle and wakes
  on a send ([cloud-device](../upstream/zeron/cloud-device.md)).
- **Cloud credentials**: provider sign-in happens on the laptop into a throwaway home, then the credential is uploaded
  to a separate `zeron-vault` Worker, which alone refreshes it and hands short-lived grants to session machines
  ([cloud-device](../upstream/zeron/cloud-device.md)).
- **Runner identity**: each session machine enrolls its own Ed25519 key; its **reach** is `devices` (it can see and
  message the person's chats and devices) or `isolated` (only itself and its delegates)
  ([cloud-device](../upstream/zeron/cloud-device.md)).
- **Limits and billing**: at most 5 awake sessions per user by default; credits are minutes of a small machine;
  stopped disks may expire after 14 days on Boat ([cloud-device](../upstream/zeron/cloud-device.md)).
- **Who shares it**: per user. GitHub installations are modelled apart from logins to leave "room for an organization
  to hold them later", but "Nothing shares them yet: all of this is per user"
  ([cloud-device](../upstream/zeron/cloud-device.md)).
- **What syncs**: transcripts and the registry through Durable Objects; Cloud transcripts survive the machine; only
  unpushed work is tied to a sandbox ([cloud-device](../upstream/zeron/cloud-device.md)).
- **Self-hosting**: a supported self-hosted backend contract is listed as deferred work; endpoint overrides are "not a
  promised compatibility surface" ([ARCHITECTURE](../upstream/zeron/ARCHITECTURE.md)).

## Upstream docs copied

All MIT, pinned at `83e1513`.

- `upstream/zeron/ARCHITECTURE.md` — `ARCHITECTURE.md`, 222 lines. Profiles, orgs, sync topology, headless.
- `upstream/zeron/cloud-device.md` — `docs/design/cloud-device.md`, 1,054 lines. Cloud sessions, vault, runner reach, metering.
- `upstream/zeron/relay-layer.md` — `docs/design/relay-layer.md`, 492 lines. Multi-device sync, offline queue.
- `upstream/zeron/message-queue.md` — `docs/reference/message-queue.md`, 91 lines. Cross-device queue, edit leases.
- `upstream/zeron/registry-sync.md` — `docs/registry-sync.md`, 192 lines. Projects (spaces, sections, looks).
- `upstream/zeron/delegation.md` — `docs/delegation.md`, 93 lines. Round 1 agent doc.
- `upstream/zeron/mcp.md` — `docs/mcp.md`, 496 lines. Round 1 agent doc; visuals, forks, host selection.

[readme]: https://github.com/zeronsh/zeron/blob/83e151355fd61f063cc3ab758b50d16f6ae5eb08/README.md
[parity]: https://github.com/zeronsh/zeron/blob/83e151355fd61f063cc3ab758b50d16f6ae5eb08/docs/PARITY.md
[card]: https://github.com/zeronsh/zeron/blob/83e151355fd61f063cc3ab758b50d16f6ae5eb08/apps/card-web/README.md
[actions]: https://github.com/zeronsh/zeron/blob/83e151355fd61f063cc3ab758b50d16f6ae5eb08/docs/reference/project-actions.md
[genimg]: https://github.com/zeronsh/zeron/blob/83e151355fd61f063cc3ab758b50d16f6ae5eb08/docs/generated-images-validation.md
[attach]: https://github.com/zeronsh/zeron/blob/83e151355fd61f063cc3ab758b50d16f6ae5eb08/docs/design/cloud-attachments.md
[preview]: https://github.com/zeronsh/zeron/blob/83e151355fd61f063cc3ab758b50d16f6ae5eb08/docs/preview-networking.md
[md]: https://github.com/zeronsh/zeron/blob/83e151355fd61f063cc3ab758b50d16f6ae5eb08/docs/markdown-preview.md
