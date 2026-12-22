# Cezar (Open Mercato)

Cezar is an open-source (MIT, about 1,261 GitHub stars) web cockpit from Open Mercato. It runs coding agent CLIs in
parallel, each task in its own git worktree, on a laptop or a VPS, with a beta desktop app and phone access
([site](https://cezar.run/), [README](https://github.com/open-mercato/cezar/blob/main/README.md)). It has no persistent
named bots. Its relevant agent concept is **task dispatch**: a running agent starts child tasks, each in its own
worktree on a budget carved from the parent's, and the children report back into the parent session. Markdown
**skills** from a shared team repo shape how agents behave.

Sources: [site](https://cezar.run/), [README](https://github.com/open-mercato/cezar/blob/main/README.md),
[reference](https://github.com/open-mercato/cezar/blob/main/docs/reference.md).

## What a bot is

- Not documented as a persistent entity. Each workflow step picks a `runner` (for example `codex`) and an optional
  `skill` ([README](https://github.com/open-mercato/cezar/blob/main/README.md)).
- Skills are Markdown playbooks in `.ai/skills/` or `.ai/cezar/skills/`, or come from a shared **team skills repo**
  (default `open-mercato/skills`). "its body becomes the agent's extra system prompt"
  ([reference](https://github.com/open-mercato/cezar/blob/main/docs/reference.md#core-concepts)).

## Scope

- Projects live in a per-user registry at `~/.cezar/config.json`. One cockpit serves many projects
  ([reference](https://github.com/open-mercato/cezar/blob/main/docs/reference.md#multiple-projects-one-cockpit)).
- Folder scoping per agent: not documented.

## Engine

- The runner can be any of 11 CLIs (`claude`, `codex`, `copilot`, `cursor`, `agy`, `gemini`, `junie`, `kimi`, `omp`,
  `opencode`, `pi`). Each step can use a different runner, and the user can switch "runner, model or account
  mid-thread" ([README](https://github.com/open-mercato/cezar/blob/main/README.md), [site](https://cezar.run/)).
- The site describes **Dispatch**: a strong model handles discovery and triage, and cheaper models do routine reviews
  ([site](https://cezar.run/)).

## Autonomy and approval

- **Autonomous** means a run "never stops to ask" ([README](https://github.com/open-mercato/cezar/blob/main/README.md)).
  `CEZ_AUTONOMOUS_DEFAULT` sets the default
  ([reference](https://github.com/open-mercato/cezar/blob/main/docs/reference.md#how-it-runs-agents)).
- Dispatch limits: "a parent to four children in flight; when a parent has a budget, its children share that budget.
  Nothing auto-merges" ([README](https://github.com/open-mercato/cezar/blob/main/README.md#task-dispatch)).
- `maxParallel` defaults to 2 across all projects. Extra work waits in a FIFO queue that survives restarts.
- "Waits hold no slot": a gate, question or subtask wait releases its slot
  ([reference](https://github.com/open-mercato/cezar/blob/main/docs/reference.md#core-concepts)).
- Dispatch can be turned off per automation (**Dispatch off**) or globally (`CEZ_DISPATCH=0`)
  ([reference](https://github.com/open-mercato/cezar/blob/main/docs/reference.md#how-it-runs-agents)).

## Work flow

- A task runs a workflow of agent steps and shell checks. `onFail: { retry: implement, max: 2 }` loops failures back
  to the agent ([README](https://github.com/open-mercato/cezar/blob/main/README.md)).
- Dispatch:
  - The agent calls `cez task create`. Each child gets a worktree forked from the parent's branch and reports back
    with `cez task report`.
  - Tasks talk through `.ai/cezar/dispatch/<root>/`, which holds the brief, each task's order, notes and report, and
    an inbox per task.
  - "cezar wakes a parked recipient when a file lands".
  - A `--kind review` child judges another task's branch and returns a verdict
    ([reference](https://github.com/open-mercato/cezar/blob/main/docs/reference.md#how-it-runs-agents)).
- Graph workflows have fork and join nodes, at most four in flight. `wait: any` cancels the losing branches
  ([reference](https://github.com/open-mercato/cezar/blob/main/docs/reference.md#workflow-graphs-version-2)).
- **Parallel variants (×2/×3)** run competing agents and let you pick one diff
  ([reference](https://github.com/open-mercato/cezar/blob/main/docs/reference.md#core-concepts)).

## Monitoring

- **Automations** run on a schedule or on GitHub, Jira or Linear events. Each match launches an ordinary task. You can
  preview event filters and pause an automation ([README](https://github.com/open-mercato/cezar/blob/main/README.md#automations)).
- Gates that avoid model wakes: not documented.

## Memory and knowledge

- Only skills are documented (see What a bot is). Persistent agent memory is not documented.

## Teams and collaboration

- Multiple humans: not documented. A server install adds a single htpasswd login
  ([reference](https://github.com/open-mercato/cezar/blob/main/docs/reference.md#remote-access-host-cezar-on-a-server)).
- A shared team skills repo is the only documented team artefact.

## UI surfaces

- The web cockpit has a workspace dashboard ("what needs you, what is running and what finished"), a task tree with
  children nested under parents, a **Graph** tab, **Usage & cost** and an Automations calendar. It is responsive for
  phones ([README](https://github.com/open-mercato/cezar/blob/main/README.md)).
- Notifications go through opt-in webhooks with native Slack or Discord formats (same source).

## Safety

- **Review gate**: when `CEZ_REVIEW_GATE=1` (off by default), a finished run with changes parks at `review` with
  Accept, Send back or Draft PR. Autonomous runs skip it
  ([reference](https://github.com/open-mercato/cezar/blob/main/docs/reference.md#how-it-runs-agents)).
- A per-task memory ceiling (`memoryLimitMb`) pauses a run that exceeds it
  ([reference](https://github.com/open-mercato/cezar/blob/main/docs/reference.md#core-concepts)).

## Pricing

Cezar itself is $0 under MIT. Cezar Cloud and Enterprise pricing is not published ([site](https://cezar.run/)).

## Notable ideas for Mainframe

- **Budget carved from the parent** (Autonomy): children share the parent's budget, with a hard cap of four in flight.
  Fan-out and cost are bounded together.
- **File-based dispatch tree with inboxes** (Work flow): the brief, orders and reports live as files, and a parked task
  wakes when a file lands. This makes hand-offs auditable.
- **Review-kind children** (Work flow): a child whose only job is a verdict on another branch is a cheap merge-proof
  step.
- **Waits release the parallel slot** (Autonomy): a task waiting on a human or a child does not block the queue.
