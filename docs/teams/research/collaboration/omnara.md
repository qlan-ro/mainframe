# Omnara: teams, collaboration, projects, artifacts and remote workers

Omnara is a managed agent platform (control plane, REST API, SDK, CLI, dashboard) under Apache-2.0. It runs as Omnara
Cloud or self-hosted with Docker Compose. Agents live in the control plane; machines that run their tools connect
outbound. Repo pinned at `cf78a06`. Round 1 (bots only): [../omnara.md](../omnara.md).

Base for links below: `https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/`.

## Teams, spaces and workspaces

See [upstream/omnara/members.md](../upstream/omnara/members.md) and
[upstream/omnara/concepts.md](../upstream/omnara/concepts.md). Key facts:

- The unit is the **organization**, which contains **projects**. Projects hold agents, configs, profiles and the grants
  for shared resources ([concepts](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/concepts.mdx)).
- Org roles: `owner`, `admin`, `member`. A `member` sees a project only through an explicit project role. Project roles:
  `admin`, `developer`, `operator`, `viewer`. Org owners and admins get every project
  ([members](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/organization/members.mdx)).
- `operator` launches agents, sends inputs, resolves approvals and stops work, but cannot change configs or project
  secrets (same source).
- Project responses carry `access.can_read`, `can_operate`, `can_manage`, `can_manage_access`, so clients don't rebuild
  the role matrix (same source).
- Invitations are org-scoped and addressed by email. Only owners invite owners. Removing a member deletes the secrets and
  skills they own in the org (same source).
- Creating an org also creates a default project and the creator's `owner` membership (same source).
- Sign-in: personal API keys act as the user; org API keys are service principals with their own org and project roles;
  CLIs use the OAuth device grant. Creating, changing or revoking keys needs a dashboard session
  ([authentication](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/api/authentication.mdx)).
- Self-hosted sign-in: password signup plus GitHub and OIDC (Google, Keycloak, Okta, Auth0, Azure, ZITADEL) connectors
  ([self-hosting configuration](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/self-hosting/configuration.mdx)).
- One deployment serves many organizations, each with its own members, projects, secrets, model providers and machines
  ([README](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/README.md)).
- Multi-device: any dashboard, CLI or API client with access reads the same agent; the agent is an event log in the
  control plane ([concepts](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/concepts.mdx)).

## Collaborative work

- Visibility follows project roles. Anyone with read access to a project can open its agents' conversations; there is no
  per-agent privacy or per-conversation sharing documented
  ([members](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/organization/members.mdx)).
  The dashboard assistant notes that "Anyone who can read the agent's conversation" sees the page outline it sends
  ([agents overview](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/agents/overview.mdx)).
- Live viewing: the event stream is SSE with `Last-Event-ID` resume; partial deltas are not replayed
  ([streaming](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/events/streaming.mdx)).
- Several people can drive one agent. Inputs are `queued` (default) or `steering` (delivered at the next model call,
  ahead of the queue). Waiting inputs can be listed, reordered, promoted, demoted or cancelled; the backlog holds 50
  messages, plus 25 scheduled inputs
  ([sending input](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/events/sending-input.mdx)).
- Attribution: every input records who authenticated it. A backend relaying external users passes an `actor`
  (`provider_tenant_id`, `provider_user_id`). Slack, Discord and GitHub senders become project actors; actors are
  attribution, not permissions (same source).
- Approvals and questions: an interaction is resolved by whoever answers first; a different later answer gets `409`.
  Project-wide `GET …/interactions` lists open approvals across all agents and subagents. See
  [upstream/omnara/interactions.md](../upstream/omnara/interactions.md).
- In Slack, "Anyone who can use the bot can answer questions and approve tool calls in Slack without an Omnara account"
  ([slack](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/integrations/slack.mdx)).
- Hand-off between people: no ownership or assignment of an agent is documented; any operator can send input or stop it.
- Notifications: webhooks for events
  ([webhooks](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/events/webhooks.mdx));
  Slack and Discord threads as delivery surfaces.
- Config edits: the profile update takes `expected_current_config_id` and returns `409` on a race. See
  [upstream/omnara/configuration.md](../upstream/omnara/configuration.md).
- Comments, reviews, presence and offline editing: not documented.

## Projects

- A project is a container inside an org, not a repo or folder. It holds agents, configs, profiles, project-owned
  secrets and skills, memory stores, integrations and grants
  ([concepts](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/concepts.mdx)).
- Grants: "A project can use a resource only if it owns it or holds an explicit grant." The dashboard calls this
  "sharing". Machines, pools, models, secrets and skills are granted outward from the org or a user (same source).
- Secrets and skills can be owned by org, project or user; a user secret is granted to the projects that need it
  ([secrets](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/organization/secrets.mdx)).
- Memory stores are project-owned file stores mounted at `/memory/<store-name>/…`, attached per agent as `read` or
  `read_write`; files keep only current contents
  ([configuration](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/agents/configuration.mdx)).
- Repos: no repo is attached to a project. An agent config points at a machine and `cwd`, and `git_credentials` borrows
  HTTPS Git and `gh` auth from a GitHub integration, limited to `repository_ids` if set (same source).
- Nesting: projects don't nest. Worktrees: not documented.
- Overview screens: the dashboard has an org-wide view ("All projects" in the project switcher) and per-project Agents
  (Profiles and Instances tabs), Machines and Secrets pages
  ([agents overview](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/agents/overview.mdx),
  [connect](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/machines/connect.mdx)).
- The dashboard assistant is a regular project agent, one per user per organization, that guides the user around the
  dashboard (agents overview, same source).

## Artifacts

See [upstream/omnara/artifacts.md](../upstream/omnara/artifacts.md). Key facts:

- An artifact (`art_…`) is a file stored in blob storage and referenced from the event log by a `media_ref` block. It
  comes from input attachments, custom tool results, `storage_upload` or model output
  ([artifacts](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/events/artifacts.mdx)).
- Artifacts belong to one agent within a project; access goes through that agent's API path. Content is immutable and
  addressed by ID, with a `sha256` digest. No versions, publishing or folders (same source).
- There is no endpoint to create an artifact outside agent work (same source).
- Agents copy an artifact onto a machine with `storage_download` from `/artifacts/<artifact_id>` (same source).
- Inputs accept images, PDFs, text, spreadsheets and Office documents: 10 MiB per file, 24 MiB per input
  ([sending input](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/events/sending-input.mdx)).
- Artifacts survive pool machine deletion
  ([pools](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/machines/pools.mdx)).
- Shared, editable files between agents use memory stores instead (see Projects).

## Remote workers and shared cloud

See [upstream/omnara/overview.md](../upstream/omnara/overview.md),
[upstream/omnara/connect.md](../upstream/omnara/connect.md) and
[upstream/omnara/pools.md](../upstream/omnara/pools.md). Key facts:

- The agent loop runs in the control plane's stateless `worker` processes. Machines only execute tools such as
  `run_command`
  ([architecture](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/self-hosting/architecture.mdx)).
- "The machine does not own the agent." Disconnecting a machine does not kill the agent
  ([machines overview](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/machines/overview.mdx)).
- Two kinds: **BYO** machines (laptop, VM, container) running the `omnarad` daemon, and **pools** of on-demand sandboxes
  from 13 providers (E2B, Daytona, Modal, Blaxel and others), Omnara-managed or bring-your-own account (same source,
  [pools](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/machines/pools.mdx)).
- Registration: create a machine record, which returns a one-time **machine token**; run the installer and paste it.
  `omnara machines create-local` does both on the current computer. Daemon tokens work only on daemon routes
  ([connect](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/machines/connect.mdx)).
- Transport: the daemon dials out over HTTPS and WebSocket; no inbound ports or SSH keys. It runs as a launchd or
  systemd user service and self-updates (connect;
  [architecture](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/self-hosting/architecture.mdx)).
- Who can use it: machines and pools are org-level; a project gets one through a grant, and agent configs reference it
  by name in `machine_sources`. Access is checked at config creation and at launch
  ([machines overview](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/machines/overview.mdx)).
- Pool settings layer pool defaults, then the project grant (can narrow limits and set env), then the agent config.
  Pool and project limits stay hard caps
  ([pools](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/machines/pools.mdx)).
- Several agents can bind the same machine; they run as the same OS user, so any of them can reach Git credentials
  issued to another
  ([configuration](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/agents/configuration.mdx)).
- Bindings: each agent holds an attached binding with its own `cwd` and env. Releasing a pool binding deletes the
  machine; releasing a BYO binding only detaches it. Agents can create more pool machines up to `max_machines`
  (machines overview, pools).
- Offline: a machine has `lifecycle_state` and `connection_state` (`online`, `asleep`, `offline`). Offline commands
  fail with a retryable error; after a grace period waiting tool calls return `machine_unreachable`
  (machines overview).
- Pool machines keep files, dependencies and processes across turns and provider suspend/resume. They are deleted on
  idle timeout (minimum 5 minutes), archive, pool deletion or credit exhaustion (pools).
- What syncs: secrets are injected as env at process launch by `sec_…` reference, never stored in the machine record.
  Repo contents are not synced; the agent clones with `git_credentials` or works in a BYO `cwd`
  ([connect](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/machines/connect.mdx),
  [configuration](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/agents/configuration.mdx)).
- Session state lives in Postgres in the control plane; clients on any device reconnect to it
  ([architecture](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/self-hosting/architecture.mdx)).
- Example: a Docker container runs `omnarad` next to an `rclone` FUSE mount of a SharePoint library
  ([mounted storage](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/examples/mounted-storage.mdx)).
- Billing: Omnara credits pay for managed models and managed machines; at or below zero, credit-paid work stops
  ([costs](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/organization/costs.mdx)).
  Budgets are covered in round 1.
- Self-hosting: one Docker Compose command runs web, API, workers, maintenance, Postgres, Redis and S3 storage. A
  shared filesystem holds memory stores. Cloudflare Tunnel is one documented way to expose it
  ([deployment](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/self-hosting/deployment.mdx)).
  Docker-host pools are for demos only
  ([docker machines](https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/self-hosting/docker-machines.mdx)).

## Upstream docs copied

- `upstream/omnara/concepts.md` — `docs/concepts.mdx`, 60 lines. Teams, projects, grants.
- `upstream/omnara/members.md` — `docs/organization/members.mdx`, 136 lines. Teams: roles, invitations, project access.
- `upstream/omnara/overview.md` — `docs/machines/overview.mdx`, 86 lines. Remote workers: BYO vs pool, state, grants,
  bindings.
- `upstream/omnara/connect.md` — `docs/machines/connect.mdx`, 107 lines. Remote workers: registration, daemon, grants.
- `upstream/omnara/pools.md` — `docs/machines/pools.mdx`, 136 lines. Remote workers: sandbox pools, persistence,
  override layering.
- `upstream/omnara/artifacts.md` — `docs/events/artifacts.mdx`, 115 lines. Artifacts.
- `upstream/omnara/configuration.md` — `docs/agents/configuration.mdx`, 441 lines. Bots (summarized in round 1),
  machines, memory stores, Git credentials.
- `upstream/omnara/interactions.md` — `docs/events/interactions.mdx`, 123 lines. Collaboration: approvals and
  questions (summarized in round 1).

