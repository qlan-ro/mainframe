# ACP v2 conformance harness

Checks Mainframe's ACP WebSocket facade against the official ACP v2 schema, without any Mainframe client code. It covers two phases of the ACP migration:

- **Phase 1, the spec pin.** The harness vendors the December v2 schema at an immutable upstream commit, verifies it byte for byte, and names every method, update variant and field that changes when you move to a newer revision.
- **Phase 7, the smoke driver.** A plain ACP client speaks JSON-RPC over `ws://…/acp/{profile}` to a disposable daemon and asserts the documented behaviour.

The harness uses only Node 24 built-ins (global `WebSocket`, `node:test`, `node:http`). It imports nothing from `packages/` and never calls the HTTP chat API. Pairing uses the auth endpoints, which are the documented way for a remote client to obtain a token.

## The pin

| File                         | What it holds                                                                                           |
| ---------------------------- | ------------------------------------------------------------------------------------------------------- |
| `vendor/v2/schema.json`      | `schema/v2/schema.json` from `agentclientprotocol/agent-client-protocol@6cfd016a…` (2.0.0-beta.7)       |
| `vendor/v2/meta.json`        | the stable method manifest (21 methods)                                                                 |
| `vendor/v2/meta.unstable.json` | the draft manifest. Its 14 extra methods are listed as draft and never treated as standard            |
| `pin/upstream.json`          | the revision, plus the git blob SHA-1, SHA-256 and size of each vendored file                           |
| `pin/inventory.json`         | the methods, the 24 named `SessionUpdate` variants and every definition's fields, derived from the schema |
| `fixtures/session-updates.json` | one valid fictional example per named update, invalid examples, and forward-compatible ones          |

```sh
node bin/acp-conformance.mjs verify                       # digests, inventory, the 24 examples
node bin/acp-conformance.mjs drift --rev <40-char sha>    # exit 1 and a named list on any change
node bin/acp-conformance.mjs drift --dir <dir with the three files> [--json drift.json]
node bin/acp-conformance.mjs upgrade --rev <sha> --release "<label>" [--accept-drift]
node bin/acp-conformance.mjs inventory --write
```

`verify` refuses to load a vendored file whose bytes differ from the pin. `drift --rev` fetches the three files from `raw.githubusercontent.com`, so it is the only command that needs the network. `upgrade` refuses to re-pin when anything drifted unless you pass `--accept-drift`, and after re-pinning `verify` fails until every named update has an example again.

Schemas are checked by a small JSON Schema 2020-12 validator in `lib/validator.mjs`. It fails closed: an unknown keyword, a non-local `$ref` or an `unevaluatedProperties` other than `true` throws instead of passing silently. The tests compare it with Ajv 8 over more than 200 valid and mutated examples whenever Ajv is installed.

## Scenarios

Run `node bin/acp-conformance.mjs list` to print the ids with their spec anchors. Anchors name pages under `docs/protocol/v2/` at the pinned revision; the one exception points at Mainframe's facade guide.

| Area      | Scenarios                                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------------------ |
| Transport | `transport.pairing-boundary`: no token and a bad token are refused, a paired token works, an unknown profile is 404 |
| Init      | `init.pre-init-rejected`, `init.handshake`, `init.version-negotiation`, `init.repeat-rules`                 |
| JSON-RPC  | `rpc.unknown-methods`, `rpc.framing` (batches, invalid JSON, unknown notifications)                         |
| Sessions  | `session.new`, `session.list` (pagination, cursors, empty matches), `session.inactive-rejected`             |
| Prompts   | `prompt.insert-idle`, `prompt.idempotent-retry`, `prompt.while-busy`, `prompt.content-rules`, `prompt.cancel` |
| Resume    | `resume.replay-from-start`, `resume.without-replay`, `resume.rejections`                                    |
| Lifecycle | `session.close`, `session.title`, `session.delete`, `session.commands-config`                               |

Every frame the agent sends is validated against the pinned schema: requests and notifications by method, responses against the result of the request they answer, errors against `Error`. A schema failure, a binary frame, invalid JSON or a response to an unknown id fails the scenario even when its own steps pass. Where the spec fixes an order, the scenario asserts the exact order. One example is the `replay_complete` sequence: history, `replay_complete`, then the current `state_update`, then the response.

Some checks go beyond the bare protocol and test what Mainframe promises:

- `session.title` and `session.delete` must be advertised.
- Commands must be non-empty, and the config options must include one in the `model` category.
- The user message must echo the prompt text, and the reply must contain the recording's fixed text.
- A closed session stays in `session/list`.
- A client that negotiated nothing receives no `_` methods.

### Optional enhancements

```sh
… smoke … --enhanced fixtures/enhancements.example.json
```

The enhanced profile sends the file's `clientCapabilities` in `initialize`. It then allows `_` methods only in namespaces that the agent advertised under some `_meta` in its `initialize` result. The example file uses the namespace from today's facade guide as a placeholder; replace it with the negotiated contract. A baseline run must pass on its own. Enhancements never excuse a baseline failure.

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
ACP_CONFORMANCE_DISPOSABLE=1 node bin/acp-conformance.mjs run \
  --daemon <worktree>/target/debug/mainframe-daemon [--known-failures known-failures.json] [--report report.json]
```

It creates a marked root under the system temp dir with its own `home/`, `data/`, `recordings/` and `workspace/{primary,other}`, picks a free port, and starts the daemon with a minimal environment: `HOME` points into the root, plus `MAINFRAME_DATA_DIR`, `DAEMON_PORT`, `E2E_MODE=mock`, `E2E_RECORDINGS_DIR`, `E2E_RECORDING_KEY=acp-conformance` and `E2E_MOCK_MAX_DELAY_MS`. Only `PATH`, `SHELL`, `TERM`, `TMPDIR`, `TZ`, `LANG`, `LC_*` and `RUST_*` pass through. It waits for a `101` upgrade, checks that no `cloudflared` child exists, drives the `mock-cli` profile, then stops the daemon and deletes the root. With `--keep`, or after a failure, it keeps the root and prints the path of `daemon.log`. The mock replays fictional recordings: no provider, no credentials, no network.

**`smoke`** drives a daemon that someone else started inside a root prepared the same way:

```sh
ACP_CONFORMANCE_DISPOSABLE=1 node bin/acp-conformance.mjs smoke --url ws://127.0.0.1:<port>/acp/mock-cli \
  --root <root> --cwd <root>/workspace/primary --other-cwd <root>/workspace/other --http http://127.0.0.1:<port>
```

Without `--http` the pairing scenario fails, because it needs the auth endpoints. Without `--expected-reply` the reply-text check is skipped.

### Expected failures

`known-failures.json` lists the scenarios a daemon built from `main` at `0a572cd47` is predicted to fail, each with a reason. The predictions come from the 2026-12-13 audit and a read of the source; no one has observed them yet. Pass the file with `--known-failures` only when you test a build from before the migration. Listed failures become `xfail` and the run still succeeds. A listed scenario that passes becomes `xpass` and fails the run, so the list can only shrink: delete an entry once its scenario passes. An id that names no scenario is refused.

## Self-tests

```sh
node --test --test-concurrency=1 --test-timeout=240000 test/*.test.mjs
```

The tests need no daemon and no network. `test/support/` holds a minimal RFC 6455 server and a conformant mock agent. All 22 scenarios pass against it in both profiles. Six deliberate defects each fail their scenario and turn into `xfail` when listed, and a listed scenario that passes fails the run. The guard tests cover each refusal. `env.test.mjs` runs `run` end to end against a stand-in daemon executable, then checks the isolated environment and that a fictional secret in the parent environment never reaches it. The smoke suite takes about a minute because the mock turns take real time.

## Limits

- The harness has not run against a real daemon yet, and the expected-failure list is a prediction.
- `run` expects the daemon to accept `session/new` with an absolute `cwd` and no project registered over REST, as the spec requires.
- Timing assumes a 2.5 s mock turn (`--turn-ms`), so "while busy" and "cancel" are reliable without being instant.
- Permission requests, elicitation and child sessions have no scenarios. The driver answers permission requests with `cancelled` and any other agent request with `-32601`.
