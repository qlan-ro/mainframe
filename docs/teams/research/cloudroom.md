# Cloudroom

Cloudroom is an open-source (Apache 2.0, about 2,613 GitHub stars) desktop app plus a Rust "core" service. It runs
coding agent harnesses (Claude Code, Codex, Pi, OpenCode, Hermes and others) as their own CLIs, either locally, in
worktrees, or in per-thread cloud sandboxes. **Teleport** moves a running session between Mac and cloud. It runs on
macOS, Windows and Linux, can be self-hosted, and has a hosted cloud
([site](https://www.cloudroom.dev/), [README](https://github.com/davidondrej/cloudroom/blob/main/README.md)). It has
no persistent bot identities. Its agent concept is a **lead** thread that spawns **subagents** on other harnesses or
models, plus scheduled **Loops** with script gates.

Sources: [site](https://www.cloudroom.dev/), [README](https://github.com/davidondrej/cloudroom/blob/main/README.md),
[docs](https://www.cloudroom.dev/docs), [subagents](https://www.cloudroom.dev/docs/subagents),
[automations](https://www.cloudroom.dev/docs/automations), [business](https://www.cloudroom.dev/team).

## What a bot is

- Not documented as a persistent entity. A thread runs one harness, and "a Subagent is a thread that another agent
  starts, often on a different harness or model" ([docs](https://www.cloudroom.dev/docs)).
- No names, roles, avatars or instructions per agent are documented.

## Scope

- A thread belongs to a project. A cloud thread "runs in an isolated cloud sandbox with its own Git branch"
  ([docs](https://www.cloudroom.dev/docs)).
- Business seats share "Shared rules, API keys, and setup"
  ([business](https://www.cloudroom.dev/team)).
- Folder scoping: not documented.

## Engine

- Harness and model are chosen per thread and per subagent, for example
  `room-cli thread spawn --provider pi --model openrouter/deepseek/deepseek-v4-pro`.
- "If the user doesn't name models, the lead agent chooses"
  ([subagents](https://www.cloudroom.dev/docs/subagents)).
- Model costs stay on the user's own subscriptions or keys. Subagents cost nothing extra
  ([subagents](https://www.cloudroom.dev/docs/subagents)).

## Autonomy and approval

- "Agents run without approval prompts, so give each trusted user their own machine"
  ([README](https://github.com/davidondrej/cloudroom/blob/main/README.md)).
- Subagents have no documented count or depth limit
  ([subagents](https://www.cloudroom.dev/docs/subagents)).
- Active Cloud Loops per plan: 2 Free, 20 Pro, 60 Super, 200 Ultra
  ([automations](https://www.cloudroom.dev/docs/automations)).

## Work flow

Spawning:

- The user describes the split in plain language. Built-in instructions teach the agent to use `room-cli thread
  spawn`, `thread wait --children`, `thread list`, `thread output CHILD_ID` and `thread tell CHILD_ID "..."`
  ([subagents](https://www.cloudroom.dev/docs/subagents)).

Isolation:

- Each cloud subagent gets its own sandbox with a copy of the lead's code, on its own branch.
- `--shared-sandbox` shares the lead's sandbox instead. Work is shared through Git (same source).

Results:

- "Cloudroom messages the lead each time a subagent finishes, so it needn't poll". The lead then checks and merges the
  work (same source).
- A separate top-level thread started by a cloud agent "never reports back" (same source).

Visibility and stopping:

- Subagents appear under the lead in the sidebar. The user can open or message any of them.
- The lead can check on, message, stop and archive its own subagents (same source).
- **Disable provider subagents** turns off Claude Code and Codex built-in hidden subagents (same source).

## Monitoring

- **Loops** are automations with cron plus timezone, one-off, or webhook triggers.
  - Each run starts a new cloud thread inheriting the project, agent, model and `.env`, or re-prompts the same thread.
  - "a run waits until the last one has finished"
    ([automations](https://www.cloudroom.dev/docs/automations)).
- Check-script gate:
  - The check script runs first, for up to 100 seconds.
  - "No output: the run stops and no agent launches". When there is output, an agent starts and receives it.
  - The script keeps its own files between runs to track what it has seen.
  - Script-only loops can run every minute. Loops that start an agent run at most every 15 minutes (same source).
- "3 failed runs in a row pause the automation" (same source).

## Memory and knowledge

- Not documented beyond per-thread history and "History, diffs & skills" ([site](https://www.cloudroom.dev/)).
- Skills ship with every agent from the repo's `skills/` folder
  ([README](https://github.com/davidondrej/cloudroom/blob/main/README.md)).

## Teams and collaboration

- Team seats cost $100 per seat per month for 2–50 people. Members can "See and take over each other's Cloud threads"
  ([business](https://www.cloudroom.dev/team)).
- Roles and permissions: not documented.

## UI surfaces

- The desktop sidebar shows threads, with subagents nested under their lead and a **Loops** section.
- A **side chat** is "a hidden copy of a thread for side questions" that can read and message the main thread's
  subagents ([docs](https://www.cloudroom.dev/docs), [subagents](https://www.cloudroom.dev/docs/subagents)).
- Mobile: not documented.

## Safety

- Each automation gets only the secrets chosen for it, and "an automation a run makes gets the same keys or fewer".
- Mac access (`--allow-mac`) is a separate toggle.
- A loop without Mac access cannot grant Mac access to another loop. In the Default environment it cannot read or
  message your other threads ([automations](https://www.cloudroom.dev/docs/automations)).
- Agents run as a separate Linux user with no admin rights
  ([README](https://github.com/davidondrej/cloudroom/blob/main/README.md)).
- Merge gates and stop-all: not documented.

## Pricing

- Free covers local and worktree agents plus 1,000 Cloud Credits every 30 days.
- Pro is $50/month, Super $150/month and Ultra $500/month. Team seats are $100 per seat per month
  ([site](https://www.cloudroom.dev/)).

## Notable ideas for Mainframe

- **Script gate before waking the model** (Monitoring): a cheap check script decides whether to start an agent and
  hands it its output. Mainframe watches could use the same rule: empty output means no wake.
- **Finish notification to the lead** (Work flow): the lead is messaged when each child finishes instead of polling.
  This matches a recap-on-settle rule.
- **Secrets only narrow down the chain** (Safety): a run can create automations with the same keys or fewer, never
  more. A good rule for a bot that creates other bots.
- **Auto-pause after 3 consecutive failures** (Monitoring): a simple guard for schedules.
- **Lead picks models when the user does not** (Engine), with subagents on cheaper harnesses.
