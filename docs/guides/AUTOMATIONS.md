# Automations

An Automation is **When** (one or more triggers) + **Do** (a linear list of
steps). Definitions live in the app's SQLite database — there is no YAML
file to edit or sync. Full product rationale: `docs/designs/2026-07-11-automations-v2-spec.md`.

## The model

Steps come from seven verbs, plus five block types for structure:

| Verb | Purpose |
|---|---|
| `ask_agent` | Send a prompt to a new agent session; the run waits for the reply. |
| `ask_me` | Pause and show a form; the run resumes once answered. |
| `run_action` | Call a deterministic action (built-in, curated connector, or MCP tool) — no agent involved. |
| `notify` | Send a desktop/mobile notification. |
| `set_variable` | Name a value once; later steps address it as `$name`. |
| `wait` | Park the run for a fixed delay (`seconds`, capped at 7 days), then carry on. |
| `break` | Leave the innermost enclosing `loop`/`repeat`. |

| Block | Purpose |
|---|---|
| `if` | Structured `⟨token⟩ · comparator · value` conditions, `then`/`otherwise` branches. |
| `repeat` | Iterate a list-typed token; steps inside see `⟨current⟩`. `concurrency` (`2`–`32`) runs that many iterations at once instead of one at a time; absent or `1` is sequential. |
| `loop` | Repeat `while`/`until` a condition, tested before the first pass and after every pass. A `while` condition about a step in the loop's own body counts as true before the first pass. Requires `maxIterations` (≤ 500); a loop that still wants another pass after the last one **fails**. |
| `retry` | Re-run the body from the top on failure, up to `maxAttempts`. Every attempt re-runs side effects — there is no idempotence guard. |
| `parallel` | Run 2–32 authored branches (each its own step list) at once, wait-for-all. A failed branch does not stop its siblings; the reported error is the lowest-indexed branch's. `break` cannot cross into or out of a branch. |

Both `repeat`'s `concurrency` and `parallel` share one caveat: only steps that
*wait* — `ask_agent`, `ask_me`, `wait` — genuinely overlap in wall-clock
time. Local work inside a single branch or iteration still runs one step at
a time; concurrency is about how many chats/forms/timers can be outstanding
at once, not about parallelizing CPU-bound work.

Data flows through **tokens** (`TokenRef {stepId, output, field?}`), not
expressions. Text fields hold `ChipText` — a mix of literal text and token
references — substituted literally at run time (no filters, no functions).
Reserved `stepId`s: `trigger` (trigger context), `builtin` (`today`, `now`),
`current` (the Repeat item). In a Repeat inside another Repeat, `current` /
`item` is the inner item and `current` / `outer_item` the outer one, with one
more `outer_` for each further level. In text, `$item` is the outermost item and
`$item_2` the next one in.

A step inside a block sees what earlier steps of the same pass produced, however
deeply the block is nested. Nothing a `repeat`, `loop`, `retry` or `parallel`
body produces is visible after the block. A `loop`'s conditions are read after
each pass, so they can also use what the steps directly in its body produce. `<`
and `>` compare two numbers, or else two dates. A date without a time zone is
read in the daemon's local zone.

An event trigger's `result` depends on the event: how a finished chat ended
(`completed`, `error` or `interrupted`, not the agent's reply), what a finished
automation's last step returned, or the error a failed automation stopped with.
Only a finished chat also gives `chatId`.

## What has to be filled in

`POST` and `PUT /api/automations` refuse a definition with an empty part, such
as an agent without a prompt, an `if` without a condition, a condition without a
value, an action without a required field, a block without steps, or a schedule
without a time. The editor checks the same rules before it offers Create.

On `PUT`, a step that was already stored with the same part empty, and that the
edit leaves alone, is allowed. Output names, the project and `$name` text turned
into tokens do not count as a change to a step. So an automation from before
these rules keeps running and can still be renamed or rescheduled. Adding an
empty step, or changing an unfinished one without finishing it, is refused.

A refusal is a 400 with `errors: [{ level, stepId, message }]`. A problem with a
trigger has `stepId: null` and a `triggerId`.

The rules live in `mainframe-automations/src/domain/missing_parts.rs` and
`packages/types/src/automation-domain/missing-parts.ts`. Change both, and the
cases in `packages/types/fixtures/automations/missing-parts.json`, which the
tests of each side run.

## Storage

- `<dataDir>/mainframe.db` holds automations, runs, interactions and webhook state.
  Deleting an automation cancels its runs and removes their chats and delegates.
  The delete waits up to 30 seconds for chats that are still starting. If one
  takes longer, the delete fails with every run cancelled and can be tried again.
  Provider transcripts, files and worktrees stay on disk.
- Action credentials and webhook signing secrets (reserved label
  `webhook:<hookId>`) live in the OS keychain. On a machine with no usable
  keychain (headless Linux, no secret service running), a new value is refused
  with `plaintext_not_accepted` until the user accepts
  `<dataDir>/automation-credentials.json` (mode 0600). A Mac never writes new
  values there and answers `keychain_unavailable`. Values already in that
  file keep working. They move into the keychain at the first start that finds
  a usable one. A locked keychain is an error of its own, never a missing
  credential. See [credentials](../projects/CREDENTIALS.md#storage).
- A run's `wakeAt` is resolved by a 30-second sweep, which is why it is also a
  `wait` step's resolution — a wait resumes on the first sweep at or after its
  deadline, so short waits round up. The same sweep enforces `ask_agent`'s
  `timeoutMinutes`; one `wakeAt` carries both meanings, discriminated by the
  parked step's kind.
- Runs are checkpointed after every step, so they survive daemon restarts.
  A run's frozen `definition` snapshot lives inside its checkpoint, so
  editing an automation never shifts step references of an in-flight run.
  One exception: an agent session ends with the daemon. On the next start a
  run that was waiting on an `ask_agent` step re-attaches its watch, and if
  the chat has no turn running and nothing queued, the step fails with
  "the agent’s session stopped while Mainframe wasn’t watching it". The daemon does
  not resume the agent or resend the prompt. A `retry` block around the step
  still starts a new attempt, as it does for any failure. The same check runs
  when the watch falls behind on the event bus and its terminal frame was
  dropped.
- An `if` that reads `today` or `now` keeps its first answer while the run waits,
  also past midnight. A `loop` keeps the answer for the pass it is in and tests
  again before the next one.
- A schedule fires only for a slot that came due at or after the
  automation's last save (create, edit, enable or disable). A slot that
  passed before the save never fires, even within the 5-minute fresh window
  or the `run_once` catch-up range. After the save, a slot within 5 minutes
  of the sweep fires, and `onMissed: run_once` makes up the latest slot
  missed while the daemon was off.
- When an automation's project is removed from Mainframe, its triggers stop
  firing. They fire again once the same folder is added back. Slots missed in
  between are not made up.
- "A chat session finishes" ignores the chats of `ask_agent` steps and the tasks
  an agent delegates, so an automation cannot start itself through them.
- "An automation finishes" and "an automation fails" can chain. An automation
  runs at most once per chain, so two automations that trigger each other each
  run once and stop. One event starts an automation once, even if several of its
  triggers match.

## REST API

All responses use the WS4 envelope (`{success, data}` or `{success:false, error}`).

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/automations` | List automations |
| `POST` | `/api/automations` | Create an automation |
| `GET` | `/api/automations/:id` | Get an automation |
| `PUT` | `/api/automations/:id` | Update an automation |
| `DELETE` | `/api/automations/:id` | Delete an automation |
| `PATCH` | `/api/automations/:id/enabled` | Arm/disarm triggers (`{ enabled }`); manual runs stay allowed either way |
| `POST` | `/api/automations/:id/webhooks/:triggerId/register` | Connect a webhook trigger: stores its signing secret the first time and answers with the address and the secret. Calling it again answers with the same secret |
| `POST` | `/api/automations/:id/runs` | Start a manual run (202 Accepted) |
| `GET` | `/api/automations/:id/runs` | List runs for an automation |
| `GET` | `/api/automation-runs/:id` | Run detail — status + step timeline |
| `GET` | `/api/automation-runs/:id/output?step=<ref>` | Whole result of one step, up to 1 MB |
| `POST` | `/api/automation-runs/:id/cancel` | Cancel a running or waiting run |
| `GET` | `/api/automation-interactions` | List pending `ask_me` interactions |
| `POST` | `/api/automation-interactions/:id/respond` | Submit form answers (`{ response: { ... } }`). Answers once they are stored; the run continues on its own |
| `GET` | `/api/automation-actions` | Action catalog (built-ins, connectors, MCP tools) |
| `GET` | `/api/automation-credentials` | List credential labels (never values) |
| `GET` | `/api/automation-credentials/:label` | Get a credential's kind (never its value) |
| `PUT` | `/api/automation-credentials/:label` | Store a credential token |
| `DELETE` | `/api/automation-credentials/:label` | Delete a credential |
| `GET` | `/api/automation-credentials/github/device/status` | `{configured}` — whether a GitHub App client ID is registered; the editor uses this to decide whether to offer sign-in-with-GitHub alongside the always-available token field |
| `POST` | `/api/automation-credentials/github/device/start` | Start a GitHub App device-flow session |
| `POST` | `/api/automation-credentials/github/device/poll` | One poll attempt against the pending device-flow session (`{deviceCode}`); a `connected` result stores the token (plus, for a GitHub App, its refresh token and expiry) under the `github` label. A token that cannot be saved is refused with a storage code and kept in memory for 15 minutes; polling the same `deviceCode` again saves it |
| `POST` | `/api/automation-webhooks/:hookId` | Webhook ingress (see below) |
| `POST` | `/api/notifications` | Raise a standalone, run-less notification (`{title, body, links?}`) — see below |

Step timeline entries truncate their output preview at 32 KB.

## Standalone notifications

`POST /api/notifications` broadcasts `notification.created` and mirrors it to
mobile push, best-effort (a push failure never fails the request). It exists
for callers that have no notification tool of their own — a Codex session
(its adapter intercepts nothing), a plain script, cron, CI.

It is deliberately NOT the path for a Claude session. The Claude adapter
already intercepts that session's `PushNotification` tool call
(`assistant_event.rs` `scan_attention_requests`) and turns it into a desktop
notification plus a high-priority mobile push stamped with the `chat_id`, so
it deep-links back to the chat. A POST does that only for the first chat its
caller names in `links.chat_ids`, which makes the existing path strictly better
wherever it applies.

Like the webhook route, a loopback caller reaches this with no token
(`middleware/auth.rs`); unlike the webhook route, it needs no path exemption
because it isn't auth-exempt for anyone else. The request must send
`Content-Type: application/json`. `title` is required and rejected if empty; `body` and `links` are
optional.

## Webhooks

`POST /api/automation-webhooks/:hookId` is auth-exempt (matched by path, not
by token) and requires a valid HMAC-SHA256 signature over the raw request
body. Compute it as:

```
sha256=<lowercase-hex of HMAC-SHA256(secret, rawBody)>
```

Send it in `X-Signature` or GitHub's `X-Hub-Signature-256` header; the
comparison uses `crypto.timingSafeEqual`. The per-hook secret is stored
under the reserved credential label `webhook:<hookId>`.

A webhook answers only once it is connected. The app does that right after
Create, or after Save for a webhook added later: it opens the automation's page,
calls the register route and shows the address and secret with Copy. If that
fails, the automation stays, and its page says the webhook isn't connected yet
and offers Try again. Only the register answer carries the secret. `GET
/api/automations/:id` adds `registration` (address and last delivery) to a
connected trigger.

GitHub "PR opened"/"PR merged" triggers ship as webhook presets: the route
matches the preset's predicate (event + action, e.g. `pull_request` +
`opened`) after signature verification and before starting a run — a
non-matching delivery gets a 204 and starts nothing. Deliveries dedup on
GitHub's `X-GitHub-Delivery` header (or a required `id` field), so retried
deliveries never double-fire a run — the dedup key is a permanent unique
index, so it defends against a replay at any distance in time, not just a
bounded window.

Senders that stamp their own send time — an `X-Timestamp` header, or a
top-level `timestamp` payload field (unix seconds, unix milliseconds, or ISO
8601) — get an extra check: a delivery older than 10 minutes is dropped with
204 before it reaches dedup or run-start. GitHub's own deliveries carry no
such field, so this window never applies to them; they rely solely on the
permanent dedup index above, which for an already-seen id is the stronger
guarantee of the two.

A delivery whose run failed to start for a reason other than a duplicate
(e.g. the daemon's automations DB is unreachable) gets a 500 so the sender's
own retry logic re-delivers it; a duplicate delivery is a no-op 200, and a
non-matching preset is a 204 — none of the three leave a run silently lost.

## WebSocket events

| Event | Payload |
|---|---|
| `automation.run.updated` | `{run}` |
| `automation.interaction.created` | `{interaction}` |
| `automation.interaction.resolved` | `{interactionId, runId}` |
| `automation.completed` | `{automationId, automationName, runId, status: 'succeeded'\|'failed', result}` — feeds both the "automation finishes" and "automation fails" triggers; there is no separate event per trigger kind |
| `automation.notification` | `{runId, automationId, title, body, links: {runId, chatIds}}` |
| `notification.created` | `{title, body, links?: {chatIds}}` — a standalone notification with no run behind it (`POST /api/notifications`); the toast degrades to no action when `links` is absent |

## Actions — ids and outputs

`run_action` steps call one of these by id. Output names are camelCase on
the wire; a no-output action has an empty outputs list.

| id | outputs |
|---|---|
| `run_command` | `output: text` (`list` when the step sets `outputAs: lines`), `exitCode: number` |
| `files.append` | *(none)* |
| `files.write` | *(none)* |
| `files.read` | `content: text` (`list` when the step sets `outputAs: lines`) |
| `http.request` | `status: number`, `body: text` |
| `github.create_pr` | `prUrl: text`, `prNumber: number` |
| `github.list_prs` | `prs: list` (items: `{url, title, number, author}`) |
| `notion.add_row` | `pageUrl: text` |
| `ado.create_item` | `workItemId: number`, `url: text` |
| `mcp:<server>:<tool>` | `result: text` (+ structured content when present) |
| `ask_agent` (verb, not an action id) | `result: text`, `chatId: text`, plus any keys declared in `expects` |

`http.request` takes its `headers` param as a JSON object and `timeoutMs` as a
number; a saved step carries both as text. A body that is a JSON object or array
is sent as `application/json` unless `headers` sets a `Content-Type`.
`github.list_prs` returns at most 500 pull requests, the longest list a `repeat`
accepts.

The `files.*` actions refuse Mainframe's own data and configuration folders,
also through a link.

The two `github.*` actions call the GitHub REST API directly (`POST
/repos/:repo/pulls`, `GET /search/issues`) with a bearer token stored under
the `github` credential label — same shape as `notion`/`ado`. GitHub always
offers a pasted-token field, exactly like Notion and Azure DevOps; once a
GitHub App client ID is registered, the editor *also* offers sign-in with
GitHub as the nicer alternative, side by side with the token field — the
token path is never hidden behind it. A step saved before the REST migration
carries no `credential` label (the old manifest declared `auth: none`, since
`gh` held the token); `run_action` defaults a `credential`-less GitHub step
to the well-known `github` label so it resolves against whatever is
connected instead of running unauthenticated.

GitHub is the only provider with an app-based connect flow: device flow
needs no client secret and no redirect URI. Notion and Azure DevOps only
ever get a token-paste field — Notion's token endpoint requires a
server-side secret this app can't ship, and Azure DevOps' legacy OAuth
platform stopped accepting new registrations in April 2025. The Azure
DevOps token must be organization-scoped: Microsoft stops issuing global
PATs on 2026-03-15 and decommissions them on 2026-12-01.

### GitHub token refresh

A GitHub App user token expires after 8 hours; device flow also returns a
refresh token valid 6 months. `RefreshingCredentialStore`
(`packages/core-rs/crates/mainframe-automations/src/credentials/refreshing.rs`)
sits above the raw credential store on the `run_action` execution path: it
refreshes a token within 5 minutes of expiry and persists the result before
a step runs, so a long-running automation never hits a stale token mid-run.
Refresh needs only `client_id` — GitHub's docs mark `client_secret` "Required
unless the user access token was generated using the device flow," and this
connector only ever generates via device flow, so no secret ships in the
binary. **If token generation ever moves off device flow, refresh starts
requiring a secret and this design no longer works.**

Refresh is serialized per credential label: GitHub invalidates a refresh
token the instant a new one is issued, so a `repeat` block with
`concurrency` running several GitHub steps at once would otherwise stampede
the refresh endpoint and log the connection out. A refresh failure surfaces
as a step failure naming the credential and the remedy (reconnect GitHub),
the same message style as a missing credential. A pasted PAT carries no
refresh token or expiry and is never touched by this path.

### GitHub App installation

A GitHub App must be **installed** on a repository or organization, not
just authorized — finishing device flow only grants the *user* token; it
says nothing about which repos the app can reach. A token that authorizes
fine but targets an uninstalled repo/org gets a 404 from every repo
endpoint. `github.create_pr` detects this case (a 404 against a token that
carries `expires_at`, i.e. a GitHub-App-issued token, not a pasted PAT) and
reports "Mainframe isn't installed on '\<org\>'" with a link to
`https://github.com/settings/installations`, instead of a bare HTTP
failure — this is the single most likely support question, so it gets its
own message rather than surfacing as a generic 404.

`run_command` spawns via `zsh -lc` (array args, never string-interpolated
shell). Chips inside the script are never spliced into shell source: each
becomes an `MF_<n>` environment variable and the script gets a quoted
`"$MF_<n>"` where the chip sat, so untrusted token content (webhook
payloads, PR titles) can't inject shell commands. Cancelling the run kills
everything the script started. A background job started by a script that ends by
itself keeps running.

## Env flags

| Variable | Effect | Default |
|---|---|---|
| `AUTOMATIONS_MCP_ENABLED` | Enables MCP server discovery and `mcp:<server>:<tool>` actions in the catalog | off (post-launch feature, not yet wired) |
| `DESCRIBE_ENABLED` | Enables the "describe it" natural-language drafting entry point in the editor | off (no drafting endpoint yet) |

## GitHub App setup

Sign-in with GitHub needs a registered **GitHub App** (not an OAuth App —
only a GitHub App issues the expiring, refreshable user tokens this
connector relies on) with device flow enabled and token expiration left
**on**. If `GITHUB_APP_CLIENT_ID` in
`packages/core-rs/crates/mainframe-github/src/device.rs` is empty,
`GET .../device/status` reports `{configured: false}`, and
`POST .../device/start` answers 501 if reached directly — the editor shows
only the pasted-token field rather than failing obscurely or offering a
button that can't work. This degrades gracefully: nothing about GitHub
requires the app to be registered, since the token field always works.

To register: create the GitHub App, enable device flow, leave token
expiration on (needed for `RefreshingCredentialStore` above), and set the
constant to its client ID — a public identifier, not a secret. Device flow
needs no client secret to exchange or refresh, so none is stored anywhere
in this app. After registering, remind users to **install** the app on
their org/repos (see "GitHub App installation" above) — authorizing via
device flow alone is not enough.

## Spec

Product spec: `docs/designs/2026-07-11-automations-v2-spec.md`.
Wire contract (types, storage, routes, action table): `docs/plans/2026-07-12-automations-v2-contract.md`.
