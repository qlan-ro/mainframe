# Vibe Kanban

Vibe Kanban is an open-source (Apache 2.0, about 29,021 GitHub stars) local app from BloopAI for planning work as kanban
issues and running coding agents in worktree "workspaces", launched with `npx vibe-kanban`
([site](https://vibekanban.com/), [README](https://github.com/BloopAI/vibe-kanban/blob/main/README.md)). It is
**sunsetting**: the company closed, hosted cloud services ended 30 days after the April 10, 2026 announcement, and the
project continues as a community-maintained local app ([shutdown](https://www.vibekanban.com/blog/shutdown)). It has no
agent identities. It is relevant only for its team layer: organisations, shared issues and members, which now need a
self-hosted Vibe Kanban Cloud server.

Sources: [site](https://vibekanban.com/), [README](https://github.com/BloopAI/vibe-kanban/blob/main/README.md),
[shutdown](https://www.vibekanban.com/blog/shutdown),
[issue management](https://vibekanban.com/docs/issue-management.md),
[team members](https://vibekanban.com/docs/cloud/team-members.md),
[MCP server](https://vibekanban.com/docs/integrations/vibe-kanban-mcp-server.md),
[agent configurations](https://vibekanban.com/docs/settings/agent-configurations.md).

## What a bot is

- Not documented as an entity. **Agent configurations** are named variants per agent CLI, such as DEFAULT or PLAN.
- Each variant holds agent-specific flags (for example Codex `sandbox`, `approval`, `model_reasoning_effort`), an
  `append_prompt` string, environment variables and a default flag
  ([agent configurations](https://vibekanban.com/docs/settings/agent-configurations.md)).

## Scope

- Organisations contain projects, and issues and tags are scoped per project. These need a self-hosted cloud server
  set through `VK_SHARED_API_BASE` ([getting started](https://www.vibekanban.com/docs/getting-started),
  [issue management](https://vibekanban.com/docs/issue-management.md)).
- Workspaces, worktrees and preferences stay local (same sources).

## Engine

- Supports 10+ CLIs, including Claude Code, Codex, Gemini CLI, Copilot, Amp, Cursor, OpenCode, Droid and Qwen Code.
  The engine is chosen per workspace through an agent configuration
  ([README](https://github.com/BloopAI/vibe-kanban/blob/main/README.md)).

## Autonomy and approval

- Approvals live in each CLI's own flags (for example `dangerously_skip_permissions`)
  ([agent configurations](https://vibekanban.com/docs/settings/agent-configurations.md)).
- Fan-out limits: not documented.

## Work flow

- A workspace is started from an issue, and the issue description becomes the prompt. Several workspaces can link to
  one issue ([issue management](https://vibekanban.com/docs/issue-management.md)).
- Through the local MCP server, an agent can create issues (`create_issue`), start workspaces on any executor
  (`start_workspace`), prompt sessions (`run_session_prompt`) and read results (`get_execution`).
- That is delegation through launch and prompt. "The docs don't describe a dedicated delegation feature"
  ([MCP server](https://vibekanban.com/docs/integrations/vibe-kanban-mcp-server.md)).
- Results come back as diffs with inline review comments sent to the agent, then a PR or a local merge
  ([README](https://github.com/BloopAI/vibe-kanban/blob/main/README.md)).

## Monitoring

Not documented.

## Memory and knowledge

Not documented, apart from `append_prompt` per configuration and per-repo setup and cleanup scripts
([agent configurations](https://vibekanban.com/docs/settings/agent-configurations.md)).

## Teams and collaboration

- Roles are **Admin** and **Member**, and both have full project and task access. Only Admins manage members and
  settings ([team members](https://vibekanban.com/docs/cloud/team-members.md)).
- Invites go by email and expire after 7 days (same source).
- Issues have an assignee who is "a team member". **Team** and **Personal** tabs split the board
  ([issue management](https://vibekanban.com/docs/issue-management.md)).
- Whether members see each other's workspaces or agent sessions is not documented
  ([team members](https://vibekanban.com/docs/cloud/team-members.md)).

## UI surfaces

- The kanban board has columns To do, In progress, In review and Done, plus hidden Backlog and Cancelled.
- Workspace views include diff review, a built-in browser preview and notifications set in **Settings → General**
  ([issue management](https://vibekanban.com/docs/issue-management.md), [site](https://vibekanban.com/)).

## Safety

Not documented beyond human review of diffs before PR or merge ([site](https://vibekanban.com/)).

## Pricing

Free and open source. Paid cloud plans ended with the shutdown ([shutdown](https://www.vibekanban.com/blog/shutdown)).

## Notable ideas for Mainframe

- **Avoid a hosted-only team layer** (Teams): when the company shut down, the remote issues, projects and
  organisations went away, and only local workspaces survived. Mainframe's shared projects should keep working
  self-hosted.
- **Issue → workspace → prompt** (Work flow): the issue body is the prompt, and several workspaces can attach to one
  issue for parallel attempts.
- **Named engine variants per CLI** (What a bot is): DEFAULT, PLAN and Approvals presets are a lightweight version of a
  per-bot engine field.
