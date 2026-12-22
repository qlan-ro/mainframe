# Jean

Jean is an open-source (Apache 2.0) "dev environment for AI agents" from coolLabs. It is a desktop app for macOS
(Windows and Linux less tested) and a headless `jean-server` for Linux, both reachable from a browser or phone. It runs
Claude, Codex, Cursor, OpenCode, Pi, Grok, Kimi Code and others in parallel, each task in its own git worktree. It has
no named bots or personas. It is in this research for three things: linked projects that share context, a repo-shared
prompt file with a safety limit, and Mr. Robot, a built-in issue-sweeping automation with its own schedule and limits.
Repository: [coollabsio/jean](https://github.com/coollabsio/jean), 1,481 stars at the time of writing.

Sources: [jean.build](https://jean.build/), [README](https://github.com/coollabsio/jean),
[Project linking](https://jean.build/docs/core-concepts/project-linking),
[Projects, worktrees and sessions](https://jean.build/docs/core-concepts/projects-worktrees-and-sessions),
[magic prompts doc](https://github.com/coollabsio/jean/blob/main/docs/magic-prompts.md),
[Mr. Robot developer doc](https://github.com/coollabsio/jean/blob/main/docs/developer/mr-robot.md),
[`internal/autofix`](https://github.com/coollabsio/jean/tree/main/internal/autofix).

## What a bot is

Jean has no user-defined bots, roles or personas. Agents are the installed CLIs, chosen per session
([README](https://github.com/coollabsio/jean)). The only named agent is **Mr. Robot (beta)**, a fixed automation that
"Polls open GitHub issues, creates one worktree per issue, drafts a plan, and can execute approved plans"
([README](https://github.com/coollabsio/jean)). It has no instructions, avatar or memory of its own; its settings live
in a project settings pane called "Mr. Robot issue sweeps" (from source:
[AutoFixPane.tsx](https://github.com/coollabsio/jean/blob/main/src/components/projects/panes/AutoFixPane.tsx)).

Reusable behaviour comes from **magic prompts** and **custom commands**. A custom command has a **Name**, a **Prompt**
with variables (`{branch}`, `{base_branch}`, `{project}`, `{worktree_path}`, `{pr_number}`, `{pr_url}`), **Runs in**
(new or current session), **Mode** (plan, build or yolo; default plan) and an optional backend, model and effort
([magic prompts doc](https://github.com/coollabsio/jean/blob/main/docs/magic-prompts.md)).

## Scope

- The hierarchy is Folder, Project, Base session or Worktree, then Session tabs
  ([Projects, worktrees and sessions](https://jean.build/docs/core-concepts/projects-worktrees-and-sessions)).
- Project defaults include backend, provider, worktree directory, MCP server selection, a custom system prompt, Linear
  settings and linked projects ([same page](https://jean.build/docs/core-concepts/projects-worktrees-and-sessions)).
- **Linked projects** share context across related repos. Sessions get read access to every linked project's
  directory, plus an injected reminder to look there for `CLAUDE.md`, `AGENTS.md` or `docs/`. Writes stay limited to
  the active worktree. Links are symmetric, and only projects (not folders) can be linked. Jean passes each linked
  directory to the Claude CLI with `--add-dir` ([Project linking](https://jean.build/docs/core-concepts/project-linking)).
- Mr. Robot is scoped to one project's GitHub issues, filtered by **Included GitHub labels** ("Blank includes all open
  issues") and **Excluded GitHub labels** (from source:
  [AutoFixPane.tsx](https://github.com/coollabsio/jean/blob/main/src/components/projects/panes/AutoFixPane.tsx)).
  Its worktrees carry `origin == auto_fix` and are hidden from normal sidebar lists, counts and recents; they show only
  in the Mr. Robot view ([Mr. Robot doc](https://github.com/coollabsio/jean/blob/main/docs/developer/mr-robot.md)).

## Engine

- Backend, model and thinking/effort level per session, with per-mode overrides ([README](https://github.com/coollabsio/jean)).
- Each magic prompt can have its own backend, model, effort and mode
  ([magic prompts doc](https://github.com/coollabsio/jean/blob/main/docs/magic-prompts.md)).
- Mr. Robot has two engine slots: a **Planning** backend and model ("Plans each issue with this backend and model") and
  a separate **Full-access execution** backend and model (from source:
  [AutoFixPane.tsx](https://github.com/coollabsio/jean/blob/main/src/components/projects/panes/AutoFixPane.tsx),
  fields `planning_backend`, `planning_model`, `yolo_backend`, `yolo_model` in
  [projects.ts](https://github.com/coollabsio/jean/blob/main/src/types/projects.ts)).
- No cost tiers. The app is free; users bring their own subscriptions ([jean.build](https://jean.build/)).

## Autonomy and approval

- Sessions run in execution modes Plan, Build or Yolo "with plan approval flows" ([README](https://github.com/coollabsio/jean)).
  What each mode permits is not documented beyond Yolo meaning full access.
- Mr. Robot plans each issue in plan mode. **Auto-approve plans** ("Automatically approve plans with Full access") is
  optional; with it on, ready plans are approved and executed with Full access (from source:
  [AutoFixPane.tsx](https://github.com/coollabsio/jean/blob/main/src/components/projects/panes/AutoFixPane.tsx),
  [doc.go](https://github.com/coollabsio/jean/blob/main/internal/autofix/doc.go)).
- Mr. Robot limits and defaults (from source:
  [AutoFixPane.tsx](https://github.com/coollabsio/jean/blob/main/src/components/projects/panes/AutoFixPane.tsx)):
  **Check every** 30 minutes, **Issues per run** 1, **Max active worktrees** 1, **Active hours** 20:00 to 08:00 ("Only
  start new fixes in this window (local time)"). Each issue gets at most 3 start, recovery or yolo attempts, then it is
  marked as given up (from source: [state.go](https://github.com/coollabsio/jean/blob/main/internal/autofix/state.go)).
- Quota, rate-limit and expired-login errors stop Mr. Robot for the project (from source:
  [selection.go](https://github.com/coollabsio/jean/blob/main/internal/autofix/selection.go)).
- A repo-shared `jean.json` cannot choose a backend, model or execution mode. Commands from it "always run in plan mode
  with your default backend and model" until the user clicks **Customize locally**
  ([magic prompts doc](https://github.com/coollabsio/jean/blob/main/docs/magic-prompts.md)).

## Work flow

- One worktree per task; sessions can be forked into a new worktree that keeps the chat history
  ([Projects, worktrees and sessions](https://jean.build/docs/core-concepts/projects-worktrees-and-sessions)).
- No agent-to-agent delegation is documented. The README lists "multi-agent collaboration" under AI backends without
  further detail ([README](https://github.com/coollabsio/jean)).
- Saved contexts are markdown files stored per session under `<data>/session-context/`. A session can attach another
  session as a reference (`attach_session_reference`) (from source:
  [savedcontexts.go](https://github.com/coollabsio/jean/blob/main/internal/projects/savedcontexts.go)). The README calls
  them "saved contexts with AI summarization".
- Recaps: sessions keep a "recap digest"
  ([Projects, worktrees and sessions](https://jean.build/docs/core-concepts/projects-worktrees-and-sessions)). The UI
  pulls a `## Recap` section out of the agent's reply (from source:
  [recap-utils.ts](https://github.com/coollabsio/jean/blob/main/src/components/chat/recap-utils.ts)).
- When an issue closes or stops matching the label filters, Mr. Robot cancels a running plan turn or drops a queued
  prompt, but leaves Yolo turns alone "(they may be editing files)" (from source:
  [selection.go](https://github.com/coollabsio/jean/blob/main/internal/autofix/selection.go)).

## Monitoring

- Mr. Robot is the only watcher: a scheduler scans on the interval, inside active hours, and honours GitHub rate-limit
  backoff. A manual scan request cannot clear that backoff. The scheduler keeps at most 30 activity events per project,
  in memory only, reset on restart ([Mr. Robot doc](https://github.com/coollabsio/jean/blob/main/docs/developer/mr-robot.md)).
- **Pause** uses the persisted `auto_fix_settings.enabled` switch. It stops future scans and automatic plan approval
  but does not cancel active sessions ([same doc](https://github.com/coollabsio/jean/blob/main/docs/developer/mr-robot.md)).
- A preview (`preview_auto_fix_issues`) explains, per issue, what the next scan would do without starting work
  ([same doc](https://github.com/coollabsio/jean/blob/main/docs/developer/mr-robot.md)).
- No general schedules, heartbeats or watches are documented.

## Memory and knowledge

- No agent memory. Shared knowledge comes from the repos' own `CLAUDE.md`, `AGENTS.md` and `docs/`, pulled in through
  linked projects ([Project linking](https://jean.build/docs/core-concepts/project-linking)).
- Prompt settings have three layers, highest first: **Project settings** (this machine only), **`jean.json`** in the
  repository (shared with everyone using the repo) and **Global settings**
  ([magic prompts doc](https://github.com/coollabsio/jean/blob/main/docs/magic-prompts.md)).

## Teams and collaboration

Not documented. Jean is single-user; remote servers are token-protected
([jean.build](https://jean.build/)). The only shared artefact is `jean.json` in the repository.

## UI surfaces

- An **Inbox** "shows what needs you", with worktrees grouped by status ([jean.build](https://jean.build/)).
- A Mr. Robot panel, shared by desktop and mobile, shows **Last scan**, **Next scan**, **Starting issues**, **Plans
  waiting for automatic approval**, **Last error** and **Failed issues**. Row actions open the exact session that needs
  attention, and plan approval stays inside the session, "so the panel does not add a second approval path"
  ([Mr. Robot doc](https://github.com/coollabsio/jean/blob/main/docs/developer/mr-robot.md)).
- Every Jean server serves a mobile UI to answer questions, approve plans and read recaps ([jean.build](https://jean.build/)).

## Safety

- Linked projects are read-only; writes stay in the active worktree
  ([Project linking](https://jean.build/docs/core-concepts/project-linking)).
- Repo-supplied commands cannot pick a model, backend or mode and default to plan
  ([magic prompts doc](https://github.com/coollabsio/jean/blob/main/docs/magic-prompts.md)).
- Full-access execution by Mr. Robot requires the explicit **Auto-approve plans** switch (from source:
  [AutoFixPane.tsx](https://github.com/coollabsio/jean/blob/main/src/components/projects/panes/AutoFixPane.tsx)).

## Pricing

Free and open source, with no paid tiers ([jean.build](https://jean.build/)).

## Notable ideas for Mainframe

- Project links as read-only context with an injected "read their AGENTS.md" note, a cheap way to give a project
  coordinator knowledge of sibling repos without write scope (Scope).
- Repo-shared bot or command definitions should not be able to choose the engine or permission mode; default them to
  plan until the user customizes locally (Safety, Memory and knowledge).
- Split engine slots for planning and execution, with execution gated by a separate opt-in (Engine, Autonomy).
- Watch limits worth copying: issues per run, max active worktrees, active hours, 3 attempts then give up, and backoff
  that a manual trigger cannot bypass (Monitoring, Autonomy).
- Hide automation-owned worktrees from normal lists and route approvals through the session, not a second panel path
  (UI surfaces).
- Pausing a watch stops new starts but leaves running work alone; when the trigger disappears, cancel planning but not
  edits in flight (Work flow).
