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

| Area      | Scenarios                                                                                                                   |
| --------- | --------------------------------------------------------------------------------------------------------------------------- |
| Transport | `transport.pairing-boundary`: no token and a bad token are refused, a paired token works, an unknown profile is 404         |
| Init      | `init.pre-init-rejected`, `init.handshake`, `init.version-negotiation`, `init.repeat-rules`                                 |
| JSON-RPC  | `rpc.unknown-methods`, `rpc.framing` (batches, invalid JSON, unknown notifications)                                         |
| Sessions  | `session.new`, `session.unregistered-cwd`, `session.list` (pagination, cursors, empty matches), `session.inactive-rejected` |
| Prompts   | `prompt.insert-idle`, `prompt.idempotent-retry`, `prompt.while-busy`, `prompt.content-rules`, `prompt.cancel`               |
| Resume    | `resume.replay-from-start`, `resume.without-replay`, `resume.rejections`                                                    |
| Lifecycle | `session.close`, `session.title`, `session.delete`, `session.commands-config`                                               |

Every frame the agent sends is validated against the pinned schema: requests and notifications by method, responses against the result of the request they answer, errors against `Error`. A schema failure, a binary frame, invalid JSON or a response to an unknown id fails the scenario even when its own steps pass. Where the spec fixes an order, the scenario asserts the exact order. One example is the `replay_complete` sequence: history, `replay_complete`, then the current `state_update`, then the response.

Some checks go beyond the bare protocol and test what Mainframe promises:

- `session/new` succeeds in a registered project root and refuses an absolute `cwd` that is no registered project with `-32602`. The spec requires only that `cwd` is absolute, rejects a relative one with `-32602`, and uses `-32602` for any value the receiver does not support. It does not oblige an agent to accept every directory.
- `session.title` and `session.delete` must be advertised.
- Commands must be non-empty, and the config options must include one in the `model` category.
- The user message must echo the prompt text, and the reply must contain the recording's fixed text.
- A closed session stays in `session/list`.
- A client that negotiated nothing receives no `_` methods.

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

It creates a marked root under the system temp dir with its own `home/`, `data/`, `recordings/` and `workspace/{primary,other,unregistered}`, picks a free port, and starts the daemon with a minimal environment:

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

Reports written with `--report` replace the run root with `<root>` and the pairing token with `<redacted>`.

### Pass criteria and baselines

An integrated build passes when `run` without `--known-failures` exits 0: every scenario `pass`, in the baseline profile and, once the extension contract exists, the enhanced one. Nothing in `baselines/` is part of that.

`baselines/main-0a572cd47.json` records what a debug build of `main` at `0a572cd47` did on 2026-12-13, observed rather than predicted. Pass it with `--known-failures` to compare a build against that record. The run says it is a comparison, and it exits 0 only when every failure matches its entry, including whether the scenario was blocked and by which method. A scenario that now passes is `xpass`; one that moved from blocked to an independent failure, or back, is `fail`. An id that names no scenario, or an entry without a reason, is refused.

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

The tests need no daemon and no network. `test/support/` holds a minimal RFC 6455 server and a conformant mock agent that, like Mainframe, creates sessions only in registered projects. All 23 scenarios pass against it in both profiles. Seven deliberate defects each fail their scenario and turn into `xfail` when listed, and a listed scenario that passes fails the run. Table rows cover the blocked status: unlisted it fails the run, listed as blocked it is `xfail`, and a change of kind in either direction fails. The guard tests cover each refusal. `env.test.mjs` runs `run` end to end against a stand-in daemon executable. It then checks the isolated environment, the system-only `PATH`, that both fixture roots were registered before the client ran, that every provider stub refuses and logs, and that a fictional secret in the parent environment never reaches the daemon. The smoke suite takes about a minute because the mock turns take real time.

## Limits

- At `0a572cd47`, 15 scenarios are blocked, so their own checks have run only against the self-test mock. Their first real run will be against a build with `session/new` and `session/list`.
- The mock-cli fixture itself was checked against `0a572cd47` with a one-off probe, not with the plain client. The probe created a chat over REST and prompted it through the facade, which at that revision attaches by id. The fixture reply arrived 2518 ms and 2572 ms after two prompts with the default 2.5 s turn, without replay errors. While the daemon ran it held nothing open under the real home, and nothing outside the run root except system files.
- The same probe saw the baseline facade send `_mainframe.dev/queue_state` to a client that negotiated nothing. Every scenario that reaches a session flags that as unnegotiated extension traffic. Later builds send each notification only to a client that opted into it.
- The stubs work only while the daemon puts `$HOME/.local/bin` first on its spawn `PATH`. If that order changes, the stub log stays empty and the real CLIs on the machine become reachable again. Check the `provider CLI stubs refused` line of each run.
- Timing assumes a 2.5 s mock turn (`--turn-ms`), so "while busy" and "cancel" are reliable without being instant.
- Permission requests, elicitation and child sessions have no scenarios. The driver answers permission requests with `cancelled` and any other agent request with `-32601`.
