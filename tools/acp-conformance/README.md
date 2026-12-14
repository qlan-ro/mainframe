# ACP v2 conformance harness

Checks Mainframe's ACP WebSocket facade against the official ACP v2 schema, without any Mainframe client code. It covers two phases of the ACP migration:

- **Phase 1, the spec pin.** The harness vendors the December v2 schema at an immutable upstream commit, verifies it byte for byte, and names every method, update variant and field that changes when you move to a newer revision.
- **Phase 7, the smoke driver.** A plain ACP client speaks JSON-RPC over `ws://…/acp/{profile}` to a disposable daemon and asserts the documented behaviour.

The harness uses only Node 24 built-ins (global `WebSocket`, `node:test`, `node:http`). It imports nothing from `packages/`. The ACP client in `smoke/scenarios/` never calls the REST API, apart from the auth endpoints that pairing documents as the way for a remote client to obtain a token. Fixture setup in `smoke/fixture.mjs` is separate: it registers the fixture projects over REST before any client connects.

## The pin

| File                            | What it holds                                                                                             |
| ------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `vendor/v2/schema.json`         | `schema/v2/schema.json` from `agentclientprotocol/agent-client-protocol@6cfd016a…` (2.0.0-beta.7)         |
| `vendor/v2/meta.json`           | the stable method manifest (21 methods)                                                                   |
| `vendor/v2/meta.unstable.json`  | the draft manifest. Its 14 extra methods are listed as draft and never treated as standard                |
| `vendor/v2/LICENSE`             | upstream's Apache-2.0 license, which must travel with the vendored files                                  |
| `pin/upstream.json`             | the revision, plus the git blob SHA-1, SHA-256 and size of each vendored file                             |
| `pin/inventory.json`            | the methods, the 24 named `SessionUpdate` variants and every definition's fields, derived from the schema |
| `fixtures/session-updates.json` | one valid fictional example per named update, invalid examples, and forward-compatible ones               |

```sh
node bin/acp-conformance.mjs verify                       # digests, inventory, the 24 examples
node bin/acp-conformance.mjs drift --rev <40-char sha>    # exit 1 and a named list on any change
node bin/acp-conformance.mjs drift --dir <dir with the three files> [--json drift.json]
node bin/acp-conformance.mjs upgrade --rev <sha> --release "<label>" [--accept-drift]
node bin/acp-conformance.mjs inventory --write
```

`verify` refuses to load a vendored file whose bytes differ from the pin. `drift --rev` fetches the three schema files from `raw.githubusercontent.com`, so it is the only command that needs the network. `upgrade` fetches the LICENSE as well. It refuses to re-pin when anything drifted or the LICENSE changed unless you pass `--accept-drift`. After re-pinning, `verify` fails until every named update has an example again.

### Attribution

The files under `vendor/v2/` are unmodified copies from [agentclientprotocol/agent-client-protocol](https://github.com/agentclientprotocol/agent-client-protocol) at the pinned revision. Copyright 2025 Zed Industries, Inc. and contributors, licensed under the Apache License 2.0 (`vendor/v2/LICENSE`). Upstream has no NOTICE file. `pin/inventory.json` and `fixtures/session-updates.json` are derived from the schema.

Schemas are checked by a small JSON Schema 2020-12 validator in `lib/validator.mjs`. It fails closed: an unknown keyword, a non-local `$ref` or an `unevaluatedProperties` other than `true` throws instead of passing silently. The tests compare it with Ajv 8 over more than 200 valid and mutated examples whenever Ajv is installed.

## Scenarios

Run `node bin/acp-conformance.mjs list` to print the ids with their spec anchors. Anchors name pages under `docs/protocol/v2/` at the pinned revision; the one exception points at Mainframe's facade guide.

| Area        | Scenarios                                                                                                                                                                                       |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Transport   | `transport.pairing-boundary`: no token and a bad token are refused, a paired token works, an unknown profile is 404                                                                             |
| Init        | `init.pre-init-rejected`, `init.handshake`, `init.version-negotiation`, `init.repeat-rules`                                                                                                     |
| JSON-RPC    | `rpc.unknown-methods`, `rpc.framing` (batches, invalid JSON, unknown notifications)                                                                                                             |
| Sessions    | `session.new`, `session.unregistered-cwd`, `session.list` (pagination, cursors, empty matches), `session.inactive-rejected`                                                                     |
| Prompts     | `prompt.insert-idle`, `prompt.idempotent-retry`, `prompt.while-busy`, `prompt.content-rules`, `prompt.cancel`                                                                                   |
| Resume      | `resume.replay-from-start`, `resume.without-replay`, `resume.rejections`                                                                                                                        |
| Lifecycle   | `session.close`, `session.title`, `session.delete`, `session.commands-config`                                                                                                                   |
| Permission  | `permission.offered-option`: one connection selects a real offered option; `permission.peer-cancel`: another connection's `session/cancel` withdraws the gate and a late answer resumes nothing |
| Elicitation | `elicitation.form`: a client that advertised `elicitation.form` gets a valid form and accepts it; a plain client on the same session never gets `elicitation/create`                            |
| Plan        | `plan.proposal-gate`: the proposal is published before its gate, showing it resumes and settles nothing, and it is removed once the gate is answered                                            |
| Subagent    | `subagent.announce`, `subagent.replay` (announcement first, one `replay_complete` per child, no child `state_update`), `subagent.restricted` (child requests refused with `-32602`)             |

### Fixture groups

The mock CLI gives each new session the next recording of its key, so a scenario that needed a particular recording would depend on how many sessions earlier scenarios created. Instead, each scenario belongs to a fixture group, and every recording of a group's daemon plays the same flow. `run` starts one disposable daemon per group the selection needs.

| Group               | Every session's recording                                                                                     | Scenarios                   |
| ------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `standard`          | six turns, each answered by the fixed reply                                                                   | the 23 in the first rows    |
| `permission`        | a `Bash` tool use that waits on `onPermission`, then the tool result and the reply                            | `permission.offered-option` |
| `permission-cancel` | the same, with an `interrupt` marker after the gate                                                           | `permission.peer-cancel`    |
| `elicitation`       | an `AskUserQuestion` with one question and two choices                                                        | `elicitation.form`          |
| `plan`              | an `ExitPlanMode` proposal                                                                                    | `plan.proposal-gate`        |
| `subagent`          | a `Task` launch whose child runs a tool and replies (`onSubagentChild`), then the launch result and the reply | the three `subagent.*`      |

Mainframe ends a stopped turn only when the provider reports its result, and the mock CLI reports one only at an `interrupt` marker. A marker in the `permission` recording would replay into the answered turn, so cancellation has its own group. Its recording still continues after the marker, so a daemon that forwarded the late answer would resume the tool, and the scenario would see it.

Scenarios that drive these flows open two connections on one session. Both hold agent requests and answer them explicitly, and each answer is validated against the pinned result schema before it is sent. A connection that does not hold requests answers `session/request_permission` with `cancelled` and any other agent request with `-32601`.

Every frame the agent sends is validated against the pinned schema: requests and notifications by method, responses against the result of the request they answer, errors against `Error`. A schema failure, a binary frame, invalid JSON or a response to an unknown id fails the scenario even when its own steps pass. Where the spec fixes an order, the scenario asserts the exact order. One example is the `replay_complete` sequence: history, `replay_complete`, then the current `state_update`, then the response.

Some checks go beyond the bare protocol and test what Mainframe promises:

- `session/new` succeeds in a registered project root and refuses an absolute `cwd` that is no registered project with `-32602`. The spec requires only that `cwd` is absolute, rejects a relative one with `-32602`, and uses `-32602` for any value the receiver does not support. It does not oblige an agent to accept every directory.
- `session.title` and `session.delete` must be advertised.
- Commands must be non-empty, and the config options must include one in the `model` category.
- The user message must echo the prompt text, and the reply must contain the recording's fixed text.
- A closed session stays in `session/list`.
- A client that negotiated nothing receives no `_` methods.
- A gate reaches every connection that observes the session under one request id. The first answer settles it, and the other connections get `$/cancel_request`. A connection that answered never receives that gate again.
- While foreground work waits on a gate, the session reports `requires_action`.
- A question from the agent reaches a plain client as a permission request with one option per choice. That client never receives `elicitation/create`, and a form client gets the question only as a form.
- A plan proposal is a `plan_update` sent before its gate and withdrawn with `plan_removed` once the gate settles. Until then, showing it neither resumes work nor completes the tool call.

### Results

| Status    | Meaning                                                                                                                   | Fails the run |
| --------- | ------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `pass`    | every step and every frame check passed                                                                                   | no            |
| `fail`    | a step or a frame check failed                                                                                            | yes           |
| `blocked` | a method the scenario needs only as a prerequisite answered `-32601` before its own checks ran, and no frame broke a rule | yes           |
| `xfail`   | failed exactly as the `--known-failures` entry records, including whether it was blocked and by what                      | no            |
| `xpass`   | listed in `--known-failures` but passed                                                                                   | yes           |

Prerequisites are `session/new` when a scenario only needs a session, and `session/list` when it only probes that a connection still works or that another method took effect. When the method is the scenario's subject, as `session/new` is in `session.new` and `session.unregistered-cwd`, `-32601` is a plain `fail`.

### Optional enhancements

```sh
… smoke … --enhanced fixtures/enhancements.example.json
```

The enhanced profile sends the file's `clientCapabilities` in `initialize`. It then allows `_` methods only in namespaces that the agent advertised under some `_meta` in its `initialize` result. The example file holds the opt-ins from the facade guide that leave the standard frames readable: one key per `_mainframe.dev/*` notification, plus `heartbeat`, `revisionCursors`, `replayResultPreviews` and `lazyToolImages`. It leaves out `compressedReplay`, `turnRows`, `windowedHistory` and `binaryHistoryFrames`, which replace the standard replay frames with encodings this reader does not decode. A baseline run must pass on its own. Enhancements never excuse a baseline failure.

## Running against a daemon

Both commands refuse to start unless `ACP_CONFORMANCE_DISPOSABLE=1` is set. They also refuse when any of these holds:

- a `TUNNEL*` variable is set;
- the target is not plain `ws://` to loopback on an explicit port, or the port is 31415;
- the root is relative, missing, or overlaps `~/.mainframe`, `~/.mainframe_dev`, `~/.mainframe_qa`, `~/.claude`, `~/.codex` or `/Applications`;
- the root lacks a `.acp-conformance-disposable` marker that records the same port;
- a fixture directory lies outside the root;
- the data dir's `config.json` carries tunnel settings.

**`run`** starts a daemon from a build output and owns everything about it:

```sh
cd packages/core-rs && nice -n 10 env CARGO_INCREMENTAL=0 CARGO_BUILD_JOBS=1 cargo build -p mainframe-daemon -j1
cd ../../tools/acp-conformance
ACP_CONFORMANCE_DISPOSABLE=1 node bin/acp-conformance.mjs run \
  --daemon "$PWD/../../packages/core-rs/target/debug/mainframe-daemon" [--report report.json]
```

For each fixture group it creates a marked root under the system temp dir with its own `home/`, `data/`, `recordings/` and `workspace/{primary,other,unregistered}`, picks a free port, and starts the daemon with a minimal environment:

- `HOME` points into the root, plus `MAINFRAME_DATA_DIR`, `DAEMON_PORT`, `E2E_MODE=mock`, `E2E_RECORDINGS_DIR`, `E2E_RECORDING_KEY=acp-conformance` and `E2E_MOCK_MAX_DELAY_MS`.
- `PATH` is `/usr/bin:/bin:/usr/sbin:/sbin`. Only `SHELL`, `TERM`, `TMPDIR`, `TZ`, `LANG`, `LC_*` and `RUST_*` pass through.
- In mock mode the daemon puts `$HOME/.local/bin`, `/usr/local/bin` and `/opt/homebrew/bin` in front of `PATH` and still probes provider CLIs for versions and quotas. The root's `home/.local/bin` therefore holds stubs for `claude`, `codex`, `agy` and `cloudflared` that log the call to `provider-stub-calls.log` and exit 127. `run` prints the refused calls. Against `0a572cd47` they are `claude --version` and `codex --version`.

It waits for a `101` upgrade, checks that no `cloudflared` child exists, and registers `workspace/primary` and `workspace/other` as projects with `POST /api/projects`. `workspace/unregistered` stays unregistered. Then it drives the `mock-cli` profile, stops the daemon and deletes the root. With `--keep`, or after a failure, it keeps the root and prints the path of `daemon.log`. The mock replays fictional recordings from the root: no provider, no credentials, no network.

**`smoke`** drives a daemon that someone else started inside a root prepared the same way. Before it runs, `cwd` and `other-cwd` must be registered projects and `unregistered-cwd` must not be:

```sh
ACP_CONFORMANCE_DISPOSABLE=1 node bin/acp-conformance.mjs smoke --url ws://127.0.0.1:<port>/acp/mock-cli \
  --root <root> --cwd <root>/workspace/primary --other-cwd <root>/workspace/other \
  --unregistered-cwd <root>/workspace/unregistered --http http://127.0.0.1:<port>
```

Without `--http` the pairing scenario fails, because it needs the auth endpoints. Without `--unregistered-cwd`, `session.unregistered-cwd` fails. Without `--expected-reply` the reply-text check is skipped.

`smoke` drives one fixture group, `standard` unless `--group` names another. The daemon must replay that group's recordings, which `layout()` in `smoke/fixture.mjs` writes. `run` refuses `--group`, because it picks the groups from the selection.

Reports written with `--report` list each group's URL under `targets` and the results of every group under `reports`, one entry per profile. They replace the run root with `<root>` and the pairing token with `<redacted>`.

### Pass criteria and baselines

An integrated build passes when `run` without `--known-failures` exits 0: every scenario `pass`, in the baseline profile and, once the extension contract exists, the enhanced one. Nothing in `baselines/` is part of that.

`baselines/main-0a572cd47.json` records what a debug build of `main` at `0a572cd47` did on 2026-12-13, observed rather than predicted. Pass it with `--known-failures` to compare a build against that record. The run says it is a comparison, and it exits 0 only when every failure matches its entry, including whether the scenario was blocked and by which method. A scenario that now passes is `xpass`; one that moved from blocked to an independent failure, or back, is `fail`. An id that names no scenario, or an entry without a reason, is refused. The optional `groups` field names the fixture groups the record covers, all of them when absent. A comparison runs only those groups, and an id outside them is refused. This baseline sets `"groups": ["standard"]`, because the flow scenarios did not exist when it was recorded.

`baselines/main-0a572cd47.report.json` is the raw report of a plain `run` of that build, which exits 1. Observed at `0a572cd47`, the same in both profiles:

| Result                    | Scenarios                                                                                                                                                                                                  |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pass                      | `init.handshake`, `rpc.framing`                                                                                                                                                                            |
| fail                      | `init.pre-init-rejected` (`-32002`), `init.version-negotiation` (99 refused with `-32001`), `session.new` and `session.unregistered-cwd` (`-32601`), `session.title` and `session.delete` (not advertised) |
| blocked by `session/list` | `transport.pairing-boundary` (401, 401, 101 and 404 all held), `init.repeat-rules`, `rpc.unknown-methods`                                                                                                  |
| blocked by `session/new`  | the other 12: list, inactive, every prompt, resume and close scenario, and `session.commands-config`                                                                                                       |

## Self-tests

```sh
node --test --test-concurrency=1 --test-timeout=240000 test/*.test.mjs
```

The tests need no daemon and no network. `test/support/` holds a minimal RFC 6455 server and a conformant mock agent that, like Mainframe, creates sessions only in registered projects. For each fixture group it runs the same flow as the daemon recordings: shared gates, form or permission questions, plan proposals and an announced child session. All 30 scenarios pass against it in both profiles. Sixteen deliberate defects each fail their scenario with the rule they break and turn into `xfail` when listed. Examples are a gate left open on the other connection, a cancel that keeps its gates, a late answer that resumes work, a form sent to a plain client, a plan that settles on display or is never removed, a child named before its announcement, a child replay without its marker, and a child that accepts requests. A listed scenario that passes fails the run. Table rows cover the blocked status: unlisted it fails the run, listed as blocked it is `xfail`, and a change of kind in either direction fails. The guard tests cover each refusal. `env.test.mjs` runs `run` end to end against a stand-in daemon executable, with scenarios from two fixture groups, so it starts one daemon per group. It then checks the isolated environment, the system-only `PATH`, that both fixture roots were registered before the client ran, that every provider stub refuses and logs, and that a fictional secret in the parent environment never reaches the daemon. The smoke suite takes a few minutes, because the mock turns take real time and each defect runs its scenario twice.

[`quickstart.test.mjs`](./test/quickstart.test.mjs) runs the [example client](../../docs/guides/acp-quickstart.md) against the mock agent. It checks the client’s frames against the pinned schema and covers permission choices, a mode change that didn’t take effect, cancellation, disconnects and optional deletion.

## In CI

The `ACP conformance: schema pin and mock daemon` job in `.github/workflows/suites.yml` runs on every push to `main`. On a pull request it runs when `.github/ci-areas.json` selects the `acp-conformance` area, which happens for changes to `packages/core-rs/`, the quickstart guide or its client, or this directory except for this README. It runs on Node 24 and Ubuntu, and it fails the required checks when any of these steps fails:

1. `verify`: a vendored file differs from the pin, `pin/inventory.json` no longer matches the schema, or a named update lacks a valid example.
2. The self-tests, only when the `acp-harness` area is selected, which includes the guide, its client and this directory except for this README. They use no daemon.
3. `cargo build --locked -p mainframe-daemon`, a debug build with its own cache, saved only from `main`. The `Daemon: tests` binary is not reused, because that build turns on test-only features.
4. `run --enhanced fixtures/enhancements.example.json`, without `--known-failures`: every fixture group in both profiles. Any `fail`, `blocked` or frame that breaks the pinned schema fails the job, and nothing under `baselines/` is consulted. On failure the job uploads the report and each kept root's `daemon.log` and `provider-stub-calls.log` as the `acp-conformance` artifact.

CI makes no network request to upstream or to a provider. The daemon replays the fictional recordings behind the stubs, and CI never runs `drift --rev` or `upgrade`. Some things stay manual:

- **New upstream revisions.** Nothing in CI notices that ACP published a newer revision. To move the pin, run `drift --rev <sha>`, then `upgrade --rev <sha> --release "<label>"` once the drift is reviewed. Then update the examples, scenarios and expectations the drift names. CI checks the new pin from then on.
- **The Ajv cross-check.** That self-test runs only where Ajv 8 resolves from the working directory, and no workspace package depends on Ajv directly. The job installs nothing, so the test skips in CI. When you change `lib/validator.mjs`, run it where Ajv resolves and confirm it did not skip.
- **Extension opt-ins.** `fixtures/enhancements.example.json` decides what the enhanced profile negotiates. A new `_mainframe.dev/*` opt-in is tested only once it is added there.

## Limits

- At `9aae653df`, a debug build passed all 30 scenarios in both profiles on 2026-12-14. Each fixture group took one daemon, and the stubs refused only `claude --version` and `codex --version`.
- The mock CLI replays its recording whatever the client answers, so no scenario can tell allow from deny by the tool's effect. The flow checks cover what the facade decides: request ids, which connections get a gate or its withdrawal, session states, and that cancelled work never completes or resumes.
- At `0a572cd47`, 15 scenarios are blocked, so their own checks have run only against the self-test mock. Their first real run will be against a build with `session/new` and `session/list`.
- The mock-cli fixture itself was checked against `0a572cd47` with a one-off probe, not with the plain client. The probe created a chat over REST and prompted it through the facade, which at that revision attaches by id. The fixture reply arrived 2518 ms and 2572 ms after two prompts with the default 2.5 s turn, without replay errors. While the daemon ran it held nothing open under the real home, and nothing outside the run root except system files.
- The same probe saw the baseline facade send `_mainframe.dev/queue_state` to a client that negotiated nothing. Every scenario that reaches a session flags that as unnegotiated extension traffic. Later builds send each notification only to a client that opted into it.
- The stubs work only while the daemon puts `$HOME/.local/bin` first on its spawn `PATH`. If that order changes, the stub log stays empty and the real CLIs on the machine become reachable again. Check the `provider CLI stubs refused` line of each run.
- Timing assumes a 2.5 s mock turn (`--turn-ms`), so "while busy" and "cancel" are reliable without being instant.
- Elicitation answers other than `accept`, URL-mode elicitation, cancelling a form, child cancellation with `capabilities.cancel` and background work have no scenarios yet.
