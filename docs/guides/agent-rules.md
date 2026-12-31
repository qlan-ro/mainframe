# Agent rules

House rules for coding agents working in this repository. They apply to every task, so a brief only needs to describe the task. A brief may tighten a rule or grant an exception by naming it.

## The installed app is off limits

The developer's installed Mainframe (`/Applications/Mainframe.app` on macOS, daemon port `31415`, data directory `~/.mainframe`) usually hosts the session you are running in, and other sessions beside it. Stopping it stops them all.

- Never stop, restart, connect to, drive or screenshot the installed app or its daemon. That includes the Tauri MCP driver and webview JavaScript.
- Stop only processes you started, and stop them by port (`bash .agents/test-env.sh down <ports>`). Never kill by a name pattern.
- When you need a running app or daemon, start an isolated one with `bash .agents/test-env.sh up browser` (or `tauri`). Give it its own run directory and ports, as [the live QA notes](../../.agents/live-qa.md) describe.
- Read the installed app's databases with `sqlite3 -readonly`. Change todos only through the operations in the [issue tracker guide](issue-tracker.md).
- If a check needs real data, copy only `mainframe.db` into your isolated data directory. Never copy `config.json`: a daemon started with it joins the production tunnel. Check that no `cloudflared` child started, then stop your instance and delete its data directory when you finish.

## Before a PR

Run `pnpm pr:check` on the committed branch before you open or update a PR, and again after every fix, until it says "Ready to push".

- It runs what GitHub would run for the changed areas, limited to affected tests, and lists what it left to GitHub. Do not commit or edit while it runs: it accepts only the commit it started on. For a stacked PR, name the base: `pnpm pr:check --base origin/<branch>`. The [development reference](development.md#checking-a-pr) describes the checks.
- Give it the longest timeout your tool has. If it is cut off or stops with exit status 75, run it again. It remembers what passed and continues the capture.
- Never open or update a PR with a known failure. A test that passes on a second try is reported as flaky and is still a failure.
- If `main` fails the same way, fix that first in its own PR or report it to the coordinator. Do not push past it.
- The push hook refuses a commit without a recorded pass, unless `origin/main` already holds it. `git push --no-verify` is for the owner only.
- When only the desktop boards are out of date, the check captures them on GitHub and commits them to your branch. Do not capture them locally.
- The owner merges. Agents never merge a PR or turn on auto-merge.

## End-to-end tests run on GitHub

- Do not run the Playwright suite locally (`pnpm test:e2e`, `playwright test`). It builds the app and launches it many times, and agents running it side by side have exhausted the machine's memory.
- Feature PRs do not wait on it. CI skips the suite on feature PRs and runs it nightly on `main` and on the release PR.
- Run it only when your brief asks, once, after the whole series of changes is pushed: `gh workflow run e2e-mock.yml --ref <branch>`. Do not add the `run-e2e` label on your own.
- You may edit specs and recordings your change breaks, such as a renamed `data-testid`, without running them.
- The board capture tool (`design/canvas/capture/run.sh`) starts the same harness. Use `pnpm design:refresh`, which runs it on GitHub. Run it locally only when your brief allows it. See the [design workflow](../../design/README.md).

## Test scope

- For wording-only changes to docs or agent instructions, verify the affected links, commands and examples. Skip application tests. If the files drive a build, tool or runtime behaviour, run the affected checks.
- For code changes, run the affected tests while iterating. `pnpm pr:check` runs the rest before the PR. Leave full repository suites to CI.
- For a regression, reuse a test that catches the failure. If none does, extend existing coverage or add a focused case. Run the main regression case once without the fix and again with it. Skip mutation passes.
- A review reads the diff (`gh pr diff`, `git diff`) and runs only the touched tests. Do not create a worktree, install dependencies or rebuild to read a diff. If touched tests must run, use the PR's existing worktree read-only.
- Do not wait on CI unless your brief asks. No `gh pr checks --watch` and no polling loops.

## Slow commands

Opening a file can take milliseconds on a Mac with endpoint security, so a command that opens thousands of files is slow even when it does little work. Times below come from such a machine under load.

- Run installed tools with `pnpm exec <tool>`, never `npx <tool>`. `npx` takes about 4 seconds to start and `pnpm exec` about 0.2.
- Put all the test files you need in one `vitest run`. Three component files took 66 seconds together and about 42 each on their own.
- Format the crate you changed with `cargo fmt -p <crate>` (1 to 5 seconds), not the whole workspace (20 to 33). The commit hook formats staged Rust files anyway.
- Run a build or test suite in the foreground and set the tool's timeout to its maximum. With the default, the command moves to the background after two minutes and you end up polling for it.
- When you must wait for something in the background, loop on its condition (`until grep -q 'test result' run.log; do sleep 2; done`), and stop on failure too. A fixed `sleep 300` waits the full time even when the work ends early.

## Disk and machine load

Other agents build on the same machine, and each worktree's `packages/core-rs/target` takes 0.5 to 11 GB.

- Run every Cargo, Vitest, `tsc`, ESLint and build command as `pnpm heavy <command>`, for example `pnpm heavy pnpm --filter @qlan-ro/mainframe-ui exec vitest run <file>`. One heavy job runs at a time across all worktrees, at low priority. It says which branch it waits for. After nine minutes it stops with exit code 75, and you run it again. Do not use it for a server or a watcher, which would hold the lock.
- Build only what the task needs. A UI-only change builds no Rust.
- Never set `CARGO_TARGET_DIR`. See [Rust build constraints](rust-builds.md).
- `pnpm heavy` caps Cargo at four jobs, tests at three or four workers, and builds without incremental files. It also gives the command an empty `MAINFRAME_DATA_DIR`. Values you set yourself win.
- If you need a daemon and your change has no Rust, run an existing daemon binary as a separate process on its own port and data directory. Do not build one.
- Check free space (`df -h`) before a Rust build. If it is short, stop and report.
- Work in the one worktree you were given. Make no extra worktrees or copies.
- When you finish, delete the `packages/core-rs/target` you created. Keep the worktree until its PR merges or closes, because fix rounds reuse it, then remove it with `git worktree remove`.
- Keep scratch files in a directory of your own, or name them after your PR or todo (`pr-995-body.md`). Agents sharing a generic `pr-body.md` have posted one PR's description on another. Read the PR body back after you post it.

## Shell

The shell is usually zsh. It drops a command that has an unquoted glob without a match, and a pipe or `$(...)` hides the error, so a search looks empty. Quote globs that belong to the command: `grep -rn name packages --include='*.rs'`. `.claude/settings.json` turns this off for Claude Code only.

## Evidence

Write the PR so the reviewer can check the claim without trusting you.

- Start from raw material, not the task's summary. That means the current `origin/main` code, the provider's own source when behaviour depends on it, and real data when the bug came from real use.
- In the PR's Validation section, list the checks you ran, any gaps and, for regressions, the failing and passing results.
- Show a visible change rendered with the real components, in a test render or an isolated app instance. Never use a screenshot of the installed app. Render the light theme only. Add dark when the change is about dark-theme colours.
- Upload the images to the PR. A local path is not evidence.
- For work on load, streaming or memory, give before and after numbers from the existing benchmark harnesses.
- List each product decision you made in the PR's Changes section, with the alternatives and the reason.
- The repository is public. Keep local paths, user names, client names and chat content out of code, commits, PRs and boards.

## Reports

- An implementation report is a few lines. Say what changed per item, which tests ran and their result, the PR link and the head SHA. Then end your turn.
- A review report ranks findings most severe first. Each one gives `file:line`, a concrete failure scenario, a suggested fix and whether it blocks the merge. Say plainly when nothing blocks. Stay under 40 lines.
- Pair every PR or todo number with its title.
