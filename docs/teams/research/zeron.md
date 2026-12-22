# Zeron

Zeron is a local-first desktop, mobile and headless workspace for third-party coding agents (Claude Code, Codex,
Cursor, OpenCode, Devin, Grok, Hermes, Pi, Oh My Pi, Antigravity, Muse Code, fx), made by 1499487 B.C. LTD. under the
GitHub org zeronsh ([site](https://zeron.sh/), [README](https://github.com/zeronsh/zeron/blob/main/README.md)). It is
open source under MIT (3,962 GitHub stars, December 2026), runs on macOS, Windows, Linux, iOS and Android, and has an
optional account for multi-device sync and an optional hosted "Zeron Cloud". It has no named bots or personas. Its
agent concept is background delegation: any top-level chat can hand work to child chats on any provider or device,
end its turn, and get woken once with what settled.

Sources: [zeron.sh](https://zeron.sh/),
[README.md](https://github.com/zeronsh/zeron/blob/main/README.md),
[ARCHITECTURE.md](https://github.com/zeronsh/zeron/blob/main/ARCHITECTURE.md),
[docs/delegation.md](https://github.com/zeronsh/zeron/blob/main/docs/delegation.md),
[docs/mcp.md](https://github.com/zeronsh/zeron/blob/main/docs/mcp.md),
[docs/program-status.md](https://github.com/zeronsh/zeron/blob/main/docs/program-status.md),
[docs/reference/message-queue.md](https://github.com/zeronsh/zeron/blob/main/docs/reference/message-queue.md),
[docs/reference/project-actions.md](https://github.com/zeronsh/zeron/blob/main/docs/reference/project-actions.md),
[docs/design/cloud-device.md](https://github.com/zeronsh/zeron/blob/main/docs/design/cloud-device.md),
[docs/harness-skill-completion.md](https://github.com/zeronsh/zeron/blob/main/docs/harness-skill-completion.md).

## What a bot is

Zeron has no bot, persona or role object. The unit is a chat on a provider (harness) and model. A chat's relation to
others is one of three kinds set by the `create_chat` tool ([mcp.md](https://github.com/zeronsh/zeron/blob/main/docs/mcp.md#parent-links)):

- `kind: "chat"`: a standalone session in the left **Sessions** sidebar, no parent.
- `kind: "side"`: a child of an explicit `parent` or of the calling chat.
- Forks (`ForkSideChat`) copy a chat's history into a new sibling or child chat.

Children (side chats and subagents) are hidden from the left sidebar and shown on a "lanes card" under the parent's
session card, opening in the right pane ([mcp.md](https://github.com/zeronsh/zeron/blob/main/docs/mcp.md#forks-and-the-session-card)).
No templates, names, avatars, per-agent instructions or knowledge are documented. "Agent profiles" or saved presets:
not documented.

## Scope

- Projects are "spaces": device + folder pairs, grouped by git repository identity in the sidebar
  ([ARCHITECTURE.md](https://github.com/zeronsh/zeron/blob/main/ARCHITECTURE.md)).
- A child with no project, device or folder named works in its parent's folder
  ([delegation.md](https://github.com/zeronsh/zeron/blob/main/docs/delegation.md)).
- A child can be created on another device: "project alone determines the host"; device plus project resolves the
  project within that device, and a mismatch is rejected ([mcp.md](https://github.com/zeronsh/zeron/blob/main/docs/mcp.md#selecting-a-host-and-project)).
- Project Actions (named shell commands) are private per-device configuration, stored in `project-actions.json`, never
  synced; a repo can offer them in `zeron.json` but each must be imported explicitly
  ([project-actions.md](https://github.com/zeronsh/zeron/blob/main/docs/reference/project-actions.md)).
- Folder-level scope or path globs for an agent: not documented.

## Engine

- Any chat may delegate to any provider: Claude Code to Codex and back, or to Cursor, OpenCode and others
  ([mcp.md](https://github.com/zeronsh/zeron/blob/main/docs/mcp.md#delegating-across-providers)).
- `list_harnesses` marks each provider `available`, `signedIn` and `connected`; a delegating agent should pick a
  `connected` one, and `create_chat` without a harness prefers Claude Code when connected. A signed-out pick creates the
  chat with a `warning` instead of refusing.
- An explicit model is validated against the target host's catalog; there is no fallback to the local catalog.
- A chat can switch provider between turns. The new provider gets the prior conversation replayed once, capped at
  "about 80k characters, newest messages win" ([mcp.md](https://github.com/zeronsh/zeron/blob/main/docs/mcp.md#switching-a-chats-provider)).
- `cloud: true` runs a child on its own Zeron Cloud machine; Cloud children must use Codex or Claude Code
  ([cloud-device.md](https://github.com/zeronsh/zeron/blob/main/docs/design/cloud-device.md)).
- Cost tiers per agent: not documented. Cloud machine sizes carry credit multipliers (`small` 0.5x, `default` 1x,
  `large` 2x, `xlarge` 5.56x) ([cloud-device.md](https://github.com/zeronsh/zeron/blob/main/docs/design/cloud-device.md#machine-sizes)).

## Autonomy and approval

- Delegation is one level deep: "a chat that has a parent creates no chats at all", and a new chat's parent must be
  top-level ([mcp.md](https://github.com/zeronsh/zeron/blob/main/docs/mcp.md#parent-links)). Cloud enforces the same
  at the edge with a 403 `too_deep` ([cloud-device.md](https://github.com/zeronsh/zeron/blob/main/docs/design/cloud-device.md#delegation)).
- Fan-out per call: `create_chats` and `send_messages` accept 1-32 requests, run concurrently, and return per-request
  results; one failure does not roll back the others ([mcp.md](https://github.com/zeronsh/zeron/blob/main/docs/mcp.md#parallel-side-chats)).
- Cloud: at most `CLOUD_MAX_AWAKE` (default 5) awake machines per user, bounded by credits
  ([cloud-device.md](https://github.com/zeronsh/zeron/blob/main/docs/design/cloud-device.md)).
- Access: a child asked for no access mode gets "the broadest of its harness's modes no wider than its parent's"; an
  unsupported mode is refused ([delegation.md](https://github.com/zeronsh/zeron/blob/main/docs/delegation.md#access)).
- "An approval is never an agent's to give here." Child approvals and questions go to the human
  ([delegation.md](https://github.com/zeronsh/zeron/blob/main/docs/delegation.md#questions-and-approvals)).
- A child's question wakes a waiting parent after 5 s with its request id, so the parent can answer it with
  `respond_to_input`; if the human answers first, the wake is dropped.
- Budgets or step limits: not documented.

## Work flow

Background delegation ([delegation.md](https://github.com/zeronsh/zeron/blob/main/docs/delegation.md)) is on by
default for new installs (Settings → General) and works the same for every harness because it needs no blocking tool
call:

- **Tasks.** `create_chat` with a prompt (kind subagent), or `send_message` to a child, registers a `DelegatedTask` on
  the parent's engine before the message goes out, with the child's row as baseline. Tasks persist in
  `delegated-tasks.json` and survive restarts. A **cohort** is what one parent turn started (`parentTurnId`).
- **Settling.** A task settles on the child's first end past the baseline: completed, failed, stopped, archived or
  deleted. A child whose device sleeps reads `unreachable` in `task_status`, "never failed". A later message to the
  same child supersedes its open task.
- **Waiting.** The parent ends its turn and reads `waiting`; its "finished" (banner, chime, push, `wait_for_turn`) is
  held back until nothing is left to wait for, so it is said once.
- **The wake.** When the parent has no turn in flight, everything settled within 800 ms of the last goes in one
  message (`wake: "all"` waits for the whole cohort). The wake is marked `Delivered` before sending and `Acknowledged`
  when the turn starts; a crash in between resends it on boot. Children's replies are quoted "so nothing in them can
  end their block or pass for another chat's message". The wake is not a queue row, so a paused queue never holds it.
- **Blocking mode.** `mode: "wait"` or `wait_for_turn` blocks instead; a blocking call that times out "goes on in the
  background". Without background delegation the docs advise launching all chats with `wait: false`, then collecting
  with `wait_for_turn` ([mcp.md](https://github.com/zeronsh/zeron/blob/main/docs/mcp.md#parallel-side-chats)).
- **Reporting.** A child is told its final reply goes back by itself; messaging the parent to report is refused
  unless it passes `peer: true`.
- **Follow-ups.** `send_message` mode `auto` starts an idle chat or steers a working one through its live mailbox
  without interrupting tools; only `queue` mode creates a held queue row ([mcp.md](https://github.com/zeronsh/zeron/blob/main/docs/mcp.md#tools)).
- **Isolation.** Worktree and branch choice per session ([zeron.sh](https://zeron.sh/)); per-child worktree option in
  `create_chat`: not documented. Cloud children each get their own machine.
- **Ownership.** The parent receives the results and carries on; ownership language beyond that is not documented.

## Monitoring

- One status projection, shared by desktop, mobile and MCP: `working`, `waiting` (with `waitingOn`), `awaitingInput`,
  `completed`, `errored`, `idle`. Needs input outranks working, and "an idle/done root record cannot hide a working or
  blocked child" ([program-status.md](https://github.com/zeronsh/zeron/blob/main/docs/program-status.md)).
- Terminal agents report through OSC 7501; live activity is leased every 10 s and a lease older than 45 s is stale, so
  a dead program never shows Working or a false completion.
- Schedules, watches, heartbeats or triggers that wake an agent: not documented.

## Memory and knowledge

Not documented. (docs/memory-plan.md is about process RAM, not agent memory.) Zeron injects a ~150-token block of its
own CLI and delegation rules into each run through the provider's system or developer channel
([mcp.md](https://github.com/zeronsh/zeron/blob/main/docs/mcp.md#cli-first-tools-2-tool-sandboxed-bridge--external-mcp-pool)).

## Teams and collaboration

- Sync is per account: devices signed in to one account share sessions and "can read and write each other's
  workspace files, so only sign in devices you trust" ([README.md](https://github.com/zeronsh/zeron/blob/main/README.md)).
- Storage is per org and user (`{data_dir}/orgs/{org_id}/{user_id}/`); local sessions are never uploaded on sign-in
  ([ARCHITECTURE.md](https://github.com/zeronsh/zeron/blob/main/ARCHITECTURE.md)).
- Multiple humans sharing a project or agent: not documented.
- The shared message queue lets any device enqueue and reorder, but only the chat's host device delivers; edits take
  a 60 s lease renewed every 20 s, and an expired lease turns into `ReviewRequired` rather than releasing the message
  ([message-queue.md](https://github.com/zeronsh/zeron/blob/main/docs/reference/message-queue.md)).

## UI surfaces

- Parent transcript: each hand-off is a line on the activity tree and a row showing the child's live state, title,
  agent and device. The transcript stores titles, agents and chat ids, "never the prompt or message"
  ([delegation.md](https://github.com/zeronsh/zeron/blob/main/docs/delegation.md#in-the-transcript)).
- A waiting parent stays on the sidebar's **Working** shelf with a Waiting glyph; its hover card says what it waits on
  and for how long.
- **Subagents tray** on the parent: each child row shows its approval (Allow once, Deny) or question options, with a
  Stop per child. "Nothing opens itself."
- Agent-to-agent messages carry a `[Message from Zeron chat <title> (<id8>) …]` header, rendered as "Message from
  **chat name**" ([mcp.md](https://github.com/zeronsh/zeron/blob/main/docs/mcp.md#identity)).
- Desktop notifications come from the engine and arrive with the app closed: finished runs, questions, failures,
  connection loss ([ARCHITECTURE.md](https://github.com/zeronsh/zeron/blob/main/ARCHITECTURE.md)).
- Mobile: iOS and Android apps follow and drive sessions; no agent runs on the phone.

## Safety

- Reach over other chats: an agent acts on its own children freely. `send_message`, `interrupt_chat`,
  `respond_to_input` and `archive_chat` on any other chat need `peer: true`, meant "for when the person asked, it's
  answering a message that chat sent, or there is no other way". Reading chats is open
  ([delegation.md](https://github.com/zeronsh/zeron/blob/main/docs/delegation.md#reaching-other-chats)).
- Stop on a parent (working or waiting), or archiving it, interrupts its children wherever they run, disposes their
  results and closes the cohort, so anything that turn still tries to start is refused
  ([delegation.md](https://github.com/zeronsh/zeron/blob/main/docs/delegation.md#stop)). A global stop-all: not
  documented.
- Cloud sessions have a "reach": `devices` (can act on the person's other devices) or `isolated` (sees only its own
  machine and delegates). A delegate always takes its parent's reach, and a reach named by an agent is ignored
  ([cloud-device.md](https://github.com/zeronsh/zeron/blob/main/docs/design/cloud-device.md)).
- Repo-offered commands never run on open; each Action must be imported first
  ([project-actions.md](https://github.com/zeronsh/zeron/blob/main/docs/reference/project-actions.md)).
- The MCP server gets the IPC token file path, never the token, because inline Claude config is visible in `ps`
  ([mcp.md](https://github.com/zeronsh/zeron/blob/main/docs/mcp.md#ipc-authentication)).
- PR or merge gates for agents: not documented.

## Pricing

The app is free and MIT licensed ([zeron.sh](https://zeron.sh/)). Zeron Cloud is metered in credits by machine size;
prices are not documented ([cloud-device.md](https://github.com/zeronsh/zeron/blob/main/docs/design/cloud-device.md#machine-sizes)).

## Notable ideas for Mainframe

- **Cohort wake (Work flow).** Register the task before the message goes out, let the parent end its turn, and wake it
  once with everything that settled in an 800 ms window. Persist the wake as `Delivered`/`Acknowledged` so a crash
  resends it. A coordinator bot then never blocks a tool call or polls.
- **Hold back "finished" (Monitoring, UI surfaces).** A parent with open children reads Waiting, not done, so the
  banner, chime and push fire once for the whole hand-off.
- **Default-deny reach over other chats (Safety).** Own children are free; touching any other chat needs an explicit
  `peer: true` with stated reasons. A cheap rule for a coordinator that can see every chat in a project.
- **Child access never wider than the parent's (Autonomy).** Default to the broadest mode not exceeding the parent's,
  and approvals always go to the human.
- **Unreachable is not failed (Work flow).** A sleeping device reads `unreachable`; avoid marking delegated work
  failed on a missed heartbeat.
- **Avoid: one level of delegation only (Autonomy).** Zeron forbids children from delegating. That keeps fan-out
  bounded, but it rules out a coordinator handing to a specialist that spawns its own task.
