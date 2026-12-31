# Mainframe

AI development environment for orchestrating coding agents. Use pnpm for TypeScript packages and Cargo for Rust.

- `packages/core-rs`: Rust daemon, API, adapters, and SQLite storage.
- `packages/ui`: shared React/Tailwind UI.
- `packages/types`: shared TypeScript contracts.
- `packages/app-tauri/src-tauri`: Tauri desktop shell; `packages/e2e`: Playwright tests.
- `packages/mobile`: Expo mobile app in the pnpm workspace.
- `packages/computer-use-helper`: Swift app that asks the person and controls one Mac app for Computer Use. Never open it on a developer's own Mac; [its README](packages/computer-use-helper/README.md) has the commands.

## Working in this repository

- Start from current code, for a question as much as for a change. Run `git fetch` first. The root checkout can be hundreds of commits behind, so when `HEAD` is behind `origin/main`, answer from `git grep <pattern> origin/main` and `git show origin/main:<path>`, and branch from `origin/main`.
- Reuse the assigned branch/worktree. Never commit to `main`; check the current branch before committing or running reset, rebase, or force-push.
- Preserve other sessions' changes. Stage only your own files by name; never restore, discard, or stash changes you did not create.
- Before you open or update a PR, run `pnpm pr:check` until it passes. The push hook refuses a commit without a pass. Agents never use `--no-verify`, never open a PR with a known failure and never merge: [before a PR](docs/guides/agent-rules.md#before-a-pr).
- Run every Cargo, Vitest, `tsc` and build command as `pnpm heavy <command>`, so one heavy job runs at a time on the machine.
- Every PR needs an appropriate changeset, including an empty one for changes without a changelog entry.
- Fill [the PR template](.github/pull_request_template.md) for every PR, including CLI-created ones; keep its headings, order, and checklist, and put pipeline context in comments.
- Agents follow the [agent rules](docs/guides/agent-rules.md) on every task. Two of them cost the most when missed: never touch the installed app or its daemon (port `31415`, `~/.mainframe`), and never run the Playwright e2e suite locally.

## Task-specific references

Read only what the current task needs. Keep information used in fewer than roughly 75% of repository tasks in conditional references, not this file.

- Code changes, commands, and validation: [development reference](docs/guides/development.md).
- Cargo configuration, packaging paths, or disk cleanup: [Rust build constraints](docs/guides/rust-builds.md).
- Code in `packages/ui`: [UI package rules](packages/ui/AGENTS.md). Read it before you change that package.
- UI styling and component conventions: [Mainframe design skill](.agents/skills/mainframe-design-system/SKILL.md). Load it before writing markup or class names.
- UI changes and the design canvas (area pages, surface briefs, the design check): [design workflow](design/README.md).
- Module ownership and runtime boundaries: [architecture](docs/ARCHITECTURE.md).
- Speed, memory or benchmark work: [benchmark history](docs/benchmarks/README.md), with what was measured, tried and rejected.
- For CLI protocol work, read the [adapter references](docs/research/adapters/README.md). Trace upstream code with the [Claude Code](.agents/skills/claude-source-researcher/SKILL.md) or [Codex](.agents/skills/codex-source-researcher/SKILL.md) source researcher. Use the matching protocol debugger for live behavior.
- Tracker work: [issue tracker](docs/guides/issue-tracker.md) and [triage labels](docs/guides/triage-labels.md).
- Known bugs, fix patches and test-suite findings from the December 2026 audit: [audit index](docs/audit/2026-12/README.md).
