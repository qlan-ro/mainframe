# Aperant: teams, collaboration, projects, artifacts and remote workers

Aperant (formerly Auto Claude) is an Electron desktop app that runs a spec → plan → code → QA agent pipeline on a local
git repository. Licence AGPL-3.0, so nothing is copied here. The open-source 2.x app is local-only and "in maintenance
mode"; Aperant 3.0 with cloud features is being built in a separate repository. Repo pinned at `20250db`. Bot content
is in the round 1 file [../aperant.md](../aperant.md).

Three sources disagree, so each claim is labelled:

- **Repo**: shipped 2.x code and docs at the pinned commit.
- **Design**: [Memory.md][memory], a "Pre-implementation design document" dated 2026-02-22 ([Memory.md L1-6][memory-head]).
- **Site**: [aperant.com][site] feature lists, with no code behind them in the repo.

## Teams, spaces and workspaces

- **Repo:** single user, single machine. There are no accounts, members, roles or invitations. Sign-in is only to
  AI providers (Claude OAuth or API profiles, Codex OAuth) and to GitHub/GitLab/Linear for integrations
  ([CLI-USAGE.md][cli-usage], [CLAUDE.md L27-28][claude-features]).
- **Repo:** several Claude accounts can be registered and the app switches to another when one hits a rate limit
  ([CLAUDE.md L28][claude-features]). Tokens are encrypted with the OS keychain through Electron `safeStorage`
  ([claude-profile README][profile-readme]). These are one person's provider accounts, not team seats.
- **Repo:** an `AddWorkspaceModal` component groups projects into a named "workspace" with a role per project
  (backend, frontend, mobile, shared, API gateway, worker, other) and validation triggers `spec_creation` and
  `before_merge` ([AddWorkspaceModal.tsx L24-74, L119-139][workspace-modal]). No main-process or preload code
  implements `createWorkspace`, and nothing imports the component, so it is unfinished (from source, same file).
- **Design:** login through Convex Better Auth gates cloud features. Convex holds "Team membership + roles", billing and
  real-time UI; memory lives in Turso/libSQL ([Memory.md §14][memory-cloud], [Memory.md L163-176][memory-convex]).
- **Design:** memory scopes Personal, Project, Team and Organization, visible respectively to you, project members,
  team members and org members ([Memory.md §15][memory-team]).
- **Site:** Team and Enterprise tiers list "Team workspaces", "Role-based access control", "SSO / SAML" and
  "Audit logs" ([aperant.com][site]). Seat or member model: not documented.

## Collaborative work

- **Repo:** no session sharing, live viewing, presence, comments between people or hand-off. Not documented, and no
  code found.
- **Repo, review is human-to-agent:** the Kanban has `ai_review` and `human_review` columns
  ([task.ts][task-constants]). The task review screen shows the worktree's change summary, a file diff, a merge
  conflict preview with AI-resolution markers, and Stage, Merge, Discard or "request changes" actions
  ([task-review README][task-review-readme]). Requested changes are written as feedback that the QA loop picks up
  (round 1 file, `QA_FIX_REQUEST.md`).
- **Repo, notifications:** local OS notifications for task complete, task failed and review needed, toggled per
  project ([notification-service.ts][notify], [project.ts L31-36][project-types]).
- **Repo, external collaboration:** the app can post a PR review to GitHub as `APPROVE`, `REQUEST_CHANGES` or `COMMENT`
  and post PR comments ([pr-handlers.ts L2330-2375][pr-post], [ipc.ts L415-419][ipc-pr]). Linear is import-only:
  handlers fetch teams, projects and issues and import them as tasks; there is no write-back
  ([linear-handlers.ts][linear], [ipc.ts L251-255][ipc-linear]). The README still calls this "Sync tasks with Linear
  for team progress tracking" ([README L105][readme-features]).
- **Repo, conflicts:** conflicts are between a task's worktree and the base branch, resolved by "AI-Powered Merge"
  ([README L100-102][readme-features]). A design note documents a bug where two open projects with the same spec name
  corrupted each other's task state because events lacked a `projectId`
  ([cross-project-projectid-tracking.md][cross-project]).
- **Design:** cloud sync of memory every 60 s; if the same memory is edited on two devices before sync, metadata
  auto-merges and the content field asks the user to choose ([Memory.md §14][memory-cloud]). Team memories can be
  disputed: a threaded comment opens, a steward is notified, and agents use the memory at reduced confidence until
  resolved ([Memory.md §15][memory-team]).
- **Site:** "Real-time task collaboration", "Human-in-the-loop review" and approval gates "manual or automatic"
  ([aperant.com][site]).
- **Offline (repo):** everything is local; only provider calls need the network. **Design:** the free tier is
  "offline, full features"; the logged-in tier reads from a local replica ([Memory.md §14][memory-cloud]).

## Projects

- **Repo:** a project is a local git repository folder ([README L80-88][readme-quick]). The app keeps a project list
  in `userData/store/projects.json` with open tabs and tab order ([project-store.ts L39-54, L174-192][project-store]).
- **Repo, what it holds:** `Project` has `id`, `name`, `path`, `autoBuildPath` and settings: model, memory backend,
  Linear sync and team id, notification toggles, main branch, whether to push new branches, whether to include
  `CLAUDE.md` in agent prompts, and `maxParallelTasks` (default 3) ([project.ts L5-29][project-types]).
- **Repo, on disk:** initialisation creates `.auto-claude/` with `specs`, `ideation`, `insights` and `roadmap`, and adds
  `.auto-claude/` to `.gitignore` ([project-initializer.ts L156-228][initializer]). So project data is per checkout
  and not committed.
- **Repo, project index:** a generated `ProjectIndex` records single repo vs monorepo, services with language,
  framework, ports, routes and models, infrastructure (Docker, CI) and conventions ([project.ts L42-142][project-types]).
- **Repo, settings screen:** sections for Linear, GitHub, memory backend, agent model and notifications
  ([project-settings README][settings-readme]).
- **Repo, worktrees:** each task gets a worktree under `.auto-claude/worktrees/tasks/<specId>`; terminals can have
  their own under `.auto-claude/worktrees/terminal` ([worktree-paths.ts L12-19][worktree-paths]).
- **Repo, multiple repos:** one project per repo, many projects open as tabs. Grouping repos into a workspace is the
  unfinished modal above. Nesting: not documented.
- **Repo, home screen:** the project opens on the Kanban board, with Agent Terminals, Roadmap, Insights, Ideation and
  Changelog as other views ([README L111-129][readme-interface]).

## Artifacts

- **Repo, per-task files:** `.auto-claude/specs/XXX-name/` holds `spec.md`, `requirements.json`, `context.json`,
  `implementation_plan.json`, `qa_report.md` and `QA_FIX_REQUEST.md` ([CLAUDE.md L218-220][claude-spec]).
- **Repo, code output:** changes in the task worktree, then merge (or stage only), discard, or create a PR
  ([ipc.ts L40-49][ipc-worktree], [task-review README][task-review-readme]).
- **Repo, other outputs:** Insights chat sessions saved as JSON in `.auto-claude/insights/sessions/`
  ([insights/paths.ts][insights-paths]); roadmap files in `.auto-claude/roadmap/` ([project-store.ts L839][project-store]);
  changelogs written to the project's changelog file ([changelog-service.ts L392-417][changelog]).
- **Repo, inputs:** tasks accept image attachments ("screenshots, mockups, diagrams")
  ([task.ts L119-223][task-types]).
- **Repo:** no versioning, publishing or sharing beyond git and GitHub. Previews beyond diffs: not documented.
- **Design:** memory export as JSON, Markdown or `CLAUDE.md` format ([Memory.md §16][memory-privacy]).
- **Site:** "live previews, full code diffs, and test results", "Auto-generated changelogs" ([aperant.com][site]).

## Remote workers and shared cloud

- **Repo:** agents run in Node `worker_threads` inside the Electron app on the user's machine
  ([CLAUDE.md L166-171][claude-arch]). No SSH, container, VM or hosted runner support found.
- **Repo:** terminals run in a detached PTY daemon over a Unix socket or named pipe, which survives app restarts but
  not machine changes ([pty-daemon.ts L3-9][pty-daemon]); a disk snapshot is the fallback
  ([session-persistence.ts][session-persistence]).
- **Repo:** sandboxing is local: bash validator, path containment and a stack-based command allowlist
  ([README L153-159][readme-security], [CLAUDE.md L173][claude-arch]).
- **Design:** a hosted web app ("auto-claude.app") would run agents through "Next.js API routes + queue", with Turso
  and Convex; a self-hosted web app would have no cloud features. Each user and project gets its own Turso database
  ([Memory.md §14][memory-cloud]). Only memory sync between devices is designed; session state, repos and secrets
  are not. Personal-scope memories and anything the secret scanner flags stay local ([Memory.md §16][memory-privacy]).
- **Site:** "Isolated containers for testing", "Bring your own compute", "Bring your own API keys", "Mobile access";
  pricing "announced at launch" for Pro, Team and Enterprise ([aperant.com][site]). How compute is paired, who shares
  it, relay or tunnel: not documented.

## Upstream docs copied

None: AGPL-3.0.

[memory]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/Memory.md
[memory-head]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/Memory.md#L1-L6
[memory-convex]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/Memory.md#L163-L176
[memory-cloud]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/Memory.md#L1483-L1559
[memory-team]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/Memory.md#L1560-L1584
[memory-privacy]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/Memory.md#L1585-L1616
[site]: https://aperant.com/
[cli-usage]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/guides/CLI-USAGE.md
[claude-features]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/CLAUDE.md#L15-L29
[claude-arch]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/CLAUDE.md#L166-L174
[claude-spec]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/CLAUDE.md#L218-L220
[profile-readme]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/main/claude-profile/README.md
[workspace-modal]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/renderer/components/workspace/AddWorkspaceModal.tsx
[task-constants]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/shared/constants/task.ts
[task-review-readme]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/renderer/components/task-detail/task-review/README.md
[notify]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/main/notification-service.ts
[project-types]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/shared/types/project.ts
[pr-post]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/main/ipc-handlers/github/pr-handlers.ts#L2330-L2375
[ipc-pr]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/shared/constants/ipc.ts#L415-L419
[ipc-linear]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/shared/constants/ipc.ts#L251-L255
[ipc-worktree]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/shared/constants/ipc.ts#L40-L49
[linear]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/main/ipc-handlers/linear-handlers.ts
[readme-features]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/README.md#L94-L107
[readme-quick]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/README.md#L76-L90
[readme-interface]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/README.md#L111-L129
[readme-security]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/README.md#L153-L164
[cross-project]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/guides/cross-project-projectid-tracking.md
[project-store]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/main/project-store.ts
[initializer]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/main/project-initializer.ts#L156-L228
[settings-readme]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/renderer/components/project-settings/README.md
[worktree-paths]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/main/worktree-paths.ts#L12-L19
[insights-paths]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/main/insights/paths.ts
[changelog]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/main/changelog/changelog-service.ts#L392-L417
[task-types]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/shared/types/task.ts#L119-L223
[pty-daemon]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/main/terminal/pty-daemon.ts#L3-L9
[session-persistence]: https://github.com/AndyMik90/Aperant/blob/20250db069a849ab001ac6ab9e3e9779886ab9e2/apps/desktop/src/main/terminal/session-persistence.ts
